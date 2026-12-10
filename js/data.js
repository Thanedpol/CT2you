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

export function searchTerms({ q = '', domain = 'all', level = 0 } = {}) {
  const query = q.trim().toLowerCase();
  const loose = latinKey(q);
  return DB.terms.filter((t) => {
    if (domain !== 'all' && t.domain !== domain) return false;
    if (level && t.level !== level) return false;
    if (!query) return true;
    const h = DB.hay.get(t.id);
    return h.includes(query) || (loose.length > 1 && h.includes(loose));
  });
}

export const domainById = (id) => DB.domains.find((d) => d.id === id);
export const langById = (code) => DB.languages.find((l) => l.code === code);
