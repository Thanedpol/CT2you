// Spaced repetition and journey planning. Pure functions: no DOM, no storage.

import { addDays, daysBetween, shuffle } from './util.js';

/** Days until the next review for each Leitner box. */
export const INTERVALS = [0, 1, 2, 4, 7, 15, 30];
export const MAX_BOX = INTERVALS.length - 1;
export const MASTERED_BOX = 4;
export const GRADE = Object.freeze({ AGAIN: 0, GOOD: 1, EASY: 2 });

export const MINUTE_OPTIONS = [5, 10, 20, 30];
const NEW_PER_DAY = { 5: 5, 10: 8, 20: 12, 30: 16 };
export const dailyNew = (minutes) => NEW_PER_DAY[minutes] ?? 8;
export const estimateMinutes = (count) => Math.max(1, Math.round(count * 0.6));

export const cardKey = (termId, lang) => `${termId}:${lang}`;

/** Return the next state of a card after a grade. Never mutates the input. */
export function nextCard(card, grade, day) {
  const c = card ? { ...card } : { box: 0, seen: 0, right: 0 };
  c.seen += 1;
  if (grade === GRADE.AGAIN) {
    c.box = 1;
  } else {
    c.box = grade === GRADE.EASY ? Math.min(MAX_BOX, c.box + 1) : Math.max(1, c.box);
    c.right += 1;
  }
  c.due = addDays(day, INTERVALS[c.box]);
  c.last = day;
  return c;
}

export const isDue = (card, day) => Boolean(card && card.due <= day);
export const isMastered = (card) => Boolean(card && card.box >= MASTERED_BOX);

/** Four weekly themes built from the learner's chosen topics and level. */
export function planWeeks(journey) {
  const d = journey.domains.length ? journey.domains : ['daily'];
  const n = d.length;
  return [0, 1, 2, 3].map((i) => {
    const focus = [d[(2 * i) % n]];
    const second = d[(2 * i + 1) % n];
    if (n > 1 && second !== focus[0]) focus.push(second);
    return { focus, level: i < 2 ? journey.level : Math.min(3, journey.level + 1) };
  });
}

/** Where today sits on the journey: day number, 28-day round and week index. */
export function dayInfo(journey, day) {
  const n = Math.max(0, daysBetween(journey.start, day));
  const cycle = Math.floor(n / 28) + 1;
  return {
    dayN: n + 1,
    cycle,
    week: Math.floor((n % 28) / 7),
    cycleStart: addDays(journey.start, (cycle - 1) * 28),
  };
}

export function streak(days, day) {
  let d = days[day] ? day : addDays(day, -1);
  let count = 0;
  while (days[d]) {
    count += 1;
    d = addDays(d, -1);
  }
  return count;
}

const METHOD_KIND = { read: 'card', listen: 'choice', write: 'type', speak: 'speak' };

/** Exercise kinds the learner will get, given their methods and what this browser can do. */
export function kindsFor(methods, canSpeak) {
  const kinds = methods
    .map((m) => METHOD_KIND[m])
    .filter((k) => k && (k !== 'speak' || canSpeak));
  return kinds.length ? kinds : ['card'];
}

/**
 * Build one practice set.
 * Order of priority: cards due for review, then unseen words ranked by
 * starred > this week's focus > other chosen topics > everything else, easier first.
 * level (1–3) keeps only words of that level; 0 means every level. A chosen list (ids) ignores it.
 */
export function buildSession({ terms, journey, cards, starred, day, domain = null, ids = null, level = 0, canSpeak = false }) {
  const lang = journey.target;
  const cardOf = (t) => cards[cardKey(t.id, lang)];
  const kinds = kindsFor(journey.methods, canSpeak);

  if (ids) {
    // A chosen list (search results or "My words"): up to 20 of them, new ones as cards first.
    const wanted = new Set(ids);
    const picked = shuffle(terms.filter((t) => wanted.has(t.id))).slice(0, 20);
    const items = picked.map((term, i) => {
      const isNew = !cardOf(term);
      return { term, isNew, kind: isNew ? 'card' : kinds[i % kinds.length] };
    });
    return { items, extra: false, counts: { fresh: items.filter((x) => x.isNew).length, due: 0 } };
  }

  const pool = terms.filter((t) => (!domain || t.domain === domain) && (!level || t.level === level));
  const nNew = dailyNew(journey.minutes);

  const due = pool
    .filter((t) => isDue(cardOf(t), day))
    .sort((a, b) => cardOf(a).due.localeCompare(cardOf(b).due))
    .slice(0, nNew * 2);

  const unseen = pool.filter((t) => !cardOf(t));
  let rank;
  if (domain) {
    rank = () => 0;
  } else {
    const week = planWeeks(journey)[dayInfo(journey, day).week];
    const starredSet = new Set(starred);
    rank = (t) =>
      (starredSet.has(t.id) ? 0 : 10) +
      (week.focus.includes(t.domain) ? 0 : journey.domains.includes(t.domain) ? 3 : 6) +
      (t.level <= week.level ? 0 : 2);
  }
  const fresh = unseen
    .sort((a, b) => rank(a) - rank(b) || a.level - b.level || a.id.localeCompare(b.id))
    .slice(0, nNew);

  let items = [
    ...due.map((term) => ({ term, isNew: false })),
    ...fresh.map((term) => ({ term, isNew: true })),
  ];
  let extra = false;
  if (!items.length) {
    // Everything is done for today: offer a short extra review of seen words.
    items = shuffle(pool.filter((t) => cardOf(t))).slice(0, 8).map((term) => ({ term, isNew: false }));
    extra = true;
  }

  items = shuffle(items).map((item, i) => ({
    ...item,
    kind: item.isNew ? 'card' : kinds[i % kinds.length],
  }));
  return { items, extra, counts: { fresh: fresh.length, due: due.length } };
}
