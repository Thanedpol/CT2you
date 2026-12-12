// Reusable HTML builders. Every value that comes from data goes through esc().

import { esc, $, formatDate, LANG_ATTR } from './util.js';
import { t, label, getUi } from './i18n.js';
import { renderZh, renderJa, pinyinLine } from './pron.js';
import { db, domainById, langById, LANG_CODES } from './data.js';
import { getState } from './store.js';


/** The learner's level choice (shared by practice and conversations). Clicks carry data-level-pick. */
export function levelPicker(current, labelKey = 'level.pick') {
  return `<div class="seg seg-sm level-pick" role="group" aria-label="${esc(t(labelKey))}">
    ${[0, 1, 2, 3].map((n) => `<button type="button" data-level-pick="${n}" aria-pressed="${current === n}">${esc(t(`level.${n}`))}</button>`).join('')}
  </div>`;
}

export const ICON = {
  speaker: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5v14l-4.5-4.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
  star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg>',
  up: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 15 6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
  pulse: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 13h4l2-6 4 12 3-8 1.5 2H21"/></svg>',
};

export const langLabel = (code) => label(langById(code)?.label);

/** The source line under every list of dictionary words: the licences (EDRDG, CC BY-SA) ask for it on each screen. */
export const dictSources = () =>
  `<p class="source dict-sources">${esc(t('dict.sources'))} <a href="#credits">${esc(t('dict.sourcesLink'))}</a></p>`;

// ----- Buttons -----
export function speakBtn(term, lang, { big = false } = {}) {
  const word = term[lang].text;
  return `<button type="button" class="icon-btn${big ? ' icon-btn-lg' : ''}" data-speak="${esc(term.id)}" data-lang="${lang}" aria-label="${esc(t('a11y.listen', { word }))}">${ICON.speaker}</button>`;
}

export function slowBtn(term, lang) {
  const word = term[lang].text;
  return `<button type="button" class="icon-btn speak-slow" data-speak="${esc(term.id)}" data-lang="${lang}" data-slow="1" aria-label="${esc(t('a11y.slow', { word }))}">0.7×</button>`;
}

export function starBtn(term) {
  const on = getState().starred.includes(term.id);
  const word = term.en.text;
  return `<button type="button" class="icon-btn" data-star="${esc(term.id)}" aria-pressed="${on}" aria-label="${esc(t('a11y.star', { word }))}">${ICON.star}</button>`;
}

export const domainTag = (id) => `<span class="tag">${esc(label(domainById(id)?.label))}</span>`;
export const levelTag = (n) => `<span class="tag">${esc(t(`level.${n}`))}</span>`;

// ----- Term display -----
/** Word in one language with its pronunciation underneath (or above, as ruby). */
export function termBlock(term, lang, native, size = 'md') {
  const e = term[lang];
  let main;
  let pron = '';
  if (lang === 'zh') {
    main = renderZh(e.text, e.pinyin);
  } else if (lang === 'ja') {
    main = renderJa(e.text, e.kana);
    pron = esc(e.romaji);
  } else if (lang === 'en') {
    main = esc(e.text);
    pron = `<span class="ipa" lang="en">/${esc(e.ipa)}/</span>`;
    if (native === 'th' && e.say) pron += ` <span class="say" lang="th">${esc(e.say)}</span>`;
  } else {
    main = esc(e.text);
    pron = `<span lang="en">${esc(e.rom)}</span>`;
  }
  return `<span class="tw tw-${size}"><span class="tw-text" lang="${LANG_ATTR[lang]}">${main}</span>${pron ? `<span class="tw-pron">${pron}</span>` : ''}</span>`;
}

/** Language used to explain a word: the learner's own, or English/Thai if that is the word's language. */
export function meaningLang(shown, native) {
  if (shown !== native) return native;
  return native === 'en' ? 'th' : 'en';
}

export function meaningText(term, shown, native) {
  const l = meaningLang(shown, native);
  return `<span lang="${LANG_ATTR[l]}">${esc(term[l].text)}</span>`;
}

const HAS_KANJI = /[\u3400-\u9fff]/;

/** How to read an example sentence: pinyin, kana and romaji, or English in Thai script for Thai speakers. */
function exampleReading(ex, lang, native) {
  if (lang === 'zh' && ex.pinyin) return pinyinLine(ex.pinyin);
  if (lang === 'ja' && ex.romaji) {
    const kana = ex.kana && HAS_KANJI.test(ex.ja) ? `<span lang="ja">${esc(ex.kana)}</span>` : '';
    return `${kana}<span class="rom">${esc(ex.romaji)}</span>`;
  }
  if (lang === 'en' && native === 'th' && ex.say) return `<span lang="th">${esc(ex.say)}</span>`;
  return '';
}

/** Example sentence in the languages it has, each with its reading; the ones in `first` lead, at most `max` lines. */
export function exampleBlock(term, first = [], max = 4, native = getUi()) {
  const ex = term.example;
  if (!ex) return '';
  const lines = [...new Set([...first, 'en', 'th', 'zh', 'ja'])]
    .filter((l) => ex[l])
    .slice(0, max)
    .map((l) => {
      const reading = exampleReading(ex, l, native);
      return `<div class="example-line"><button type="button" class="icon-btn" data-speak-text="${esc(ex[l])}" data-lang="${l}" aria-label="${esc(t('a11y.listen', { word: ex[l] }))}">${ICON.speaker}</button><div class="example-text"><p lang="${LANG_ATTR[l]}">${esc(ex[l])}</p>${reading ? `<p class="example-pron">${reading}</p>` : ''}</div></div>`;
    })
    .join('');
  return `<div class="example">${lines}</div>`;
}

export function noteBlock(term) {
  const note = term.note ? label(term.note) : '';
  return note ? `<p class="note">${esc(note)}</p>` : '';
}

// ----- Term dialog -----
export function openTermDialog(termId, { native, target }) {
  const term = db().byId.get(termId);
  const dlg = $('#term-dialog');
  if (!term || !dlg) return;
  const others = LANG_CODES.filter((l) => l !== target);
  const showTones = target === 'zh' || others.includes('zh');
  const src = term.source;
  dlg.innerHTML = `
    <div class="dlg">
      <div class="dlg-head">
        ${domainTag(term.domain)}${levelTag(term.level)}
        <button type="button" class="icon-btn" data-close aria-label="${esc(t('a11y.close'))}">${ICON.close}</button>
      </div>
      <div class="dlg-hero">
        <h2 id="dlg-title" class="sr">${esc(term[target].text)}</h2>
        ${termBlock(term, target, native, 'xl')}
        <div class="btn-row">${speakBtn(term, target)}${slowBtn(term, target)}${starBtn(term)}</div>
      </div>
      <dl class="langs">
        ${others.map((l) => `
          <div class="lang-row">
            <dt>${esc(langLabel(l))}</dt>
            <dd>${termBlock(term, l, native, 'sm')}</dd>
            <dd>${speakBtn(term, l)}</dd>
          </div>`).join('')}
      </dl>
      ${term.explain ? `<section class="explain"><h3>${esc(t('dlg.explain'))}</h3><p>${esc(label(term.explain))}</p></section>` : ''}
      ${term.example ? `<section class="example"><h3>${esc(t('dlg.example'))}</h3>${exampleBlock(term, [target, native], 4, native)}</section>` : ''}
      ${noteRepeats(term) ? '' : noteBlock(term)}
      ${dictLink(term, target)}
      ${src && /^https:\/\//.test(src.url) ? `<p class="source">${esc(t('dlg.source'))} <a href="${esc(src.url)}" target="_blank" rel="noopener">${esc(src.title)}</a>, ${esc(formatDate(src.date, getUi() === 'th' ? 'th-TH' : 'en-GB'))}</p>` : ''}
      ${showTones ? toneKey() : ''}
    </div>`;
  dlg.onclick = (e) => {
    if (e.target === dlg || e.target.closest('[data-close]')) dlg.close();
  };
  if (!dlg.open) dlg.showModal();
}

/** A person's short note is already covered by the explanation, so the dialog shows it once. */
function noteRepeats(term) {
  if (!term.note || !term.explain) return false;
  return term.domain === 'people' || term.explain.th.startsWith(term.note.th.slice(0, 12));
}

/** Link to the full dictionary entry (Thai words go through English). */
function dictLink(term, target) {
  const lang = target === 'th' ? 'en' : target;
  const word = term[lang].text;
  return `<p class="dict-link"><a href="#dict/${lang}/${encodeURIComponent(lang === 'en' ? word.toLowerCase() : word)}">${esc(t('dlg.dict', { word }))}</a></p>`;
}

function toneKey() {
  const sample = { 1: 'mā', 2: 'má', 3: 'mǎ', 4: 'mà', 5: 'ma' };
  return `<div><p class="source">${esc(t('dlg.tones'))}</p><p class="tone-key">${[1, 2, 3, 4, 5]
    .map((n) => `<span class="pin"><span class="t${n}">${sample[n]}</span> ${esc(t(`tone.${n}`))}</span>`).join('')}</p></div>`;
}

// ----- Toast -----
let toastTimer = 0;
export function toast(message) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}
