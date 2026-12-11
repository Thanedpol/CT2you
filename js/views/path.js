// "My path": today's set, the 4-week route, progress by topic, words due for review.

import { esc, today, addDays } from '../util.js';
import { t, label } from '../i18n.js';
import { getState } from '../store.js';
import { domainById } from '../data.js';
import { planWeeks, dayInfo, streak, buildSession, cardKey, isMastered, isDue, estimateMinutes } from '../srs.js';
import { termBlock, meaningText, speakBtn, langLabel } from '../components.js';
import { startSession } from './practice.js';

const domainName = (id) => label(domainById(id)?.label);

export function render(el, ctx) {
  const { db, journey: j, isDemo } = ctx;
  const s = getState();
  const day = today();
  const lang = j.target;
  const info = dayInfo(j, day);
  const weeks = planWeeks(j);
  const week = weeks[info.week];
  const cardOf = (term) => s.cards[cardKey(term.id, lang)];

  const seen = db.terms.filter((term) => cardOf(term));
  const mastered = seen.filter((term) => isMastered(cardOf(term)));
  const due = seen.filter((term) => isDue(cardOf(term), day));
  const plan = buildSession({ terms: db.terms, journey: j, cards: s.cards, starred: s.starred, day, level: s.level, canSpeak: ctx.canDictate() });
  // Practised this language today (days[] counts every language).
  const practisedToday = seen.some((term) => cardOf(term).last === day);
  const total = plan.counts.fresh + plan.counts.due;

  el.innerHTML = `
    ${isDemo ? `<div class="banner"><p>${esc(t('demo.text'))}</p><a class="btn btn-primary" href="#journey">${esc(t('demo.cta'))}</a></div>` : ''}

    <section class="today">
      <div class="today-head">
        <h1>${esc(t('path.title', { lang: langLabel(lang), n: info.dayN }))}${info.cycle > 1 ? ` <span>${esc(t('path.cycle', { n: info.cycle }))}</span>` : ''}</h1>
        <p class="lead">${esc(t('path.focus', { list: week.focus.map(domainName).join(' · ') }))}${isDemo ? '' : ` <a class="edit-link" href="#journey">${esc(t('path.edit'))}</a>`}</p>
        <p class="facts">
          <span><b>${streak(s.days, day)}</b>${esc(t('fact.streak'))}</span>
          <span><b>${seen.length}</b>${esc(t('fact.learned'))}</span>
          <span><b>${mastered.length}</b>${esc(t('fact.mastered'))}</span>
        </p>
      </div>
      <div class="panel today-card">
        <div class="today-nums">
          <div><b>${plan.counts.fresh}</b><span>${esc(t('today.new'))}</span></div>
          <div><b>${plan.counts.due}</b><span>${esc(t('today.review'))}</span></div>
          <div><b>${estimateMinutes(total || plan.items.length)}</b><span>${esc(t('today.minutes'))}</span></div>
        </div>
        ${practisedToday ? `<p class="done-note">${esc(t('today.done'))}</p>` : ''}
        <button type="button" class="btn btn-primary btn-lg" data-start ${plan.items.length ? '' : 'disabled'}>
          ${esc(practisedToday || plan.extra ? t('today.more') : t('today.start'))}
        </button>
      </div>
    </section>

    <section class="panel route" aria-labelledby="route-h">
      <div class="route-head">
        <h2 id="route-h">${esc(t('route.title'))}</h2>
        <ul class="legend">
          <li><i class="l-done"></i>${esc(t('st.done'))}</li>
          <li><i class="l-today"></i>${esc(t('st.today'))}</li>
          <li><i class="l-missed"></i>${esc(t('st.missed'))}</li>
        </ul>
      </div>
      <ol class="weeks">${weeks.map((w, wi) => weekRow(w, wi, info, day, s.days)).join('')}</ol>
    </section>

    <div class="grid-2">
      <section class="panel" aria-labelledby="dom-h">
        <h2 id="dom-h">${esc(t('dom.title'))}</h2>
        <ul class="dom-list">${j.domains.map((d) => domainRow(d, db, cardOf)).join('')}</ul>
        <p class="muted" style="margin-top:14px;font-size:14px">${esc(t('dom.legend'))}</p>
      </section>
      <section class="panel" aria-labelledby="rev-h">
        <h2 id="rev-h">${esc(t('review.title'))}</h2>
        ${due.length ? `<ul class="review-list">${due.slice(0, 6).map((term) => `
          <li>
            <button type="button" class="term-btn" data-open="${esc(term.id)}">
              ${termBlock(term, lang, j.native, 'sm')}
              <span class="meaning">${meaningText(term, lang, j.native)}</span>
            </button>
            ${speakBtn(term, lang)}
          </li>`).join('')}</ul>` : `<p class="muted">${esc(t('review.empty'))}</p>`}
      </section>
    </div>`;

  el.onclick = (e) => {
    if (e.target.closest('[data-start]')) startSession(ctx);
  };
}

function weekRow(w, wi, info, day, days) {
  const current = wi === info.week;
  const past = wi < info.week;
  const stations = Array.from({ length: 7 }, (_, di) => {
    const n = wi * 7 + di + 1;
    const date = addDays(info.cycleStart, n - 1);
    let state = date < day ? 'missed' : 'next';
    if (days[date]) state = 'done';
    const cls = `st st-${state}${date === day ? ' st-today' : ''}`;
    const sr = date === day ? t('st.today') : t(`st.${state}`);
    return `<li class="${cls}"><b aria-hidden="true">${n}</b><span class="sr">${esc(date)} ${esc(sr)}</span></li>`;
  }).join('');
  return `
    <li class="week${current ? ' is-current' : ''}${past ? ' is-past' : ''}">
      <div class="week-label">
        <strong>${esc(t('route.week', { n: wi + 1 }))}</strong>
        <span>${esc(w.focus.map(domainName).join(' · '))}</span>
        <span>${esc(t(`level.${w.level}`))}</span>
      </div>
      <ol class="stations">${stations}</ol>
    </li>`;
}

function domainRow(id, db, cardOf) {
  const list = db.byDomain[id] ?? [];
  const learned = list.filter((term) => cardOf(term)).length;
  const strong = list.filter((term) => isMastered(cardOf(term))).length;
  const pct = (n) => (list.length ? Math.round((n / list.length) * 100) : 0);
  return `
    <li class="dom-row">
      <span>${esc(domainName(id))}</span>
      <span class="bar" role="img" aria-label="${learned}/${list.length}"><span style="width:${pct(learned)}%"></span><span class="mastered" style="width:${pct(strong)}%"></span></span>
      <span class="num">${learned}/${list.length}</span>
    </li>`;
}
