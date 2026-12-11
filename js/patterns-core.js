// Sentence patterns: put a slot word into its sentence. Shared by the patterns page and validate-patterns.
// A pattern holds one sentence per language with "{x}" where the slot word goes, e.g.
//   en: { text: "Where is {x}?", say: "แวร์ อิซ {x}" }
// and a list of slot words in `fill`. A slot word names a glossary term ({ term: "travel-05" }) and may
// override a language where the sentence needs another form, e.g. en: { text: "the train station", say: "..." }.

const SLOT = '{x}';
const FIELDS = { en: ['text', 'say'], th: ['text', 'rom'], zh: ['text', 'pinyin'], ja: ['text', 'kana', 'romaji'] };

/** The slot word in one language: the override if there is one, else the glossary term. */
function word(f, lang, terms) {
  if (f[lang]) return f[lang];
  const t = f.term && (terms.get ? terms.get(f.term) : terms[f.term]);
  return t?.[lang] ?? null;
}

/**
 * The finished sentence of pattern p in one language, with slot word number i put in
 * (i null for a pattern with no slot). Returns { text, say | rom | pinyin | kana, romaji }.
 */
export function fill(p, lang, i, terms) {
  const tpl = p[lang] ?? {};
  const w = i === null || i === undefined ? null : word(p.fill[i], lang, terms);
  const out = {};
  for (const f of FIELDS[lang] ?? ['text']) {
    let s = tpl[f];
    // Japanese kana: a sentence or word written all in kana has no separate kana field.
    if (f === 'kana' && !s) s = tpl.text;
    if (s === undefined) continue;
    let part = w?.[f];
    if (f === 'kana' && !part) part = w?.text;
    out[f] = w ? s.split(SLOT).join(part ?? '') : s;
  }
  return out;
}

/** The slot word itself in one language, for the word buttons. */
export function slotWord(p, i, lang, terms) {
  return word(p.fill[i], lang, terms)?.text ?? '';
}
