// Writes the list of files sw.js stores for offline use (between PRECACHE:START and PRECACHE:END).
// Usage:  node tools/build-sw.mjs
// The site cache is named after a hash of every listed file, so any change to the site makes browsers
// store a fresh copy and drop the old one. Run it before every deploy.

import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const rel = (p) => path.relative(root, p).split(path.sep).join('/');

function walk(dir, ext) {
  const out = [];
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const p = path.join(root, dir, e.name);
    if (e.isDirectory()) out.push(...walk(rel(p), ext));
    else if (ext.some((x) => e.name.endsWith(x))) out.push(rel(p));
  }
  return out.sort();
}

const files = [
  './',
  'index.html',
  'manifest.webmanifest',
  ...walk('icons', ['.png', '.svg']),
  ...walk('css', ['.css']),
  ...walk('js', ['.js']),
  ...walk('data', ['.json']),
  ...(fs.existsSync(path.join(root, 'dict/meta.json')) ? ['dict/meta.json'] : []),
];
for (const f of files) if (f !== './' && !fs.existsSync(path.join(root, f))) throw new Error(`missing ${f}`);

const swPath = path.join(root, 'sw.js');
let sw = fs.readFileSync(swPath, 'utf8');
const block = `// PRECACHE:START\nconst PRECACHE = [\n${files.map((f) => `  '${f}',`).join('\n')}\n];\n// PRECACHE:END`;
const hash = crypto.createHash('sha256');
for (const f of files) hash.update(f === './' ? '' : fs.readFileSync(path.join(root, f)));
const version = hash.digest('hex').slice(0, 10);
const before = sw;
sw = sw.replace(/\/\/ PRECACHE:START[\s\S]*?\/\/ PRECACHE:END/, block)
  .replace(/const SITE = 'ct2you-site-[^']*';/, `const SITE = 'ct2you-site-${version}';`);
fs.writeFileSync(swPath, sw);
console.log(`sw.js: ${files.length} files, version ${version}${sw === before ? ' (unchanged)' : ''}`);
