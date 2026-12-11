// Small shared helpers. No state of their own; DOM only for $ / $$ lookups and the motion preference.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** HTML lang attribute for each app language (Chinese is Simplified). */
export const LANG_ATTR = { en: 'en', th: 'th', zh: 'zh-Hans', ja: 'ja' };

// ----- Motion and URLs -----
export const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** For scrollIntoView: smooth unless the learner asked for less motion. */
export const scrollBehavior = () => (reduceMotion() ? 'auto' : 'smooth');
/** Decode one #route/param piece; a broken escape (typed by hand) gives '' instead of throwing. */
export function decodeParam(s) {
  try {
    return decodeURIComponent(s ?? '');
  } catch {
    return '';
  }
}

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Escape any value before it joins an HTML string. */
export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

// ----- Dates: always local calendar days as "YYYY-MM-DD" (never toISOString) -----
const pad = (n) => String(n).padStart(2, '0');
export const dateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => dateStr(new Date());
export function parseDate(s) {
  const [y, m, d] = String(s).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}
export function addDays(s, n) {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return dateStr(d);
}
export const daysBetween = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 86400000);

export function formatDate(s, locale) {
  try {
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(parseDate(s));
  } catch {
    return s;
  }
}

// ----- Arrays -----
export function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ----- String distance (for speaking practice) -----
export function levenshtein(a, b) {
  const A = [...a];
  const B = [...b];
  if (!A.length) return B.length;
  if (!B.length) return A.length;
  let prev = Array.from({ length: B.length + 1 }, (_, i) => i);
  for (let i = 1; i <= A.length; i++) {
    const cur = [i];
    for (let j = 1; j <= B.length; j++) {
      const cost = A[i - 1] === B[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[B.length];
}

/** 0..1, where 1 means identical. */
export function similarity(a, b) {
  const la = [...a].length;
  const lb = [...b].length;
  if (!la && !lb) return 1;
  return 1 - levenshtein(a, b) / Math.max(la, lb);
}
