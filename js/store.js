// App state and persistence.
// Swap point: replace read()/write() to move progress to a backend (REST, db, etc.).
// Every mutation goes through update(), so a remote adapter only needs these two functions.

import { nextCard, cardKey } from './srs.js';
import { today } from './util.js';

const KEY = 'thankful-lingo:v1';

const blank = () => ({
  version: 1,
  ui: null,          // 'th' | 'en' | null (follow browser)
  autoplay: true,
  hidePron: false,
  level: 0,          // word and conversation level to practise: 0 all, 1 beginner, 2 intermediate, 3 advanced
  journey: null,     // see journey.js for the shape
  cards: {},         // { "termId:lang": { box, due, seen, right, last } }
  days: {},          // { "YYYY-MM-DD": answers that day }
  starred: [],       // term ids (glossary words saved to "My words")
  saved: [],         // dictionary words saved to "My words": { lang, word, gist, added, seen, right }
  lessons: {},       // grammar lessons: { "zh-g01": { best, total, last } }
  lessonLang: null,  // language lessons are read in: 'th' | 'en' (null follows the interface)
});

let state = blank();
let persisted = true;
let onSaveFail = () => {};
const listeners = new Set();

const LANGS = ['en', 'th', 'zh', 'ja'];
const isList = (x) => Array.isArray(x) && x.every((v) => typeof v === 'string');

/** A saved journey from an older version or a hand-edited store must not crash the pages that read it. */
function cleanJourney(j) {
  if (!j || typeof j !== 'object' || !LANGS.includes(j.native) || !LANGS.includes(j.target) || j.native === j.target) return null;
  if (!isList(j.domains) || !j.domains.length) return null;
  return {
    ...j,
    level: [1, 2, 3].includes(j.level) ? j.level : 1,
    minutes: Number.isFinite(j.minutes) && j.minutes > 0 ? j.minutes : 10,
    methods: isList(j.methods) && j.methods.length ? j.methods : ['read', 'listen', 'write'],
    start: /^\d{4}-\d{2}-\d{2}$/.test(j.start) ? j.start : today(),
  };
}

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return blank();
    const s = JSON.parse(raw);
    const journey = cleanJourney(s.journey);
    return {
      ...blank(),
      ...s,
      cards: s.cards && typeof s.cards === 'object' ? s.cards : {},
      days: s.days && typeof s.days === 'object' ? s.days : {},
      journey,
      starred: isList(s.starred) ? s.starred : [],
      saved: Array.isArray(s.saved) ? s.saved.filter((x) => x && x.lang && x.word) : [],
      // Stores from before the shared level setting: take the journey's level.
      level: [0, 1, 2, 3].includes(s.level) ? s.level : journey?.level ?? 0,
      lessons: s.lessons && typeof s.lessons === 'object' ? s.lessons : {},
      lessonLang: ['th', 'en'].includes(s.lessonLang) ? s.lessonLang : null,
    };
  } catch {
    return blank();
  }
}

function write() {
  const was = persisted;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    persisted = true;
  } catch {
    persisted = false;
    // Full storage or a private window: say so once, not on every answer.
    if (was) onSaveFail();
  }
  return persisted;
}

/** Load state from storage; also called when another tab has saved newer progress. */
export function initStore() {
  state = read();
}

/** Called once each time saving starts failing (storage full or blocked). */
export function onSaveError(fn) {
  onSaveFail = fn;
}

/** The storage key, so the app can react when another tab writes to it. */
export const STORE_KEY = KEY;

export const getState = () => state;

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

/**
 * The one level setting (0 all, 1–3), shared by the journey, practice, conversations and grammar.
 * A specific level also becomes the journey's level, so the weekly plan follows it.
 */
export const setLevel = (n) => update((s) => {
  s.level = n;
  if (n && s.journey) s.journey.level = n;
});
export const saveJourney = (journey) => update((s) => { s.journey = journey; });

export function clearAll() {
  const ui = state.ui;
  return update((s) => {
    Object.assign(s, blank(), { ui });
  });
}


/**
 * Words that moved to another topic got new ids (data/terms.json "moved": { old: new }).
 * Carry the learner's stars and review history over to the new ids. Saves only when something changed.
 */
export function migrateIds(moved = {}) {
  const has = (id) => Object.hasOwn(moved, id);
  const idOf = (key) => key.slice(0, key.lastIndexOf(':'));
  if (!state.starred.some(has) && !Object.keys(state.cards).some((k) => has(idOf(k)))) return;
  update((s) => {
    s.starred = [...new Set(s.starred.map((id) => moved[id] ?? id))];
    s.cards = Object.fromEntries(Object.entries(s.cards).map(([key, card]) => {
      const id = idOf(key);
      return [has(id) ? moved[id] + key.slice(id.length) : key, card];
    }));
  });
}

export function recordReview(termId, lang, grade, day) {
  return update((s) => {
    const key = cardKey(termId, lang);
    s.cards[key] = nextCard(s.cards[key], grade, day);
    s.days[day] = (s.days[day] ?? 0) + 1;
  });
}

const sameWord = (lang, word) => (x) => x.lang === lang && x.word === word;
export const isSaved = (lang, word) => state.saved.some(sameWord(lang, word));

/** Save or unsave a dictionary word. Returns true when it is now saved. */
export function toggleSaved(lang, word, gist = '') {
  let on = false;
  update((s) => {
    const i = s.saved.findIndex(sameWord(lang, word));
    if (i >= 0) s.saved.splice(i, 1);
    else { s.saved.unshift({ lang, word, gist, added: Date.now(), seen: 0, right: 0 }); on = true; }
  });
  return on;
}

/** Record a flashcard answer for a saved dictionary word. */
export function gradeSaved(lang, word, knew) {
  update((s) => {
    const item = s.saved.find(sameWord(lang, word));
    if (!item) return;
    item.seen += 1;
    if (knew) item.right += 1;
    item.last = Date.now();
  });
}

/** Record a lesson quiz result; keeps the best score. */
export function recordLesson(id, right, total) {
  update((s) => {
    const prev = s.lessons[id];
    s.lessons[id] = { best: Math.max(prev?.best ?? 0, right), total, last: Date.now() };
  });
}

/** Star many words in one save (the "keep all" button), instead of one write per word. */
export function starMany(ids) {
  update((s) => {
    const have = new Set(s.starred);
    for (const id of ids) if (!have.has(id)) { s.starred.push(id); have.add(id); }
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
