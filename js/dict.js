// Loads the big static dictionaries in dict/ (built by tools/build-dict.py) one shard at a time.
// The bucket rules here mirror the build script; change both together.

const BASE = 'dict/';
const cache = new Map();
let meta = null;

async function getJson(path) {
  if (!cache.has(path)) {
    const p = fetch(BASE + path).then((res) => {
      if (res.status === 404) return {};
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    });
    cache.set(path, p);
    p.catch(() => cache.delete(path));
  }
  return cache.get(path);
}

export async function loadMeta() {
  if (!meta) {
    const m = await getJson('meta.json');
    if (!m.en) throw new Error('Dictionary files are not on this host');
    meta = m;
  }
  return meta;
}

// ---------- keys ----------

/** Lower case, accents removed, spaces dropped, anything outside a-z becomes "_". */
export function latinKey(s) {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '')
    .replace(/[^a-z]/g, '_');
}
const pinyinKey = (s) => latinKey(s).replace(/_/g, '');
function romajiKey(s) {
  let k = latinKey(s).replace(/_/g, '');
  for (const [a, b] of [['ou', 'o'], ['oo', 'o'], ['uu', 'u'], ['aa', 'a'], ['ii', 'i'], ['ee', 'e']]) k = k.split(a).join(b);
  return k;
}
const toHira = (s) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

const WINDOWS_RESERVED = new Set(['con', 'prn', 'aux', 'nul']);

/** File name of the bucket a key falls in (same rule as bucket_file in build-dict.py). */
function bucket(key, split) {
  const two = (key + '__').slice(0, 2);
  const b = split.includes(two) ? (key + '___').slice(0, 3) : two;
  return WINDOWS_RESERVED.has(b) ? `${b}-` : b;
}
const charFile = (s) => s.codePointAt(0) % 256;

// ---------- script detection ----------

const HAS_THAI = /[฀-๿]/;
const HAS_KANA = /[぀-ヿ]/;
const HAS_HAN = /[㐀-鿿豈-﫿]/;

/** Which dictionary a query is most likely meant for, given the tab the user is on. */
export function scriptOf(q) {
  if (HAS_THAI.test(q)) return 'th';
  if (HAS_KANA.test(q)) return 'kana';
  if (HAS_HAN.test(q)) return 'han';
  return 'latin';
}

// ---------- lookups ----------

export async function lookup(lang, word) {
  const m = await loadMeta();
  if (lang === 'en') {
    const file = await getJson(`en/${bucket(latinKey(word), m.en.split)}.json`);
    return file[word] ?? file[word.toLowerCase()] ?? null;
  }
  if (lang === 'zh') return (await getJson(`zh/c/${charFile(word)}.json`))[word] ?? null;
  if (lang === 'ja') return (await getJson(`ja/c/${charFile(word)}.json`))[word] ?? null;
  return null;
}

const LIMIT = 40;
const byLength = (a, b) => a.length - b.length || a.localeCompare(b);

/**
 * Search one dictionary. Returns [{ word, lang, via? }] where via is the
 * Thai word a result was found through.
 */
export async function search(lang, query) {
  const q = query.trim();
  if (!q) return [];
  const m = await loadMeta();
  const script = scriptOf(q);

  if (script === 'th') {
    // Thai search goes through the English dictionary.
    const file = await getJson(`th/${q.codePointAt(0).toString(16).padStart(4, '0')}.json`);
    const thai = Object.keys(file).filter((k) => k.startsWith(q)).sort(byLength).slice(0, 12);
    const out = [];
    const seen = new Set();
    for (const th of thai) {
      for (const word of file[th]) {
        if (!seen.has(word)) { seen.add(word); out.push({ word, lang: 'en', via: th }); }
      }
    }
    return out.slice(0, LIMIT);
  }

  if (lang === 'en' || (script === 'latin' && lang !== 'zh' && lang !== 'ja')) {
    const key = latinKey(q);
    if (!key.replace(/_/g, '')) return [];
    const file = await getJson(`en/${bucket(key, m.en.split)}.json`);
    return Object.keys(file).filter((w) => latinKey(w).startsWith(key)).sort(byLength)
      .slice(0, LIMIT).map((word) => ({ word, lang: 'en' }));
  }

  if (lang === 'zh') {
    if (script === 'latin') {
      const key = pinyinKey(q);
      if (!key) return [];
      const file = await getJson(`zh/p/${bucket(key, m.zh.split)}.json`);
      const words = Object.keys(file).filter((k) => k.startsWith(key)).sort(byLength).flatMap((k) => file[k]);
      return [...new Set(words)].slice(0, LIMIT).map((word) => ({ word, lang: 'zh' }));
    }
    const file = await getJson(`zh/c/${charFile(q)}.json`);
    return Object.keys(file).filter((w) => w.startsWith(q)).sort(byLength)
      .slice(0, LIMIT).map((word) => ({ word, lang: 'zh' }));
  }

  // Japanese
  if (script === 'latin') {
    const key = romajiKey(q);
    if (!key) return [];
    const file = await getJson(`ja/r/${bucket(key, m.ja.split)}.json`);
    const words = Object.keys(file).filter((k) => k.startsWith(key)).sort(byLength).flatMap((k) => file[k]);
    return [...new Set(words)].slice(0, LIMIT).map((word) => ({ word, lang: 'ja' }));
  }
  const heads = await getJson(`ja/c/${charFile(q)}.json`);
  const direct = Object.keys(heads).filter((w) => w.startsWith(q)).sort(byLength);
  let byReading = [];
  if (script === 'kana') {
    const hq = toHira(q);
    const kana = await getJson(`ja/k/${charFile(hq)}.json`);
    byReading = Object.keys(kana).filter((k) => k.startsWith(hq)).sort(byLength).flatMap((k) => kana[k]);
  }
  return [...new Set([...direct, ...byReading])].slice(0, LIMIT).map((word) => ({ word, lang: 'ja' }));
}

/** A short one-line meaning for a result list. */
/** Thai translations of an entry, most common first (may be empty). */
export function thaiOf(lang, entry, max = 4) {
  if (!entry) return [];
  const list = lang === 'en' ? entry.s.flatMap((s) => s.th ?? [])
    : lang === 'zh' ? entry.th ?? []
    : entry.flatMap((e) => e.th ?? []);
  return [...new Set(list)].slice(0, max);
}

export function gist(lang, entry) {
  if (!entry) return '';
  if (lang === 'en') return entry.s[0]?.d ?? '';
  if (lang === 'zh') return entry.d.slice(0, 3).join('; ');
  return entry[0]?.d[0]?.g.slice(0, 3).join('; ') ?? '';
}
