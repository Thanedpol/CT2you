// Pronunciation rendering (pinyin ruby with tone colours, furigana) and answer checking.

import { esc, similarity } from './util.js';

// ----- Pinyin -----
const TONE_MARKS = {
  ā: 1, á: 2, ǎ: 3, à: 4, ē: 1, é: 2, ě: 3, è: 4, ī: 1, í: 2, ǐ: 3, ì: 4,
  ō: 1, ó: 2, ǒ: 3, ò: 4, ū: 1, ú: 2, ǔ: 3, ù: 4, ǖ: 1, ǘ: 2, ǚ: 3, ǜ: 4,
};
const HAN = /\p{Script=Han}/u;

export function toneOf(syllable) {
  for (const ch of syllable.toLowerCase()) if (TONE_MARKS[ch]) return TONE_MARKS[ch];
  return 5;
}

const syllables = (pinyin) => String(pinyin).split(/\s+/).filter(Boolean);

/** Each Han character gets its own pinyin in <rt>, coloured by tone. */
export function renderZh(text, pinyin) {
  const syl = syllables(pinyin);
  let i = 0;
  let out = '';
  for (const ch of text) {
    if (HAN.test(ch)) {
      while (syl[i] === '·') i += 1;
      const s = syl[i] ?? '';
      i += 1;
      out += `<ruby class="t${toneOf(s)}">${esc(ch)}<rt>${esc(s)}</rt></ruby>`;
    } else {
      if (syl[i] === ch) i += 1;
      out += `<span class="sep">${esc(ch)}</span>`;
    }
  }
  return out;
}

export function pinyinLine(pinyin) {
  const parts = syllables(pinyin).map((s) => (s === '·' ? '·' : `<span class="t${toneOf(s)}">${esc(s)}</span>`));
  return `<span class="pin">${parts.join(' ')}</span>`;
}

export function renderJa(text, kana) {
  return kana ? `<ruby>${esc(text)}<rt>${esc(kana)}</rt></ruby>` : esc(text);
}

// ----- Answer checking -----
const IPA_LIKE = { 'ɔ': 'o', 'ɛ': 'e', 'ʉ': 'ue', 'ə': 'oe' };

/** Lowercase ASCII key: strips tone marks, macrons, spaces and punctuation. */
export function latinKey(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[ɔɛʉə]/g, (c) => IPA_LIKE[c])
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]/g, '');
}

export function normalize(s, lang) {
  const v = String(s ?? '').trim().toLowerCase();
  if (lang === 'en') return v.replace(/[^\p{L}\p{N}]/gu, '');
  return v.replace(/[\s\p{P}\p{S}ฯ]/gu, '');
}

/** Loose romanization: "koopkun" and "kopkun" compare equal. */
const collapse = (key) => key.replace(/([aeiou])\1+/g, '$1');

function romajiVariants(romaji) {
  const long = { ā: 'a', ī: 'i', ū: 'u', ē: 'e', ō: 'o' };
  const doubled = romaji.replace(/[āīūēō]/g, (c) => long[c] + long[c]);
  const ou = romaji.replace(/ō/g, 'ou').replace(/[āīūē]/g, (c) => long[c] + long[c]);
  return [romaji, doubled, ou];
}

function accepted(term, lang) {
  const e = term[lang];
  const texts = [normalize(e.text, lang)];
  const latins = [];
  if (lang === 'th') latins.push(latinKey(e.rom), collapse(latinKey(e.rom)));
  if (lang === 'zh') latins.push(latinKey(e.pinyin), latinKey(e.pinyin.replace(/[üǖǘǚǜ]/g, 'v')));
  if (lang === 'ja') {
    if (e.kana) texts.push(normalize(e.kana, lang));
    latins.push(...romajiVariants(e.romaji).map(latinKey));
  }
  return { texts, latins: latins.filter(Boolean) };
}

export function isCorrect(input, term, lang) {
  const { texts, latins } = accepted(term, lang);
  const n = normalize(input, lang);
  if (n && texts.includes(n)) return true;
  const l = latinKey(input);
  return Boolean(l) && (latins.includes(l) || (lang === 'th' && latins.includes(collapse(l))));
}

/** Similarity between what dictation heard and the target word, 0..1. */
export function spokenMatch(heard, term, lang) {
  const h = normalize(heard, lang);
  const { texts } = accepted(term, lang);
  return Math.max(...texts.map((t) => similarity(h, t)));
}

/** First visible letter of the answer, for the typing hint. */
export const firstChar = (term, lang) => [...term[lang].text][0] ?? '';
