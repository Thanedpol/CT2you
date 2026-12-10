// App state and persistence.
// Swap point: replace read()/write() to move progress to a backend (REST, db, etc.).
// Every mutation goes through update(), so a remote adapter only needs these two functions.

import { nextCard, cardKey } from './srs.js';

const KEY = 'thankful-lingo:v1';

const blank = () => ({
  version: 1,
  ui: null,          // 'th' | 'en' | null (follow browser)
  autoplay: true,
  hidePron: false,
  journey: null,     // see journey.js for the shape
  cards: {},         // { "termId:lang": { box, due, seen, right, last } }
  days: {},          // { "YYYY-MM-DD": answers that day }
  starred: [],       // term ids
});

let state = blank();
let persisted = true;
const listeners = new Set();

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return blank();
    const s = JSON.parse(raw);
    return {
      ...blank(),
      ...s,
      cards: s.cards && typeof s.cards === 'object' ? s.cards : {},
      days: s.days && typeof s.days === 'object' ? s.days : {},
      starred: Array.isArray(s.starred) ? s.starred : [],
    };
  } catch {
    return blank();
  }
}

function write() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    persisted = true;
  } catch {
    persisted = false;
  }
  return persisted;
}

export function initStore() {
  state = read();
}

export const getState = () => state;
export const isPersisted = () => persisted;

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function update(mutate) {
  mutate(state);
  const ok = write();
  listeners.forEach((fn) => fn(state));
  return ok;
}

// ----- Actions -----
export const setUiLang = (lang) => update((s) => { s.ui = lang; });
export const setOption = (name, value) => update((s) => { s[name] = value; });
export const saveJourney = (journey) => update((s) => { s.journey = journey; });

export function clearAll() {
  const ui = state.ui;
  return update((s) => {
    Object.assign(s, blank(), { ui });
  });
}

export const getCard = (termId, lang) => state.cards[cardKey(termId, lang)] ?? null;

export function recordReview(termId, lang, grade, day) {
  return update((s) => {
    const key = cardKey(termId, lang);
    s.cards[key] = nextCard(s.cards[key], grade, day);
    s.days[day] = (s.days[day] ?? 0) + 1;
  });
}

export function toggleStar(termId) {
  let on = false;
  update((s) => {
    const i = s.starred.indexOf(termId);
    if (i >= 0) s.starred.splice(i, 1);
    else { s.starred.push(termId); on = true; }
  });
  return on;
}
