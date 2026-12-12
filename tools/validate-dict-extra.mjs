// Check data/dict-en-extra.json: English function words that WordNet does not have
// (pronouns, prepositions, conjunctions, interjections, determiners). build-dict.py puts them
// before the WordNet senses of the same word.
//   node tools/validate-dict-extra.mjs
// Exit code 1 if any error.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(fs.readFileSync(path.join(root, 'data/dict-en-extra.json'), 'utf8'));

const POS = ['pron', 'prep', 'conj', 'int', 'det'];
const THAI = /\p{Script=Thai}/u;
const HAN = /\p{Script=Han}/u;
const JA = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const errors = [];
const err = (w, msg) => errors.push(`${w}: ${msg}`);
const list = (v) => Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'string' && x.trim() === x && x);

if (!data.words || typeof data.words !== 'object') errors.push('"words" must be an object');
const counts = {};
for (const [word, senses] of Object.entries(data.words ?? {})) {
  if (word !== word.trim() || !word) err(word, 'bad key');
  if (word !== 'I' && word !== word.toLowerCase()) err(word, 'keys are lower case (except "I")');
  if (!Array.isArray(senses) || !senses.length) { err(word, 'needs at least one sense'); continue; }
  const seen = new Set();
  for (const s of senses) {
    if (!POS.includes(s.p)) err(word, `p must be one of ${POS.join(', ')}`);
    if (seen.has(s.p)) err(word, `two ${s.p} senses: merge them`);
    seen.add(s.p);
    counts[s.p] = (counts[s.p] ?? 0) + 1;
    if (typeof s.d !== 'string' || s.d.length < 8) err(word, 'd (definition) missing or too short');
    if (!list(s.x) || s.x.length > 2) err(word, 'x needs one or two examples');
    else if (!s.x.every((x) => new RegExp(`(^|[^a-z])${word.split(/[ …]+/)[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(x))) err(word, 'every example must contain the word');
    if (!list(s.th) || s.th.length > 4 || !s.th.every((x) => THAI.test(x))) err(word, 'th needs 1-4 Thai words');
    // zh or ja may be left out only where that language uses no word at all (conjunction "that": 我觉得他是对的).
    if (s.zh !== undefined && (!list(s.zh) || s.zh.length > 4 || !s.zh.every((x) => HAN.test(x)))) err(word, 'zh needs 1-4 Chinese words');
    if (s.ja !== undefined && (!list(s.ja) || s.ja.length > 4 || !s.ja.every((x) => JA.test(x)))) err(word, 'ja needs 1-4 Japanese words');
    if (s.zh === undefined && s.ja === undefined) err(word, 'needs zh or ja');
    for (const k of Object.keys(s)) if (!['p', 'd', 'x', 'th', 'zh', 'ja'].includes(k)) err(word, `unknown field "${k}"`);
  }
}

for (const e of errors) console.log('ERROR', e);
const total = Object.keys(data.words ?? {}).length;
console.log(`${errors.length ? 'FAIL' : 'PASS'} ${total} words`, JSON.stringify(counts), `${errors.length} error(s)`);
process.exit(errors.length ? 1 : 0);
