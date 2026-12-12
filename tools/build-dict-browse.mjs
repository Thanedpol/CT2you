// Writes dict/browse.json: for each dictionary, its shard files in alphabetical order.
// The dictionary page reads it to list every word from A to Z (English by headword, Chinese by pinyin,
// Japanese by romaji) and to pick random words for practice. Run after tools/build-dict.py.
//   node tools/build-dict-browse.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCES = { en: 'dict/en', zh: 'dict/zh/p', ja: 'dict/ja/r' };

// Shard names are bucket keys ("ha", "an_", "con-"); "-" only avoids Windows reserved names.
const keyOf = (file) => file.replace(/\.json$/, '').replace(/-$/, '');

const out = { version: 1 };
for (const [lang, dir] of Object.entries(SOURCES)) {
  const files = fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.json'));
  // "_" (digits and symbols) sorts before "a" in code-point order, which is what we want.
  files.sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : keyOf(a) > keyOf(b) ? 1 : 0));
  out[lang] = files.map((f) => f.replace(/\.json$/, ''));
  console.log(`${lang}: ${files.length} shards`);
}
fs.writeFileSync(path.join(root, 'dict/browse.json'), `${JSON.stringify(out)}\n`);
console.log('wrote dict/browse.json');
