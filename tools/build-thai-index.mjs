// Rebuild dict/th/ (Thai word -> English words, used to search by a Thai meaning) from dict/en/,
// without the original WordNet source files.
//
//   node tools/build-thai-index.mjs
//
// Ranking:
//   1. pairs the curated glossary (data/terms.json) confirms: its "hammer" entry is ค้อน in Thai,
//      so hammer comes before malleus for ค้อน, although ค้อน is only hammer's 2nd sense
//   2. the Thai word itself, before a match found by dropping a prefix (ผู้เรียน also answers เรียน)
//   3. English words whose first sense carries the Thai word, so "อาหาร" gives food before board
//      ("meals provided" is board's 4th sense)
//   4. more senses first: usually a more common word (water before semen for น้ำ)
//   5. earlier sense, then earlier Thai word in that sense, then single words before phrases, then shorter
// dict/en keeps at most 4 senses per part of speech, so English words the old index found only through
// rarer senses are kept after the ranked ones instead of being dropped.

import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EN = join(ROOT, 'dict', 'en');
const TH = join(ROOT, 'dict', 'th');
const MAX = 12;
const MAX_PART = 30;   // MAX_THW_PART in build-dict.py
const GLOSSARY = new Set(JSON.parse(readFileSync(join(ROOT, 'data', 'terms.json'), 'utf8')).terms
  .map((t) => `${t.en.text.toLowerCase()}|${t.th.text}`));

// Same prefixes as THAI_PREFIXES in build-dict.py: ที่มีความสุข is also found as มีความสุข.
const THAI_PREFIXES = ['ที่', 'ซึ่ง', 'การ', 'ความ', 'อย่าง', 'โดย', 'แห่ง', 'ผู้', 'เป็น'];
const THAI_WORD_START = /^[\u0e01-\u0e2e\u0e40-\u0e44]/;   // a consonant or a leading vowel (เ แ โ ใ ไ)
function thaiKeys(th) {
  const keys = [th];
  for (const pre of THAI_PREFIXES) {
    const rest = th.slice(pre.length).trimStart();
    if (th.startsWith(pre) && rest.length > 1 && THAI_WORD_START.test(rest)) keys.push(rest);   // not ที่ (ในความหมาย...)
  }
  return keys;
}

// thai -> Map(english -> best [stripped, sense, thaiPos]); a smaller tuple is a better match.
const best = new Map();
const senses = new Map();   // english -> number of senses kept in dict/en
// Same as thai_parts in build-dict.py: split at commas outside brackets, drop leading labels ('(โบราณ)ละทิ้ง')
// and quotes.
function shortParts(th) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const ch of th) {
    if ('([（'.includes(ch)) depth++;
    else if (')]）'.includes(ch) && depth > 0) depth--;
    if (',;'.includes(ch) && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  return parts.map((x) => {
    let y = x.trim();
    for (let z = y.replace(/^\([^()]*\)\s*/, ''); z !== y; z = y.replace(/^\([^()]*\)\s*/, '')) y = z;
    return y.replace(/^[\s"“”'‘’.]+|[\s"“”'‘’.]+$/g, '');
  // A search key begins with a Thai consonant or a leading vowel (เ แ โ ใ ไ), never with Latin or a bracket.
  }).filter((x) => x && x.length <= MAX_PART && THAI_WORD_START.test(x));
}
const better = (a, b) => (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) < 0;
for (const file of readdirSync(EN)) {
  const shard = JSON.parse(readFileSync(join(EN, file), 'utf8'));
  for (const [word, entry] of Object.entries(shard)) {
    (entry.s ?? []).forEach((sense, si) => {
      (sense.th ?? []).forEach((th, ti) => {
        thaiKeys(th).forEach((key, k) => {
          const cur = [k > 0 ? 1 : 0, si, ti];
          let m = best.get(key);
          if (!m) best.set(key, (m = new Map()));
          const old = m.get(word);
          if (!old || better(cur, old)) m.set(word, cur);
          senses.set(word, entry.s.length);
        });
      });
    });
    // Wiktionary translation tables (tr) rank after the word's own senses, Thai Wiktionary (thw) or VOLUBILIS (thv) meanings last.
    // A Thai Wiktionary meaning is searchable by its short parts ('ใจลอย, เคลิบเคลิ้ม'), not as a long explanation.
    const tables = [...(entry.tr ?? []), ...(entry.thw ?? entry.thv ?? []).map((g) => ({ th: g.th.flatMap(shortParts) }))];
    tables.forEach((table, gi) => {
      (table.th ?? []).forEach((th, ti) => {
        thaiKeys(th).forEach((key, k) => {
          const cur = [k > 0 ? 1 : 0, (entry.s?.length ?? 0) + gi, ti];
          let m = best.get(key);
          if (!m) best.set(key, (m = new Map()));
          const old = m.get(word);
          if (!old || better(cur, old)) m.set(word, cur);
          senses.set(word, entry.s?.length ?? 0);
        });
      });
    });
  }
}

const inGlossary = (w, th) => (GLOSSARY.has(`${w.toLowerCase()}|${th}`) ? 0 : 1);
const ranker = (th) => ([wa, [xa, sa, ta]], [wb, [xb, sb, tb]]) => inGlossary(wa, th) - inGlossary(wb, th)
  || xa - xb
  || Number(sa > 0) - Number(sb > 0)
  || senses.get(wb) - senses.get(wa)
  || sa - sb || ta - tb
  || Number(wa.includes(' ')) - Number(wb.includes(' ')) || wa.length - wb.length || wa.localeCompare(wb);

let changed = 0;
let added = 0;
const files = new Map();
// Start from the current shards so no Thai word or English link is lost.
for (const file of readdirSync(TH)) files.set(file, JSON.parse(readFileSync(join(TH, file), 'utf8')));

for (const [th, words] of best) {
  const file = `${th.codePointAt(0).toString(16).padStart(4, '0')}.json`;
  if (!files.has(file)) files.set(file, {});
  const shard = files.get(file);
  const ranked = [...words].sort(ranker(th)).map(([w]) => w);
  const old = shard[th] ?? [];
  const next = [...new Set([...ranked, ...old])].slice(0, MAX);
  if (!old.length) added++;
  else if (next.join('|') !== old.join('|')) changed++;
  shard[th] = next;
}

for (const [file, shard] of files) writeFileSync(join(TH, file), JSON.stringify(shard));

// Keep the Thai word count in meta.json in step with the index.
const metaPath = join(ROOT, 'dict', 'meta.json');
const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
meta.th = { ...meta.th, count: [...files.values()].reduce((n, shard) => n + Object.keys(shard).length, 0), files: files.size };
writeFileSync(metaPath, JSON.stringify(meta));
console.log(`Thai index: ${files.size} files, ${changed} words re-ranked, ${added} new`);
