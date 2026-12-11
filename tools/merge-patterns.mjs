// Merge batch files into data/patterns.json.
//   node tools/merge-patterns.mjs batch1.json [batch2.json ...]
// A batch is { situations: [...], patterns: [...] }. A situation or pattern with an id already in the file
// replaces it. Situations keep their first-seen order; patterns are sorted by situation, then number.
// Run validate-patterns on the batches first.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FILE = `${ROOT}data/patterns.json`;

let base = { version: 1, situations: [], patterns: [] };
try { base = JSON.parse(readFileSync(FILE, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
const before = base.patterns.length;

const sits = new Map(base.situations.map((s) => [s.id, s]));
const pats = new Map(base.patterns.map((p) => [p.id, p]));
for (const f of process.argv.slice(2)) {
  const b = JSON.parse(readFileSync(f, 'utf8'));
  for (const s of b.situations ?? []) sits.set(s.id, s);
  for (const p of b.patterns ?? []) pats.set(p.id, p);
}
const order = [...sits.keys()];
const patterns = [...pats.values()].sort((a, b) =>
  order.indexOf(a.sit) - order.indexOf(b.sit) || Number(a.id.split('-')[1]) - Number(b.id.split('-')[1]));

// Head indented, then one pattern per line, so diffs stay readable.
const head = JSON.stringify({ version: base.version ?? 1, updated: new Date().toISOString().slice(0, 10), situations: [...sits.values()] }, null, 1);
const body = patterns.map((p) => `  ${JSON.stringify(p)}`).join(',\n');
writeFileSync(FILE, `${head.slice(0, -2)},\n "patterns": [\n${body}\n ]\n}\n`);
console.log(`patterns: ${before} before, ${patterns.length} now, ${sits.size} situations`);
