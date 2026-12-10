// Merge batch files into data/terms.json, one term per line.
//   node tools/merge-terms.mjs batch1.json [batch2.json ...]
// A term whose English text is already present (any topic) is skipped, unless the same
// English word means something different in its topic (KEEP_BOTH). Run validate-terms.mjs after.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FILE = fileURLToPath(new URL('../data/terms.json', import.meta.url));
// English words with different meanings in different topics: keep both entries.
const KEEP_BOTH = new Set(['patient', 'launch', 'go', 'date']);

const data = JSON.parse(readFileSync(FILE, 'utf8'));
const ids = new Set(data.terms.map((t) => t.id));
const words = new Set(data.terms.map((t) => t.en.text.toLowerCase()));
let added = 0;
const skipped = [];

for (const file of process.argv.slice(2)) {
  const batch = JSON.parse(readFileSync(file, 'utf8'));
  for (const term of Array.isArray(batch) ? batch : batch.terms) {
    const w = term.en.text.toLowerCase();
    if (ids.has(term.id) || (words.has(w) && !KEEP_BOTH.has(w))) { skipped.push(`${term.id} ${term.en.text}`); continue; }
    ids.add(term.id);
    words.add(w);
    data.terms.push(term);
    added++;
  }
}

const order = new Map(data.domains.map((d, i) => [d.id, i]));
const num = (id) => Number(id.split('-').pop());
data.terms.sort((a, b) => order.get(a.domain) - order.get(b.domain) || num(a.id) - num(b.id));
data.updated = new Date().toISOString().slice(0, 10);

const { terms, ...head } = data;
const headJson = JSON.stringify(head, null, 1).replace(/\n}$/, '');
writeFileSync(FILE, `${headJson},\n "terms": [\n${terms.map((t) => '  ' + JSON.stringify(t)).join(',\n')}\n ]\n}\n`);
console.log(`added ${added}, skipped ${skipped.length}, total ${terms.length}`);
if (skipped.length) console.log('skipped:', skipped.join(' | '));
