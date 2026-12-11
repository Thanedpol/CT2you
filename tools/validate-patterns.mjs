// Check data/patterns.json (and optional batch files) against the sentence-pattern schema.
//   node tools/validate-patterns.mjs [batch.json ...]
// A batch file has the same shape as data/patterns.json: { situations: [...], patterns: [...] }.
// A batch pattern whose id is already in data/patterns.json replaces it (merge-patterns does the same).
// Every slot word is put into its sentence and the finished sentence is checked, in all four languages.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fill } from '../js/patterns-core.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const LANGS = ['en', 'th', 'zh', 'ja'];
const READING = { en: 'say', th: 'rom', zh: 'pinyin', ja: 'romaji' };
const HAN_G = /\p{Script=Han}/gu;
const HAN = /\p{Script=Han}/u;
const THAI = /\p{Script=Thai}/u;
const TONE_NUM = /[a-zü][1-5]\b/i;
const TRAD = /[們這說會個來時為對學國過發開關問題實現還應點業動種當經頭樣義愛買賣車書長門東馬魚鳥電話語讓親幾錢歡記網際見覺嗎號]/;
const SLOT = '{x}';

const errors = [];
const warnings = [];
const err = (id, msg) => errors.push(`${id}: ${msg}`);
const warn = (id, msg) => warnings.push(`${id}: ${msg}`);
const str = (v) => typeof v === 'string' && v.trim().length > 0;
const pair = (o) => o && str(o.th) && str(o.en);
const count = (s, sub) => String(s ?? '').split(sub).length - 1;

const terms = new Map(JSON.parse(readFileSync(`${ROOT}data/terms.json`, 'utf8')).terms.map((t) => [t.id, t]));

function readJson(f, optional) {
  try {
    return JSON.parse(readFileSync(f, 'utf8'));
  } catch (e) {
    if (optional && e.code === 'ENOENT') return { situations: [], patterns: [] };
    errors.push(`${f}: ${e.message}`);
    return { situations: [], patterns: [] };
  }
}

/** One finished sentence in one language. */
function checkLine(id, lang, line) {
  if (!line || !str(line.text)) return err(id, `${lang}: text missing`);
  if (line.text.includes(SLOT)) err(id, `${lang}: {x} left in the sentence`);
  const reading = line[READING[lang]];
  if (!str(reading)) err(id, `${lang}: ${READING[lang]} missing`);
  if (lang === 'th') {
    if (!THAI.test(line.text)) err(id, 'th: text must be Thai');
    if (/:/.test(line.text)) err(id, 'th: no ":" in Thai text');
    if (THAI.test(reading ?? '')) err(id, 'th: rom must be in Latin letters');
  }
  if (lang === 'en') {
    if (THAI.test(line.text)) err(id, 'en: text must not contain Thai');
    if (!THAI.test(reading ?? '')) err(id, 'en: say is the reading in Thai letters');
  }
  if (lang === 'zh') {
    if (TRAD.test(line.text)) err(id, `zh: looks Traditional ("${line.text}"); use Simplified`);
    const han = (line.text.match(HAN_G) ?? []).length;
    const syl = String(reading ?? '').split(/\s+/).filter(Boolean);
    if (syl.length !== han) err(id, `zh: pinyin has ${syl.length} syllables for ${han} characters ("${line.text}" / "${reading}")`);
    if (TONE_NUM.test(reading ?? '')) err(id, 'zh: pinyin must use tone marks, not numbers');
    if (/[，。？！、,.?!]/.test(reading ?? '')) err(id, 'zh: pinyin must not contain punctuation');
  }
  if (lang === 'ja') {
    if (HAN.test(line.text) && !str(line.kana)) err(id, 'ja: kana reading required when text has kanji');
    if (line.kana && HAN.test(line.kana)) err(id, 'ja: kana must not contain kanji');
  }
}

function checkSituation(s, seen) {
  const id = s.id ?? '(no id)';
  if (!/^[a-z]+$/.test(id)) err(id, 'situation id must be lower-case letters');
  if (seen.has(id)) err(id, 'duplicate situation id');
  seen.add(id);
  if (!pair(s.label)) err(id, 'label needs th and en');
  if (!pair(s.lead)) err(id, 'lead needs th and en');
}

function checkPattern(p, sits, seen, sentences) {
  const id = p.id ?? '(no id)';
  if (!sits.has(p.sit)) err(id, `sit "${p.sit}" is not a situation`);
  else if (!new RegExp(`^${p.sit}-\\d{2}$`).test(id)) err(id, `id must look like "${p.sit}-01"`);
  if (seen.has(id)) err(id, 'duplicate id');
  seen.add(id);
  if (![1, 2, 3].includes(p.level)) err(id, 'level must be 1, 2 or 3');
  if (!pair(p.use)) err(id, 'use (when to say it) needs th and en');
  if (p.note && !pair(p.note)) err(id, 'note needs th and en');
  if (p.slot && !pair(p.slot)) err(id, 'slot (what goes in the gap) needs th and en');
  const fills = Array.isArray(p.fill) ? p.fill : [];
  const slots = fills.length > 0;
  if (slots && (fills.length < 3 || fills.length > 8)) err(id, `a slot needs 3 to 8 words (has ${fills.length})`);
  if (slots && !p.slot) err(id, 'slot label missing');
  for (const lang of LANGS) {
    const tpl = p[lang];
    if (!tpl) { err(id, `${lang} missing`); continue; }
    const fields = lang === 'ja' ? ['text', 'kana', 'romaji'] : ['text', READING[lang]];
    for (const f of fields) {
      const n = count(tpl[f], SLOT);
      if (f === 'kana' && !tpl.kana) continue;
      if (n !== (slots ? 1 : 0)) err(id, `${lang}.${f} must have ${slots ? 'one' : 'no'} {x} (has ${n})`);
    }
  }
  fills.forEach((f, i) => {
    const fid = `${id} word ${i + 1}`;
    if (f.term && !terms.has(f.term)) err(fid, `term "${f.term}" is not in terms.json`);
    for (const lang of LANGS) {
      const o = f[lang];
      if (!o) { if (!f.term) err(fid, `${lang} missing (a word with no term needs all four languages)`); continue; }
      if (!str(o.text) || !str(o[READING[lang]])) err(fid, `${lang} override needs text and ${READING[lang]}`);
    }
  });
  const variants = slots ? fills.map((_, i) => i) : [null];
  for (const i of variants) {
    const vid = i === null ? id : `${id} word ${i + 1}`;
    for (const lang of LANGS) checkLine(vid, lang, fill(p, lang, i, terms));
    const en = fill(p, 'en', i, terms).text;
    if (sentences.has(en)) warn(vid, `same English sentence as ${sentences.get(en)}`);
    else sentences.set(en, vid);
  }
}

const base = readJson(`${ROOT}data/patterns.json`, true);
const batches = process.argv.slice(2).map((f) => readJson(f, false));
const replaced = new Set(batches.flatMap((b) => (b.patterns ?? []).map((p) => p?.id)));
const replacedSits = new Set(batches.flatMap((b) => (b.situations ?? []).map((s) => s?.id)));
const situations = [...(base.situations ?? []).filter((s) => !replacedSits.has(s.id)), ...batches.flatMap((b) => b.situations ?? [])];
const patterns = [...(base.patterns ?? []).filter((p) => !replaced.has(p.id)), ...batches.flatMap((b) => b.patterns ?? [])];

const sitSeen = new Set();
situations.forEach((s) => checkSituation(s, sitSeen));
const seen = new Set();
const sentences = new Map();
patterns.forEach((p) => checkPattern(p, sitSeen, seen, sentences));
for (const s of sitSeen) if (!patterns.some((p) => p.sit === s)) warn(s, 'situation has no patterns');

for (const w of warnings) console.log(`warn  ${w}`);
for (const e of errors) console.log(`error ${e}`);
console.log(`${errors.length ? 'FAIL' : 'PASS'} ${patterns.length} patterns in ${situations.length} situations: ${errors.length} errors, ${warnings.length} warning(s)`);
process.exit(errors.length ? 1 : 0);
