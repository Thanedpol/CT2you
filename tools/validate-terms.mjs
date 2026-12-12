// Validate vocabulary data.
//   node tools/validate-terms.mjs                      check data/terms.json
//   node tools/validate-terms.mjs batch1.json ...      check new term batches (JSON arrays) against data/terms.json
// Exit code 1 if any error. Warnings do not fail.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KEEP_BOTH } from './keep-both.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// TERMS_FILE checks another copy of terms.json (used to check a set of edits before they are applied).
const base = JSON.parse(fs.readFileSync(process.env.TERMS_FILE || path.join(root, 'data/terms.json'), 'utf8'));

export const DOMAINS = {
  daily: 'daily', travel: 'travel', food: 'food', business: 'biz', ai: 'ai', tech: 'tech',
  science: 'sci', medicine: 'med', law: 'law', people: 'ppl', places: 'plc', news: 'news',
  feelings: 'feel', body: 'body', home: 'home', nature: 'nat', numbers: 'num', school: 'edu',
  jobs: 'job', sport: 'sport', finance: 'fin', marketing: 'mkt', society: 'soc', energy: 'nrg', space: 'space',
  fruit: 'fruit', veg: 'veg', spice: 'spice', dishes: 'dish', tools: 'tool',
  family: 'fam', colors: 'color', shopping: 'shop', clothes: 'cloth', animals: 'anim', weather: 'wthr', arts: 'art',
  grammar: 'gram',
};

// Part of speech of the meaning taught (see js/i18n.js pos.*). Optional in new batches until tagged.
export const POS = ['n', 'pron', 'v', 'a', 'r', 'prep', 'conj', 'int', 'det', 'num', 'phrase'];

const HAN = /\p{Script=Han}/u;
const THAI = /\p{Script=Thai}/u;
const KANA_ONLY = /^[\p{Script=Hiragana}\p{Script=Katakana}ー・\s]+$/u;
const LATIN_ROM = /^[\p{Script=Latin}\p{M}ʉɔɛəŋ0-9' .,\-·()]+$/u;
const PINYIN_TONE = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/;

const files = process.argv.slice(2);
const errors = [];
const warns = [];
const err = (id, msg) => errors.push(`${id}: ${msg}`);
const warn = (id, msg) => warns.push(`${id}: ${msg}`);
const str = (v) => typeof v === 'string' && v.trim().length > 0;

function checkTerm(t) {
  const id = t?.id ?? '(no id)';
  if (!str(t?.id)) { err(id, 'missing id'); return; }
  const prefix = DOMAINS[t.domain];
  if (!prefix) err(id, `unknown domain "${t.domain}"`);
  else if (!new RegExp(`^${prefix}-\\d{2,3}$`).test(t.id)) err(id, `id should look like ${prefix}-NN`);
  if (![1, 2, 3].includes(t.level)) err(id, 'level must be 1, 2 or 3');
  if (t.pos !== undefined && !POS.includes(t.pos)) err(id, `pos must be one of ${POS.join(', ')}`);
  if (!files.length && t.pos === undefined) err(id, 'pos missing');
  if (t.domain === 'grammar' && !['pron', 'prep', 'conj', 'int', 'det'].includes(t.pos)) err(id, 'grammar words must have pos pron, prep, conj, int or det');

  // English
  if (!str(t.en?.text)) err(id, 'en.text missing');
  if (!str(t.en?.ipa)) err(id, 'en.ipa missing');
  else if (/[/\[\]]/.test(t.en.ipa)) err(id, 'en.ipa must not include slashes or brackets');
  if (!str(t.en?.say)) err(id, 'en.say (Thai-script guide) missing');
  else if (!THAI.test(t.en.say)) err(id, 'en.say must be written in Thai script');

  // Thai
  if (!str(t.th?.text)) err(id, 'th.text missing');
  else if (!THAI.test(t.th.text) && t.domain !== 'people' && t.domain !== 'places') warn(id, 'th.text has no Thai script');
  if (!str(t.th?.rom)) err(id, 'th.rom missing');
  else if (THAI.test(t.th.rom) || HAN.test(t.th.rom)) err(id, 'th.rom must be Latin (Paiboon)');

  // Chinese
  if (!str(t.zh?.text)) err(id, 'zh.text missing');
  if (!str(t.zh?.pinyin)) err(id, 'zh.pinyin missing');
  if (str(t.zh?.text) && str(t.zh?.pinyin)) {
    const chars = [...t.zh.text].filter((c) => HAN.test(c)).length;
    const syl = t.zh.pinyin.trim().split(/\s+/).filter((s) => s !== '·');
    if (chars !== syl.length) err(id, `zh has ${chars} characters but ${syl.length} pinyin syllables ("${t.zh.text}" / "${t.zh.pinyin}")`);
    if (t.zh.text.includes('·') !== t.zh.pinyin.includes('·')) err(id, 'use "·" in both zh.text and zh.pinyin, or in neither');
    if (/[0-9]/.test(t.zh.pinyin)) err(id, 'zh.pinyin must use tone marks, not numbers');
    if (syl.length && !syl.some((s) => PINYIN_TONE.test(s))) warn(id, 'zh.pinyin has no tone marks');
  }

  // Japanese
  if (!str(t.ja?.text)) err(id, 'ja.text missing');
  if (typeof t.ja?.kana !== 'string') err(id, 'ja.kana must be a string ("" when there is no kanji)');
  if (!str(t.ja?.romaji)) err(id, 'ja.romaji missing');
  if (str(t.ja?.text)) {
    const hasKanji = HAN.test(t.ja.text);
    if (hasKanji && !str(t.ja.kana)) err(id, 'ja.kana required: ja.text contains kanji');
    if (!hasKanji && str(t.ja.kana)) err(id, 'ja.kana must be "" when ja.text has no kanji');
    if (str(t.ja.kana) && !KANA_ONLY.test(t.ja.kana)) err(id, `ja.kana must be kana only ("${t.ja.kana}")`);
  }
  if (str(t.ja?.romaji) && !LATIN_ROM.test(t.ja.romaji)) err(id, 'ja.romaji must be Latin');

  // Optional parts
  if (t.example && (!str(t.example.en) || !str(t.example.th))) err(id, 'example needs en and th');
  if (t.note && (!str(t.note.th) || !str(t.note.en))) err(id, 'note needs th and en');
  if (t.explain) {
    if (!str(t.explain.th) || !str(t.explain.en)) err(id, 'explain needs th and en');
    else if (t.explain.th.includes(':')) warn(id, 'explain.th should not use ":"');
  }
  if (t.example?.zh !== undefined && !HAN.test(t.example.zh)) err(id, 'example.zh must be Chinese');
  if (t.example?.ja !== undefined && !/[぀-ヿ㐀-鿿]/.test(t.example.ja)) err(id, 'example.ja must be Japanese');
  if (t.example) checkExampleReadings(id, t.example);
  if (t.source) {
    if (!str(t.source.title) || !/^https:\/\//.test(t.source.url ?? '') || !/^\d{4}-\d{2}-\d{2}$/.test(t.source.date ?? '')) {
      err(id, 'source needs title, https url and YYYY-MM-DD date');
    }
  }
}

/**
 * Readings shown under example sentences:
 *   say     English sentence in Thai script, like en.say ("ไอ วิ-ซิท มาย แฟม-มิ-ลี่")
 *   pinyin  one syllable per Chinese character, tone marks, no punctuation; Latin or digits in the
 *           sentence (SIM, 2024, Nok) are copied as their own tokens and not counted
 *   kana    the Japanese sentence read in kana (katakana words stay katakana), no kanji
 *   romaji  Hepburn with macrons
 */
function checkExampleReadings(id, ex) {
  if (str(ex.en)) {
    if (!str(ex.say)) err(id, 'example.say (English sentence in Thai script) missing');
    else if (!THAI.test(ex.say) || HAN.test(ex.say)) err(id, 'example.say must be written in Thai script');
  }
  if (str(ex.zh)) {
    if (!str(ex.pinyin)) err(id, 'example.pinyin missing');
    else {
      const han = [...ex.zh].filter((c) => HAN.test(c)).length;
      // Latin words and numbers in the sentence (SIM, PM2.5, Claude) are copied whole and not counted.
      const copied = new Set(ex.zh.match(/[0-9A-Za-z][0-9A-Za-z.%]*/g) ?? []);
      const syl = ex.pinyin.trim().split(/\s+/).filter((s) => s !== '·' && !copied.has(s));
      if (syl.length !== han) err(id, `example.pinyin has ${syl.length} syllables for ${han} characters`);
      if (syl.some((s) => /[a-zü][1-5]$/i.test(s))) err(id, 'example.pinyin must use tone marks, not numbers');
      if (syl.some((s) => /[，。？！、：；“”,.?!;:]/.test(s)) || HAN.test(ex.pinyin)) err(id, 'example.pinyin must not contain punctuation or characters');
    }
  }
  if (str(ex.ja)) {
    if (!str(ex.kana)) err(id, 'example.kana missing');
    else if (HAN.test(ex.kana)) err(id, 'example.kana must not contain kanji');
    if (!str(ex.romaji)) err(id, 'example.romaji missing');
    else if (!/^[\p{Script=Latin}\p{M}0-9\s'’.,!?;:()"“”%-]+$/u.test(ex.romaji)) err(id, 'example.romaji must be Latin');
  }
}

const seenIds = new Map();
const seenEn = new Map();

function register(t, where) {
  if (!t?.id) return;
  if (seenIds.has(t.id)) err(t.id, `duplicate id (also in ${seenIds.get(t.id)})`);
  else seenIds.set(t.id, where);
  const key = `${t.domain}|${(t.en?.text ?? '').trim().toLowerCase()}`;
  const keyAny = (t.en?.text ?? '').trim().toLowerCase();
  if (seenEn.has(keyAny)) {
    const other = seenEn.get(keyAny);
    if (other.key === key) err(t.id, `duplicate word "${t.en.text}" (also ${other.id})`);
    else if (!KEEP_BOTH.has(keyAny)) warn(t.id, `"${t.en.text}" also appears as ${other.id} in another topic (add it to keep-both.mjs if the meaning differs)`);
  } else seenEn.set(keyAny, { id: t.id, key });
}

if (!files.length) {
  for (const t of base.terms) { checkTerm(t); register(t, 'data/terms.json'); }
  const known = new Set(base.domains.map((d) => d.id));
  for (const t of base.terms) if (!known.has(t.domain)) err(t.id, `domain "${t.domain}" is not listed in domains[]`);
  // "moved" maps old ids to new ones so learners keep their progress: an old id is never reused.
  for (const [from, to] of Object.entries(base.moved ?? {})) {
    if (seenIds.has(from)) err(from, `moved to ${to}, so this id must not be used again`);
    if (!seenIds.has(to)) err(from, `moved to ${to}, which does not exist`);
  }
} else {
  for (const t of base.terms) register(t, 'data/terms.json');
  for (const f of files) {
    let arr;
    try { arr = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { errors.push(`${f}: not valid JSON (${e.message})`); continue; }
    if (!Array.isArray(arr)) { errors.push(`${f}: must be a JSON array of terms`); continue; }
    for (const t of arr) { checkTerm(t); register(t, path.basename(f)); }
  }
}

for (const w of warns) console.log(`warn  ${w}`);
for (const e of errors) console.log(`ERROR ${e}`);
const count = files.length ? `${files.length} file(s)` : `${base.terms.length} terms`;
console.log(errors.length ? `FAIL ${count}: ${errors.length} error(s), ${warns.length} warning(s)` : `PASS ${count}: 0 errors, ${warns.length} warning(s)`);
process.exit(errors.length ? 1 : 0);
