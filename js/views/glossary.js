// Glossary: search across all four languages, filter by topic and level, open any word.

import { esc } from '../util.js';
import { t, label } from '../i18n.js';
import { searchTerms, LANG_CODES, groupedDomains, domainById } from '../data.js';
import { ICON, termBlock, meaningText, speakBtn, starBtn, domainTag, langLabel } from '../components.js';
import { startSession } from './practice.js';

const PAGE = 60;
const filters = { q: '', domain: 'all', level: 0, show: null };
let limit = PAGE;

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
        <span class="sr">${esc(t('glo.domains'))}</span>
        <select id="gdomain" class="input">
          <option value="all" ${filters.domain === 'all' ? 'selected' : ''}>${esc(t('glo.all'))} (${db.terms.length})</option>
          ${groupedDomains().map((g) => `<optgroup label="${esc(label(g.label) || t('glo.domains'))}">${g.domains.map((d) => `<option value="${esc(d.id)}" ${filters.domain === d.id ? 'selected' : ''}>${esc(label(d.label))} (${(db.byDomain[d.id] ?? []).length})</option>`).join('')}</optgroup>`).join('')}
        </select>
      </label>
      <label>
        <span class="sr">${esc(t('glo.level'))}</span>
        <select id="glevel" class="input">
          ${[0, 1, 2, 3].map((n) => `<option value="${n}" ${filters.level === n ? 'selected' : ''}>${esc(t(`level.${n}`))}</option>`).join('')}
        </select>
      </label>
    </div>
    <div id="g-results"></div>`;

  const results = el.querySelector('#g-results');
  // A filter change starts again from the first page.
  const draw = (keepLimit = false) => {
    if (!keepLimit) limit = PAGE;
    drawResults(results, ctx);
  };
  draw();

  el.oninput = (e) => {
    if (e.target.id === 'gq') { filters.q = e.target.value; draw(); }
  };
  el.onchange = (e) => {
    if (e.target.id === 'glevel') { filters.level = Number(e.target.value); draw(); }
    if (e.target.id === 'gdomain') { filters.domain = e.target.value; draw(); }
  };
  el.onclick = (e) => {
    const showBtn = e.target.closest('[data-show]');
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (showBtn) {
      filters.show = showBtn.dataset.show;
      el.querySelectorAll('[data-show]').forEach((b) => b.setAttribute('aria-pressed', String(b === showBtn)));
      draw();
    } else if (act === 'clear') {
      Object.assign(filters, { q: '', domain: 'all', level: 0 });
      ctx.rerender();
    } else if (act === 'more') {
      limit += PAGE;
      draw(true);
    } else if (act === 'practise-domain') {
      // The list on screen is filtered by its own level; practise those words, not the app-wide level.
      startSession(ctx, { domain: filters.domain, level: filters.level });
    }
  };
}

/** Heading over the list: the chosen topic (or all topics, or the search), so it follows every filter change. */
function resultsTitle() {
  const q = filters.q.trim();
  if (q) return t('glo.resultsFor', { q });
  if (filters.domain === 'all') return t('glo.all');
  return label(domainById(filters.domain)?.label);
}

function resultsSub(n) {
  const parts = [t('glo.count', { n })];
  if (filters.q.trim() && filters.domain !== 'all') parts.push(label(domainById(filters.domain)?.label));
  if (filters.level) parts.push(t(`level.${filters.level}`));
  return parts.join(' · ');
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
      <div>
        <h2 class="results-title">${esc(resultsTitle())}</h2>
        <p class="results-sub">${esc(resultsSub(list.length))}</p>
      </div>
      ${filters.domain !== 'all' ? `<button type="button" class="btn btn-green" data-act="practise-domain">${esc(t('glo.practice'))}</button>` : ''}
    </div>
    <ul class="terms">${list.slice(0, limit).map((term) => `
      <li class="term-row">
        <button type="button" class="term-main" data-open="${esc(term.id)}" data-show-lang="${show}">
          ${termBlock(term, show, j.native, 'md')}
          <span class="meaning">${meaningText(term, show, j.native)}</span>
        </button>
        <div class="row-side">${domainTag(term.domain)}${speakBtn(term, show)}${starBtn(term)}</div>
      </li>`).join('')}</ul>
    ${list.length > limit ? `<div class="more-row"><button type="button" class="btn" data-act="more">${esc(t('glo.more', { n: Math.min(PAGE, list.length - limit), left: list.length - limit }))}</button></div>` : ''}`;
}
