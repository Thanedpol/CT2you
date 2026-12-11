// Glossary: one page to find words and keep them.
// "Search" covers the curated glossary (any language, filter by topic and level, practise the list)
// or the big dictionary; "My words" lists what was kept and practises it.
// Glossary words are kept with the star (state.starred); dictionary words in state.saved, practised as flashcards here.

import { esc, shuffle, LANG_ATTR } from '../util.js';
import { t, label } from '../i18n.js';
import { searchTerms, groupedDomains, domainById, LANG_CODES } from '../data.js';
import { ICON, termBlock, meaningText, speakBtn, starBtn, domainTag, langLabel, toast } from '../components.js';
import { getState, toggleSaved, isSaved, gradeSaved, starMany } from '../store.js';
import { search as dictSearch, lookup, gist, thaiOf, readingOf } from '../dict.js';
import { startSession } from './practice.js';

const DICT_LANGS = ['en', 'zh', 'ja'];
const PAGE = 40;
// show: the language words are listed in (null = the journey's target language).
const ui = { tab: 'find', scope: 'glossary', q: '', domain: 'all', level: 0, show: null, dlang: 'en', limit: PAGE };
let cards = null;      // flashcard run over kept dictionary words
let token = 0;
let debounce = 0;

/** Open the glossary on one topic (used by the home page's topic list). */
export function showDomain(id) {
  Object.assign(ui, { tab: 'find', scope: 'glossary', q: '', level: 0, domain: id, limit: PAGE });
  cards = null;
}

export function onLeave() {
  clearTimeout(debounce);
  token++;
  cards = null;
}

export function render(el, ctx) {
  const s = getState();
  const mineCount = s.starred.length + s.saved.length;
  el.innerHTML = `
    <header class="view-head">
      <h1>${esc(t('glo.title'))}</h1>
      <p class="lead">${esc(t('glo.lead', { n: ctx.db.terms.length, d: ctx.db.domains.length }))}</p>
    </header>
    <div class="seg words-tabs" role="group" aria-label="${esc(t('glo.title'))}">
      <button type="button" data-tab="find" aria-pressed="${ui.tab === 'find'}">${ICON.search}<span>${esc(t('words.find'))}</span></button>
      <button type="button" data-tab="mine" aria-pressed="${ui.tab === 'mine'}">${ICON.star}<span>${esc(t('words.mine', { n: mineCount }))}</span></button>
    </div>
    <div id="w-body"></div>`;
  const body = el.querySelector('#w-body');
  if (ui.tab === 'find') renderFind(body, ctx);
  else if (cards) renderCards(body, ctx);
  else renderMine(body, ctx);

  el.onclick = (e) => onClick(e, el, ctx);
  el.oninput = (e) => {
    if (e.target.id !== 'wq') return;
    ui.q = e.target.value;
    ui.limit = PAGE;
    clearTimeout(debounce);
    debounce = setTimeout(() => drawResults(el.querySelector('#w-results'), ctx), ui.scope === 'dict' ? 200 : 60);
  };
  el.onchange = (e) => {
    if (e.target.id === 'wdomain') ui.domain = e.target.value;
    else if (e.target.id === 'wlevel') ui.level = Number(e.target.value);
    else return;
    ui.limit = PAGE;
    drawResults(el.querySelector('#w-results'), ctx);
  };
}

const showLang = (ctx) => ui.show ?? ctx.journey.target;

// ---------- search ----------

function renderFind(box, ctx) {
  const { db } = ctx;
  const show = showLang(ctx);
  box.innerHTML = `
    <div class="words-bar">
      <div class="seg seg-sm" role="group" aria-label="${esc(t('words.scope'))}">
        <button type="button" data-scope="glossary" aria-pressed="${ui.scope === 'glossary'}">${esc(t('words.scopeGlossary'))}</button>
        <button type="button" data-scope="dict" aria-pressed="${ui.scope === 'dict'}">${esc(t('words.scopeDict'))}</button>
      </div>
      <div class="seg seg-sm" role="group" aria-label="${esc(ui.scope === 'dict' ? t('dict.which') : t('glo.showAs'))}">
        ${ui.scope === 'dict'
          ? DICT_LANGS.map((l) => `<button type="button" data-dlang="${l}" aria-pressed="${l === ui.dlang}">${esc(t(`dict.lang.${l}`))}</button>`).join('')
          : LANG_CODES.map((l) => `<button type="button" data-show="${l}" aria-pressed="${l === show}">${esc(langLabel(l))}</button>`).join('')}
      </div>
    </div>
    <div class="filters ${ui.scope === 'glossary' ? 'filters-words' : 'filters-1'}">
      <label class="search">
        <span class="sr">${esc(t('glo.searchLabel'))}</span>
        ${ICON.search}
        <input id="wq" class="input" type="search" autocomplete="off" spellcheck="false" value="${esc(ui.q)}"
          placeholder="${esc(ui.scope === 'glossary' ? t('glo.search') : t(`dict.ph.${ui.dlang}`))}">
      </label>
      ${ui.scope === 'glossary' ? `
        <label>
          <span class="sr">${esc(t('glo.domains'))}</span>
          <select id="wdomain" class="input">
            <option value="all">${esc(t('glo.all'))} (${db.terms.length})</option>
            ${groupedDomains().map((g) => `<optgroup label="${esc(label(g.label) || t('glo.domains'))}">${g.domains.map((d) => `<option value="${esc(d.id)}" ${ui.domain === d.id ? 'selected' : ''}>${esc(label(d.label))} (${(db.byDomain[d.id] ?? []).length})</option>`).join('')}</optgroup>`).join('')}
          </select>
        </label>
        <label>
          <span class="sr">${esc(t('glo.level'))}</span>
          <select id="wlevel" class="input">
            ${[0, 1, 2, 3].map((n) => `<option value="${n}" ${ui.level === n ? 'selected' : ''}>${esc(t(`level.${n}`))}</option>`).join('')}
          </select>
        </label>` : ''}
    </div>
    <div id="w-results" aria-live="polite"></div>`;
  drawResults(box.querySelector('#w-results'), ctx);
}

function glossaryList() {
  return searchTerms({ q: ui.q, domain: ui.domain, level: ui.level });
}

async function drawResults(box, ctx) {
  if (!box) return;
  if (ui.scope === 'glossary') return drawGlossary(box, ctx);
  const my = ++token;
  const q = ui.q.trim();
  if (!q) {
    box.innerHTML = `<p class="muted words-empty">${esc(t('words.dictStart'))}</p>`;
    return;
  }
  box.innerHTML = `<p class="loading">${esc(t('dict.searching'))}</p>`;
  try {
    const hits = await dictSearch(ui.dlang, q);
    const rows = await Promise.all(hits.map(async (h) => {
      const entry = await lookup(h.lang, h.word);
      return { ...h, gist: gist(h.lang, entry), th: thaiOf(h.lang, entry, 3).join(', '), reading: readingOf(h.lang, entry) };
    }));
    if (my !== token) return;
    box.innerHTML = rows.length ? `
      <ul class="dict-hits plain">
        ${rows.map((h) => `
          <li class="word-row">
            <a class="dict-hit" href="#dict/${h.lang}/${encodeURIComponent(h.word)}">
              <span class="hw" lang="${LANG_ATTR[h.lang]}">${esc(h.word)}</span>
              ${h.reading && h.reading !== h.word ? `<span class="reading">${esc(h.reading)}</span>` : ''}
              ${h.th ? `<span class="via" lang="th">${esc(h.th)}</span>` : ''}
              <span class="gist">${esc(h.gist)}</span>
            </a>
            ${saveBtn(h.lang, h.word, h.th ? `${h.th} · ${h.gist}` : h.gist)}
          </li>`).join('')}
      </ul>` : `<div class="empty"><h2>${esc(t('dict.empty', { q }))}</h2><p>${esc(t('dict.emptyHint'))}</p></div>`;
  } catch {
    if (my === token) box.innerHTML = `<div class="empty"><h2>${esc(t('dict.offsite'))}</h2><p>${esc(t('words.dictMissing'))}</p></div>`;
  }
}

function saveBtn(lang, word, g) {
  const on = isSaved(lang, word);
  return `<button type="button" class="icon-btn" data-save="${esc(word)}" data-lang="${lang}" data-gist="${esc(g)}" aria-pressed="${on}" aria-label="${esc(t(on ? 'words.unsave' : 'words.save', { word }))}">${ICON.star}</button>`;
}

/** Heading over the list: the search, else the chosen topic, so it follows every filter change. */
function resultsTitle() {
  const q = ui.q.trim();
  if (q) return t('glo.resultsFor', { q });
  return ui.domain === 'all' ? t('glo.all') : label(domainById(ui.domain)?.label);
}

function resultsSub(n) {
  const parts = [t('glo.count', { n })];
  if (ui.q.trim() && ui.domain !== 'all') parts.push(label(domainById(ui.domain)?.label));
  if (ui.level) parts.push(t(`level.${ui.level}`));
  return parts.join(' · ');
}

function termRow(term, show, ctx) {
  return `
    <li class="term-row">
      <button type="button" class="term-main" data-open="${esc(term.id)}" data-show-lang="${show}">
        ${termBlock(term, show, ctx.journey.native, 'md')}
        <span class="meaning">${meaningText(term, show, ctx.journey.native)}</span>
      </button>
      <div class="row-side">${domainTag(term.domain)}${speakBtn(term, show)}${starBtn(term)}</div>
    </li>`;
}

function drawGlossary(box, ctx) {
  const list = glossaryList();
  const show = showLang(ctx);
  if (!list.length) {
    box.innerHTML = `
      <div class="empty">
        <h2>${esc(t('glo.empty', { q: ui.q || '…' }))}</h2>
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
      <div class="btn-row">
        <button type="button" class="btn" data-act="save-all">${ICON.star}<span>${esc(t('words.saveAll'))}</span></button>
        <button type="button" class="btn btn-green" data-act="practise-results">${esc(t('words.practiseResults', { n: Math.min(list.length, 20) }))}</button>
      </div>
    </div>
    <ul class="terms">${list.slice(0, ui.limit).map((term) => termRow(term, show, ctx)).join('')}</ul>
    ${list.length > ui.limit ? `<div class="more-row"><button type="button" class="btn" data-act="more">${esc(t('glo.more', { n: Math.min(PAGE, list.length - ui.limit), left: list.length - ui.limit }))}</button></div>` : ''}`;
}

// ---------- my words ----------

function renderMine(box, ctx) {
  const s = getState();
  const starred = s.starred.map((id) => ctx.db.byId.get(id)).filter(Boolean);
  const show = showLang(ctx);
  if (!starred.length && !s.saved.length) {
    box.innerHTML = `
      <div class="empty">
        <h2>${esc(t('words.mineEmpty'))}</h2>
        <p>${esc(t('words.mineEmptyHelp'))}</p>
        <button type="button" class="btn btn-primary" data-tab="find">${esc(t('words.find'))}</button>
      </div>`;
    return;
  }
  box.innerHTML = `
    ${starred.length ? `
      <section class="mine-block">
        <div class="results-head">
          <div>
            <h2 class="results-title">${esc(t('words.mineGlossary'))}</h2>
            <p class="results-sub">${esc(t('glo.count', { n: starred.length }))}</p>
          </div>
          <button type="button" class="btn btn-green" data-act="practise-starred">${esc(t('words.practiseSaved'))}</button>
        </div>
        <ul class="terms">${starred.map((term) => termRow(term, show, ctx)).join('')}</ul>
      </section>` : ''}
    ${s.saved.length ? `
      <section class="mine-block">
        <div class="results-head">
          <div>
            <h2 class="results-title">${esc(t('words.mineDict'))}</h2>
            <p class="results-sub">${esc(t('glo.count', { n: s.saved.length }))}</p>
          </div>
          <button type="button" class="btn btn-green" data-act="cards">${esc(t('words.flashcards'))}</button>
        </div>
        <ul class="dict-hits plain">
          ${s.saved.map((x) => `
            <li class="word-row">
              <a class="dict-hit" href="#dict/${x.lang}/${encodeURIComponent(x.word)}">
                <span class="hw" lang="${LANG_ATTR[x.lang]}">${esc(x.word)}</span>
                <span class="via">${esc(langLabel(x.lang))}${x.seen ? ` · ${esc(t('words.score', { right: x.right, seen: x.seen }))}` : ''}</span>
                <span class="gist">${esc(x.gist)}</span>
              </a>
              ${saveBtn(x.lang, x.word, x.gist)}
            </li>`).join('')}
        </ul>
      </section>` : ''}`;
}

// ---------- flashcards for kept dictionary words ----------

function startCards() {
  const s = getState();
  // Words answered wrong most often come first, then the rest at random.
  const order = shuffle(s.saved).sort((a, b) => (a.right / (a.seen || 1)) - (b.right / (b.seen || 1)));
  cards = { list: order.slice(0, 20), i: 0, flipped: false, knew: 0 };
}

function renderCards(box) {
  const c = cards;
  if (c.i >= c.list.length) {
    box.innerHTML = `
      <div class="talk-done">
        <h2>${esc(t('words.cardsDone'))}</h2>
        <p>${esc(t('words.cardsScore', { right: c.knew, n: c.list.length }))}</p>
        <div class="btn-row">
          <button type="button" class="btn btn-primary" data-act="cards" data-autofocus>${esc(t('talk.again'))}</button>
          <button type="button" class="btn" data-act="cards-stop">${esc(t('words.backToList'))}</button>
        </div>
      </div>`;
    return;
  }
  const x = c.list[c.i];
  box.innerHTML = `
    <div class="flash">
      <p class="flash-count">${esc(t('words.cardOf', { i: c.i + 1, n: c.list.length }))}</p>
      <div class="flash-card">
        <p class="flash-word" lang="${LANG_ATTR[x.lang]}">${esc(x.word)}</p>
        <button type="button" class="icon-btn" data-speak-text="${esc(x.word)}" data-lang="${x.lang}" aria-label="${esc(t('a11y.listen', { word: x.word }))}">${ICON.speaker}</button>
        ${c.flipped ? `<div class="flash-back" id="flash-back">${esc(x.gist)}</div>` : ''}
      </div>
      <div class="btn-row flash-actions">
        ${c.flipped ? `
          <button type="button" class="btn" data-act="card-again">${esc(t('words.notYet'))}</button>
          <button type="button" class="btn btn-primary" data-act="card-knew" data-autofocus>${esc(t('words.knew'))}</button>
          <a class="btn btn-ghost" href="#dict/${x.lang}/${encodeURIComponent(x.word)}">${esc(t('words.openDict'))}</a>` : `
          <button type="button" class="btn btn-primary" data-act="card-flip" data-autofocus>${esc(t('card.reveal'))}</button>`}
        <button type="button" class="btn btn-ghost" data-act="cards-stop">${esc(t('words.backToList'))}</button>
      </div>
    </div>`;
  // Fill in a fuller meaning from the dictionary when the card is turned.
  if (c.flipped) {
    lookup(x.lang, x.word).then((entry) => {
      const back = box.querySelector('#flash-back');
      if (!back || !entry) return;
      const thai = thaiOf(x.lang, entry);
      back.innerHTML = `${thai.length ? `<p class="flash-th" lang="th">${esc(thai.join(', '))}</p>` : ''}<p lang="en">${esc(gist(x.lang, entry))}</p>`;
    }).catch(() => {});
  }
}

// ---------- events ----------

function onClick(e, el, ctx) {
  const tab = e.target.closest('[data-tab]');
  if (tab) { ui.tab = tab.dataset.tab; cards = null; ctx.rerender(); return; }
  const scope = e.target.closest('[data-scope]');
  if (scope) { ui.scope = scope.dataset.scope; ui.limit = PAGE; ctx.rerender(); el.querySelector('#wq')?.focus(); return; }
  const dl = e.target.closest('[data-dlang]');
  if (dl) { ui.dlang = dl.dataset.dlang; ctx.rerender(); el.querySelector('#wq')?.focus(); return; }
  const showBtn = e.target.closest('[data-show]');
  if (showBtn) {
    ui.show = showBtn.dataset.show;
    el.querySelectorAll('[data-show]').forEach((b) => b.setAttribute('aria-pressed', String(b === showBtn)));
    drawGlossary(el.querySelector('#w-results'), ctx);
    return;
  }
  const sv = e.target.closest('[data-save]');
  if (sv) {
    const on = toggleSaved(sv.dataset.lang, sv.dataset.save, sv.dataset.gist);
    sv.setAttribute('aria-pressed', String(on));
    toast(on ? t('toast.starOn') : t('toast.starOff'));
    if (ui.tab === 'mine') ctx.rerender();
    else updateMineCount(el);
    return;
  }
  if (e.target.closest('[data-star]')) {
    // The global handler toggles the star; refresh counts after it runs.
    setTimeout(() => (ui.tab === 'mine' ? ctx.rerender() : updateMineCount(el)), 0);
    return;
  }
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  if (act === 'more') { ui.limit += PAGE; drawGlossary(el.querySelector('#w-results'), ctx); }
  if (act === 'clear') { Object.assign(ui, { q: '', domain: 'all', level: 0, limit: PAGE }); ctx.rerender(); }
  if (act === 'practise-results') startSession(ctx, { ids: glossaryList().map((x) => x.id) });
  if (act === 'practise-starred') startSession(ctx, { ids: getState().starred });
  if (act === 'save-all') {
    const s = getState();
    const add = glossaryList().filter((x) => !s.starred.includes(x.id)).slice(0, 100);
    if (!add.length) { toast(t('words.allSaved')); return; }
    starMany(add.map((x) => x.id));
    toast(t('words.savedN', { n: add.length }));
    ctx.rerender();
  }
  if (act === 'cards') { startCards(); ctx.rerender(); }
  if (act === 'cards-stop') { cards = null; ctx.rerender(); }
  if (act === 'card-flip') { cards.flipped = true; ctx.rerender(); }
  if (act === 'card-knew' || act === 'card-again') {
    const x = cards.list[cards.i];
    const knew = act === 'card-knew';
    gradeSaved(x.lang, x.word, knew);
    if (knew) cards.knew += 1;
    cards.i += 1;
    cards.flipped = false;
    ctx.rerender();
  }
}

function updateMineCount(el) {
  const s = getState();
  const tabBtn = el.querySelector('[data-tab="mine"] span');
  if (tabBtn) tabBtn.textContent = t('words.mine', { n: s.starred.length + s.saved.length });
}
