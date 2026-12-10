// Glossary: search across all four languages, filter by topic and level, open any word.

import { esc } from '../util.js';
import { t, label } from '../i18n.js';
import { searchTerms, LANG_CODES } from '../data.js';
import { ICON, termBlock, meaningText, speakBtn, starBtn, domainTag, langLabel } from '../components.js';
import { startSession } from './practice.js';

const filters = { q: '', domain: 'all', level: 0, show: null };

/** Open the glossary on one topic (used by the home page). */
export function showDomain(id) {
  filters.q = '';
  filters.level = 0;
  filters.domain = id;
}

export function render(el, ctx) {
  const { db, journey: j } = ctx;
  const show = filters.show ?? j.target;

  el.innerHTML = `
    <header class="view-head">
      <h1>${esc(t('glo.title'))}</h1>
      <p class="lead">${esc(t('glo.lead', { n: db.terms.length, d: db.domains.length }))}</p>
    </header>
    <div class="filters">
      <label class="search">
        <span class="sr">${esc(t('glo.searchLabel'))}</span>
        ${ICON.search}
        <input id="gq" class="input" type="search" autocomplete="off" spellcheck="false" placeholder="${esc(t('glo.search'))}" value="${esc(filters.q)}">
      </label>
      <div class="seg" role="group" aria-label="${esc(t('glo.showAs'))}">
        ${LANG_CODES.map((l) => `<button type="button" data-show="${l}" aria-pressed="${l === show}">${esc(langLabel(l))}</button>`).join('')}
      </div>
      <label>
        <span class="sr">${esc(t('glo.level'))}</span>
        <select id="glevel" class="input">
          ${[0, 1, 2, 3].map((n) => `<option value="${n}" ${filters.level === n ? 'selected' : ''}>${esc(t(`level.${n}`))}</option>`).join('')}
        </select>
      </label>
    </div>
    <div class="chips" role="group" aria-label="${esc(t('glo.domains'))}">
      <button type="button" class="chip" data-domain="all" aria-pressed="${filters.domain === 'all'}">${esc(t('glo.all'))} <span class="count">${db.terms.length}</span></button>
      ${db.domains.map((d) => `<button type="button" class="chip" data-domain="${esc(d.id)}" aria-pressed="${filters.domain === d.id}">${esc(label(d.label))} <span class="count">${(db.byDomain[d.id] ?? []).length}</span></button>`).join('')}
    </div>
    <div id="g-results"></div>`;

  const results = el.querySelector('#g-results');
  const draw = () => drawResults(results, ctx);
  draw();

  el.oninput = (e) => {
    if (e.target.id === 'gq') { filters.q = e.target.value; draw(); }
  };
  el.onchange = (e) => {
    if (e.target.id === 'glevel') { filters.level = Number(e.target.value); draw(); }
  };
  el.onclick = (e) => {
    const chip = e.target.closest('[data-domain]');
    const showBtn = e.target.closest('[data-show]');
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (chip) {
      filters.domain = chip.dataset.domain;
      el.querySelectorAll('[data-domain]').forEach((b) => b.setAttribute('aria-pressed', String(b === chip)));
      draw();
    } else if (showBtn) {
      filters.show = showBtn.dataset.show;
      el.querySelectorAll('[data-show]').forEach((b) => b.setAttribute('aria-pressed', String(b === showBtn)));
      draw();
    } else if (act === 'clear') {
      Object.assign(filters, { q: '', domain: 'all', level: 0 });
      ctx.rerender();
    } else if (act === 'practise-domain') {
      startSession(ctx, { domain: filters.domain });
    }
  };
}

function drawResults(box, ctx) {
  const { journey: j } = ctx;
  const show = filters.show ?? j.target;
  const list = searchTerms(filters);
  if (!list.length) {
    box.innerHTML = `
      <div class="empty">
        <h2>${esc(t('glo.empty', { q: filters.q || '…' }))}</h2>
        <p>${esc(t('glo.emptyHint'))}</p>
        <button type="button" class="btn" data-act="clear">${esc(t('glo.clear'))}</button>
      </div>`;
    return;
  }
  box.innerHTML = `
    <div class="results-head">
      <span>${esc(t('glo.count', { n: list.length }))}</span>
      ${filters.domain !== 'all' ? `<button type="button" class="btn btn-green" data-act="practise-domain">${esc(t('glo.practice'))}</button>` : ''}
    </div>
    <ul class="terms">${list.map((term) => `
      <li class="term-row">
        <button type="button" class="term-main" data-open="${esc(term.id)}" data-show-lang="${show}">
          ${termBlock(term, show, j.native, 'md')}
          <span class="meaning">${meaningText(term, show, j.native)}</span>
        </button>
        <div class="row-side">${domainTag(term.domain)}${speakBtn(term, show)}${starBtn(term)}</div>
      </li>`).join('')}</ul>`;
}
