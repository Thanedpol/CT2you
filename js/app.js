// Entry point: boot, hash router, header, and click delegation shared by all views.

import { $, $$, esc, today, formatDate } from './util.js';
import { t, setUi, getUi, applyStatic } from './i18n.js';
import { initStore, getState, subscribe, setUiLang, toggleStar, onSaveError, migrateIds, STORE_KEY } from './store.js';
import { loadData, db, newsSources } from './data.js';
import { streak } from './srs.js';
import { initSpeech, speak, canDictate } from './speech.js';
import { initOffline, isOffline } from './offline.js';
import { ICON, openTermDialog, langLabel, toast } from './components.js';
import * as home from './views/home.js';
import * as path from './views/path.js';
import * as practice from './views/practice.js';
import * as glossary from './views/glossary.js';
import * as journey from './views/journey.js';
import * as dict from './views/dict.js';
import * as talk from './views/talk.js';
import * as credits from './views/credits.js';

const ROUTES = { home, path, practice, talk, glossary, dict, journey, credits };
// Old addresses that still arrive from bookmarks: #words became part of #glossary.
const MOVED = { words: 'glossary' };
const DEFAULT_ROUTE = 'home';
let routeName = null;

/** A sample journey so a first-time visitor sees the app working. It is never saved. */
function demoJourney() {
  const th = getUi() === 'th';
  return {
    native: th ? 'th' : 'en',
    target: th ? 'zh' : 'th',
    goal: th ? 'research' : 'travel',
    domains: th ? ['ai', 'science', 'people'] : ['daily', 'food', 'places'],
    level: 1,
    minutes: 10,
    methods: ['read', 'listen', 'write', 'speak'],
    start: today(),
  };
}

function makeCtx() {
  const saved = getState().journey;
  return {
    db: db(),
    journey: saved ?? demoJourney(),
    isDemo: !saved,
    canDictate,
    toast,
    rerender: () => render(false),
  };
}

/** Route from the hash (#name or #name/params). An unknown hash (an in-page anchor) keeps the current view. */
const currentRoute = () => {
  const name = location.hash.slice(1).split('/')[0];
  if (ROUTES[name]) return name;
  return name && routeName ? routeName : DEFAULT_ROUTE;
};

/**
 * A selector that finds "the same control" after a redraw: its id, or its tag plus data-* attributes.
 * Views rebuild their markup on every change, so without this keyboard focus would fall back to <body>.
 */
function focusKey(node, root) {
  if (!node || node === document.body || !root.contains(node)) return null;
  if (node.id) return `#${CSS.escape(node.id)}`;
  const attrs = [...node.attributes].filter((a) => a.name.startsWith('data-') && a.name !== 'data-autofocus');
  if (!attrs.length) return null;
  return node.tagName.toLowerCase() + attrs.map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join('');
}

function render(routeChanged) {
  const name = currentRoute();
  const view = ROUTES[name];
  const el = $('#view');
  const key = routeChanged ? null : focusKey(document.activeElement, el);
  el.onclick = el.oninput = el.onchange = el.onsubmit = null;
  el.className = `${view.fullBleed ? '' : 'wrap '}view view-${name}`;
  try {
    view.render(el, makeCtx());
  } catch (err) {
    // A broken page must still leave a way out, not a screen of dead buttons.
    console.error(err);
    showRenderError(el);
  }
  for (const a of $$('.site-nav a')) {
    if (a.dataset.route === name) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  document.title = `${t(`title.${name}`)} · Thankful`;
  if (routeChanged) window.scrollTo({ top: 0 });
  // Focus: stay on the control the learner just used (a chip, a text field) while it is still there
  // and usable. Move to the view's data-autofocus target when that control is gone or disabled
  // (an answered question: Next takes focus), or when the target is a heading (a new wizard step).
  const kept = key && el.querySelector(key);
  const wanted = el.querySelector('[data-autofocus]');
  const keep = kept && !kept.disabled && !wanted?.matches('h1, h2, h3');
  (keep ? kept : wanted ?? kept)?.focus({ preventScroll: true });
}

function showRenderError(el) {
  el.innerHTML = `
    <div class="empty">
      <h1>${esc(t('state.renderError'))}</h1>
      <p><a class="btn btn-primary" href="#home">${esc(t('state.goHome'))}</a></p>
    </div>`;
}

function onRouteChange() {
  const moved = MOVED[location.hash.slice(1).split('/')[0]];
  if (moved) { history.replaceState(null, '', `#${moved}`); }
  const name = currentRoute();
  const dlg = $('#term-dialog');
  if (dlg?.open) dlg.close();
  if (name === routeName) {
    // Same view with new params (#talk/a to #talk/b): the old page's audio, mic and timers stop,
    // then it redraws scrolled to the top. An in-page anchor (#main): just redraw in place.
    const newParams = location.hash.slice(1).split('/')[0] === name;
    if (newParams) ROUTES[name].onLeave?.();
    render(newParams);
    return;
  }
  ROUTES[routeName]?.onLeave?.();
  routeName = name;
  ROUTES[name].onEnter?.();
  render(true);
}

/** Streak and interface-language buttons; runs after every save, so it stays cheap. */
function updateHeader() {
  const s = getState();
  const n = streak(s.days, today());
  const el = $('#streak');
  el.hidden = n === 0;
  el.innerHTML = n ? `${ICON.pulse}<span>${esc(t('header.streak', { n }))}</span>` : '';
  for (const b of $$('[data-ui]')) b.setAttribute('aria-pressed', String(b.dataset.ui === getUi()));
  const net = $('#net-status');
  net.hidden = !isOffline();
  net.textContent = isOffline() ? t('net.offline') : '';
  net.title = isOffline() ? t('net.offlineHelp') : '';
}

/** Footer word count, date and news sources: only when the data loads or the interface language changes. */
function updateFooter() {
  const data = db();
  if (!data) return;
  $('#footer-note').textContent = t('footer.note', {
    count: data.terms.length,
    date: formatDate(data.updated, getUi() === 'th' ? 'th-TH' : 'en-GB'),
  });
  const sources = newsSources();
  if (sources.length) {
    $('#footer-sources').innerHTML = sources
      .map((x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.outlet)}</a></li>`).join('');
  }
}

function playButton(btn, text, lang, slow) {
  btn.classList.add('is-playing');
  speak(text, lang, { slow })
    .catch(() => toast(t('toast.noVoice', { lang: langLabel(lang) })))
    .finally(() => btn.classList.remove('is-playing'));
}

function onGlobalClick(e) {
  // Skip link: move focus without touching the hash, which drives routing.
  const skip = e.target.closest('.skip');
  if (skip) {
    e.preventDefault();
    $('#main').focus();
    return;
  }
  const ui = e.target.closest('[data-ui]');
  if (ui) {
    setUiLang(ui.dataset.ui);
    setUi(ui.dataset.ui);
    applyStatic();
    updateHeader();
    updateFooter();
    render(false);
    return;
  }
  const data = db();
  if (!data) return;

  const sp = e.target.closest('[data-speak]');
  if (sp) {
    const term = data.byId.get(sp.dataset.speak);
    if (term) playButton(sp, term[sp.dataset.lang].text, sp.dataset.lang, sp.dataset.slow === '1');
    return;
  }
  const spText = e.target.closest('[data-speak-text]');
  if (spText) {
    playButton(spText, spText.dataset.speakText, spText.dataset.lang, false);
    return;
  }
  const star = e.target.closest('[data-star]');
  if (star) {
    const on = toggleStar(star.dataset.star);
    for (const b of $$(`[data-star="${CSS.escape(star.dataset.star)}"]`)) b.setAttribute('aria-pressed', String(on));
    toast(on ? t('toast.starOn') : t('toast.starOff'));
    return;
  }
  const open = e.target.closest('[data-open]');
  if (open) {
    const ctx = makeCtx();
    openTermDialog(open.dataset.open, {
      native: ctx.journey.native,
      target: open.dataset.showLang || ctx.journey.target,
    });
  }
}

function onGlobalKey(e) {
  if ($('#term-dialog')?.open) return;
  ROUTES[routeName]?.onKey?.(e);
}

function onCapsChange() {
  // Dictation or a voice became available: refresh views that show those options,
  // but never redraw a practice set under the learner (it would reset what they are typing).
  if (routeName === 'journey' || routeName === 'path') render(false);
  if (routeName === 'practice' && !practice.isRunning()) render(false);
}

/** Another tab saved progress: load it, so this tab doesn't overwrite it with older state on its next save. */
function onStorage(e) {
  if (e.key !== STORE_KEY) return;
  initStore();
  migrateIds(db()?.moved);
  updateHeader();
  if (!(routeName === 'practice' && practice.isRunning())) render(false);
}

function showLoadError(err) {
  $('#view').innerHTML = `
    <div class="empty">
      <h1>${esc(t('state.loadError'))}</h1>
      <p>${esc(t('state.loadErrorHelp'))} (${esc(err?.message ?? err)})</p>
      <button type="button" class="btn btn-primary" id="retry">${esc(t('state.retry'))}</button>
    </div>`;
  $('#retry').onclick = () => boot();
}

let booted = false;

async function boot() {
  initStore();
  const pref = getState().ui;
  setUi(pref ?? ((navigator.language || '').toLowerCase().startsWith('th') ? 'th' : 'en'));
  applyStatic();
  $('#view').innerHTML = `<p class="loading">${esc(t('state.loading'))}</p>`;

  try {
    await loadData();
  } catch (err) {
    showLoadError(err);
    return;
  }
  migrateIds(db().moved);

  if (!booted) {
    booted = true;
    initSpeech(onCapsChange);
    initOffline({ onStatus: updateHeader, onReady: () => toast(t('toast.offlineReady')) });
    window.addEventListener('hashchange', onRouteChange);
    document.addEventListener('click', onGlobalClick);
    document.addEventListener('keydown', onGlobalKey);
    window.addEventListener('storage', onStorage);
    subscribe(updateHeader);
    onSaveError(() => toast(t('toast.saveFail')));
  }
  updateHeader();
  updateFooter();
  routeName = null;
  onRouteChange();
}

boot();
