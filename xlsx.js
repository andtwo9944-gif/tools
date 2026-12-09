import { openZip, groupSegments, relsSegments, propsSegments, drawingSegments, mediaWarning, NS } from './ooxml.js';

const THREADED = 'http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments';

export async function openXlsx(buffer) {
  const pkg = await openZip(buffer);
  if (!pkg.zip.file('xl/workbook.xml')) throw new Error('Это не таблица Excel (.xlsx)');
  const segments = [];
  const S = (el, name) => el.namespaceURI === NS.S && el.localName === name;

  // Общие строки: каждая <si> — отдельная строка ячейки
  const sst = await pkg.getXml('xl/sharedStrings.xml');
  if (sst) segments.push(...groupSegments(sst, { textTest: (el) => S(el, 't'), groupTest: (el) => S(el, 'si') }));

  for (const path of pkg.list(/^xl\/worksheets\/sheet\d*\.xml$/)) {
    const doc = await pkg.getXml(path);
    if (!doc) continue;
    // Строки прямо в ячейке
    segments.push(...groupSegments(doc, { textTest: (el) => S(el, 't'), groupTest: (el) => S(el, 'is') }));
    // Колонтитулы
    for (const el of [...doc.getElementsByTagNameNS(NS.S, '*')]) {
      if (/^(odd|even|first)(Header|Footer)$/.test(el.localName)) {
        segments.push(...groupSegments(el.ownerDocument, { textTest: (x) => x === el, groupTest: () => false }));
      }
    }
    // Числа и результаты формул: телефон или ИНН часто хранятся числом
    for (const c of [...doc.getElementsByTagNameNS(NS.S, 'c')]) {
      const t = c.getAttribute('t') || 'n';
      if (t !== 'n' && t !== 'str') continue;
      const v = [...c.children].find((x) => S(x, 'v'));
      if (!v || !v.textContent) continue;
      const text = v.textContent;
      segments.push({
        text,
        apply: (reps) => {
          if (!reps.length) return;
          let out = text;
          for (const r of [...reps].sort((a, b) => b.start - a.start)) out = out.slice(0, r.start) + r.text + out.slice(r.end);
          for (const x of [...c.children]) if (S(x, 'v') || S(x, 'f')) c.removeChild(x);
          c.setAttribute('t', 'inlineStr');
          const is = doc.createElementNS(NS.S, 'is');
          const tt = doc.createElementNS(NS.S, 't');
          tt.textContent = out;
          tt.setAttributeNS(NS.XML, 'xml:space', 'preserve');
          is.appendChild(tt);
          const ext = [...c.children].find((x) => S(x, 'extLst'));
          c.insertBefore(is, ext || null);
        },
      });
    }
  }

  // Примечания: текст + авторы
  for (const path of pkg.list(/^xl\/comments[^/]*\.xml$|^xl\/comments\/[^/]+\.xml$/)) {
    const doc = await pkg.getXml(path);
    if (!doc) continue;
    segments.push(...groupSegments(doc, { textTest: (el) => S(el, 't'), groupTest: (el) => S(el, 'text') }));
    for (const a of [...doc.getElementsByTagNameNS(NS.S, 'author')]) a.textContent = 'Автор';
  }
  for (const path of pkg.list(/^xl\/threadedComments\/.*\.xml$/)) {
    const doc = await pkg.getXml(path);
    if (doc) segments.push(...groupSegments(doc, { textTest: (el) => el.namespaceURI === THREADED && el.localName === 'text', groupTest: () => false }));
  }
  for (const path of pkg.list(/^xl\/persons\/.*\.xml$/)) {
    const doc = await pkg.getXml(path);
    if (!doc) continue;
    for (const p of [...doc.getElementsByTagName('*')]) {
      if (p.localName !== 'person') continue;
      p.setAttribute('displayName', 'Автор');
      if (p.hasAttribute('userId')) p.setAttribute('userId', '');
    }
  }
  // Фигуры, диаграммы
  for (const path of pkg.list(/^xl\/(drawings|charts)\/[^/]+\.xml$/)) {
    const doc = await pkg.getXml(path);
    if (doc) segments.push(...drawingSegments(doc));
  }
  // Сводные таблицы хранят копию исходных данных
  for (const path of pkg.list(/^xl\/pivotCache\/.*\.xml$/)) {
    const doc = await pkg.getXml(path);
    if (!doc) continue;
    for (const el of [...doc.getElementsByTagNameNS(NS.S, 's')]) {
      const val = el.getAttribute('v');
      if (!val) continue;
      segments.push({
        text: val,
        apply: (reps) => {
          if (!reps.length) return;
          let out = val;
          for (const r of [...reps].sort((a, b) => b.start - a.start)) out = out.slice(0, r.start) + r.text + out.slice(r.end);
          el.setAttribute('v', out);
        },
      });
    }
  }
  segments.push(...await relsSegments(pkg));
  segments.push(...await propsSegments(pkg));

  const warnings = mediaWarning(pkg, 'xl');
  const wb = await pkg.getXml('xl/workbook.xml');
  if (wb) {
    const names = [...wb.getElementsByTagNameNS(NS.S, 'sheet')].map((s) => s.getAttribute('name'))
      .filter((n) => !/^(Лист|Sheet)\s*\d+$/i.test(n));
    if (names.length) warnings.push(`Названия листов не меняются: ${names.join(', ')}. Если в них есть персональные данные, переименуйте листы вручную.`);
  }
  if (pkg.list(/^xl\/externalLinks\//).length) warnings.push('В таблице есть ссылки на другие файлы. Они не проверяются.');
  return { segments, warnings, save: () => pkg.save(), ext: 'xlsx' };
}
