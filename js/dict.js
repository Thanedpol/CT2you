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
  if (lang === 'ja') {
    const [words, names] = await Promise.all([getJson(`ja/c/${charFile(word)}.json`), getJson(`ja/nc/${charFile(word)}.json`)]);
    const list = [...(words[word] ?? []), ...(names[word] ?? []).map(nameEntry)];
    return list.length ? list : null;
  }
  return null;
}

/**
 * JMnedict names are stored as rows [reading, romaji, types, gloss?, th?] (tools/build-dict.py); this gives
 * them the shape of a JMdict entry, after the word's own entries. The gloss is left out of the file
 * (or '' before a Thai meaning) when it only spells the romaji again, so it is rebuilt from the romaji.
 * Thai meanings come from the Thai Wiktionary (thw: credit and link).
 */
function nameEntry([r, ro, types, gloss, th]) {
  const entry = { r, ro, d: [{ g: [gloss || ro.charAt(0).toUpperCase() + ro.slice(1)], p: 'name', nt: types.split(' ') }] };
  return th?.length ? { ...entry, th, thw: 1 } : entry;
}

/**
 * A Japanese word written in kana that JMdict files under its kanji form (うれしい → 嬉しい).
 * Returns the entry whose reading is that kana and the Thai of its word, or null.
 */
export async function lookupKana(kana) {
  const hq = toHira(kana);
  const heads = ((await getJson(`ja/k/${charFile(hq)}.json`))[hq] ?? []).slice(0, 3);
  for (const head of heads) {
    const list = await lookup('ja', head);
    const entry = list?.find((e) => toHira(e.r || head) === hq);
    // Wordnet links (Thai) sit on a word's first entry, so they belong to this reading only if it is first.
    if (entry) return { head, entry, th: entry === list[0] ? thaiOf('ja', list, 2) : [] };
  }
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
      // Words first, then names (they have their own romaji index, ja/n).
      const [file, names] = await Promise.all([
        getJson(`ja/r/${bucket(key, m.ja.split)}.json`),
        m.ja.nsplit ? getJson(`ja/n/${bucket(key, m.ja.nsplit)}.json`) : {},
      ]);
      const heads = (f) => Object.keys(f).filter((k) => k.startsWith(key)).sort(byLength).flatMap((k) => f[k]);
      return [...new Set([...heads(file), ...heads(names)])].slice(0, LIMIT).map((word) => ({ word, lang: 'ja' }));
    };
    const [sound, meaning] = await Promise.all([bySound(), byMeaning('ja', q, m, gen)]);
    return meaning.exact ? merge(meaning.hits, sound) : merge(sound, meaning.hits);
  }
  const [heads, names] = await Promise.all([getJson(`ja/c/${charFile(q)}.json`), getJson(`ja/nc/${charFile(q)}.json`)]);
  const direct = [
    ...Object.keys(heads).filter((w) => w.startsWith(q)).sort(byLength),
    ...Object.keys(names).filter((w) => w.startsWith(q) && !(w in heads)).sort(byLength),
  ];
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
  // English: the senses' Thai, else the Thai Wiktionary's (thw) or VOLUBILIS's (thv) meanings, shortest first
  // so a list row stays short.
  const list = lang === 'en' ? (entry.s.some((s) => s.th?.length) ? entry.s.flatMap((s) => s.th ?? [])
    : (entry.thw ?? entry.thv ?? []).flatMap((g) => g.th).sort((a, b) => a.length - b.length))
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

// ---------- filters ----------
// Filters work on what every entry carries: part of speech (Chinese ones come from Wiktionary),
// whether there is a Thai translation, and the shape of the word (one English word or a phrase,
// the number of Chinese characters).

/**
 * Parts of speech a dictionary can be filtered by: n noun, pron pronoun, v verb, a adjective, r adverb,
 * prep preposition, conj conjunction, int interjection, det determiner, prt particle, ctr classifier.
 * English function words come from data/dict-en-extra.json. CC-CEDICT has no parts of speech: Chinese
 * words take theirs from Wiktionary (entry.p), and words Wiktionary lacks have none.
 */
export const POS = {
  en: ['n', 'pron', 'v', 'a', 'r', 'prep', 'conj', 'int', 'det', 'name', 'phrase'],
  zh: ['n', 'pron', 'v', 'a', 'r', 'prep', 'conj', 'int', 'ctr', 'prt', 'name', 'phrase'],
  ja: ['n', 'pron', 'v', 'a', 'r', 'prt', 'conj', 'int', 'det', 'name'],
};
export const ZH_CHARS = [1, 2, 3, 4];   // 4 means four or more
export const NO_FILTER = Object.freeze({ pos: '', thai: false, single: false, chars: 0 });

function posOf(lang, entry) {
  if (lang === 'en') return new Set(entry.s.map((s) => (s.p === 's' ? 'a' : s.p)));
  if (lang === 'ja') return new Set(entry.flatMap((e) => (e.d ?? []).map((d) => d.p)));
  return new Set(entry.p ?? []);
}

/** Filters that only apply to some dictionaries are ignored for the others. */
export function activeFilter(lang, f) {
  return {
    pos: POS[lang].includes(f.pos) ? f.pos : '',
    thai: Boolean(f.thai),
    single: lang === 'en' && Boolean(f.single),
    chars: lang === 'zh' && ZH_CHARS.includes(f.chars) ? f.chars : 0,
  };
}

export const isFiltering = (lang, f) => {
  const a = activeFilter(lang, f);
  return Boolean(a.pos || a.thai || a.single || a.chars);
};
/** True when the filter needs the word's entry, not just the word. */
const needsEntry = (a) => Boolean(a.pos || a.thai);

/** Does a word pass the filter? entry may be omitted when the filter only looks at the word. */
export function passes(lang, word, entry, f) {
  const a = activeFilter(lang, f);
  if (a.single && /\s/.test(word)) return false;
  if (a.chars) {
    const n = [...word].length;
    if (a.chars === 4 ? n < 4 : n !== a.chars) return false;
  }
  if (!needsEntry(a)) return true;
  if (!entry) return false;
  // English keeps Thai per sense: "verbs with a Thai meaning" needs a verb sense that has one.
  if (lang === 'en' && a.pos && a.thai) return entry.s.some((s) => (s.p === 's' ? 'a' : s.p) === a.pos && s.th?.length);
  if (a.pos && !posOf(lang, entry).has(a.pos)) return false;
  if (a.thai && !thaiOf(lang, entry, 1).length) return false;
  return true;
}

// ---------- browse every word ----------
// dict/browse.json (tools/build-dict-browse.mjs) lists each dictionary's shards in alphabetical order.
// English shards hold the entries themselves; Chinese and Japanese are listed through their pinyin and
// romaji indexes, so their entries come from the character shards.

let browseIndex = null;
async function loadBrowse() {
  if (!browseIndex) {
    const b = await getJson('browse.json');
    if (!b.en) throw new Error('No browse index');
    browseIndex = b;
  }
  return browseIndex;
}

/** Sound-index key of a Chinese or Japanese entry's main reading. */
const mainKey = (lang, entry) => (lang === 'zh' ? pinyinKey(entry.py?.[0] ?? '') : romajiKey(entry[0]?.ro ?? ''));

const shardPath = (lang, name) => (lang === 'en' ? `en/${name}.json` : lang === 'zh' ? `zh/p/${name}.json` : `ja/r/${name}.json`);
const sortKey = (lang, w) => (lang === 'en' ? latinKey(w) : w);
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Words of one shard in order, with their entries for English. */
async function shardWords(lang, name) {
  const file = await getJson(shardPath(lang, name));
  if (lang === 'en') {
    return Object.keys(file)
      .sort((a, b) => cmp(latinKey(a), latinKey(b)) || a.localeCompare(b))
      .map((word) => ({ word, key: latinKey(word), entry: file[word] }));
  }
  return Object.keys(file).sort(cmp).flatMap((key) => file[key].map((word) => ({ word, key })));
}

/** First letters a browse can start from, in order. */
export async function browseLetters(lang) {
  const b = await loadBrowse();
  return [...new Set(b[lang].map((n) => n[0]).filter((c) => c >= 'a' && c <= 'z'))];
}

// ---------- part-of-speech index ----------
// dict/pos/ (tools/build-dict-browse.mjs) lists, for every part of speech but nouns, the words that have it,
// in A-Z order and cut into parts; browse.json "pos" gives each part's first key. A filtered list or deck
// reads only those words instead of every shard: 19 English interjections are one small file.

/** First keys of the index parts of a part of speech, or null when it has no index (nouns). */
async function posParts(lang, pos) {
  if (!pos) return null;
  const b = await loadBrowse();
  return b.pos?.[lang]?.[pos] ?? null;
}
const rowKey = (lang, r) => (lang === 'en' ? latinKey(r[0]) : r[1]);
const rowThai = (lang, r) => Boolean(lang === 'en' ? r[1] : r[2]);
const posPart = async (lang, pos, i) => {
  const rows = await getJson(`pos/${lang}-${pos}-${i}.json`);
  return Array.isArray(rows) ? rows : [];
};

/** Does an index row pass the filter? Its part of speech already does; Thai and the word's shape are checked here. */
const rowPasses = (lang, r, a) => (!a.thai || rowThai(lang, r)) && passes(lang, r[0], null, { ...a, pos: '', thai: false });

/** browse() for a part of speech with an index: words come without entries (the page looks them up). */
function indexCursor(lang, pos, firsts, from) {
  let pi = 0;
  firsts.forEach((k, i) => { if (cmp(k, from) <= 0) pi = i; });
  let rows = [];
  let ri = 0;
  let first = true;
  return {
    done: false,
    async next(n, a) {
      const out = [];
      while (out.length < n) {
        if (ri >= rows.length) {
          if (pi >= firsts.length) { this.done = true; break; }
          rows = await posPart(lang, pos, pi);
          pi += 1;
          ri = 0;
          if (first) {
            while (ri < rows.length && cmp(rowKey(lang, rows[ri]), from) < 0) ri += 1;
            first = false;
          }
          continue;
        }
        const r = rows[ri++];
        if (rowPasses(lang, r, a)) out.push({ word: r[0], entry: null });
      }
      if (pi >= firsts.length && ri >= rows.length) this.done = true;
      return out;
    },
  };
}

/**
 * A cursor over every word of a dictionary in alphabetical order, starting at the first word whose
 * key is at or after start ("h", "hap"). next(n, filter) gives up to n more words that pass the filter.
 */
export async function browse(lang, start = 'a') {
  const b = await loadBrowse();
  const names = b[lang];
  const from = start.toLowerCase();
  let si = Math.max(0, names.findIndex((n, i) => cmp(n.replace(/-$/, ''), from.slice(0, n.replace(/-$/, '').length)) >= 0 || i === names.length - 1));
  let queue = null;
  const seen = new Set();
  let first = true;
  let byPos = null;   // { pos, cursor } when a part-of-speech filter has an index

  async function fill() {
    while ((!queue || !queue.length) && si < names.length) {
      queue = await shardWords(lang, names[si]);
      si += 1;
      if (first) {
        queue = queue.filter((x) => cmp(x.key, from) >= 0 || x.key.startsWith(from));
        first = false;
      }
    }
  }

  return {
    done: false,
    /** Up to n more words ({ word, entry }) passing filter f; scans at most `budget` words per call. */
    async next(n, f = NO_FILTER, budget = 1500) {
      const a = activeFilter(lang, f);
      const firsts = await posParts(lang, a.pos);
      if (firsts) {
        if (byPos?.pos !== a.pos) byPos = { pos: a.pos, cursor: indexCursor(lang, a.pos, firsts, from) };
        const got = await byPos.cursor.next(n, a);
        this.done = byPos.cursor.done;
        return got;
      }
      const out = [];
      let scanned = 0;
      while (out.length < n && scanned < budget) {
        await fill();
        if (!queue || !queue.length) { this.done = true; break; }
        const batch = queue.splice(0, Math.min(queue.length, 40)).filter((x) => !seen.has(x.word) && seen.add(x.word));
        scanned += batch.length;
        let shaped = batch.filter((x) => passes(lang, x.word, null, { ...a, pos: '', thai: false }));
        if (lang !== 'en') {
          // The sound indexes list a word under every reading (家 under ie and ka). List it once,
          // under its main reading, so the order matches the reading shown next to it.
          const entries = await Promise.all(shaped.map((x) => lookup(lang, x.word)));
          shaped.forEach((x, i) => { x.entry = entries[i]; });
          shaped = shaped.filter((x) => x.entry && mainKey(lang, x.entry) === x.key);
        }
        for (const x of shaped) if (passes(lang, x.word, x.entry, a)) out.push({ word: x.word, entry: x.entry ?? null });
      }
      if (!this.done && si >= names.length && (!queue || !queue.length)) this.done = true;
      return out.slice(0, n);
    },
  };
}

/** Random words from the whole dictionary that pass the filter, for a practice set. */
export async function randomWords(lang, n, f = NO_FILTER) {
  const b = await loadBrowse();
  const names = b[lang];
  const a = activeFilter(lang, f);
  const shape = { ...a, pos: '', thai: false };
  const out = [];
  const seen = new Set();
  const firsts = await posParts(lang, a.pos);
  if (firsts) {
    // A part of speech with an index: random rows of random parts, then their entries.
    for (let round = 0; out.length < n && round < 6; round++) {
      const rows = await posPart(lang, a.pos, Math.floor(Math.random() * firsts.length));
      const pool = rows.filter((r) => !seen.has(r[0]) && rowPasses(lang, r, a));
      const picks = [];
      while (picks.length < (n - out.length) * 2 && pool.length) {
        const r = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
        seen.add(r[0]);
        picks.push(r[0]);
      }
      const entries = await Promise.all(picks.map((w) => lookup(lang, w)));
      picks.forEach((word, i) => {
        if (out.length < n && entries[i] && passes(lang, word, entries[i], a)) out.push({ word, entry: entries[i] });
      });
    }
    return out;
  }
  // Rounds of a few random shards at once; a few candidates per shard keep the set spread across the alphabet.
  for (let round = 0; out.length < n && round < 12; round++) {
    const shards = await Promise.all(Array.from({ length: 6 }, () => shardWords(lang, names[Math.floor(Math.random() * names.length)])));
    const picks = [];
    for (const words of shards) {
      const pool = words.filter((x) => !seen.has(x.word) && passes(lang, x.word, null, shape));
      for (let k = 0; k < 4 && pool.length; k++) {
        const x = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
        seen.add(x.word);
        picks.push(x);
      }
    }
    const entries = await Promise.all(picks.map((x) => x.entry ?? lookup(lang, x.word)));
    picks.forEach((x, i) => {
      const entry = entries[i];
      if (out.length < n && entry && passes(lang, x.word, entry, a)) out.push({ word: x.word, entry });
    });
  }
  return out;
}
