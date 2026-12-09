// Реестр найденных данных и замена на метки вида [ФИО 1]
import { TYPES, findMatches, normalizeKey, parsePerson, buildDerivedRules, buildCustomRule, makeWhitelist } from './detectors.js';

export class Registry {
  constructor() {
    this.entries = [];
    this.byKey = new Map();
    this.counters = {};
  }

  newEntry(type, key, extra) {
    this.counters[type] = (this.counters[type] || 0) + 1;
    const e = {
      id: this.entries.length, type, key,
      tag: `[${TYPES[type].tag} ${this.counters[type]}]`,
      values: new Map(), count: 0, sources: new Set(), enabled: true, ...extra,
    };
    this.entries.push(e);
    this.byKey.set(type + '::' + key, e);
    return e;
  }

  resolve(match) {
    const { type, value } = match;
    if (type === 'PERSON') {
      const p = parsePerson(value);
      if (p.surname) {
        // та же фамилия и совместимые инициалы → тот же человек
        let fallback = null;
        for (const e of this.entries) {
          if (e.type !== 'PERSON' || e.surname !== p.surname) continue;
          if (!p.initials || !e.initials || e.initials.startsWith(p.initials) || p.initials.startsWith(e.initials)) {
            if (!p.initials || e.initials === p.initials) return this.upgrade(e, p);
            fallback = fallback || e;
          }
        }
        if (fallback) return this.upgrade(fallback, p);
        if (match.derived) return null;
        return this.newEntry('PERSON', `${p.surname}|${p.initials}`, { surname: p.surname, initials: p.initials });
      }
      const key = 'np:' + p.nameKey;
      return this.byKey.get('PERSON::' + key) || this.newEntry('PERSON', key, { surname: '', initials: p.initials });
    }
    if (type === 'ORG') {
      const inner = (match.inner || value).trim();
      const key = normalizeKey('ORG', inner);
      const existing = this.byKey.get('ORG::' + key);
      if (existing) return existing;
      if (match.derived) return null;
      return this.newEntry('ORG', key, { inner });
    }
    const key = normalizeKey(type, value);
    return this.byKey.get(type + '::' + key) || this.newEntry(type, key);
  }

  upgrade(e, p) {
    if (p.initials && p.initials.length > (e.initials || '').length) e.initials = p.initials;
    return e;
  }
}

// Контекст поиска из настроек пользователя
export function makeContext(settings, registry) {
  const ctx = {
    enabledTypes: new Set(settings.enabledTypes),
    whitelist: makeWhitelist(settings.neverHide || []),
    extraRules: [],
  };
  const custom = buildCustomRule(settings.alwaysHide || []);
  if (custom) ctx.extraRules.push(custom);
  if (registry) ctx.extraRules.push(...buildDerivedRules(registry).filter((r) => ctx.enabledTypes.has(r.type)));
  return ctx;
}

// texts: [{source, text}]
export function analyze(texts, settings, previous) {
  const registry = new Registry();
  // проход 1: собрать людей и организации
  let ctx = makeContext(settings, null);
  for (const t of texts) for (const m of findMatches(t.text, ctx)) registry.resolve(m);
  // проход 2: с учётом отдельно стоящих фамилий и названий, подсчёт
  ctx = makeContext(settings, registry);
  for (const t of texts) {
    for (const m of findMatches(t.text, ctx)) {
      const e = registry.resolve(m);
      if (!e) continue;
      e.count++;
      e.sources.add(t.source);
      e.values.set(m.value, (e.values.get(m.value) || 0) + 1);
    }
  }
  // убрать записи, которые не встретились во втором проходе
  registry.entries = registry.entries.filter((e) => e.count > 0);
  if (previous) {
    for (const e of registry.entries) {
      const old = previous.get(e.type + '::' + e.key);
      if (old === false) e.enabled = false;
    }
  }
  return { registry, ctx };
}

// Возвращает функцию: текст → список замен [{start, end, text}]
export function makeReplacer(registry, ctx) {
  return (text) => {
    if (!text || !text.trim()) return [];
    const out = [];
    for (const m of findMatches(text, ctx)) {
      const e = registry.resolve(m);
      if (!e || !e.enabled) continue;
      out.push({ start: m.start, end: m.end, text: e.tag, entry: e });
    }
    return out;
  };
}

export function applyToString(text, reps) {
  let res = text;
  for (const r of [...reps].sort((a, b) => b.start - a.start)) res = res.slice(0, r.start) + r.text + res.slice(r.end);
  return res;
}
