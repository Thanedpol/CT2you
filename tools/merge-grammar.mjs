// Merge lesson batch files into data/grammar.json.
//   node tools/merge-grammar.mjs batch.json ...        add or replace lessons by id
//   node tools/merge-grammar.mjs --fresh batch.json ... start from an empty file
// Output order: language (en, zh, ja), basics before grammar, then band (A1 before A2), then number.
// The grammar page lists lessons in file order.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { bandIndex } from '../js/bands.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FILE = `${ROOT}data/grammar.json`;
const args = process.argv.slice(2);
const fresh = args[0] === '--fresh';

const byId = new Map();
if (!fresh && existsSync(FILE)) for (const l of JSON.parse(readFileSync(FILE, 'utf8')).lessons) byId.set(l.id, l);
const before = byId.size;
for (const f of args.filter((a) => a !== '--fresh')) {
  const list = JSON.parse(readFileSync(f, 'utf8'));
  for (const l of Array.isArray(list) ? list : list.lessons) byId.set(l.id, l);
}

const LANG_ORDER = { en: 0, zh: 1, ja: 2 };
const key = (l) => [LANG_ORDER[l.lang] ?? 9, l.unit === 'basics' ? 0 : 1, bandIndex(l.lang, l.band), Number(l.id.split(/-[bg]/)[1])];
const lessons = [...byId.values()].sort((a, b) => {
  const ka = key(a);
  const kb = key(b);
  return ka[0] - kb[0] || ka[1] - kb[1] || ka[2] - kb[2] || ka[3] - kb[3];
});
// One lesson per line keeps diffs readable.
writeFileSync(FILE, `{\n "version": 1,\n "updated": "${new Date().toISOString().slice(0, 10)}",\n "lessons": [\n${lessons.map((l) => '  ' + JSON.stringify(l)).join(',\n')}\n ]\n}\n`);
console.log(`lessons: ${fresh ? 0 : before} before, ${lessons.length} now`);
