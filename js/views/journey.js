// Custom journey wizard: native language, target, goal, topics, level (with a quick check),
// daily time and practice types, then a summary with a 4-week plan.
//
// Journey shape saved to the store:
// { native, target, goal, domains: string[], level: 1|2|3, minutes, methods: string[], start: "YYYY-MM-DD" }

import { esc, today } from '../util.js';
import { t, label, getUi } from '../i18n.js';
import { getState, saveJourney, clearAll } from '../store.js';
import { LANG_CODES, domainById, groupedDomains } from '../data.js';
import { planWeeks, dailyNew, MINUTE_OPTIONS } from '../srs.js';
import { canDictate } from '../speech.js';
import { termBlock, langLabel, toast } from '../components.js';

const STEPS = ['native', 'target', 'goal', 'domains', 'level', 'time', 'summary'];
const QUESTION_STEPS = STEPS.length - 1;
const GOALS = ['work', 'exam', 'travel', 'research', 'news', 'everyday'];
const GOAL_DOMAINS = {
  work: ['business', 'jobs', 'daily'],
  exam: ['daily', 'school', 'science'],
  travel: ['travel', 'food', 'places'],
  research: ['science', 'ai', 'medicine'],
  news: ['news', 'people', 'society'],
  everyday: ['daily', 'food', 'feelings'],
};
const METHODS = ['read', 'listen', 'write', 'speak'];

let draft = null;
let step = 0;
let placement = null;     // null, or { known: Set<termId> }
let confirmClear = false;
let focusHeading = false;

function freshDraft() {
  const native = getUi() === 'th' ? 'th' : 'en';
  return { native, target: native === 'th' ? 'en' : 'th', goal: null, domains: [], level: 1, minutes: 10, methods: ['read', 'listen', 'write'] };
}

/** Called by the router each time the view is opened. */
export function onEnter() {
  const saved = getState().journey;
  draft = saved ? { ...saved, domains: [...saved.domains], methods: [...saved.methods] } : freshDraft();
  step = saved ? STEPS.length - 1 : 0;
  placement = null;
  confirmClear = false;
}

const sameList = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

function valid(name) {
  switch (name) {
    case 'native': return LANG_CODES.includes(draft.native);
    case 'target': return LANG_CODES.includes(draft.target) && draft.target !== draft.native;
    case 'goal': return GOALS.includes(draft.goal);
    case 'domains': return draft.domains.length > 0;
    case 'level': return [1, 2, 3].includes(draft.level);
    case 'time': return MINUTE_OPTIONS.includes(draft.minutes) && draft.methods.length > 0;
    default: return STEPS.slice(0, QUESTION_STEPS).every(valid);
  }
}

function goTo(i) {
  step = Math.max(0, Math.min(STEPS.length - 1, i));
  placement = null;
  focusHeading = true;
}

function placementTerms(db) {
  const pick = [];
  for (const lv of [1, 2, 3]) {
    const list = db.terms.filter((x) => x.level === lv).sort((a, b) => a.id.localeCompare(b.id));
    [0, 1, 2].forEach((k) => {
      const term = list[Math.floor((k * list.length) / 3)];
      if (term) pick.push(term);
    });
  }
  return pick;
}

function placementLevel(db) {
  const terms = placementTerms(db);
  const known = (lv) => terms.filter((x) => x.level === lv && placement.known.has(x.id)).length;
  if (known(3) >= 2) return 3;
  if (known(2) >= 2) return 2;
  return 1;
}

const opt = (attr, value, pressed, title, desc = '', big = '') => `
  <button type="button" class="opt" ${attr}="${esc(value)}" aria-pressed="${pressed}">
    ${big ? `<span class="big">${esc(big)}</span>` : ''}
    <strong>${esc(title)}</strong>
    ${desc ? `<span>${esc(desc)}</span>` : ''}
  </button>`;

function stepBody(name, ctx) {
  const { db } = ctx;
  switch (name) {
    case 'native':
      return `<div class="options">${LANG_CODES.map((l) => opt('data-native', l, draft.native === l, langLabel(l), '', db.languages.find((x) => x.code === l)?.native)).join('')}</div>`;
    case 'target':
      return `<div class="options">${LANG_CODES.filter((l) => l !== draft.native).map((l) => opt('data-target', l, draft.target === l, langLabel(l), '', db.languages.find((x) => x.code === l)?.native)).join('')}</div>`;
    case 'goal':
      return `<div class="options">${GOALS.map((g) => opt('data-goal', g, draft.goal === g, t(`goal.${g}`), t(`goal.${g}D`))).join('')}</div>`;
    case 'domains': {
      const rec = GOAL_DOMAINS[draft.goal] ?? [];
      return groupedDomains().map((g) => `
        <fieldset class="chip-group">
          ${g.label ? `<legend>${esc(label(g.label))}</legend>` : `<legend class="sr">${esc(t('j.domains.q'))}</legend>`}
          <div class="chips">${g.domains.map((d) => `
            <button type="button" class="chip" data-toggle-domain="${esc(d.id)}" aria-pressed="${draft.domains.includes(d.id)}">
              ${esc(label(d.label))} <span class="count">${(db.byDomain[d.id] ?? []).length}</span>${rec.includes(d.id) ? ` <span class="rec">${esc(t('j.rec'))}</span>` : ''}
            </button>`).join('')}</div>
        </fieldset>`).join('');
    }
    case 'level': {
      const cards = `<div class="options">${[1, 2, 3].map((n) => opt('data-level', n, draft.level === n, t(`level.${n}`), t(`level.${n}d`))).join('')}</div>`;
      if (!placement) return `${cards}<div><button type="button" class="link-btn" data-act="test">${esc(t('j.test'))}</button></div>`;
      const terms = placementTerms(db);
      const result = placementLevel(db);
      return `${cards}
        <section class="panel placement">
          <p>${esc(t('j.testHelp'))}</p>
          <div class="chips">${terms.map((x) => `
            <button type="button" class="chip" data-known="${esc(x.id)}" aria-pressed="${placement.known.has(x.id)}">${termBlock(x, draft.target, draft.native, 'sm')}</button>`).join('')}</div>
          <div class="btn-row">
            <strong>${esc(t('j.testResult', { level: t(`level.${result}`) }))}</strong>
            <button type="button" class="btn btn-green" data-act="test-apply">${esc(t('j.testApply'))}</button>
          </div>
        </section>`;
    }
    case 'time':
      return `
        <div class="options">${MINUTE_OPTIONS.map((m) => opt('data-minutes', m, draft.minutes === m, t('j.minutes', { m }), t('j.perDay', { n: dailyNew(m) }))).join('')}</div>
        <div class="sub-q">
          <h2>${esc(t('j.methods'))}</h2>
          <div class="chips" role="group" aria-label="${esc(t('j.methods'))}">${METHODS.map((m) => `
            <button type="button" class="chip" data-method="${m}" aria-pressed="${draft.methods.includes(m)}">${esc(t(`method.${m}`))}</button>`).join('')}</div>
          ${draft.methods.includes('speak') && !canDictate() ? `<p class="hint">${esc(t('kind.speakOff'))}</p>` : ''}
        </div>`;
    default:
      return summaryBody(ctx);
  }
}

function summaryBody(ctx) {
  const { db } = ctx;
  const weeks = planWeeks(draft);
  const pool = db.terms.filter((x) => draft.domains.includes(x.domain)).length;
  const row = (k, v, goto) => `<li><span>${esc(t(k))}</span><span>${esc(v)}</span><button type="button" class="link-btn" data-goto="${goto}">${esc(t('j.edit'))}</button></li>`;
  const names = (ids) => ids.map((id) => label(domainById(id)?.label)).join(' · ');
  return `
    <ul class="plan-facts">
      ${row('j.sum.lang', t('j.sum.langV', { target: langLabel(draft.target), native: langLabel(draft.native) }), 1)}
      ${row('j.sum.goal', draft.goal ? t(`goal.${draft.goal}`) : '', 2)}
      ${row('j.sum.domains', names(draft.domains), 3)}
      ${row('j.sum.level', t(`level.${draft.level}`), 4)}
      ${row('j.sum.time', t('j.sum.timeV', { m: draft.minutes, n: dailyNew(draft.minutes) }), 5)}
      ${row('j.sum.methods', draft.methods.map((m) => t(`method.${m}`)).join(' · '), 5)}
    </ul>
    <section class="sub-q">
      <h2>${esc(t('j.sum.weeks'))}</h2>
      <ol class="plan-weeks">${weeks.map((w, i) => `<li><strong>${esc(t('route.week', { n: i + 1 }))}</strong><span>${esc(names(w.focus))}</span><span class="muted">${esc(t(`level.${w.level}`))}</span></li>`).join('')}</ol>
      <p class="muted">${esc(t('j.sum.pool', { n: pool }))}</p>
    </section>`;
}

export function render(el, ctx) {
  if (!draft) onEnter();
  const name = STEPS[step];
  const saved = getState().journey;
  const isSummary = name === 'summary';
  const title = isSummary ? t('j.sum.title') : t(`j.${name}.q`);
  const help = isSummary ? t('j.sum.lead') : t(`j.${name}.help`);
  const progress = Math.round(((step + 1) / STEPS.length) * 100);

  el.innerHTML = `
    <div class="wizard">
      ${saved ? `<p class="banner">${esc(t('j.editing'))}</p>` : ''}
      <div class="wizard-top">
        ${isSummary ? '' : `<p class="step-count">${esc(t('j.step', { n: step + 1, total: QUESTION_STEPS }))}</p>`}
        <div class="bar bar-grad"><span style="width:${progress}%"></span></div>
      </div>
      <div class="view-head">
        <h1 tabindex="-1" ${focusHeading ? 'data-autofocus' : ''}>${esc(title)}</h1>
        <p class="lead">${esc(help)}</p>
      </div>
      ${stepBody(name, ctx)}
      <div class="wizard-nav">
        <button type="button" class="btn" data-act="back" ${step === 0 ? 'hidden' : ''}>${esc(t('j.back'))}</button>
        ${isSummary
          ? `<button type="button" class="btn btn-primary btn-lg" data-act="save" ${valid('summary') ? '' : 'disabled'}>${esc(saved ? t('j.update') : t('j.save'))}</button>`
          : `<button type="button" class="btn btn-primary" data-act="next" ${valid(name) ? '' : 'disabled'}>${esc(t('j.next'))}</button>`}
      </div>
      ${saved && isSummary ? `
        <section class="danger-zone">
          <h2>${esc(t('j.danger'))}</h2>
          <p class="muted">${esc(t('j.dangerHelp'))}</p>
          <div class="btn-row">${confirmClear
            ? `<button type="button" class="btn btn-danger" data-act="clear-confirm">${esc(t('j.clearConfirm'))}</button><button type="button" class="btn btn-ghost" data-act="clear-cancel">${esc(t('j.cancel'))}</button>`
            : `<button type="button" class="btn btn-danger" data-act="clear">${esc(t('j.clear'))}</button>`}</div>
        </section>` : ''}
    </div>`;
  focusHeading = false;

  el.onclick = (e) => onClick(e, ctx);
}

function onClick(e, ctx) {
  const btn = e.target.closest('button');
  if (!btn) return;
  const d = btn.dataset;

  if (d.native) {
    draft.native = d.native;
    if (draft.target === draft.native) draft.target = LANG_CODES.find((l) => l !== draft.native);
  } else if (d.target) {
    draft.target = d.target;
  } else if (d.goal) {
    const prevPreset = GOAL_DOMAINS[draft.goal] ?? [];
    if (!draft.domains.length || sameList(draft.domains, prevPreset)) draft.domains = [...GOAL_DOMAINS[d.goal]];
    draft.goal = d.goal;
  } else if (d.toggleDomain) {
    const i = draft.domains.indexOf(d.toggleDomain);
    if (i >= 0) draft.domains.splice(i, 1);
    else draft.domains.push(d.toggleDomain);
  } else if (d.level) {
    draft.level = Number(d.level);
  } else if (d.known) {
    if (placement.known.has(d.known)) placement.known.delete(d.known);
    else placement.known.add(d.known);
  } else if (d.minutes) {
    draft.minutes = Number(d.minutes);
  } else if (d.method) {
    const i = draft.methods.indexOf(d.method);
    if (i >= 0) draft.methods.splice(i, 1);
    else draft.methods.push(d.method);
  } else if (d.goto) {
    goTo(Number(d.goto));
  } else if (d.act === 'next' && valid(STEPS[step])) {
    goTo(step + 1);
  } else if (d.act === 'back') {
    goTo(step - 1);
  } else if (d.act === 'test') {
    placement = { known: new Set() };
  } else if (d.act === 'test-apply') {
    draft.level = placementLevel(ctx.db);
    placement = null;
  } else if (d.act === 'save') {
    save();
    return;
  } else if (d.act === 'clear') {
    confirmClear = true;
  } else if (d.act === 'clear-cancel') {
    confirmClear = false;
  } else if (d.act === 'clear-confirm') {
    clearAll();
    toast(t('j.cleared'));
    onEnter();
    focusHeading = true;
  } else {
    return;
  }
  ctx.rerender();
}

function save() {
  if (!valid('summary')) return;
  const prev = getState().journey;
  const journey = {
    native: draft.native,
    target: draft.target,
    goal: draft.goal,
    domains: [...draft.domains],
    level: draft.level,
    minutes: draft.minutes,
    methods: [...draft.methods],
    start: prev && prev.target === draft.target ? prev.start : today(),
  };
  const ok = saveJourney(journey);
  toast(ok ? t('j.saved') : t('j.saveFail'));
  location.hash = '#path';
}
