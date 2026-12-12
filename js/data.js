// Loads data/terms.json and builds lookup indexes and a search haystack.
// To serve vocabulary from an API instead, change DATA_URL; the JSON shape stays the same.

import { latinKey } from './pron.js';

const DATA_URL = 'data/terms.json';
let DB = null;

export const db = () => DB;
export const LANG_CODES = ['en', 'th', 'zh', 'ja'];

export async function loadData() {
  const res = await fetch(DATA_URL, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  if (!Array.isArray(json.terms) || !Array.isArray(json.domains)) throw new Error('Invalid data file');
  DB = buildIndex(json);
  return DB;
}

function buildIndex(json) {
  const byId = new Map();
  const byDomain = {};
  for (const term of json.terms) {
    byId.set(term.id, term);
    (byDomain[term.domain] ||= []).push(term);
  }
  const hay = new Map(json.terms.map((term) => [term.id, haystack(term)]));
  return { ...json, byId, byDomain, hay };
}

function haystack(t) {
  const raw = [
    t.en.text, t.th.text, t.th.rom, t.zh.text, t.zh.pinyin,
    t.ja.text, t.ja.kana, t.ja.romaji, t.note?.th, t.note?.en,
  ].filter(Boolean).join(' ').toLowerCase();
  const loose = [t.en.text, t.th.rom, t.zh.pinyin, t.ja.romaji].map(latinKey).join(' ');
  return `${raw} ${loose}`;
}

export function searchTerms({ q = '', domain = 'all', level = 0, pos = '' } = {}) {
  const query = q.trim().toLowerCase();
  const loose = latinKey(q);
  return DB.terms.filter((t) => {
    if (domain !== 'all' && t.domain !== domain) return false;
    if (level && t.level !== level) return false;
    if (pos && t.pos !== pos) return false;
    if (!query) return true;
    const h = DB.hay.get(t.id);
    return h.includes(query) || (loose.length > 1 && h.includes(loose));
  });
}

export const domainById = (id) => DB.domains.find((d) => d.id === id);

/** Topics grouped for display: [{ id, label, domains: [...] }]. Data without groups gets one group. */
export function groupedDomains() {
  const groups = DB.groups?.length ? DB.groups : [{ id: 'all', label: null }];
  return groups
    .map((g) => ({ ...g, domains: DB.domains.filter((d) => (d.group ?? 'all') === g.id || (!DB.groups?.length)) }))
    .filter((g) => g.domains.length);
}

/** Where the news words come from: one link per outlet, newest first. */
export function newsSources(limit = 5) {
  const byOutlet = new Map();
  for (const t of DB.terms) {
    const s = t.source;
    if (!s?.url) continue;
    const outlet = s.title.split(',')[0].trim();
    const prev = byOutlet.get(outlet);
    if (!prev || s.date > prev.date) byOutlet.set(outlet, { outlet, url: s.url, date: s.date });
  }
  return [...byOutlet.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit);
}
export const langById = (code) => DB.languages.find((l) => l.code === code);

// ----- Extra data files, loaded the first time a page needs them -----
const lazy = new Map();

/** Fetch a JSON list once (key holds the array) and index it by id. A failed load can be retried. */
function loadList(url, key) {
  if (!lazy.has(url)) {
    const p = fetch(url, { cache: 'no-cache' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((json) => {
        const list = Array.isArray(json[key]) ? json[key] : [];
        return { list, byId: new Map(list.map((x) => [x.id, x])), raw: json };
      });
    lazy.set(url, p);
    p.catch(() => lazy.delete(url));
  }
  return lazy.get(url);
}

/** Conversations for the conversation page. */
export const loadDialogues = () => loadList('data/dialogues.json', 'dialogues');

/** Basics and grammar lessons for the practice page. */
export const loadGrammar = () => loadList('data/grammar.json', 'lessons');

/** Sentence patterns for the practice page, with their situations in display order. */
export const loadPatterns = () => loadList('data/patterns.json', 'patterns')
  .then((d) => ({ ...d, situations: Array.isArray(d.raw.situations) ? d.raw.situations : [] }));
