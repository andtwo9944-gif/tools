import JSZip from 'jszip';
import { TYPES, GROUPS, findMatches } from './detectors.js';
import { analyze, makeReplacer } from './engine.js';
import { openDocx } from './formats/docx.js';
import { openXlsx } from './formats/xlsx.js';
import { openTxt } from './formats/txt.js';
import { openPdf } from './formats/pdf.js';

const OPENERS = { docx: openDocx, xlsx: openXlsx, txt: openTxt, pdf: openPdf };
const OLD_FORMATS = { doc: 'docx', xls: 'xlsx', rtf: 'docx', odt: 'docx', ods: 'xlsx' };
const MAX_PREVIEW = 40000;

const $ = (s, root = document) => root.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtSize = (b) => b < 1024 ? `${b} Б` : b < 1048576 ? `${(b / 1024).toFixed(0)} КБ` : `${(b / 1048576).toFixed(1)} МБ`;
const plural = (n, one, few, many) => { const m10 = n % 10, m100 = n % 100; return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many; };

const CONFIG = Object.assign({ alwaysHide: [], neverHide: [], disabledTypes: [] }, window.ANON_CONFIG || {});
const STORE_KEY = 'anonymizer-settings-v1';

const state = {
  files: [],          // {id, file, name, ext, buffer, texts, warnings, error, result}
  analysis: null,     // {registry, ctx}
  disabled: new Map(),// type::key -> false (что пользователь снял)
  busy: false,
  previewFile: null,
};
let nextId = 1;

// ---------- настройки ----------
function loadSettings() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}'); } catch { /* приватный режим */ }
  return {
    enabledTypes: saved.enabledTypes || Object.keys(TYPES).filter((t) => !CONFIG.disabledTypes.includes(t)),
    alwaysHide: saved.alwaysHide || '',
    neverHide: saved.neverHide || '',
  };
}
function saveSettings(s) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch { /* ничего */ }
}
const lines = (s) => s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
function effectiveSettings() {
  const s = readSettingsForm();
  return {
    enabledTypes: s.enabledTypes,
    alwaysHide: [...CONFIG.alwaysHide, ...lines(s.alwaysHide)],
    neverHide: [...CONFIG.neverHide, ...lines(s.neverHide)],
  };
}

function renderSettings() {
  const s = loadSettings();
  const box = $('#types');
  box.innerHTML = Object.entries(GROUPS).filter(([g]) => g !== 'custom').map(([g, label]) => {
    const types = Object.entries(TYPES).filter(([, t]) => t.group === g);
    return `<fieldset class="type-group"><legend>${esc(label)}</legend>${types.map(([k, t]) =>
      `<label class="chip"><input type="checkbox" name="type" value="${k}" ${s.enabledTypes.includes(k) ? 'checked' : ''}> ${esc(t.label)}</label>`).join('')}</fieldset>`;
  }).join('');
  $('#always-hide').value = s.alwaysHide;
  $('#never-hide').value = s.neverHide;
  const notes = [];
  if (CONFIG.alwaysHide.length) notes.push(`всегда скрывать: ${CONFIG.alwaysHide.length}`);
  if (CONFIG.neverHide.length) notes.push(`не скрывать: ${CONFIG.neverHide.length}`);
  $('#config-note').textContent = notes.length ? `Плюс общие правила отдела из config.js (${notes.join(', ')}).` : '';
  $('#settings').addEventListener('change', () => { saveSettings(readSettingsForm()); markStale(); });
}
function readSettingsForm() {
  return {
    enabledTypes: [...document.querySelectorAll('input[name=type]:checked')].map((i) => i.value),
    alwaysHide: $('#always-hide').value,
    neverHide: $('#never-hide').value,
  };
}

// ---------- файлы ----------
async function addFiles(fileList) {
  for (const file of fileList) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const f = { id: nextId++, file, name: file.name, ext, size: file.size };
    if (!OPENERS[ext]) {
      f.error = OLD_FORMATS[ext]
        ? `Формат .${ext} не поддерживается. Сохраните файл как .${OLD_FORMATS[ext]} и загрузите снова.`
        : 'Неподдерживаемый формат. Подходят файлы .docx, .xlsx, .pdf и .txt.';
    } else {
      f.buffer = await file.arrayBuffer();
    }
    state.files.push(f);
  }
  markStale();
  renderFiles();
}

function renderFiles() {
  const list = $('#file-list');
  list.innerHTML = state.files.map((f) => `
    <li class="file ${f.error ? 'has-error' : ''}">
      <span class="ext ext-${esc(f.ext)}">${esc(f.ext.toUpperCase() || '?')}</span>
      <span class="fname" title="${esc(f.name)}">${esc(f.name)}</span>
      <span class="fsize">${fmtSize(f.size)}</span>
      <button class="icon-btn" data-remove="${f.id}" title="Убрать" aria-label="Убрать файл">×</button>
      ${f.error ? `<div class="ferror">${esc(f.error)}</div>` : ''}
      ${(f.warnings || []).map((w) => `<div class="fwarn">${esc(w)}</div>`).join('')}
    </li>`).join('');
  const ok = state.files.filter((f) => !f.error).length;
  $('#analyze-btn').disabled = !ok || state.busy;
  $('#files-empty').hidden = state.files.length > 0;
}

function markStale() {
  if (!state.analysis) return;
  state.analysis = null;
  $('#results').hidden = true;
  $('#output').hidden = true;
  $('#stale-note').hidden = false;
}

// ---------- анализ ----------
async function runAnalysis() {
  setBusy(true, 'Читаю файлы…');
  try {
    const texts = [];
    const ready = state.files.filter((f) => !f.error);
    for (let i = 0; i < ready.length; i++) {
      const f = ready[i];
      if (!f.texts) {
        setBusy(true, `Читаю ${f.name} (${i + 1} из ${ready.length})…`);
        try {
          const doc = await OPENERS[f.ext](f.buffer, { onProgress: (p) => setProgress((i + p) / ready.length) });
          f.texts = doc.segments.map((s) => s.text);
          f.warnings = doc.warnings;
        } catch (e) {
          console.error(e);
          f.error = 'Не удалось прочитать файл: ' + (e.message || e);
          continue;
        }
      }
      for (const t of f.texts) texts.push({ source: f.id, text: t });
    }
    setBusy(true, 'Ищу конфиденциальные данные…');
    await tick();
    state.analysis = analyze(texts, effectiveSettings(), state.disabled);
    $('#stale-note').hidden = true;
    renderFiles();
    renderResults();
  } finally {
    setBusy(false);
  }
}

function renderResults() {
  const { registry } = state.analysis;
  const entries = registry.entries;
  $('#results').hidden = false;
  $('#output').hidden = true;
  const total = entries.reduce((s, e) => s + e.count, 0);
  $('#results-summary').textContent = entries.length
    ? `Найдено ${entries.length} ${plural(entries.length, 'значение', 'значения', 'значений')} (${total} ${plural(total, 'упоминание', 'упоминания', 'упоминаний')}). Снимите галочку с того, что скрывать не нужно.`
    : 'Ничего не найдено. Проверьте настройки или добавьте свои слова.';
  const filter = $('#filter').value.trim().toLowerCase();
  const fileName = (id) => state.files.find((f) => f.id === id)?.name || '';
  const byType = Object.keys(TYPES).map((t) => [t, entries.filter((e) => e.type === t)]).filter(([, l]) => l.length);
  $('#entity-list').innerHTML = byType.map(([t, list]) => {
    const rows = list.filter((e) => !filter || [...e.values.keys()].some((v) => v.toLowerCase().includes(filter)) || e.tag.toLowerCase().includes(filter));
    if (!rows.length) return '';
    const allOn = list.every((e) => e.enabled);
    return `<section class="etype g-${TYPES[t].group}">
      <h3><label><input type="checkbox" data-type-toggle="${t}" ${allOn ? 'checked' : ''}> ${esc(TYPES[t].label)}</label> <span class="count">${list.length}</span></h3>
      <table><tbody>${rows.map((e) => {
        const vals = [...e.values.keys()];
        const shown = vals.slice(0, 4).map((v) => `<span class="val">${esc(v)}</span>`).join('');
        const more = vals.length > 4 ? `<span class="more">+${vals.length - 4}</span>` : '';
        const files = [...e.sources].map(fileName).join(', ');
        return `<tr class="${e.enabled ? '' : 'off'}">
          <td class="cb"><input type="checkbox" data-entry="${e.id}" ${e.enabled ? 'checked' : ''} aria-label="Скрывать"></td>
          <td class="vals">${shown}${more}</td>
          <td class="tag">${esc(e.tag)}</td>
          <td class="cnt" title="${esc(files)}">${e.count}×</td></tr>`;
      }).join('')}</tbody></table></section>`;
  }).join('');
  renderPreviewSelect();
  renderPreview();
}

function setEntry(e, on) {
  e.enabled = on;
  if (on) state.disabled.delete(e.type + '::' + e.key); else state.disabled.set(e.type + '::' + e.key, false);
}

// ---------- просмотр с подсветкой ----------
function renderPreviewSelect() {
  const sel = $('#preview-file');
  const ready = state.files.filter((f) => f.texts);
  if (!ready.find((f) => f.id === state.previewFile)) state.previewFile = ready[0]?.id ?? null;
  sel.innerHTML = ready.map((f) => `<option value="${f.id}" ${f.id === state.previewFile ? 'selected' : ''}>${esc(f.name)}</option>`).join('');
}
function renderPreview() {
  const box = $('#preview');
  const f = state.files.find((x) => x.id === state.previewFile);
  if (!f || !state.analysis) { box.innerHTML = ''; return; }
  const { registry, ctx } = state.analysis;
  let html = '';
  let used = 0;
  for (const text of f.texts) {
    if (!text.trim()) continue;
    if (used > MAX_PREVIEW) { html += '<p class="muted">… дальше текст не показан</p>'; break; }
    const t = text.slice(0, MAX_PREVIEW - used);
    used += t.length;
    let pos = 0, para = '';
    for (const m of findMatches(t, ctx)) {
      const e = registry.resolve(m);
      if (!e) continue;
      para += esc(t.slice(pos, m.start));
      para += `<mark class="g-${TYPES[e.type].group} ${e.enabled ? '' : 'off'}" data-entry="${e.id}" title="${esc(e.tag)}: нажмите, чтобы ${e.enabled ? 'не скрывать' : 'скрывать'}">${esc(m.value)}</mark>`;
      pos = m.end;
    }
    para += esc(t.slice(pos));
    html += `<p>${para}</p>`;
  }
  box.innerHTML = html || '<p class="muted">В файле нет текста.</p>';
}

// ---------- обезличивание ----------
async function runAnonymize() {
  const { registry, ctx } = state.analysis;
  const replacer = makeReplacer(registry, ctx);
  const ready = state.files.filter((f) => !f.error && f.texts);
  setBusy(true, 'Обезличиваю…');
  try {
    for (let i = 0; i < ready.length; i++) {
      const f = ready[i];
      setBusy(true, `Обезличиваю ${f.name} (${i + 1} из ${ready.length})…`);
      try {
        const doc = await OPENERS[f.ext](f.buffer, { onProgress: (p) => setProgress((i + p) / ready.length) });
        let n = 0;
        for (const seg of doc.segments) {
          const reps = replacer(seg.text);
          n += reps.length;
          seg.apply(reps);
        }
        const blob = await doc.save();
        const base = f.name.replace(/\.[^.]+$/, '');
        f.result = { blob, name: `${base}_обезличен.${doc.ext}`, replaced: n };
      } catch (e) {
        console.error(e);
        f.result = { error: 'Ошибка: ' + (e.message || e) };
      }
    }
    renderOutput();
  } finally {
    setBusy(false);
  }
}

function renderOutput() {
  const ready = state.files.filter((f) => f.result);
  $('#output').hidden = false;
  $('#output-list').innerHTML = ready.map((f) => f.result.error
    ? `<li class="file has-error"><span class="fname">${esc(f.name)}</span><div class="ferror">${esc(f.result.error)}</div></li>`
    : `<li class="file"><span class="ext ext-${esc(f.ext)}">${esc(f.ext.toUpperCase())}</span>
        <span class="fname">${esc(f.result.name)}</span>
        <span class="fsize">${f.result.replaced} ${plural(f.result.replaced, 'замена', 'замены', 'замен')}</span>
        <button class="btn small" data-download="${f.id}">Скачать</button></li>`).join('');
  $('#download-all').hidden = ready.filter((f) => f.result.blob).length < 2;
  $('#output').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

async function downloadAll() {
  const zip = new JSZip();
  for (const f of state.files) if (f.result?.blob) zip.file(f.result.name, f.result.blob);
  download(await zip.generateAsync({ type: 'blob' }), 'обезличенные_документы.zip');
}

function downloadKey() {
  const rows = [['Метка', 'Тип', 'Исходные значения', 'Упоминаний']];
  for (const e of state.analysis.registry.entries) {
    if (!e.enabled) continue;
    rows.push([e.tag, TYPES[e.type].label, [...e.values.keys()].join(' | '), e.count]);
  }
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
  download(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }), 'таблица_соответствия_КОНФИДЕНЦИАЛЬНО.csv');
}

// ---------- служебное ----------
const tick = () => new Promise((r) => setTimeout(r, 0));
function setBusy(on, msg = '') {
  state.busy = on;
  $('#busy').hidden = !on;
  $('#busy-text').textContent = msg;
  if (!on) setProgress(0);
  for (const b of document.querySelectorAll('.main-action')) b.disabled = on;
  if (!on) renderFiles();
}
function setProgress(p) { $('#busy-bar').style.width = `${Math.round(p * 100)}%`; }

// ---------- события ----------
function init() {
  renderSettings();
  renderFiles();
  const drop = $('#drop');
  const input = $('#file-input');
  drop.addEventListener('click', () => input.click());
  drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  input.addEventListener('change', () => { const files = [...input.files]; input.value = ''; addFiles(files); });
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => addFiles([...e.dataTransfer.files]));
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());

  $('#file-list').addEventListener('click', (e) => {
    const id = Number(e.target.dataset.remove);
    if (!id) return;
    state.files = state.files.filter((f) => f.id !== id);
    markStale();
    renderFiles();
  });
  $('#analyze-btn').addEventListener('click', runAnalysis);
  $('#reanalyze').addEventListener('click', runAnalysis);
  $('#filter').addEventListener('input', renderResults);

  $('#entity-list').addEventListener('change', (e) => {
    const { registry } = state.analysis;
    if (e.target.dataset.entry) setEntry(registry.entries.find((x) => x.id === Number(e.target.dataset.entry)), e.target.checked);
    if (e.target.dataset.typeToggle) for (const x of registry.entries) if (x.type === e.target.dataset.typeToggle) setEntry(x, e.target.checked);
    renderResults();
  });
  $('#preview').addEventListener('click', (e) => {
    const id = e.target.dataset?.entry;
    if (id === undefined) return;
    const entry = state.analysis.registry.entries.find((x) => x.id === Number(id));
    if (!entry) return;
    setEntry(entry, !entry.enabled);
    renderResults();
  });
  $('#preview-file').addEventListener('change', (e) => { state.previewFile = Number(e.target.value); renderPreview(); });
  $('#add-word').addEventListener('submit', (e) => {
    e.preventDefault();
    const w = $('#add-word-input').value.trim();
    if (!w) return;
    const ta = $('#always-hide');
    ta.value = (ta.value.trim() ? ta.value.trim() + '\n' : '') + w;
    $('#add-word-input').value = '';
    saveSettings(readSettingsForm());
    runAnalysis();
  });
  $('#anonymize-btn').addEventListener('click', runAnonymize);
  $('#output-list').addEventListener('click', (e) => {
    const f = state.files.find((x) => x.id === Number(e.target.dataset.download));
    if (f?.result?.blob) download(f.result.blob, f.result.name);
  });
  $('#download-all').addEventListener('click', downloadAll);
  $('#download-key').addEventListener('click', downloadKey);
  document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('active', x === b));
    document.querySelectorAll('.tab-panel').forEach((p) => { p.hidden = p.id !== b.dataset.tab; });
  }));
}

init();
