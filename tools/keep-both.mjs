// English words that appear in two topics with different meanings (date the fruit, date on a calendar).
// merge-terms.mjs keeps both entries and validate-terms.mjs does not warn about them.
export const KEEP_BOTH = new Set([
  'bookmark', 'change', 'conductor', 'cool', 'date', 'frequency', 'go', 'heat', 'launch',
  'patient', 'penalty', 'pressure', 'return', 'sales', 'shade', 'size', 'take off',
]);
