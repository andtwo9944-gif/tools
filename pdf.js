// PDF: находим текст через pdf.js, закрашиваем найденное и собираем новый PDF из картинок страниц.
// Растеризация гарантирует, что скрытый текст нельзя выделить или скопировать из результата.
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import * as pdfjsWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { PDFDocument } from 'pdf-lib';

// Обработчик pdf.js работает в основном потоке — так страница работает и при открытии с диска
globalThis.pdfjsWorker = pdfjsWorker;

const SCALE = 2; // ~144 dpi
const asset = (p) => new URL(p, document.baseURI).href;

export async function openPdf(buffer, { onProgress } = {}) {
  const task = pdfjsLib.getDocument({
    data: new Uint8Array(buffer.slice(0)),
    wasmUrl: asset('vendor/pdfjs/wasm/'),
    standardFontDataUrl: asset('vendor/pdfjs/standard_fonts/'),
    isEvalSupported: false,
  });
  const pdf = await task.promise;

  const pages = [];
  const segments = [];
  const noText = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    let text = '';
    const map = [];
    for (const it of tc.items) {
      if (typeof it.str !== 'string') continue;
      it.family = tc.styles?.[it.fontName]?.fontFamily || 'sans-serif';
      for (let ci = 0; ci < it.str.length; ci++) map.push({ it, ci });
      text += it.str;
      if (it.hasEOL) { text += ' '; map.push(null); }
    }
    const info = { page, spans: [], boxes: [] };
    pages.push(info);
    if (text.replace(/\s/g, '').length < 10) noText.push(p);
    segments.push({ text, apply: (reps) => { for (const r of reps) info.spans.push(...spansFor(map, r)); } });

    // Заполненные поля форм
    for (const a of await page.getAnnotations()) {
      const fv = Array.isArray(a.fieldValue) ? a.fieldValue.join(' ') : (typeof a.fieldValue === 'string' ? a.fieldValue : '');
      const s = [fv, a.contentsObj?.str || ''].filter(Boolean).join(' ');
      if (!s.trim() || !a.rect) continue;
      segments.push({ text: s, apply: (reps) => { if (reps.length) info.boxes.push({ rect: a.rect, tag: reps[0].text }); } });
    }
    onProgress?.(p / pdf.numPages / 2);
  }

  const warnings = ['Готовый PDF собирается из изображений страниц, поэтому текст в нём нельзя выделить или скопировать. Так скрытые данные точно нельзя восстановить.'];
  if (noText.length) {
    warnings.push(`На страницах ${compact(noText)} нет текстового слоя (похоже на скан). Такие страницы не проверяются автоматически. Посмотрите их сами.`);
  }

  const save = async () => {
    const out = await PDFDocument.create();
    out.setProducer(''); out.setCreator('');
    for (let i = 0; i < pages.length; i++) {
      const { page, spans, boxes } = pages[i];
      const vp = page.getViewport({ scale: SCALE });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(vp.width);
      canvas.height = Math.ceil(vp.height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, canvas, viewport: vp }).promise;
      for (const s of spans) drawBox(ctx, spanRect(vp, s), s.tag);
      for (const b of boxes) {
        const [x1, y1, x2, y2] = vp.convertToViewportRectangle(b.rect);
        drawBox(ctx, { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) }, b.tag);
      }
      const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.88));
      const img = await out.embedJpg(await blob.arrayBuffer());
      const vp1 = page.getViewport({ scale: 1 });
      const pg = out.addPage([vp1.width, vp1.height]);
      pg.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
      canvas.width = canvas.height = 0;
      page.cleanup();
      onProgress?.(0.5 + (i + 1) / pages.length / 2);
    }
    const bytes = await out.save();
    await task.destroy();
    return new Blob([bytes], { type: 'application/pdf' });
  };

  return { segments, warnings, save, ext: 'pdf' };
}

function compact(nums) {
  if (nums.length > 8) return nums.slice(0, 8).join(', ') + ` и ещё ${nums.length - 8}`;
  return nums.join(', ');
}

// Разбить замену на куски по текстовым элементам pdf.js
function spansFor(map, r) {
  const res = [];
  let cur = null;
  for (let i = r.start; i < r.end; i++) {
    const m = map[i];
    if (!m) continue;
    if (cur && cur.it === m.it && cur.i1 === m.ci) { cur.i1++; continue; }
    cur = { it: m.it, i0: m.ci, i1: m.ci + 1, tag: res.length ? '' : r.text };
    res.push(cur);
  }
  return res;
}

function spanRect(vp, { it, i0, i1 }) {
  const tx = pdfjsLib.Util.transform(vp.transform, it.transform);
  const n = it.str.length || 1;
  const ul = Math.hypot(tx[0], tx[1]) || 1;
  const h = Math.hypot(tx[2], tx[3]) || 1;
  const dir = [tx[0] / ul, tx[1] / ul];
  const up = [tx[2] / h, tx[3] / h];
  const w = (it.width ? it.width * vp.scale : n * h * 0.55);
  // Положение букв: меряем реальную ширину текста шрифтом того же семейства и подгоняем под ширину элемента
  const full = measure(it.str, it.family) || n;
  const pad = 0.35 * h;
  const xs = [Math.max(0, w * measure(it.str.slice(0, i0), it.family) / full - pad),
    Math.min(w, w * measure(it.str.slice(0, i1), it.family) / full + pad)];
  if (i0 === 0) xs[0] = -2; if (i1 >= n) xs[1] = w + 2;
  const ys = [-0.28 * h, 1.02 * h];
  const pts = [];
  for (const x of xs) for (const y of ys) pts.push([tx[4] + dir[0] * x + up[0] * y, tx[5] + dir[1] * x + up[1] * y]);
  const minX = Math.min(...pts.map((p) => p[0])), maxX = Math.max(...pts.map((p) => p[0]));
  const minY = Math.min(...pts.map((p) => p[1])), maxY = Math.max(...pts.map((p) => p[1]));
  return { x: minX - 1, y: minY - 1, w: maxX - minX + 2, h: maxY - minY + 2 };
}

let mctx = null;
function measure(str, family) {
  if (!str) return 0;
  if (!mctx) mctx = document.createElement('canvas').getContext('2d');
  mctx.font = `100px ${/serif|sans|mono|cursive|fantasy/.test(family) ? family : 'sans-serif'}`;
  return mctx.measureText(str).width;
}

function drawBox(ctx, r, tag) {
  ctx.fillStyle = '#000';
  ctx.fillRect(r.x, r.y, r.w, r.h);
  if (!tag) return;
  let fs = Math.min(r.h * 0.72, 28);
  ctx.font = `${fs}px sans-serif`;
  while (fs > 5 && ctx.measureText(tag).width > r.w - 4) { fs -= 0.5; ctx.font = `${fs}px sans-serif`; }
  if (fs < 6) return;
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  ctx.fillText(tag, r.x + 2, r.y + r.h / 2);
}
