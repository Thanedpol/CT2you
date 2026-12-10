// Check data/dialogues.json (and optional batch files) against the dialogue schema.
//   node tools/validate-dialogues.mjs [batch.json ...]
// A batch file is a JSON array of dialogues. Exit code 1 when there are errors.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const terms = JSON.parse(readFileSync(`${ROOT}data/terms.json`, 'utf8'));
const DOMAINS = new Set(terms.domains.map((d) => d.id));

const HAN = /\p{Script=Han}/u;
const HAN_G = /\p{Script=Han}/gu;
const THAI = /[฀-๿]/;
const KANA_READING = /^[぀-ヿー\s、。？！「」・ー〜…0-9A-Za-z.,!?%-]+$/;
const LATIN = /^[\p{Script=Latin}\p{M}0-9\s'’.,!?;:()"“”%-]+$/u;
const TONE_NUM = /[a-zü][1-5]\b/i;
const TRAD = /[們這說會個來時為對學國過發開關問題實現還應點業動種當經頭樣義愛買賣車書長門東馬魚鳥電話語讓親幾錢歡記網際見覺嗎號]/;

const errors = [];
const warnings = [];
const err = (id, msg) => errors.push(`${id}: ${msg}`);
const warn = (id, msg) => warnings.push(`${id}: ${msg}`);
const str = (v) => typeof v === 'string' && v.trim().length > 0;
const pair = (o) => o && str(o.th) && str(o.en);

function checkLine(id, l) {
  if (l.who !== 'a' && l.who !== 'b') err(id, 'who must be "a" or "b"');
  if (!str(l.en?.text)) err(id, 'en.text missing');
  if (!str(l.th?.text) || !THAI.test(l.th.text)) err(id, 'th.text must be Thai');
  if (!str(l.th?.rom) || !LATIN.test(l.th.rom)) err(id, `th.rom must be Latin ("${l.th?.rom}")`);
  if (!str(l.zh?.text) || !HAN.test(l.zh.text)) err(id, 'zh.text must be Chinese');
  else {
    if (TRAD.test(l.zh.text)) err(id, `zh.text looks Traditional ("${l.zh.text}"); use Simplified`);
    const han = (l.zh.text.match(HAN_G) ?? []).length;
    const syl = String(l.zh.pinyin ?? '').split(/\s+/).filter(Boolean);
    if (syl.length !== han) err(id, `zh.pinyin has ${syl.length} syllables for ${han} characters ("${l.zh.text}" / "${l.zh.pinyin}")`);
    if (TONE_NUM.test(l.zh.pinyin ?? '')) err(id, 'zh.pinyin must use tone marks, not numbers');
    if (/[，。？！,.?!]/.test(l.zh.pinyin ?? '')) err(id, 'zh.pinyin must not contain punctuation');
  }
  if (!str(l.ja?.text)) err(id, 'ja.text missing');
  if (!str(l.ja?.kana) || !KANA_READING.test(l.ja.kana)) err(id, `ja.kana must be the kana reading ("${l.ja?.kana}")`);
  if (!str(l.ja?.romaji) || !LATIN.test(l.ja.romaji)) err(id, `ja.romaji must be Latin ("${l.ja?.romaji}")`);
}

function checkDialogue(d, seen) {
  const id = d.id ?? '(no id)';
  if (!/^[a-z]+-d\d+$/.test(id)) err(id, 'id must look like "<domain>-d1"');
  if (seen.has(id)) err(id, 'duplicate id');
  seen.add(id);
  if (!DOMAINS.has(d.domain)) err(id, `unknown domain "${d.domain}"`);
  else if (!id.startsWith(`${d.domain}-`)) err(id, 'id must start with its domain');
  if (![1, 2, 3].includes(d.level)) err(id, 'level must be 1, 2 or 3');
  if (!pair(d.title)) err(id, 'title needs th and en');
  if (!pair(d.scene)) err(id, 'scene needs th and en');
  if (!pair(d.roles?.a) || !pair(d.roles?.b)) err(id, 'roles.a and roles.b need th and en');
  const lines = Array.isArray(d.lines) ? d.lines : [];
  if (lines.length < 6 || lines.length > 10) err(id, `needs 6 to 10 lines (has ${lines.length})`);
  if (lines[0]?.who !== 'a') err(id, 'the first line is spoken by a');
  if (lines.filter((l) => l.who === 'b').length < 3) err(id, 'b (the learner) needs at least 3 lines');
  lines.forEach((l, i) => {
    checkLine(`${id} line ${i + 1}`, l);
    if (i && l.who === lines[i - 1].who) warn(`${id} line ${i + 1}`, 'same speaker twice in a row');
  });
}

const files = [`${ROOT}data/dialogues.json`, ...process.argv.slice(2)];
const seen = new Set();
let count = 0;
for (const f of files) {
  let json;
  try {
    json = JSON.parse(readFileSync(f, 'utf8'));
  } catch (e) {
    if (f.endsWith('data/dialogues.json') && e.code === 'ENOENT') continue;
    errors.push(`${f}: ${e.message}`);
    continue;
  }
  const list = Array.isArray(json) ? json : json.dialogues;
  for (const d of list) { checkDialogue(d, seen); count++; }
}

for (const w of warnings) console.log(`warn  ${w}`);
for (const e of errors) console.log(`error ${e}`);
console.log(`${errors.length ? 'FAIL' : 'PASS'} ${count} dialogues: ${errors.length} errors, ${warnings.length} warning(s)`);
process.exit(errors.length ? 1 : 0);
