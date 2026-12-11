// Loads the big static dictionaries in dict/ (built by tools/build-dict.py) one shard at a time.
// The bucket rules here mirror the build script; change both together.

import { db } from './data.js';

const BASE = 'dict/';
// Parsed shards, least recently used first. Capped so a long session doesn't keep every shard in memory.
const cache = new Map();
const CACHE_MAX = 80;
let meta = null;

async function getJson(path) {
  let p = cache.get(path);
  if (p) {
    cache.delete(path);
  } else {
    p = fetch(BASE + path).then((res) => {
      if (res.status === 404) return {};
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    });
    p.catch(() => cache.delete(path));
  }
  cache.set(path, p);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return p;
}

// Only the newest search does work: an older one (the user kept typing) stops at its next step
// instead of fetching and parsing shards nobody will see.
let searchGen = 0;
class Stale extends Error {}
function checkpoint(gen) {
  if (gen !== searchGen) throw new Stale();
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

/** Bucket key: lower case, accents removed, spaces dropped, anything outside a-z becomes "_". */
function latinKey(s) {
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

// ---------- search by meaning ----------
// A meaning typed in one language is bridged through the English dictionary, whose senses carry
// Thai, Chinese and Japanese translations (Open Multilingual Wordnet). "AI" in the Chinese tab
// finds 人工智能; "เรียน" in the Japanese tab finds 勉強 and 学ぶ.

/** English headwords a Latin query stands for: exact forms first, else the closest prefix matches. */
async function englishWords(q, m) {
  const forms = [...new Set([q, q.toLowerCase(), q.length <= 5 ? q.toUpperCase() : q, q[0].toUpperCase() + q.slice(1).toLowerCase()])];
  const found = await Promise.all(forms.map((f) => lookup('en', f)));
  const exact = forms.filter((_, i) => found[i]);
  if (exact.length) return { words: exact, exact: true };
  const key = latinKey(q);
  if (!key.replace(/_/g, '')) return { words: [], exact: false };
  const file = await getJson(`en/${bucket(key, m.en.split)}.json`);
  const words = Object.keys(file).filter((w) => latinKey(w).startsWith(key)).sort(byLength).slice(0, 3);
  return { words, exact: false };
}

/** True when the entry's first meaning is the English word itself ("study", "to study"). */
function mainMeaningIs(target, entry, en) {
  const want = en.toLowerCase();
  const glosses = target === 'zh' ? String(entry.d?.[0] ?? '').split(/[;,]/) : entry[0]?.d?.[0]?.g ?? [];
  return glosses.some((g) => {
    const s = g.trim().toLowerCase().replace(/\s*\(.*?\)\s*/g, ' ').trim();
    return s === want || s === `to ${want}`;
  });
}

/**
 * Translations into target of the given English words, kept only when the target dictionary has them.
 * Ranked: Thai meaning matches the query, then the word's main meaning is the English word, then Wordnet order.
 */
async function fromEnglish(target, sources, max = 15, thai = '', gen = searchGen) {
  // All lookups of a step go out together (shards download in parallel), then results keep their order.
  const sourceEntries = await Promise.all(sources.map(({ en }) => lookup('en', en)));
  checkpoint(gen);
  // A Thai query puts first the English senses that carry that Thai word: "อาหาร" reaches board through
  // its "meals provided" sense (住宿) before "a plank" (板). Other senses follow, because Open Multilingual
  // Wordnet often has the Chinese or Japanese word on a neighbouring sense (study → 学习).
  // Measured on 500 glossary words: this order finds the glossary's own translation most often.
  const wordsOf = (senses) => senses.flatMap((s) => s[target] ?? []);
  const candidates = [];
  const rest = [];
  sources.forEach(({ en, via, viaLang }, i) => {
    const senses = sourceEntries[i]?.s ?? [];
    const matching = thai ? senses.filter((s) => (s.th ?? []).includes(via)) : [];
    for (const w of wordsOf(matching)) candidates.push({ w, en, via, viaLang });
    for (const w of wordsOf(senses)) rest.push({ w, en, via, viaLang });
  });
  candidates.push(...rest);
  // Wordnet gives Chinese adjectives as "快乐的"; the dictionary lists "快乐".
  const formsOf = (w) => (target === 'zh' && w.endsWith('的') ? [w, w.slice(0, -1)] : [w]);
  const top = candidates.slice(0, 40);
  const allForms = [...new Set(top.flatMap((c) => formsOf(c.w)))];
  const entries = new Map(await Promise.all(allForms.map(async (f) => [f, await lookup(target, f)])));
  checkpoint(gen);
  const found = [];
  const seen = new Set();
  for (const c of top) {
    for (const f of formsOf(c.w)) {
      if (seen.has(f)) break;
      const entry = entries.get(f);
      if (!entry) continue;
      seen.add(f);
      const score = found.length
        - (mainMeaningIs(target, entry, c.en) ? 1000 : 0)
        - (thai && thaiOf(target, entry, 20).includes(thai) ? 2000 : 0);
      found.push({ hit: { word: f, lang: target, via: c.via, viaLang: c.viaLang }, score });
      break;
    }
  }
  return found.sort((a, b) => a.score - b.score).slice(0, max).map((x) => x.hit);
}

/**
 * English words for a Chinese or Japanese word (each entry lists its English Wordnet lemmas).
 * Words that appear in the entry's own definitions come first: 学习 gives learn and study before memorize.
 */
async function englishOf(lang, word) {
  const entry = await lookup(lang, word);
  if (!entry) return [];
  const words = lang === 'zh' ? entry.en ?? [] : entry.flatMap((e) => e.en ?? []);
  const defs = (lang === 'zh' ? entry.d ?? [] : entry.flatMap((e) => (e.d ?? []).flatMap((d) => d.g ?? []))).join('; ').toLowerCase();
  // Whole-word match without regex escaping: compare space-padded runs of letters.
  const padded = (x) => ` ${x.toLowerCase().replace(/[^a-z]+/g, ' ').trim()} `;
  const inDefs = (w) => padded(defs).includes(padded(w));
  return [...words.filter(inDefs), ...words.filter((w) => !inDefs(w))];
}

/**
 * Thai words matching a Thai query, each with the English words it translates.
 * exactOnly: use just the exact Thai word when there is one (bridging to Chinese or Japanese,
 * where longer Thai phrases that start the same way pull in unrelated words).
 */
async function thaiMatches(q, exactOnly = false) {
  const file = await getJson(`th/${q.codePointAt(0).toString(16).padStart(4, '0')}.json`);
  if (exactOnly && file[q]) return [{ th: q, en: file[q] }];
  return Object.keys(file).filter((k) => k.startsWith(q)).sort(byLength).slice(0, 12).map((th) => ({ th, en: file[th] }));
}

const merge = (...lists) => {
  const seen = new Set();
  return lists.flat().filter((h) => !seen.has(h.word) && seen.add(h.word)).slice(0, LIMIT);
};

/**
 * Search one dictionary. Returns [{ word, lang, via? }] where via is the
 * Thai word a result was found through.
 */
export async function search(lang, query) {
  const q = query.trim();
  const gen = ++searchGen;
  if (!q) return [];
  try {
    const [own, found] = await Promise.all([fromGlossary(lang, q), searchDict(lang, q, gen)]);
    checkpoint(gen);
    return merge(own, found);
  } catch (err) {
    if (err instanceof Stale) return [];   // a newer search replaced this one; its caller ignores the result
    throw err;
  }
}

const VIA_LANG = { th: 'th', han: 'zh', kana: 'ja', latin: 'en' };

/**
 * Hand-checked translations from the curated glossary come first: a query that is exactly a glossary
 * word in any language gives that word in the target language (kept only if the dictionary has it).
 */
async function fromGlossary(lang, q) {
  const terms = db()?.terms;
  if (!terms) return [];
  const k = q.toLowerCase();
  const words = [...new Set(terms
    .filter((t) => [t.en.text, t.th.text, t.zh.text, t.ja.text, t.ja.kana].some((x) => x && x.toLowerCase() === k))
    .map((t) => t[lang]?.text)
    .filter((w) => w && w.toLowerCase() !== k))];
  const viaLang = VIA_LANG[scriptOf(q)];
  const known = await Promise.all(words.map((word) => lookup(lang, word)));
  return words.filter((_, i) => known[i]).map((word) => ({ word, lang, via: q, viaLang }));
}

async function searchDict(lang, q, gen) {
  const m = await loadMeta();
  const script = scriptOf(q);

  if (script === 'th') {
    // A Thai meaning: Thai → English words → (for zh/ja) their translations.
    // One Thai letter matches thousands of words; wait for a second before bridging to zh/ja.
    if (lang !== 'en' && [...q].length < 2) return [];
    const thai = await thaiMatches(q, lang !== 'en');
    checkpoint(gen);
    const english = [];
    const seen = new Set();
    for (const { th, en } of thai) {
      for (const word of en) if (!seen.has(word)) { seen.add(word); english.push({ word, lang: 'en', via: th, viaLang: 'th' }); }
    }
    if (lang === 'en') return english.slice(0, LIMIT);
    return fromEnglish(lang, english.slice(0, 12).map((h) => ({ en: h.word, via: h.via, viaLang: 'th' })), LIMIT, q, gen);
  }

  if (lang === 'en' && script !== 'latin') {
    // Chinese or Japanese typed in the English tab: show the English words it means.
    const [zh, ja] = await Promise.all([englishOf('zh', q), englishOf('ja', q)]);
    const words = [...new Set([...zh, ...ja])];
    return words.slice(0, LIMIT).map((word) => ({ word, lang: 'en', via: q, viaLang: script === 'kana' ? 'ja' : 'zh' }));
  }

  if (lang === 'zh' && script === 'kana') {
    const english = await englishOf('ja', q);
    checkpoint(gen);
    return fromEnglish('zh', english.slice(0, 6).map((en) => ({ en, via: q, viaLang: 'ja' })), LIMIT, '', gen);
  }

  if (lang === 'en') {
    const key = latinKey(q);
    if (!key.replace(/_/g, '')) return [];
    const file = await getJson(`en/${bucket(key, m.en.split)}.json`);
    return Object.keys(file).filter((w) => latinKey(w).startsWith(key)).sort(byLength)
      .slice(0, LIMIT).map((word) => ({ word, lang: 'en' }));
  }

  if (lang === 'zh') {
    if (script === 'latin') {
      // Latin text may be pinyin or an English meaning: search both.
      const key = pinyinKey(q);
      const bySound = async () => {
        if (!key) return [];
        const file = await getJson(`zh/p/${bucket(key, m.zh.split)}.json`);
        const words = Object.keys(file).filter((k) => k.startsWith(key)).sort(byLength).flatMap((k) => file[k]);
        return [...new Set(words)].slice(0, LIMIT).map((word) => ({ word, lang: 'zh' }));
      };
      const [sound, meaning] = await Promise.all([bySound(), byMeaning('zh', q, m, gen)]);
      return meaning.exact ? merge(meaning.hits, sound) : merge(sound, meaning.hits);
    }
    const file = await getJson(`zh/c/${charFile(q)}.json`);
    return Object.keys(file).filter((w) => w.startsWith(q)).sort(byLength)
      .slice(0, LIMIT).map((word) => ({ word, lang: 'zh' }));
  }

  // Japanese
  if (script === 'latin') {
    // Latin text may be romaji or an English meaning: search both.
    const key = romajiKey(q);
    const bySound = async () => {
      if (!key) return [];
      const file = await getJson(`ja/r/${bucket(key, m.ja.split)}.json`);
      const words = Object.keys(file).filter((k) => k.startsWith(key)).sort(byLength).flatMap((k) => file[k]);
      return [...new Set(words)].slice(0, LIMIT).map((word) => ({ word, lang: 'ja' }));
    };
    const [sound, meaning] = await Promise.all([bySound(), byMeaning('ja', q, m, gen)]);
    return meaning.exact ? merge(meaning.hits, sound) : merge(sound, meaning.hits);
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

/** Results for a Latin query read as an English meaning; exact says the query is itself an English word. */
async function byMeaning(target, q, m, gen) {
  // A single letter is a sound search (pinyin or romaji), not a meaning.
  if (q.length < 2) return { hits: [], exact: false };
  const { words, exact } = await englishWords(q, m);
  checkpoint(gen);
  const hits = await fromEnglish(target, words.map((en) => ({ en, via: en, viaLang: 'en' })), 15, '', gen);
  return { hits, exact: exact && hits.length > 0 };
}

/** How a result is said: pinyin, kana and romaji, or IPA. */
export function readingOf(lang, entry) {
  if (!entry) return '';
  if (lang === 'zh') return entry.py?.[0] ?? '';
  if (lang === 'ja') return [entry[0]?.r, entry[0]?.ro].filter(Boolean).join(' · ');
  return entry.ipa ? `/${String(entry.ipa).replace(/^\/|\/$/g, '')}/` : '';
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
