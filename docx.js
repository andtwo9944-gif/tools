import { openZip, groupSegments, attrSegment, relsSegments, propsSegments, drawingSegments, mediaWarning, NS } from './ooxml.js';

const TEXT_NAMES = new Set(['t', 'delText', 'instrText']);

export async function openDocx(buffer) {
  const pkg = await openZip(buffer);
  if (!pkg.zip.file('word/document.xml')) throw new Error('Это не документ Word (.docx)');
  const segments = [];
  const parts = pkg.list(/^word\/.*\.xml$/).filter((p) => !/(styles|fontTable|settings|webSettings|numbering|theme\/)/.test(p));
  for (const path of parts) {
    const doc = await pkg.getXml(path);
    if (!doc) continue;
    // Абзацы Word: текст может быть разбит на много кусочков <w:t>
    segments.push(...groupSegments(doc, {
      textTest: (el) => el.namespaceURI === NS.W && TEXT_NAMES.has(el.localName),
      groupTest: (el) => el.namespaceURI === NS.W && el.localName === 'p',
      virtualTest: (el) => el.namespaceURI === NS.W && (el.localName === 'tab' ? '\t' : (el.localName === 'br' || el.localName === 'cr') ? '\n' : false),
    }));
    segments.push(...drawingSegments(doc));
    for (const el of [...doc.getElementsByTagName('*')]) {
      // Поля вида HYPERLINK "mailto:..."
      if (el.hasAttributeNS(NS.W, 'instr')) { const s = attrSegment(el, NS.W, 'instr'); if (s) segments.push(s); }
      // Авторы правок и комментариев
      if (el.hasAttributeNS(NS.W, 'author')) el.setAttributeNS(NS.W, el.getAttributeNodeNS(NS.W, 'author').name, 'Автор');
      if (el.hasAttributeNS(NS.W, 'initials')) el.setAttributeNS(NS.W, el.getAttributeNodeNS(NS.W, 'initials').name, 'А');
      if (el.localName === 'person' && el.hasAttribute('w15:author')) el.setAttribute('w15:author', 'Автор');
      if (el.localName === 'presenceInfo') el.parentNode.removeChild(el);
    }
  }
  segments.push(...await relsSegments(pkg));
  segments.push(...await propsSegments(pkg));
  return { segments, warnings: mediaWarning(pkg, 'word'), save: () => pkg.save(), ext: 'docx' };
}
