// Merge dialogue batch files into data/dialogues.json.
//   node tools/merge-dialogues.mjs batch.json ...
// A dialogue with an id that already exists replaces the old one. Output is sorted by topic order, then id.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FILE = `${ROOT}data/dialogues.json`;
const terms = JSON.parse(readFileSync(`${ROOT}data/terms.json`, 'utf8'));
const order = new Map(terms.domains.map((d, i) => [d.id, i]));

const byId = new Map();
if (existsSync(FILE)) for (const d of JSON.parse(readFileSync(FILE, 'utf8')).dialogues) byId.set(d.id, d);
const before = byId.size;
for (const f of process.argv.slice(2)) {
  const list = JSON.parse(readFileSync(f, 'utf8'));
  for (const d of Array.isArray(list) ? list : list.dialogues) byId.set(d.id, d);
}

const num = (id) => Number(id.split('-d').pop());
const dialogues = [...byId.values()].sort((a, b) => (order.get(a.domain) ?? 99) - (order.get(b.domain) ?? 99) || num(a.id) - num(b.id));
// One dialogue per line keeps diffs readable.
writeFileSync(FILE, `{\n "version": 1,\n "updated": "${new Date().toISOString().slice(0, 10)}",\n "dialogues": [\n${dialogues.map((d) => '  ' + JSON.stringify(d)).join(',\n')}\n ]\n}\n`);
console.log(`dialogues: ${before} before, ${dialogues.length} now`);
