// Check data/grammar.json (and optional batch files) against the lesson schema.
//   node tools/validate-grammar.mjs [batch.json ...]
// A batch file is a JSON array of lessons. Exit code 1 when there are errors.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BANDS, bandLevel } from '../js/bands.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const LANGS = ['en', 'zh', 'ja'];
const UNITS = ['basics', 'grammar'];
const HAN_G = /\p{Script=Han}/gu;
const HAN = /\p{Script=Han}/u;
const THAI = /\p{Script=Thai}/u;
const TONE_NUM = /[a-zü][1-5]\b/i;
const TRAD = /[們這說會個來時為對學國過發開關問題實現還應點業動種當經頭樣義愛買賣車書長門東馬魚鳥電話語讓親幾錢歡記網際見覺嗎號]/;

const errors = [];
const warnings = [];
const err = (id, msg) => errors.push(`${id}: ${msg}`);
const warn = (id, msg) => warnings.push(`${id}: ${msg}`);
const str = (v) => typeof v === 'string' && v.trim().length > 0;
const pair = (o) => o && str(o.th) && str(o.en);
// Learners read lessons in Thai OR English, so text in either language comes as { th, en };
// a plain string is for the target language only and must not contain Thai.
const cellOk = (c) => (typeof c === 'string' ? c.trim().length > 0 && !THAI.test(c) : pair(c));

function checkZh(id, text, pinyin) {
  if (TRAD.test(text)) err(id, `looks Traditional ("${text}"); use Simplified`);
  const han = (text.match(HAN_G) ?? []).length;
  const syl = String(pinyin ?? '').split(/\s+/).filter((s) => s && s !== '·');
  if (syl.length !== han) err(id, `pinyin has ${syl.length} syllables for ${han} characters ("${text}" / "${pinyin}")`);
  if (TONE_NUM.test(pinyin ?? '')) err(id, 'pinyin must use tone marks, not numbers');
  if (/[，。？！,.?!]/.test(pinyin ?? '')) err(id, 'pinyin must not contain punctuation');
}

function checkExample(id, lang, ex) {
  if (!str(ex.text)) err(id, 'text missing');
  if (!str(ex.th) || !THAI.test(ex.th)) err(id, 'th translation missing');
  if (lang !== 'en' && !str(ex.en)) err(id, 'en translation missing');
  if (lang === 'zh') checkZh(id, ex.text ?? '', ex.pinyin);
  if (lang === 'ja') {
    if (HAN.test(ex.text ?? '') && !str(ex.kana)) err(id, 'kana reading required when text has kanji');
    if (ex.kana && HAN.test(ex.kana)) err(id, 'kana must not contain kanji');
    if (!str(ex.romaji)) err(id, 'romaji missing');
  }
}

function checkLesson(l, seen) {
  const id = l.id ?? '(no id)';
  if (!LANGS.includes(l.lang)) err(id, `lang must be one of ${LANGS.join(', ')}`);
  if (!new RegExp(`^${l.lang}-(b|g)\\d{2,3}$`).test(id)) err(id, 'id must look like "zh-b01" (basics) or "zh-g01" (grammar)');
  if (seen.has(id)) err(id, 'duplicate id');
  seen.add(id);
  if (!UNITS.includes(l.unit)) err(id, 'unit must be "basics" or "grammar"');
  else if ((l.unit === 'basics') !== /-b\d/.test(id)) err(id, 'basics ids use -b, grammar ids use -g');
  const bands = (BANDS[l.lang] ?? []).map(([b]) => b);
  if (!bands.includes(l.band)) err(id, `band must be one of ${bands.join(', ')}`);
  else if (l.level !== bandLevel(l.lang, l.band)) err(id, `level must be ${bandLevel(l.lang, l.band)} for band ${l.band}`);
  if (!pair(l.title)) err(id, 'title needs th and en');
  if (!pair(l.summary)) err(id, 'summary needs th and en');
  for (const k of ['th', 'en']) {
    if (!Array.isArray(l.explain?.[k]) || !l.explain[k].length || !l.explain[k].every(str)) err(id, `explain.${k} must be a list of paragraphs`);
  }
  if (l.explain?.th?.some((p) => /:/.test(p))) warn(id, 'explain.th uses ":"');
  if (l.pattern && (!str(l.pattern.text) || !pair(l.pattern))) err(id, 'pattern needs text, th and en');
  if (l.table) {
    const head = l.table.head;
    if (!head || !Array.isArray(head.th) || !Array.isArray(head.en) || head.th.length !== head.en.length) err(id, 'table.head needs th and en lists of the same length');
    else if (!Array.isArray(l.table.rows) || !l.table.rows.length || l.table.rows.some((r) => !Array.isArray(r) || r.length !== head.th.length)) err(id, 'table.rows must be lists as long as the head');
    else if (l.table.rows.some((r) => !r.every(cellOk))) err(id, 'table cells: target-language strings, or { th, en } for meanings (no "แม่ / mother" mixes)');
    if (l.table?.rows?.some((r) => typeof r[0] !== 'string')) err(id, 'the first table column must be the target-language item (a string)');
  }
  if (l.tips && (!Array.isArray(l.tips) || !l.tips.every(pair))) err(id, 'tips must be a list of { th, en }');
  const exs = Array.isArray(l.examples) ? l.examples : [];
  if (exs.length < 3 || exs.length > 6) err(id, `needs 3 to 6 examples (has ${exs.length})`);
  exs.forEach((ex, i) => checkExample(`${id} example ${i + 1}`, l.lang, ex));
  const quiz = Array.isArray(l.quiz) ? l.quiz : [];
  if (quiz.length < 3 || quiz.length > 5) err(id, `needs 3 to 5 quiz questions (has ${quiz.length})`);
  quiz.forEach((q, i) => {
    const qid = `${id} quiz ${i + 1}`;
    if (!pair(q.ask)) err(qid, 'ask needs th and en');
    if (!cellOk(q.prompt)) err(qid, 'prompt: a target-language string, or { th, en } for a sentence to translate');
    if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 4 || !q.options.every(str)) err(qid, 'options must be 2 to 4 strings');
    else if (new Set(q.options).size !== q.options.length) err(qid, 'options must be different');
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= (q.options?.length ?? 0)) err(qid, 'answer must be the index of the right option');
    if (!pair(q.why)) err(qid, 'why needs th and en');
    if (typeof q.prompt === 'string' && q.prompt.includes('___') && q.options?.some((o) => o.includes('___'))) err(qid, 'options must not contain ___');
    if (q.options?.some((o) => THAI.test(o))) err(qid, 'options must be in the target language (Thai options cannot follow the English reading mode)');
  });
}

const files = [`${ROOT}data/grammar.json`, ...process.argv.slice(2)];
const seen = new Set();
let count = 0;
const lists = [];
for (const f of files) {
  try {
    const json = JSON.parse(readFileSync(f, 'utf8'));
    lists.push(Array.isArray(json) ? json : json.lessons);
  } catch (e) {
    if (f === files[0] && e.code === 'ENOENT') { lists.push([]); continue; }
    errors.push(`${f}: ${e.message}`);
    lists.push([]);
  }
}
// A batch lesson with an id already in data/grammar.json replaces it (merge-grammar does the same),
// so check the batch version and skip the old one instead of calling it a duplicate.
const replaced = new Set(lists.slice(1).flat().map((l) => l?.id));
lists[0] = lists[0].filter((l) => !replaced.has(l.id));
for (const l of lists.flat()) { checkLesson(l, seen); count++; }

for (const w of warnings) console.log(`warn  ${w}`);
for (const e of errors) console.log(`error ${e}`);
console.log(`${errors.length ? 'FAIL' : 'PASS'} ${count} lessons: ${errors.length} errors, ${warnings.length} warning(s)`);
process.exit(errors.length ? 1 : 0);
