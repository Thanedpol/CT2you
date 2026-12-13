// Dictionary: search the big English, Chinese (Simplified) and Japanese dictionaries,
// then open a word to see meanings, examples, synonyms, antonyms and translations.
// Routes: #dict (search) and #dict/<lang>/<word> (detail).

import { esc, LANG_ATTR, decodeParam, scrollBehavior, shuffle } from '../util.js';
import { t } from '../i18n.js';
import { db } from '../data.js';
import { ICON, dictSources } from '../components.js';
import { isOffline } from '../offline.js';
import { renderZh, pinyinLine } from '../pron.js';
import { loadMeta, lookup, lookupKana, search, scriptOf, readingOf, thaiOf, passes, isFiltering, browse, browseLetters, NO_FILTER } from '../dict.js';
import { filterControls, filterClick, filterChange } from '../dict-filters.js';
import { createDeck, renderDeck, deckClick, shortGist } from '../flashcards.js';

const LANGS = ['en', 'zh', 'ja'];
const state = { lang: 'en', q: '', f: { ...NO_FILTER }, start: { en: 'a', zh: 'a', ja: 'a' } };
const DECK_SIZE = 20;
const BROWSE_STEP = 30;
let br = null;           // the A–Z list being shown: { my, lang, cursor, n, loading }
let browseToken = 0;
let observer = null;
let deck = null;         // flashcards over words taken from the A–Z list
let deckWords = [];
let token = 0;          // drops results of a search the user has already typed past
let debounce = 0;

const enc = encodeURIComponent;
// The full site, which also hosts the dictionary files (a copy elsewhere may ship without them).
const SITE = 'https://thanedpol.github.io/CT2you/';
const wordHref = (lang, word) => `#dict/${lang}/${enc(word)}`;

function routeParams() {
  const [, lang, ...rest] = location.hash.slice(1).split('/');
  const word = decodeParam(rest.join('/'));
  return LANGS.includes(lang) && word ? { lang, word } : null;
}

export function onLeave() {
  clearTimeout(debounce);
  token++;
  browseToken++;
  observer?.disconnect();
  deck = null;
}

export function render(el) {
  const params = routeParams();
  if (params) renderDetail(el, params);
  else renderSearch(el);
}

// ---------- search ----------

function renderSearch(el) {
  if (deck) { renderPractice(el); return; }
  el.innerHTML = `
    <header class="view-head">
      <h1>${esc(t('dict.title'))}</h1>
      <p class="lead" id="d-lead">${esc(t('dict.leadLoading'))}</p>
    </header>
    <div class="dict-bar">
      <div class="seg" role="group" aria-label="${esc(t('dict.which'))}">
        ${LANGS.map((l) => `<button type="button" data-dlang="${l}" aria-pressed="${l === state.lang}">${esc(t(`dict.lang.${l}`))}</button>`).join('')}
      </div>
      <label class="search">
        <span class="sr">${esc(t('dict.searchLabel'))}</span>
        ${ICON.search}
        <input id="dq" class="input" type="search" autocomplete="off" spellcheck="false" placeholder="${esc(t(`dict.ph.${state.lang}`))}" value="${esc(state.q)}">
      </label>
    </div>
    <div id="d-filters">${filterControls(state.lang, state.f)}</div>
    <div id="d-results" aria-live="polite"></div>
    <section class="dict-browse" aria-labelledby="db-title">
      <div class="dict-browse-head">
        <div>
          <h2 id="db-title" class="results-title">${esc(t('dict.browse'))}</h2>
          <p class="results-sub" id="db-sub">${esc(t(`dict.browseBy.${state.lang}`))}</p>
        </div>
        <div class="dict-letters" id="db-letters" role="group" aria-label="${esc(t('dict.startAt'))}"></div>
      </div>
      <div class="dict-browse-body">
        <ol class="dict-list plain" id="db-list" tabindex="0" aria-label="${esc(t('dict.listLabel'))}"></ol>
        <div class="dict-scroll">
          <button type="button" class="icon-btn" data-scroll="up" aria-label="${esc(t('dict.scrollUp'))}">${ICON.up}</button>
          <button type="button" class="icon-btn" data-scroll="down" aria-label="${esc(t('dict.scrollDown'))}">${ICON.down}</button>
        </div>
      </div>
      <div class="dict-browse-foot">
        <p class="muted small" id="db-status" aria-live="polite">${esc(t('dict.listLoading'))}</p>
        <button type="button" class="btn btn-green" data-act="browse-practise" disabled>${esc(t('dict.practiseList', { n: DECK_SIZE }))}</button>
      </div>
    </section>
    ${dictSources()}`;

  const input = el.querySelector('#dq');
  const results = el.querySelector('#d-results');

  loadMeta().then((m) => {
    const lead = el.querySelector('#d-lead');
    if (lead) lead.textContent = t('dict.lead', { en: fmt(m.en.count), zh: fmt(m.zh.count), ja: fmt(m.ja.heads), names: fmt(m.ja.names ?? 0) });
  }).catch(() => {
    const lead = el.querySelector('#d-lead');
    const box = el.querySelector('#d-results');
    if (location.href.startsWith(SITE)) {
      if (lead) lead.textContent = t('dict.loadError');
    } else {
      // A copy without the dictionary files: point to the main site instead of a search that cannot work.
      lead?.remove();
      el.querySelector('.dict-bar')?.remove();
      el.querySelector('#d-filters')?.remove();
      el.querySelector('.dict-browse')?.remove();
      if (box) box.innerHTML = offsite();
    }
  });

  const run = () => { runSearch(results); restartBrowseIfTyped(el); };
  runSearch(results);
  startBrowse(el);

  el.oninput = (e) => {
    if (e.target.id !== 'dq') return;
    state.q = e.target.value;
    clearTimeout(debounce);
    debounce = setTimeout(run, 180);
  };
  el.onchange = (e) => {
    if (filterChange(e, state.f)) filtersChanged(el);
  };
  el.onclick = (e) => {
    const b = e.target.closest('[data-dlang]');
    if (b) {
      state.lang = b.dataset.dlang;
      el.querySelectorAll('[data-dlang]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      input.placeholder = t(`dict.ph.${state.lang}`);
      el.querySelector('#db-sub').textContent = t(`dict.browseBy.${state.lang}`);
      el.querySelector('#d-filters').innerHTML = filterControls(state.lang, state.f);
      input.focus();
      runSearch(results);
      startBrowse(el);
      return;
    }
    if (filterClick(e, state.f)) { filtersChanged(el); return; }
    const s = e.target.closest('[data-try]');
    if (s) {
      state.q = s.dataset.try;
      input.value = state.q;
      run();
      return;
    }
    const letter = e.target.closest('[data-letter]');
    if (letter) {
      state.start[state.lang] = letter.dataset.letter;
      startBrowse(el, { focusList: true });
      return;
    }
    const sc = e.target.closest('[data-scroll]');
    if (sc) {
      // Quick repeated presses add up: each one moves on from where the last one was heading.
      const list = el.querySelector('#db-list');
      const now = performance.now();
      const base = now - (list.dataset.at ?? 0) < 500 ? Number(list.dataset.to) : list.scrollTop;
      const max = list.scrollHeight - list.clientHeight;
      const to = Math.max(0, Math.min(max, base + (sc.dataset.scroll === 'up' ? -1 : 1) * list.clientHeight * 0.8));
      Object.assign(list.dataset, { at: now, to });
      list.scrollTo({ top: to, behavior: scrollBehavior() });
      return;
    }
    if (e.target.closest('[data-act="browse-practise"]')) {
      const words = visibleWords(el).slice(0, DECK_SIZE);
      if (!words.length) return;
      deckWords = words;
      deck = createDeck(words.map((word) => ({ lang: state.lang, word })), { stopLabel: t('dict.practiseDone') });
      renderSearch(el);
    }
  };
}

function filtersChanged(el) {
  el.querySelector('#d-filters').innerHTML = filterControls(state.lang, state.f);
  runSearch(el.querySelector('#d-results'));
  startBrowse(el);
}

const fmt = (n) => Number(n || 0).toLocaleString();

const SAMPLES = { en: ['happy', 'decide', 'brave', 'ancient'], zh: ['学习', 'kuaile', '朋友', '安全'], ja: ['勉強', 'たのしい', 'kirei', '友達'] };

function hitRow(h) {
  return `
    <li>
      <a class="dict-hit" href="${wordHref(h.lang, h.word)}">
        <span class="hw" lang="${LANG_ATTR[h.lang]}">${esc(h.word)}</span>
        ${h.reading && h.reading !== h.word ? `<span class="reading">${esc(h.reading)}</span>` : ''}
        ${h.via && h.via !== h.word ? `<span class="via">${esc(t('dict.via'))} <span lang="${LANG_ATTR[h.viaLang] ?? 'th'}">${esc(h.via)}</span></span>` : ''}
        <span class="gist">${esc(h.gist ?? '')}</span>
      </a>
    </li>`;
}

const describe = (lang, word, entry) => ({ word, lang, gist: entry ? shortGist(lang, entry) : '', reading: readingOf(lang, entry) });

async function runSearch(box) {
  const my = ++token;
  const q = state.q.trim();
  if (!q) {
    box.innerHTML = `
      <div class="dict-start">
        <p>${esc(t('dict.start'))}</p>
        <div class="chips">${SAMPLES[state.lang].map((w) => `<button type="button" class="chip" data-try="${esc(w)}">${esc(w)}</button>`).join('')}</div>
        <p class="hint">${esc(t(`dict.tip.${state.lang}`))}</p>
      </div>`;
    return;
  }
  box.innerHTML = `<p class="loading">${esc(t('dict.searching'))}</p>`;
  try {
    const hits = await search(state.lang, q);
    const all = await Promise.all(hits.map(async (h) => {
      const entry = await lookup(h.lang, h.word);
      return { ...h, ...describe(h.lang, h.word, entry), entry };
    }));
    if (my !== token) return;
    const shown = all.filter((h) => passes(h.lang, h.word, h.entry, state.f));
    if (!all.length) {
      box.innerHTML = `<div class="empty"><h2>${esc(t('dict.empty', { q }))}</h2><p>${esc(t(scriptOf(q) === 'latin' && state.lang !== 'en' ? 'dict.emptyLatin' : 'dict.emptyHint'))}</p></div>`;
      return;
    }
    if (!shown.length) {
      box.innerHTML = `<div class="empty"><h2>${esc(t('dict.emptyFiltered'))}</h2><p>${esc(t('dict.hidden', { n: all.length }))}</p><button type="button" class="btn" data-fclear>${esc(t('dict.fClear'))}</button></div>`;
      return;
    }
    const hidden = all.length - shown.length;
    box.innerHTML = `
      ${hidden ? `<p class="muted small dict-hidden">${esc(t('dict.hidden', { n: hidden }))}</p>` : ''}
      <ul class="dict-hits plain">${shown.map(hitRow).join('')}</ul>`;
  } catch {
    if (my === token) box.innerHTML = failed();
  }
}

// ---------- every word, A to Z ----------

/** Where the list starts: an English word being typed, else the chosen letter. */
function browseStart() {
  const q = state.q.trim().toLowerCase();
  if (state.lang === 'en' && q && scriptOf(q) === 'latin') {
    const k = q.replace(/[^a-z]/g, '');
    if (k) return { from: k, typed: true };
  }
  return { from: state.start[state.lang], typed: false };
}

let lastTypedStart = '';
function restartBrowseIfTyped(el) {
  const s = browseStart();
  const key = s.typed ? s.from : '';
  if (key !== lastTypedStart) startBrowse(el);
}

async function startBrowse(el, { focusList = false } = {}) {
  const my = ++browseToken;
  observer?.disconnect();
  const list = el.querySelector('#db-list');
  const status = el.querySelector('#db-status');
  if (!list) return;
  const lang = state.lang;
  const start = browseStart();
  lastTypedStart = start.typed ? start.from : '';
  list.innerHTML = '';
  list.scrollTop = 0;
  status.textContent = t('dict.listLoading');
  el.querySelector('[data-act="browse-practise"]').disabled = true;
  try {
    const letters = await browseLetters(lang);
    if (my !== browseToken) return;
    el.querySelector('#db-letters').innerHTML = letters.map((c) =>
      `<button type="button" class="chip chip-letter" data-letter="${c}" aria-pressed="${!start.typed && start.from === c}">${c.toUpperCase()}</button>`).join('');
    const cursor = await browse(lang, start.from);
    if (my !== browseToken) return;
    br = { my, lang, cursor, n: 0, loading: false };
    list.innerHTML = `<li class="dict-sentinel" aria-hidden="true"></li>`;
    observer = new IntersectionObserver((entries) => {
      if (entries.some((x) => x.isIntersecting)) loadMore(el, my);
    }, { root: list, rootMargin: '0px 0px 240px 0px' });
    observer.observe(list.querySelector('.dict-sentinel'));
    list.onscroll = () => updateScrollButtons(el);
    await loadMore(el, my);
    if (focusList && my === browseToken) list.focus();
  } catch {
    if (my !== browseToken) return;
    list.innerHTML = '';
    status.textContent = isOffline() ? t('dict.offline') : t('dict.loadError');
  }
}

async function loadMore(el, my) {
  if (!br || br.my !== my || br.loading || br.cursor.done) return;
  br.loading = true;
  const list = el.querySelector('#db-list');
  const status = el.querySelector('#db-status');
  let got = [];
  try {
    got = await br.cursor.next(BROWSE_STEP, state.f);
  } catch {
    br.loading = false;
    if (my === browseToken) status.textContent = isOffline() ? t('dict.offline') : t('dict.loadError');
    return;
  }
  if (my !== browseToken || !list) return;
  br.loading = false;
  const lang = br.lang;
  const sentinel = list.querySelector('.dict-sentinel');
  const html = got.map((x) => hitRow(describe(lang, x.word, x.entry)).replace('<li>', `<li data-word="${esc(x.word)}">`)).join('');
  sentinel.insertAdjacentHTML('beforebegin', html);
  br.n += got.length;
  // Chinese and Japanese words listed without a filter that needs the entry get their meaning afterwards.
  for (const x of got) {
    if (x.entry) continue;
    lookup(lang, x.word).then((entry) => {
      if (my !== browseToken || !entry) return;
      const row = list.querySelector(`[data-word="${CSS.escape(x.word)}"]`);
      if (row) row.outerHTML = hitRow(describe(lang, x.word, entry)).replace('<li>', `<li data-word="${esc(x.word)}">`);
    }).catch(() => {});
  }
  if (!br.n && br.cursor.done) {
    status.textContent = t(isFiltering(lang, state.f) ? 'dict.emptyFiltered' : 'dict.listNone');
  } else {
    status.textContent = t(br.cursor.done ? 'dict.listEnd' : 'dict.listN', { n: fmt(br.n) });
  }
  el.querySelector('[data-act="browse-practise"]').disabled = !br.n;
  updateScrollButtons(el);
  // Keep loading until the box can scroll (a strict filter may give only a few words per step).
  if (!br.cursor.done && list.scrollHeight <= list.clientHeight + 40) loadMore(el, my);
}

function updateScrollButtons(el) {
  const list = el.querySelector('#db-list');
  if (!list) return;
  const atTop = list.scrollTop <= 1;
  const atEnd = list.scrollTop + list.clientHeight >= list.scrollHeight - 2;
  el.querySelector('[data-scroll="up"]').disabled = atTop;
  el.querySelector('[data-scroll="down"]').disabled = atEnd && (!br || br.cursor.done);
}

/** Words in the list from the first one in view, for a practice set. */
function visibleWords(el) {
  const list = el.querySelector('#db-list');
  const rows = [...list.querySelectorAll('[data-word]')];
  const top = list.getBoundingClientRect().top;
  const first = rows.findIndex((r) => r.getBoundingClientRect().bottom > top + 4);
  return rows.slice(Math.max(0, first)).map((r) => r.dataset.word);
}

// ---------- practise words from the list ----------

function renderPractice(el) {
  el.innerHTML = `
    <header class="view-head">
      <h1>${esc(t('dict.practiseTitle'))}</h1>
      <p class="lead">${esc(t(`dict.lang.${deck.list[0]?.lang ?? state.lang}`))}</p>
    </header>
    <div id="d-deck"></div>`;
  renderDeck(deck, el.querySelector('#d-deck'));
  el.oninput = null;
  el.onchange = null;
  el.onclick = (e) => {
    const r = deckClick(deck, e);
    if (r === 'stop') { deck = null; renderSearch(el); return; }
    if (r === 'again') { deck = createDeck(shuffle(deckWords).map((word) => ({ lang: state.lang, word })), { stopLabel: t('dict.practiseDone') }); }
    if (r === 'again' || r === 'redraw') renderPractice(el);
  };
}

/** Why a search or word could not load: no connection, a broken load, or a copy without the dictionary. */
function failed() {
  if (isOffline()) return `<div class="empty"><h2>${esc(t('dict.offline'))}</h2><p>${esc(t('dict.offlineHelp'))}</p></div>`;
  return location.href.startsWith(SITE) ? `<div class="empty"><h2>${esc(t('dict.loadError'))}</h2></div>` : offsite();
}

function offsite() {
  return `
    <div class="empty">
      <h2>${esc(t('dict.offsite'))}</h2>
      <p>${esc(t('dict.offsiteHelp'))}</p>
      <a class="btn btn-primary" href="${SITE}#dict" target="_blank" rel="noopener">${esc(t('dict.openSite'))}</a>
    </div>`;
}

// ---------- detail ----------

async function renderDetail(el, { lang, word }) {
  const my = ++token;
  el.innerHTML = `${backLink()}<p class="loading">${esc(t('dict.searching'))}</p>`;
  let entry;
  try {
    entry = await lookup(lang, word);
  } catch {
    if (my === token) el.innerHTML = backLink() + failed();
    return;
  }
  if (my !== token) return;
  if (!entry) {
    el.innerHTML = `${backLink()}
      <div class="empty">
        <h1>${esc(t('dict.notFound', { word }))}</h1>
        <p>${esc(t('dict.notFoundHint'))}</p>
        <button type="button" class="btn btn-primary" data-find>${esc(t('dict.findSimilar'))}</button>
      </div>`;
    el.onclick = (e) => {
      if (!e.target.closest('[data-find]')) return;
      state.lang = lang;
      state.q = word;
      location.hash = '#dict';
    };
    return;
  }
  const body = lang === 'en' ? detailEn(word, entry) : lang === 'zh' ? detailZh(word, entry) : detailJa(word, entry);
  el.innerHTML = `${backLink()}<div class="dict-page">${body}</div>`;
  document.title = `${word} · ${t('dict.title')} · Thankful`;
  fillTranslations(el, my);
}

const KANA_WORD = /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u;

/** Reading (HTML) and Thai meaning of a Chinese or Japanese word, or null when the dictionary lacks it. */
async function readingAndThai(lang, w) {
  const entry = await lookup(lang, w);
  if (lang === 'zh') {
    // Open Multilingual Wordnet writes some adjectives with 的 (幸福的); CC-CEDICT has only 幸福.
    const base = entry ? null : w.length > 2 && w.endsWith('的') ? await lookup('zh', w.slice(0, -1)) : null;
    const e = entry ?? base;
    if (!e) return null;
    // A capitalised pinyin is a name's reading (Āi for Egypt); prefer the ordinary word's.
    const py = e.py?.find((p) => p[0] === p[0].toLowerCase()) ?? e.py?.[0] ?? '';
    return { read: pinyinLine(base ? `${py} de` : py), th: thaiOf('zh', e, 2) };
  }
  if (entry) return { read: esc([entry[0]?.r, entry[0]?.ro].filter(Boolean).join(' · ')), th: thaiOf('ja', entry, 2) };
  if (!KANA_WORD.test(w)) return null;
  const k = await lookupKana(w);
  return k ? { read: esc(k.entry.ro), th: k.th } : null;
}

/** Add the pinyin or romaji and the Thai meaning after each Chinese and Japanese translation. */
async function fillTranslations(el, my) {
  const spots = [...el.querySelectorAll('[data-tr]')];
  const found = new Map();
  await Promise.all([...new Set(spots.map((s) => `${s.dataset.tr}|${s.dataset.w}`))].map(async (key) => {
    const [lang, w] = key.split('|');
    try { found.set(key, await readingAndThai(lang, w)); } catch { /* leave the word as it is */ }
  }));
  if (my !== token) return;
  for (const s of spots) {
    const lang = s.dataset.tr;
    const r = found.get(`${lang}|${s.dataset.w}`);
    if (!r) continue;
    const th = r.th.join(', ');
    s.insertAdjacentHTML('beforeend', `<span class="tr-read" lang="${lang === 'zh' ? 'zh-Latn' : 'ja'}">${r.read}</span>${th ? `<span class="tr-th" lang="th">${esc(th)}</span>` : ''}`);
  }
}

const backLink = () => `<p class="crumbs"><a href="#dict">${esc(t('dict.back'))}</a></p>`;

function speakWord(word, lang) {
  return `<button type="button" class="icon-btn icon-btn-lg" data-speak-text="${esc(word)}" data-lang="${lang}" aria-label="${esc(t('a11y.listen', { word }))}">${ICON.speaker}</button>`;
}

/** Link to the curated glossary entry, which has the friendly Thai explanation. */
function curatedLink(lang, word) {
  const data = db();
  if (!data) return '';
  const w = word.toLowerCase();
  const term = data.terms.find((x) => x[lang]?.text?.toLowerCase() === w);
  if (!term) return '';
  return `
    <aside class="dict-curated">
      <p>${esc(t('dict.inGlossary'))}</p>
      <button type="button" class="btn" data-open="${esc(term.id)}" data-show-lang="${lang}">${esc(t('dict.openGlossary'))}</button>
    </aside>`;
}

function wordChips(lang, words, kind) {
  if (!words?.length) return '';
  return `
    <div class="rel rel-${kind}">
      <span class="rel-label">${esc(t(`dict.${kind}`))}</span>
      <span class="rel-words">${words.map((w) => `<a class="chip" href="${wordHref(lang, w)}" lang="${LANG_ATTR[lang]}">${esc(w)}</a>`).join('')}</span>
    </div>`;
}

function translations(sense, { skip = [], enLinks = false } = {}) {
  const rows = [];
  if (sense.th?.length && !skip.includes('th')) rows.push(['th', sense.th.join(', ')]);
  if (sense.en?.length && !skip.includes('en')) {
    rows.push(['en', enLinks ? sense.en.map((w) => `<a href="${wordHref('en', w)}">${esc(w)}</a>`).join(', ') : esc(sense.en.join(', ')), true]);
  }
  for (const l of ['zh', 'ja']) {
    if (!sense[l]?.length || skip.includes(l)) continue;
    // The reading and Thai meaning of each word are filled in by fillTranslations() once looked up.
    rows.push([l, `<span class="tr-words">${sense[l].map((w) => (w.includes('…')
      // A pattern such as 在…里 is not a dictionary word: show it without a link or a lookup.
      ? `<span class="tr-word">${esc(w)}</span>`
      : `<span class="tr-word" data-tr="${l}" data-w="${esc(w)}"><a href="${wordHref(l, w)}">${esc(w)}</a></span>`)).join('')}</span>`, true]);
  }
  if (!rows.length) return '';
  return `<dl class="tr">${rows.map(([l, v, html]) => `<div><dt>${esc(t(`dict.lang.${l}`))}</dt><dd lang="${LANG_ATTR[l]}">${html ? v : esc(v)}</dd></div>`).join('')}</dl>`;
}

// Hand-written function-word senses (OWN_POS) come first: "in" is above all a preposition, "a" a determiner,
// not WordNet's indium or angstrom. Then WordNet's classes in the usual order.
// Words added from Wiktionary bring more classes; they follow, names and phrases last.
const POS_ORDER = ['pron', 'det', 'prep', 'conj', 'int', 'n', 'v', 'a', 's', 'r', 'num', 'prt', 'pre', 'suf', 'abbr', 'cont', 'name', 'phrase'];

function detailEn(word, e) {
  const groups = {};
  for (const s of e.s) (groups[s.p] ||= []).push(s);
  const allSyn = [...new Set(e.s.flatMap((s) => s.syn ?? []))].slice(0, 12);
  const allAnt = [...new Set(e.s.flatMap((s) => s.ant ?? []))].slice(0, 8);
  return `
    <header class="dict-head">
      <div>
        <h1 lang="en">${esc(word)}</h1>
        ${e.ipa ? `<p class="ipa" lang="en">/${esc(e.ipa)}/</p>` : ''}
      </div>
      ${speakWord(word, 'en')}
    </header>
    ${summary('en', allSyn, allAnt)}
    ${curatedLink('en', word)}
    ${Object.keys(groups).sort((a, b) => POS_ORDER.indexOf(a) - POS_ORDER.indexOf(b)).map((p) => `
      <section class="sense-group">
        <h2>${esc(t(`pos.${p}`))} <span class="pos-en">${esc(t(`posEn.${p}`))}</span></h2>
        <ol class="senses">
          ${groups[p].map((s) => `
            <li>
              <p class="def" lang="en">${esc(s.d)}</p>
              ${(s.x ?? []).map((x) => `<p class="dict-ex" lang="en">${esc(x)}</p>`).join('')}
              ${translations(s)}
              ${wordChips('en', s.syn, 'syn')}
              ${wordChips('en', s.ant, 'ant')}
            </li>`).join('')}
        </ol>
      </section>`).join('')}
    ${thaiMeanings(e.thw ?? e.thv)}
    ${tables(e.tr)}
    ${credit('en', e, word)}`;
}

/**
 * Thai meanings from the Thai Wiktionary (thw) or, for words it lacks, VOLUBILIS (thv), by part of speech.
 * Their senses are not those listed above, so they are shown on their own, one line per sense.
 */
function thaiMeanings(thw) {
  if (!thw?.length) return '';
  return `
    <section class="sense-group">
      <h2>${esc(t('dict.thWikt'))}</h2>
      <ol class="senses">
        ${thw.flatMap((g) => g.th.map((th) => `<li><p class="def">${g.p ? `<span class="tag">${esc(t(`pos.${g.p}`))}</span> ` : ''}<span lang="th">${esc(th)}</span></p></li>`)).join('')}
      </ol>
    </section>`;
}

/**
 * Translation tables from Wiktionary. Each table names the meaning in its own words, so it is shown
 * as it is, with that label, rather than matched to one of the senses above.
 */
function tables(tr) {
  if (!tr?.length) return '';
  return `
    <section class="sense-group">
      <h2>${esc(t('dict.trTables'))}</h2>
      <ol class="senses">
        ${tr.map((g) => `<li>${g.s ? `<p class="def" lang="en">${esc(g.s)}</p>` : ''}${translations(g)}</li>`).join('')}
      </ol>
    </section>`;
}

function detailZh(word, e) {
  const py = e.py[0] ?? '';
  const chars = [...word].filter((c) => /\p{Script=Han}/u.test(c)).length;
  const fits = py.split(/\s+/).filter(Boolean).length === [...word].length && chars === [...word].length;
  return `
    <header class="dict-head">
      <div>
        <h1 class="zh-big" lang="zh-Hans">${fits ? renderZh(word, py) : esc(word)}</h1>
        <p class="pin-line">${e.py.map((p) => pinyinLine(p)).join(' <span class="sep">·</span> ')}</p>
      </div>
      ${speakWord(word, 'zh')}
    </header>
    ${summary('zh', e.syn, e.ant)}
    ${curatedLink('zh', word)}
    <section class="sense-group">
      <h2>${esc(t('dict.meaning'))}</h2>
      ${e.p?.length ? `<p class="pos-tags">${e.p.map((p) => `<span class="tag">${esc(t(`pos.${p}`))}</span>`).join(' ')}</p>` : ''}
      <ol class="senses">${e.d.map((d) => `<li><p class="def" lang="en">${esc(d)}</p></li>`).join('')}</ol>
      ${translations({ th: e.th, en: e.en }, { enLinks: true })}
    </section>
    ${credit('zh', e, word)}`;
}

function detailJa(word, list) {
  const first = list[0];
  const syn = [...new Set(list.flatMap((e) => e.syn ?? []))];
  const ant = [...new Set(list.flatMap((e) => e.ant ?? []))];
  return `
    <header class="dict-head">
      <div>
        <h1 class="ja-big" lang="ja">${first.r ? `<ruby>${esc(word)}<rt>${esc(first.r)}</rt></ruby>` : esc(word)}</h1>
        <p class="romaji" lang="ja-Latn">${esc(first.ro)}${first.alt ? ` <span class="alt" lang="ja">${esc(t('dict.alsoWritten'))} ${esc(first.alt.join('、'))}</span>` : ''}</p>
      </div>
      ${speakWord(word, 'ja')}
    </header>
    ${summary('ja', syn, ant)}
    ${curatedLink('ja', word)}
    ${list.map((e, i) => `
      <section class="sense-group">
        <h2>${list.length > 1 ? `${esc(t('dict.reading'))} ${esc(e.r || word)}` : esc(t('dict.meaning'))}${list.length > 1 ? ` <span class="pos-en" lang="ja-Latn">${esc(e.ro)}</span>` : ''}</h2>
        <ol class="senses">
          ${e.d.map((s) => `<li><p class="def">${senseTags(s)}<span lang="en">${esc(s.g.join('; '))}</span></p></li>`).join('')}
        </ol>
        ${(e.x ?? []).map((x) => `<p class="dict-ex" lang="ja">${esc(x)}</p>`).join('')}
        ${i === 0 || e.thw ? translations({ th: e.th, en: e.en }, { enLinks: true }) : ''}
      </section>`).join('')}
    ${credit('ja', list, word)}`;
}

/** The part-of-speech tag of a Japanese sense; a name shows its kinds instead (surname, place). */
function senseTags(s) {
  if (!s.p) return '';
  const tags = s.p === 'name' ? s.nt.map((k) => t(`name.${k}`)) : [t(`pos.${s.p}`)];
  return tags.map((x) => `<span class="tag">${esc(x)}</span> `).join('');
}

/** Synonyms and antonyms at the top, so the contrast is visible at a glance. */
function summary(lang, syn, ant) {
  if (!syn?.length && !ant?.length) return '';
  return `
    <section class="dict-summary" aria-label="${esc(t('dict.synAnt'))}">
      ${wordChips(lang, syn, 'syn')}
      ${wordChips(lang, ant, 'ant')}
    </section>`;
}

// Parts of speech WordNet lacks; their senses come from data/dict-en-extra.json, written for this site.
const OWN_POS = ['pron', 'prep', 'conj', 'int', 'det'];

const WIKT_SECTION = { en: 'English', zh: 'Chinese', ja: 'Japanese' };

/**
 * The sources of this word only. Entries added from Wiktionary carry w: 1; CC BY-SA asks for a link
 * back to the page they come from.
 */
function credit(lang, entry, word) {
  const list = lang === 'ja' ? entry ?? [] : [entry ?? {}];
  const own = lang === 'en' && entry?.s.some((s) => OWN_POS.includes(s.p));
  const main = list.some((e) => !e.w && !(lang === 'ja' && e.d[0]?.p === 'name'));
  const names = lang === 'ja' && list.some((e) => e.d[0]?.p === 'name');
  const wikt = list.some((e) => e.w || e.tr);
  // A CC-CEDICT word whose parts of speech come from Wiktionary.
  const wiktPos = !wikt && lang === 'zh' && entry?.p?.length;
  const url = `https://en.wiktionary.org/wiki/${encodeURIComponent(word)}#${WIKT_SECTION[lang]}`;
  // Thai meanings from the Thai Wiktionary: thw is 1, the page's name when it is not the headword, or a list (English).
  const thw = list.find((e) => e.thw)?.thw;
  const thPage = typeof thw === 'string' ? thw : word;
  const thv = list.some((e) => e.thv);
  const parts = [
    own && esc(t('dict.credit.own')),
    main && esc(t(`dict.credit.${lang}`)),
    names && esc(t('dict.credit.jaNames')),
    (wikt || wiktPos) && `${esc(t(wikt ? 'dict.credit.wikt' : 'dict.credit.wiktPos'))} <a href="${url}" target="_blank" rel="noopener">${esc(t('dict.credit.wiktLink'))}</a>`,
    thw && `${esc(t('dict.credit.thWikt'))} <a href="https://th.wiktionary.org/wiki/${encodeURIComponent(thPage)}" target="_blank" rel="noopener">${esc(t('dict.credit.thWiktLink'))}</a>`,
    thv && `${esc(t('dict.credit.volubilis'))} <a href="https://belisan-volubilis.blogspot.com/" target="_blank" rel="noopener">${esc(t('dict.credit.volubilisLink'))}</a>`,
  ].filter(Boolean);
  return `<p class="source">${parts.join(' ')}</p>`;
}
