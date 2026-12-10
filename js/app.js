// Entry point: boot, hash router, header, and click delegation shared by all views.

import { $, $$, esc, today, formatDate } from './util.js';
import { t, setUi, getUi, applyStatic } from './i18n.js';
import { initStore, getState, subscribe, setUiLang, toggleStar } from './store.js';
import { loadData, db, newsSources } from './data.js';
import { streak } from './srs.js';
import { initSpeech, speak, canDictate } from './speech.js';
import { ICON, openTermDialog, langLabel, toast } from './components.js';
import * as home from './views/home.js';
import * as path from './views/path.js';
import * as practice from './views/practice.js';
import * as glossary from './views/glossary.js';
import * as journey from './views/journey.js';
import * as dict from './views/dict.js';
import * as talk from './views/talk.js';
import * as words from './views/words.js';

const ROUTES = { home, path, practice, talk, glossary, words, dict, journey };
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

function render(routeChanged) {
  const name = currentRoute();
  const view = ROUTES[name];
  const el = $('#view');
  el.onclick = el.oninput = el.onchange = el.onsubmit = null;
  el.className = `${view.fullBleed ? '' : 'wrap '}view view-${name}`;
  view.render(el, makeCtx());
  for (const a of $$('.site-nav a')) {
    if (a.dataset.route === name) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  document.title = `${t(`title.${name}`)} · Thankful`;
  if (routeChanged) window.scrollTo({ top: 0 });
}

function onRouteChange() {
  const name = currentRoute();
  // Same view, new params (#dict/en/word): scroll up. An in-page anchor: stay put.
  if (name === routeName) { render(location.hash.slice(1).split('/')[0] === name); return; }
  ROUTES[routeName]?.onLeave?.();
  routeName = name;
  ROUTES[name].onEnter?.();
  const dlg = $('#term-dialog');
  if (dlg?.open) dlg.close();
  render(true);
}

function updateHeader() {
  const s = getState();
  const n = streak(s.days, today());
  const el = $('#streak');
  el.hidden = n === 0;
  el.innerHTML = n ? `${ICON.pulse}<span>${esc(t('header.streak', { n }))}</span>` : '';
  for (const b of $$('[data-ui]')) b.setAttribute('aria-pressed', String(b.dataset.ui === getUi()));
  const data = db();
  if (data) {
    $('#footer-note').textContent = t('footer.note', {
      count: data.terms.length,
      date: formatDate(data.updated, getUi() === 'th' ? 'th-TH' : 'en-GB'),
    });
    const sources = newsSources();
    if (sources.length) {
      $('#footer-sources').innerHTML = sources
        .map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.outlet)}</a></li>`).join('');
    }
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
  // Dictation or a voice became available: refresh views that show those options, unless mid-set.
  if (routeName === 'journey' || routeName === 'path') render(false);
  if (routeName === 'practice') render(false);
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

  if (!booted) {
    booted = true;
    initSpeech(onCapsChange);
    window.addEventListener('hashchange', onRouteChange);
    document.addEventListener('click', onGlobalClick);
    document.addEventListener('keydown', onGlobalKey);
    subscribe(updateHeader);
  }
  updateHeader();
  routeName = null;
  onRouteChange();
}

boot();
