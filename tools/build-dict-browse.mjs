// Writes dict/browse.json: for each dictionary, its shard files in alphabetical order.
// The dictionary page reads it to list every word from A to Z (English by headword, Chinese by pinyin,
// Japanese by romaji) and to pick random words for practice. Run after tools/build-dict.py.
//   node tools/build-dict-browse.mjs
//
// It also writes dict/pos/: for every part of speech except nouns (most words are nouns), the words
// that have it, in the same A-Z order, cut into parts of PART words: pos/<lang>-<pos>-<i>.json holds
// rows [word, hasThai] (Chinese and Japanese: [word, readingKey, hasThai]). browse.json "pos" lists each
// part's first key, so a filtered list starts at the right part and never reads the shards of other words.
// hasThai is per part of speech for English (a verb sense with Thai), per word for Chinese and Japanese.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCES = { en: 'dict/en', zh: 'dict/zh/p', ja: 'dict/ja/r' };

// Shard names are bucket keys ("ha", "an_", "con-"); "-" only avoids Windows reserved names.
const keyOf = (file) => file.replace(/\.json$/, '').replace(/-$/, '');

const PART = 3000;
const POS = {
  en: ['pron', 'v', 'a', 'r', 'prep', 'conj', 'int', 'det', 'name', 'phrase'],
  zh: ['pron', 'v', 'a', 'r', 'prep', 'conj', 'int', 'ctr', 'prt', 'name', 'phrase'],
  ja: ['pron', 'v', 'a', 'r', 'prt', 'conj', 'int', 'det', 'name'],
};
const LANGS = Object.keys(POS);

// Keys mirrored from js/dict.js (latinKey, pinyinKey, romajiKey).
const latinKey = (w) => w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '').replace(/[^a-z]/g, '_');
const pinyinKey = (s) => latinKey(s).replace(/_/g, '');
function romajiKey(w) {
  let k = latinKey(w).replace(/_/g, '');
  for (const [a, b] of [['ou', 'o'], ['oo', 'o'], ['uu', 'u'], ['aa', 'a'], ['ii', 'i'], ['ee', 'e']]) k = k.split(a).join(b);
  return k;
}
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const readDir = (dir) => fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(fs.readFileSync(path.join(root, dir, f), 'utf8')));

function posIndex() {
  const rows = { en: {}, zh: {}, ja: {} };
  for (const lang of LANGS) for (const p of POS[lang]) rows[lang][p] = [];
  for (const file of readDir('dict/en')) {
    for (const [word, e] of Object.entries(file)) {
      const has = {};
      for (const s of e.s) {
        const p = s.p === 's' ? 'a' : s.p;
        if (p in rows.en) has[p] = has[p] || Boolean(s.th?.length);
      }
      // Thai meanings from the Thai Wiktionary (thw) or VOLUBILIS (thv), kept per part of speech.
      for (const g of e.thw ?? e.thv ?? []) if (g.p in has) has[g.p] = true;
      for (const [p, th] of Object.entries(has)) rows.en[p].push([word, th ? 1 : 0]);
    }
  }
  for (const file of readDir('dict/zh/c')) {
    for (const [word, e] of Object.entries(file)) {
      const key = pinyinKey(e.py?.[0] ?? '');
      for (const p of e.p ?? []) if (p in rows.zh) rows.zh[p].push([word, key, e.th?.length ? 1 : 0]);
    }
  }
  for (const file of readDir('dict/ja/c')) {
    for (const [word, list] of Object.entries(file)) {
      const pos = new Set(list.flatMap((e) => (e.d ?? []).map((d) => d.p)));
      const th = list.some((e) => e.th?.length) ? 1 : 0;
      const key = romajiKey(list[0]?.ro ?? '');
      for (const p of pos) if (p in rows.ja) rows.ja[p].push([word, key, th]);
    }
  }
  // JMnedict names (rows [reading, romaji, types, gloss?, th?]), listed once per written form.
  // Proper names from Wiktionary are already listed above; a written form is listed once.
  const named = new Set(rows.ja.name.map((r) => r[0]));
  for (const file of readDir('dict/ja/nc')) {
    for (const [word, list] of Object.entries(file)) if (!named.has(word)) rows.ja.name.push([word, romajiKey(list[0][1]), list[0][4]?.length ? 1 : 0]);
  }
  const dir = path.join(root, 'dict/pos');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const index = {};
  for (const lang of LANGS) {
    index[lang] = {};
    for (const [p, list] of Object.entries(rows[lang])) {
      // Same order as the A-Z list: English by headword key, Chinese and Japanese by the main reading.
      const key = lang === 'en' ? (r) => latinKey(r[0]) : (r) => r[1];
      list.sort((a, b) => cmp(key(a), key(b)) || (lang === 'en' ? a[0].localeCompare(b[0]) : cmp(a[0], b[0])));
      index[lang][p] = [];
      for (let i = 0; i * PART < list.length; i++) {
        const part = list.slice(i * PART, (i + 1) * PART);
        fs.writeFileSync(path.join(dir, `${lang}-${p}-${i}.json`), `${JSON.stringify(part)}\n`);
        index[lang][p].push(key(part[0]));
      }
      console.log(`pos ${lang} ${p}: ${list.length} words, ${index[lang][p].length} part(s)`);
    }
  }
  return index;
}

const out = { version: 1 };
for (const [lang, dir] of Object.entries(SOURCES)) {
  const files = fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.json'));
  // "_" (digits and symbols) sorts before "a" in code-point order, which is what we want.
  files.sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : keyOf(a) > keyOf(b) ? 1 : 0));
  out[lang] = files.map((f) => f.replace(/\.json$/, ''));
  console.log(`${lang}: ${files.length} shards`);
}
out.pos = posIndex();
fs.writeFileSync(path.join(root, 'dict/browse.json'), `${JSON.stringify(out)}\n`);
console.log('wrote dict/browse.json');
