// Dictionary: search the big English, Chinese (Simplified) and Japanese dictionaries,
// then open a word to see meanings, examples, synonyms, antonyms and translations.
// Routes: #dict (search) and #dict/<lang>/<word> (detail).

import { esc, LANG_ATTR, decodeParam } from '../util.js';
import { t } from '../i18n.js';
import { db } from '../data.js';
import { ICON } from '../components.js';
import { isOffline } from '../offline.js';
import { renderZh, pinyinLine } from '../pron.js';
import { loadMeta, lookup, search, gist, scriptOf, readingOf, thaiOf } from '../dict.js';

const LANGS = ['en', 'zh', 'ja'];
const state = { lang: 'en', q: '' };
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
}

export function render(el) {
  const params = routeParams();
  if (params) renderDetail(el, params);
  else renderSearch(el);
}

// ---------- search ----------

function renderSearch(el) {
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
    <div id="d-results" aria-live="polite"></div>`;

  const input = el.querySelector('#dq');
  const results = el.querySelector('#d-results');

  loadMeta().then((m) => {
    const lead = el.querySelector('#d-lead');
    if (lead) lead.textContent = t('dict.lead', { en: fmt(m.en.count), zh: fmt(m.zh.count), ja: fmt(m.ja.heads) });
  }).catch(() => {
    const lead = el.querySelector('#d-lead');
    const box = el.querySelector('#d-results');
    if (location.href.startsWith(SITE)) {
      if (lead) lead.textContent = t('dict.loadError');
    } else {
      // A copy without the dictionary files: point to the main site instead of a search that cannot work.
      lead?.remove();
      el.querySelector('.dict-bar')?.remove();
      if (box) box.innerHTML = offsite();
    }
  });

  const run = () => runSearch(results);
  run();

  el.oninput = (e) => {
    if (e.target.id !== 'dq') return;
    state.q = e.target.value;
    clearTimeout(debounce);
    debounce = setTimeout(run, 180);
  };
  el.onclick = (e) => {
    const b = e.target.closest('[data-dlang]');
    if (b) {
      state.lang = b.dataset.dlang;
      el.querySelectorAll('[data-dlang]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      input.placeholder = t(`dict.ph.${state.lang}`);
      input.focus();
      run();
      return;
    }
    const s = e.target.closest('[data-try]');
    if (s) {
      state.q = s.dataset.try;
      input.value = state.q;
      run();
    }
  };
}

const fmt = (n) => Number(n || 0).toLocaleString();

const SAMPLES = { en: ['happy', 'decide', 'brave', 'ancient'], zh: ['学习', 'kuaile', '朋友', '安全'], ja: ['勉強', 'たのしい', 'kirei', '友達'] };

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
    const withGist = await Promise.all(hits.map(async (h) => {
      const entry = await lookup(h.lang, h.word);
      // Thai meanings first when the dictionary has them, then the English definition.
      const thai = thaiOf(h.lang, entry, 3).join(', ');
      return { ...h, gist: thai ? `${thai} · ${gist(h.lang, entry)}` : gist(h.lang, entry), reading: readingOf(h.lang, entry) };
    }));
    if (my !== token) return;
    if (!withGist.length) {
      box.innerHTML = `<div class="empty"><h2>${esc(t('dict.empty', { q }))}</h2><p>${esc(t(scriptOf(q) === 'latin' && state.lang !== 'en' ? 'dict.emptyLatin' : 'dict.emptyHint'))}</p></div>`;
      return;
    }
    box.innerHTML = `
      <ul class="dict-hits plain">
        ${withGist.map((h) => `
          <li>
            <a class="dict-hit" href="${wordHref(h.lang, h.word)}">
              <span class="hw" lang="${LANG_ATTR[h.lang]}">${esc(h.word)}</span>
              ${h.reading && h.reading !== h.word ? `<span class="reading">${esc(h.reading)}</span>` : ''}
              ${h.via && h.via !== h.word ? `<span class="via">${esc(t('dict.via'))} <span lang="${LANG_ATTR[h.viaLang] ?? 'th'}">${esc(h.via)}</span></span>` : ''}
              <span class="gist">${esc(h.gist)}</span>
            </a>
          </li>`).join('')}
      </ul>`;
  } catch {
    if (my === token) box.innerHTML = failed();
  }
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
  if (sense.zh?.length && !skip.includes('zh')) {
    rows.push(['zh', sense.zh.map((w) => `<a href="${wordHref('zh', w)}">${esc(w)}</a>`).join('、'), true]);
  }
  if (sense.ja?.length && !skip.includes('ja')) {
    rows.push(['ja', sense.ja.map((w) => `<a href="${wordHref('ja', w)}">${esc(w)}</a>`).join('、'), true]);
  }
  if (!rows.length) return '';
  return `<dl class="tr">${rows.map(([l, v, html]) => `<div><dt>${esc(t(`dict.lang.${l}`))}</dt><dd lang="${LANG_ATTR[l]}">${html ? v : esc(v)}</dd></div>`).join('')}</dl>`;
}

const POS_ORDER = ['n', 'v', 'a', 'r'];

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
    ${credit('en')}`;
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
      <ol class="senses">${e.d.map((d) => `<li><p class="def" lang="en">${esc(d)}</p></li>`).join('')}</ol>
      ${translations({ th: e.th, en: e.en }, { enLinks: true })}
    </section>
    ${credit('zh')}`;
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
          ${e.d.map((s) => `<li><p class="def">${s.p ? `<span class="tag">${esc(t(`pos.${s.p}`))}</span> ` : ''}<span lang="en">${esc(s.g.join('; '))}</span></p></li>`).join('')}
        </ol>
        ${(e.x ?? []).map((x) => `<p class="dict-ex" lang="ja">${esc(x)}</p>`).join('')}
        ${i === 0 ? translations({ th: e.th, en: e.en }, { enLinks: true }) : ''}
      </section>`).join('')}
    ${credit('ja')}`;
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

function credit(lang) {
  return `<p class="source">${esc(t(`dict.credit.${lang}`))}</p>`;
}
