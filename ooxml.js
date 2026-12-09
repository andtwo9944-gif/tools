// Общие функции для DOCX и XLSX (это zip-архивы с XML внутри)
import JSZip from 'jszip';

export const NS = {
  W: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  S: 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
  A: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  C: 'http://schemas.openxmlformats.org/drawingml/2006/chart',
  XML: 'http://www.w3.org/XML/1998/namespace',
};

export async function openZip(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const parts = new Map(); // path -> {doc, decl, dirty}
  const getXml = async (path) => {
    if (parts.has(path)) return parts.get(path).doc;
    const f = zip.file(path);
    if (!f) return null;
    const src = await f.async('string');
    const doc = new DOMParser().parseFromString(src, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) return null;
    const decl = (src.match(/^\s*<\?xml[^>]*\?>/) || [''])[0].trim();
    parts.set(path, { doc, decl });
    return doc;
  };
  const save = async () => {
    for (const [path, { doc, decl }] of parts) {
      let out = new XMLSerializer().serializeToString(doc);
      if (decl && !out.startsWith('<?xml')) out = decl + '\n' + out;
      zip.file(path, out);
    }
    return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  };
  const list = (re) => Object.keys(zip.files).filter((p) => re.test(p) && !zip.files[p].dir);
  return { zip, getXml, save, list };
}

const isEl = (n) => n && n.nodeType === 1;

// Собирает текстовые элементы в группы (абзацы) и возвращает сегменты {text, apply}
// textTest(el) → true для элементов с текстом; virtualTest(el) → '\t' / '\n' / false; groupTest(el) → true для абзаца
export function groupSegments(doc, { textTest, groupTest, virtualTest }) {
  const groups = new Map();
  const all = doc.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    let item = null;
    if (textTest(el)) item = { node: el, text: el.textContent };
    else if (virtualTest) { const v = virtualTest(el); if (v) item = { node: el, text: v, virtual: true }; }
    if (!item) continue;
    let g = el.parentNode;
    while (isEl(g) && !groupTest(g)) g = g.parentNode;
    if (!isEl(g)) g = el;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(item);
  }
  const segs = [];
  for (const items of groups.values()) {
    if (!items.some((it) => !it.virtual && it.text)) continue;
    segs.push({ text: items.map((it) => it.text).join(''), apply: (reps) => applyToItems(items, reps) });
  }
  return segs;
}

function applyToItems(items, reps) {
  if (!reps.length) return;
  let off = 0;
  const spans = items.map((it) => { const s = { it, start: off, end: off + it.text.length }; off = s.end; return s; });
  const edits = new Map();
  for (const r of reps) {
    let inserted = false;
    for (const s of spans) {
      if (s.it.virtual || s.end <= r.start || s.start >= r.end) continue;
      const ls = Math.max(r.start, s.start) - s.start;
      const le = Math.min(r.end, s.end) - s.start;
      if (!edits.has(s)) edits.set(s, []);
      edits.get(s).push({ ls, le, ins: inserted ? '' : r.text });
      inserted = true;
    }
  }
  for (const [s, list] of edits) {
    list.sort((a, b) => b.ls - a.ls);
    let t = s.it.text;
    for (const e of list) t = t.slice(0, e.ls) + e.ins + t.slice(e.le);
    s.it.node.textContent = t;
    if (s.it.node.localName === 't') s.it.node.setAttributeNS(NS.XML, 'xml:space', 'preserve');
  }
}

// Сегмент из значения атрибута
export function attrSegment(el, nsUri, name, { encode } = {}) {
  const val = nsUri ? el.getAttributeNS(nsUri, name) : el.getAttribute(name);
  if (!val) return null;
  return {
    text: val,
    apply: (reps) => {
      if (!reps.length) return;
      let t = val;
      for (const r of [...reps].sort((a, b) => b.start - a.start)) t = t.slice(0, r.start) + r.text + t.slice(r.end);
      if (encode) t = encodeURI(t);
      if (nsUri) el.setAttributeNS(nsUri, el.getAttributeNodeNS(nsUri, name).name, t); else el.setAttribute(name, t);
    },
  };
}

// Все «листовые» элементы с текстом (для customXml и свойств документа)
export function leafSegments(doc) {
  const segs = [];
  const all = doc.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    if (el.children && el.children.length) continue;
    if (!el.textContent.trim()) continue;
    segs.push({ text: el.textContent, apply: (reps) => applyToItems([{ node: el, text: el.textContent }], reps) });
  }
  return segs;
}

// Внешние ссылки (mailto:, https://...) в *.rels
export async function relsSegments(pkg) {
  const segs = [];
  for (const path of pkg.list(/\.rels$/)) {
    const doc = await pkg.getXml(path);
    if (!doc) continue;
    for (const rel of doc.getElementsByTagName('Relationship')) {
      if (rel.getAttribute('TargetMode') !== 'External') continue;
      let target = rel.getAttribute('Target') || '';
      try { target = decodeURI(target); } catch { /* оставить как есть */ }
      if (!target) continue;
      segs.push({
        text: target,
        apply: (reps) => {
          if (!reps.length) return;
          let t = target;
          for (const r of [...reps].sort((a, b) => b.start - a.start)) t = t.slice(0, r.start) + r.text + t.slice(r.end);
          rel.setAttribute('Target', encodeURI(t));
        },
      });
    }
  }
  return segs;
}

// Свойства документа: автор и т.п. стираем, название/тему проверяем
export async function propsSegments(pkg) {
  const segs = [];
  const core = await pkg.getXml('docProps/core.xml');
  if (core) {
    for (const el of [...core.getElementsByTagName('*')]) {
      if (['creator', 'lastModifiedBy'].includes(el.localName)) el.textContent = '';
      else if (['title', 'subject', 'description', 'keywords', 'category', 'contentStatus'].includes(el.localName) && el.textContent.trim()) {
        segs.push({ text: el.textContent, apply: (reps) => applyToItems([{ node: el, text: el.textContent }], reps) });
      }
    }
  }
  const app = await pkg.getXml('docProps/app.xml');
  if (app) {
    for (const el of [...app.getElementsByTagName('*')]) {
      if (['Company', 'Manager', 'HyperlinkBase'].includes(el.localName)) el.textContent = '';
    }
  }
  const custom = await pkg.getXml('docProps/custom.xml');
  if (custom) segs.push(...leafSegments(custom));
  for (const path of pkg.list(/^customXml\/item\d+\.xml$/)) {
    const doc = await pkg.getXml(path);
    if (doc) segs.push(...leafSegments(doc));
  }
  return segs;
}

// Текст в фигурах и диаграммах (DrawingML): a:t по абзацам a:p, кэш значений диаграмм c:v
export function drawingSegments(doc) {
  return [
    ...groupSegments(doc, {
      textTest: (el) => el.localName === 't' && el.namespaceURI === NS.A,
      groupTest: (el) => el.localName === 'p' && el.namespaceURI === NS.A,
    }),
    ...groupSegments(doc, {
      textTest: (el) => el.localName === 'v' && el.namespaceURI === NS.C,
      groupTest: () => false,
    }),
  ];
}

export function mediaWarning(pkg, prefix) {
  const media = pkg.list(new RegExp(`^${prefix}/media/`));
  const emb = pkg.list(new RegExp(`^${prefix}/embeddings/`));
  const w = [];
  if (media.length) w.push(`Картинок в файле: ${media.length}. Текст на картинках (например, сканы) не проверяется. Посмотрите их сами.`);
  if (emb.length) w.push(`Вложенных объектов в файле: ${emb.length}. Их содержимое не проверяется.`);
  return w;
}
