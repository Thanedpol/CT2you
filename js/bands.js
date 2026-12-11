// Proficiency bands for grammar lessons, easiest first, with the app's shared level (1 beginner, 2 intermediate, 3 advanced).
// English follows CEFR, Chinese HSK 3.0 (its official grammar list treats 7–9 as one band), Japanese the JLPT levels.
// Plain data, also imported by tools/validate-grammar.mjs.

export const BANDS = {
  en: [['A1', 1], ['A2', 1], ['B1', 2], ['B2', 2], ['C1', 3], ['C2', 3]],
  zh: [['HSK1', 1], ['HSK2', 1], ['HSK3', 1], ['HSK4', 2], ['HSK5', 2], ['HSK6', 2], ['HSK7-9', 3]],
  ja: [['N5', 1], ['N4', 1], ['N3', 2], ['N2', 2], ['N1', 3]],
};

/** Position of a band in its language, or -1 when the band does not belong to it. */
export const bandIndex = (lang, band) => (BANDS[lang] ?? []).findIndex(([b]) => b === band);

/** The shared 1–3 level a band counts as. */
export const bandLevel = (lang, band) => BANDS[lang]?.[bandIndex(lang, band)]?.[1];

/** "HSK7-9" reads "HSK 7–9", "HSK3" reads "HSK 3"; CEFR and JLPT names stay as they are. */
export const bandLabel = (band) => band.replace(/^HSK(\d)/, 'HSK $1').replace('-', '–');
