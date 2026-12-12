// Practice: idle screen, a running set (flashcard / listen-and-choose / type / speak), and the summary.

import { esc, today, shuffle, LANG_ATTR } from '../util.js';
import { t, label } from '../i18n.js';
import { getState, setOption, recordReview, setLevel } from '../store.js';
import { buildSession, kindsFor, estimateMinutes, GRADE } from '../srs.js';
import { isCorrect, spokenMatch, firstChar } from '../pron.js';
import { speak, canDictate, startListening, stopListening } from '../speech.js';
import {
  ICON, termBlock, meaningText, meaningLang, speakBtn, slowBtn, exampleBlock, noteBlock, langLabel, toast, levelPicker, dictSources,
} from '../components.js';
import * as grammar from './grammar.js';
import * as patterns from './patterns.js';
import { randomWords, NO_FILTER } from '../dict.js';
import { filterControls, filterClick, filterChange } from '../dict-filters.js';
import { createDeck, renderDeck, deckClick } from '../flashcards.js';
import { isOffline } from '../offline.js';

const ALL_KINDS = ['card', 'choice', 'type', 'speak'];
const DICT_LANGS = ['en', 'zh', 'ja'];
const DICT_SET = 20;
// Random words from the big dictionary, practised as flashcards (no Thai dictionary, so en/zh/ja only).
const dictUi = { lang: null, f: { ...NO_FILTER, thai: true }, loading: false };
let dictDeck = null;

let session = null;
let ctxRef = null;

const itemState = () => ({
  revealed: false, answered: null, showWord: false, hint: false,
  input: '', heard: '', live: false, recorded: false, options: null,
});

const current = () => session.items[session.i];
const finished = () => session && session.i >= session.items.length;
const rerender = () => ctxRef?.rerender();

// ----- Public API -----
/** level: override the app-wide level (the glossary passes its own filter); a list of ids ignores level. */
export function startSession(ctx, { domain = null, ids = null, level = undefined } = {}) {
  const s = getState();
  const plan = buildSession({
    terms: ctx.db.terms, journey: ctx.journey, cards: s.cards, starred: s.starred,
    day: today(), domain, ids, level: ids ? 0 : level ?? s.level, canSpeak: canDictate(),
  });
  if (!plan.items.length) {
    toast(t('session.empty'));
    return;
  }
  ctxRef = ctx;
  session = { items: plan.items, i: 0, results: [], started: Date.now(), domain, ids, journey: ctx.journey, ...itemState() };
  autoSpeak();
  if (location.hash === '#practice') rerender();
  else location.hash = '#practice';
}

export function onLeave() {
  if (session?.live) {
    stopListening({ detach: true });
    session.live = false;
  }
  if (finished()) session = null;
  grammar.onLeave();
  patterns.onLeave();
  dictDeck = null;
}

/** True while a practice set is on screen, so the app doesn't redraw it under the learner. */
export const isRunning = () => Boolean(session && !finished() && location.hash === '#practice');

// The practice page has three tabs: '' (vocabulary sets), 'grammar' and 'patterns'.
const tab = () => location.hash.slice(1).split('/')[1] ?? '';
const onGrammar = () => tab() === 'grammar';
const onPatterns = () => tab() === 'patterns';

/** Tabs at the top of the practice page: vocabulary sets, basics and grammar, sentence patterns. */
function practiceTabs() {
  const cur = onGrammar() ? 'grammar' : onPatterns() ? 'patterns' : '';
  const link = (key, href, name) => `<a href="${href}" ${cur === key ? 'aria-current="page"' : ''}>${esc(t(name))}</a>`;
  return `
    <nav class="seg practice-tabs" aria-label="${esc(t('practice.tabs'))}">
      ${link('', '#practice', 'practice.tabWords')}
      ${link('grammar', '#practice/grammar', 'practice.tabGrammar')}
      ${link('patterns', '#practice/patterns', 'practice.tabPatterns')}
    </nav>`;
}

export function render(el, ctx) {
  ctxRef = ctx;
  if (onGrammar()) { grammar.render(el, ctx, practiceTabs()); return; }
  if (onPatterns()) { patterns.render(el, ctx, practiceTabs()); return; }
  if (dictDeck) renderDictDeck(el);
  else if (!session) renderIdle(el, ctx);
  else if (finished()) renderSummary(el, ctx);
  else renderItem(el, ctx);
}

export function onKey(e) {
  if (onGrammar() || onPatterns() || !session || finished() || e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = e.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  const interactive = tag === 'BUTTON' || tag === 'A';
  const item = current();
  const key = e.key;

  if (key === 'Enter' || key === ' ') {
    if (interactive) return; // let the focused control handle it
    e.preventDefault();
    if (item.kind === 'card' && !session.revealed) reveal();
    else if (session.answered) next();
    return;
  }
  if (key === 'r' || key === 'R') { speakTerm(item.term); return; }
  if (item.kind === 'card' && session.revealed && ['1', '2', '3'].includes(key)) grade(Number(key) - 1);
  if (item.kind === 'choice' && !session.answered && ['1', '2', '3', '4'].includes(key)) choose(Number(key) - 1);
}

// ----- Speech -----
const warnedNoVoice = new Set();

function speakTerm(term, { quiet = false } = {}) {
  const lang = session.journey.target;
  speak(term[lang].text, lang).catch(() => {
    // Autoplay warns once per language; a deliberate replay always explains.
    if (!quiet || !warnedNoVoice.has(lang)) toast(t('toast.noVoice', { lang: langLabel(lang) }));
    warnedNoVoice.add(lang);
    if (current()?.kind === 'choice' && !session.showWord) {
      session.showWord = true;
      rerender();
    }
  });
}

function autoSpeak() {
  if (!getState().autoplay || finished()) return;
  const item = current();
  if (item.kind !== 'type') speakTerm(item.term, { quiet: true });
}

// ----- Flow -----
function record(ok, gradeValue) {
  const item = current();
  if (session.recorded) return;
  session.recorded = true;
  recordReview(item.term.id, session.journey.target, gradeValue ?? (ok ? GRADE.EASY : GRADE.AGAIN), today());
  if (!item.retry) session.results.push({ id: item.term.id, ok, isNew: item.isNew });
  if (!ok && !item.retry) session.items.push({ term: item.term, isNew: false, kind: 'card', retry: true });
}

function next() {
  if (session.live) stopListening();
  session.i += 1;
  Object.assign(session, itemState());
  autoSpeak();
  rerender();
}

function reveal() {
  session.revealed = true;
  rerender();
}

function grade(g) {
  record(g !== GRADE.AGAIN, g);
  next();
}

function choose(idx) {
  const opt = session.options?.[idx];
  if (!opt) return;
  const ok = opt.id === current().term.id;
  session.answered = { ok, choice: idx };
  record(ok);
  rerender();
}

function checkTyped() {
  const item = current();
  const value = session.input.trim();
  if (!value) return;
  const ok = isCorrect(value, item.term, session.journey.target);
  session.answered = { ok };
  record(ok);
  rerender();
}

function evaluateSpeech() {
  const item = current();
  if (!session.heard.trim()) {
    toast(t('speak.nothing'));
    rerender();
    return;
  }
  const score = spokenMatch(session.heard, item.term, session.journey.target);
  session.answered = { ok: score >= 0.8, score };
  record(score >= 0.8);
  rerender();
}

function toggleMic() {
  if (session.live) {
    stopListening();
    return;
  }
  session.heard = '';
  session.answered = null;
  session.live = true;
  // Results arrive later; ignore them if the set was quit or replaced meanwhile.
  const mine = session;
  const current = () => session === mine;
  // startListening must run synchronously inside this click handler.
  startListening({
    partial: (text) => {
      if (!current()) return;
      mine.heard = text;
      // Update just the transcript while it streams; redraw only to add it the first time.
      const live = document.querySelector('.view-practice .heard');
      if (live) live.textContent = text;
      else rerender();
    },
    final: (text) => { if (current()) { mine.heard = text; stopListening(); } },
    state: (state) => {
      if (!current()) return;
      const wasLive = mine.live;
      mine.live = state === 'listening';
      if (wasLive && !mine.live && !mine.answered) evaluateSpeech();
      else rerender();
    },
  }).catch((err) => {
    if (!current()) return;
    mine.live = false;
    if (err?.code === 'not_granted') toast(t('speak.denied'));
    rerender();
  });
  rerender();
}

function makeOptions(term, lang, native, terms) {
  const ml = meaningLang(lang, native);
  const used = new Set([term[ml].text]);
  const same = shuffle(terms.filter((x) => x.domain === term.domain && x.id !== term.id));
  const other = shuffle(terms.filter((x) => x.domain !== term.domain));
  const picks = [];
  for (const x of [...same, ...other]) {
    if (picks.length === 3) break;
    if (used.has(x[ml].text)) continue;
    used.add(x[ml].text);
    picks.push(x);
  }
  return shuffle([term, ...picks]).map((x) => ({ id: x.id, text: x[ml].text, lang: ml }));
}

// ----- Views -----
function renderIdle(el, ctx) {
  const { db, journey: j } = ctx;
  const s = getState();
  const plan = buildSession({ terms: db.terms, journey: j, cards: s.cards, starred: s.starred, day: today(), level: s.level, canSpeak: canDictate() });
  const atLevel = (list) => (s.level ? list.filter((x) => x.level === s.level) : list);
  const active = new Set(['card', ...kindsFor(j.methods, canDictate())]);
  const wantsSpeak = j.methods.includes('speak');
  const kinds = ALL_KINDS.filter((k) => active.has(k) || (k === 'speak' && wantsSpeak));

  el.innerHTML = `
    ${ctx.isDemo ? `<div class="banner"><p>${esc(t('demo.text'))}</p><a class="btn btn-primary" href="#journey">${esc(t('demo.cta'))}</a></div>` : ''}
    ${practiceTabs()}
    <header class="view-head">
      <h1>${esc(t('practice.titleLang', { lang: langLabel(j.target) }))}</h1>
      <p class="lead">${esc(t('practice.lead'))}</p>
    </header>
    <div class="practice-idle">
      <section class="panel">
        <div class="level-row">
          <h2 id="level-title">${esc(t('level.pick'))}</h2>
          ${levelPicker(s.level)}
          <p class="muted small">${esc(t('level.pickHint'))}</p>
        </div>
        <div class="today-nums">
          <div><b>${plan.counts.fresh}</b><span>${esc(t('today.new'))}</span></div>
          <div><b>${plan.counts.due}</b><span>${esc(t('today.review'))}</span></div>
          <div><b>${estimateMinutes(plan.items.length)}</b><span>${esc(t('today.minutes'))}</span></div>
        </div>
        <button type="button" class="btn btn-primary btn-lg" data-start data-autofocus ${plan.items.length ? '' : 'disabled'}>
          ${esc(plan.extra ? t('today.more') : t('today.start'))}
        </button>
        <h2>${esc(t('practice.kinds'))}</h2>
        <ul class="kinds">${kinds.map((k, i) => {
          const off = k === 'speak' && !canDictate();
          return `<li class="${off ? 'off' : ''}"><span>${i + 1}</span><span><strong>${esc(t(`kind.${k}`))}</strong><br><span class="muted">${esc(t(`kind.${k}D`))}${off ? ` ${esc(t('kind.speakOff'))}` : ''}</span></span></li>`;
        }).join('')}</ul>
      </section>
      <div class="stack">
        ${dictPanel(j)}
        <section class="panel">
          <h2>${esc(t('practice.byDomain'))}</h2>
          <div class="chips">${db.domains.map((d) => `<button type="button" class="chip" data-domain="${esc(d.id)}">${esc(label(d.label))} <span class="count">${atLevel(db.byDomain[d.id] ?? []).length}</span></button>`).join('')}</div>
        </section>
        <section class="panel">
          <h2>${esc(t('practice.settings'))}</h2>
          <label class="check"><input type="checkbox" id="opt-autoplay" ${s.autoplay ? 'checked' : ''}> ${esc(t('opt.autoplay'))}</label>
          <label class="check"><input type="checkbox" id="opt-hidepron" ${s.hidePron ? 'checked' : ''}> ${esc(t('opt.hidePron'))}</label>
        </section>
      </div>
    </div>`;

  el.onclick = (e) => {
    const lv = e.target.closest('[data-level-pick]');
    if (lv) { setLevel(Number(lv.dataset.levelPick)); rerender(); return; }
    if (e.target.closest('[data-start]')) startSession(ctx);
    const d = e.target.closest('[data-domain]');
    if (d) startSession(ctx, { domain: d.dataset.domain });
    onDictPanelClick(e, el);
  };
  el.onchange = (e) => {
    if (filterChange(e, dictUi.f)) { drawDictFilters(el); return; }
    if (e.target.id === 'opt-autoplay') setOption('autoplay', e.target.checked);
    if (e.target.id === 'opt-hidepron') setOption('hidePron', e.target.checked);
  };
}

// ----- Dictionary words -----

const dictLang = (j) => dictUi.lang ?? (DICT_LANGS.includes(j.target) ? j.target : 'en');

function dictPanel(j) {
  const lang = dictLang(j);
  return `
    <section class="panel dict-practice" aria-labelledby="dp-title">
      <h2 id="dp-title">${esc(t('practice.dictTitle'))}</h2>
      <p class="muted">${esc(t('practice.dictLead'))}</p>
      <div class="seg seg-sm" role="group" aria-label="${esc(t('practice.dictLang'))}">
        ${DICT_LANGS.map((l) => `<button type="button" data-dictlang="${l}" aria-pressed="${l === lang}">${esc(langLabel(l))}</button>`).join('')}
      </div>
      <div id="dp-filters">${filterControls(lang, dictUi.f)}</div>
      <button type="button" class="btn btn-green" data-dict-start ${dictUi.loading ? 'disabled' : ''}>${esc(dictUi.loading ? t('practice.dictLoading') : t('practice.dictStart', { n: DICT_SET }))}</button>
    </section>`;
}

function drawDictFilters(el) {
  const box = el.querySelector('#dp-filters');
  if (box) box.innerHTML = filterControls(dictLang(ctxRef.journey), dictUi.f);
}

function onDictPanelClick(e, el) {
  const l = e.target.closest('[data-dictlang]');
  if (l) {
    dictUi.lang = l.dataset.dictlang;
    el.querySelectorAll('[data-dictlang]').forEach((b) => b.setAttribute('aria-pressed', String(b === l)));
    drawDictFilters(el);
    return;
  }
  if (e.target.closest('.dict-practice') && filterClick(e, dictUi.f)) { drawDictFilters(el); return; }
  if (e.target.closest('[data-dict-start]')) startDictDeck(el);
}

async function startDictDeck(el) {
  if (dictUi.loading) return;
  const lang = dictLang(ctxRef.journey);
  const btn = el.querySelector('[data-dict-start]');
  dictUi.loading = true;
  if (btn) { btn.disabled = true; btn.textContent = t('practice.dictLoading'); }
  try {
    const words = await randomWords(lang, DICT_SET, dictUi.f);
    if (!words.length) { toast(t('practice.dictNone')); return; }
    dictDeck = createDeck(words.map((x) => ({ lang, word: x.word })), { stopLabel: t('practice.dictBack') });
    dictDeck.lang = lang;
  } catch {
    // The full site and a local copy have the dictionary files; other copies of the app may not.
    const hasFiles = location.hostname.endsWith('github.io') || ['localhost', '127.0.0.1'].includes(location.hostname);
    toast(isOffline() ? t('dict.offline') : hasFiles ? t('dict.loadError') : t('dict.offsite'));
  } finally {
    dictUi.loading = false;
    if (location.hash === '#practice') rerender();
  }
}

function renderDictDeck(el) {
  el.innerHTML = `
    ${practiceTabs()}
    <header class="view-head">
      <h1>${esc(t('practice.dictTitle'))}</h1>
      <p class="lead">${esc(langLabel(dictDeck.lang))}</p>
    </header>
    <div id="dp-deck"></div>
    ${dictSources()}`;
  renderDeck(dictDeck, el.querySelector('#dp-deck'));
  el.onchange = null;
  el.onclick = (e) => {
    const r = deckClick(dictDeck, e);
    if (r === 'stop') { dictDeck = null; rerender(); return; }
    if (r === 'again') {
      el.querySelector('#dp-deck').innerHTML = `<p class="loading">${esc(t('practice.dictLoading'))}</p>`;
      startDictDeck(el);
      return;
    }
    if (r === 'redraw') renderDictDeck(el);
  };
}

function renderItem(el, ctx) {
  const item = current();
  const { term } = item;
  const lang = session.journey.target;
  const native = session.journey.native;
  const total = session.items.length;
  const hide = getState().hidePron && !session.revealed && !session.answered;
  if (item.kind === 'choice' && !session.options) session.options = makeOptions(term, lang, native, ctx.db.terms);

  const tag = item.retry ? t('session.retry') : item.isNew ? t('session.new') : t('session.review');
  const tagHtml = `<span class="tag${item.isNew ? ' tag-new' : ''}">${esc(tag)}</span>`;
  let body = '';
  if (item.kind === 'card') body = cardBody(term, lang, native, tagHtml);
  else if (item.kind === 'choice') body = choiceBody(term, lang, native, tagHtml);
  else if (item.kind === 'type') body = typeBody(term, lang, native, tagHtml);
  else body = speakBody(term, lang, native, tagHtml);

  el.innerHTML = `
    ${practiceTabs()}
    <div class="session">
      <div class="session-bar">
        <button type="button" class="btn btn-ghost" data-act="quit">${esc(t('session.quit'))}</button>
        <div class="bar bar-grad" role="progressbar" aria-label="${esc(t('a11y.progress'))}" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${session.i}">
          <span style="width:${Math.round((session.i / total) * 100)}%"></span>
        </div>
        <span class="num">${session.i + 1}/${total}</span>
      </div>
      <section class="ex${hide ? ' hide-pron' : ''}" aria-live="polite">${body}</section>
    </div>`;

  el.onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    const g = e.target.closest('[data-grade]');
    const opt = e.target.closest('[data-opt]');
    if (g) grade(Number(g.dataset.grade));
    else if (opt) choose(Number(opt.dataset.opt));
    else if (act === 'quit') { if (session.live) stopListening(); session = null; rerender(); }
    else if (act === 'reveal') reveal();
    else if (act === 'next') next();
    else if (act === 'showword') { session.showWord = true; rerender(); }
    else if (act === 'hint') { session.hint = true; rerender(); }
    else if (act === 'mic') toggleMic();
    else if (act === 'retry-speak') { session.heard = ''; session.answered = null; rerender(); }
  };
  el.oninput = (e) => {
    if (e.target.id === 'answer') session.input = e.target.value;
  };
  el.onsubmit = (e) => {
    e.preventDefault();
    checkTyped();
  };
}

function feedback(ok, extra = '') {
  return `
    <div class="feedback">
      <p class="verdict ${ok ? 'ok' : 'no'}">${esc(ok ? t('fb.right') : t('fb.wrong'))}</p>
      ${extra}
      <button type="button" class="btn btn-primary" data-act="next" data-autofocus>${esc(t('fb.next'))} <kbd>Enter</kbd></button>
    </div>`;
}

function cardBody(term, lang, native, tagHtml) {
  const top = `
    <p class="ex-label">${tagHtml}</p>
    ${termBlock(term, lang, native, 'xl')}
    <div class="btn-row">${speakBtn(term, lang)}${slowBtn(term, lang)}</div>`;
  if (!session.revealed) {
    return `${top}<button type="button" class="btn btn-primary btn-lg" data-act="reveal" data-autofocus>${esc(t('card.reveal'))} <kbd>Space</kbd></button>`;
  }
  return `${top}
    <div class="meaning-box">
      <p class="meaning-main">${meaningText(term, lang, native)}</p>
      ${exampleBlock(term, [lang, native], 2, native)}
      ${noteBlock(term)}
    </div>
    <div class="grade">
      <button type="button" class="btn g-again" data-grade="0"><span><kbd>1</kbd> ${esc(t('grade.again'))}</span><small>${esc(t('grade.againSub'))}</small></button>
      <button type="button" class="btn g-good" data-grade="1" data-autofocus><span><kbd>2</kbd> ${esc(t('grade.good'))}</span><small>${esc(t('grade.goodSub'))}</small></button>
      <button type="button" class="btn g-easy" data-grade="2"><span><kbd>3</kbd> ${esc(t('grade.easy'))}</span><small>${esc(t('grade.easySub'))}</small></button>
    </div>`;
}

function choiceBody(term, lang, native, tagHtml) {
  const a = session.answered;
  const options = session.options.map((o, i) => {
    let cls = 'choice';
    if (a && o.id === term.id) cls += ' is-right';
    else if (a && a.choice === i) cls += ' is-wrong';
    return `<button type="button" class="${cls}" data-opt="${i}" ${a ? 'disabled' : ''}><kbd>${i + 1}</kbd><span lang="${LANG_ATTR[o.lang]}">${esc(o.text)}</span></button>`;
  }).join('');
  const word = session.showWord || a
    ? termBlock(term, lang, native, 'lg')
    : `<button type="button" class="link-btn" data-act="showword">${esc(t('choice.showWord'))}</button>`;
  return `
    <p class="ex-label">${tagHtml} ${esc(t('choice.label'))}</p>
    <div class="btn-row">${speakBtn(term, lang, { big: true })}${slowBtn(term, lang)}</div>
    ${word}
    <div class="choices">${options}</div>
    ${a ? feedback(a.ok, noteBlock(term)) : ''}`;
}

function typeBody(term, lang, native, tagHtml) {
  const a = session.answered;
  const hint = a ? '' : session.hint
    ? `<p class="hint">${esc(t('type.hintText', { c: firstChar(term, lang) }))}</p>`
    : `<button type="button" class="link-btn" data-act="hint">${esc(t('type.hint'))}</button>`;
  const answer = a ? feedback(a.ok, `
      ${a.ok ? '' : `<p class="muted">${esc(t('fb.answer'))}</p>`}
      ${termBlock(term, lang, native, 'lg')}
      <div class="btn-row">${speakBtn(term, lang)}${slowBtn(term, lang)}</div>`) : '';
  return `
    <p class="ex-label">${tagHtml} ${esc(t('type.label', { lang: langLabel(lang) }))}</p>
    <p class="ex-prompt">${meaningText(term, lang, native)}</p>
    <form class="type-form" data-form="type" novalidate>
      <label class="sr" for="answer">${esc(t('type.place'))}</label>
      <input id="answer" class="input" lang="${LANG_ATTR[lang]}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
        placeholder="${esc(t('type.place'))}" value="${esc(session.input)}" ${a ? 'disabled' : 'data-autofocus'}>
      <button type="submit" class="btn btn-primary" ${a ? 'disabled' : ''}>${esc(t('type.check'))}</button>
    </form>
    <p class="hint">${esc(t(`typeHelp.${lang}`))}</p>
    ${hint}
    ${answer}`;
}

function speakBody(term, lang, native, tagHtml) {
  const a = session.answered;
  const available = canDictate();
  const mic = available
    ? `<button type="button" class="btn btn-lg mic${session.live ? ' is-live' : ''}" data-act="mic" ${a ? '' : 'data-autofocus'}>${ICON.mic} ${esc(session.live ? t('speak.stop') : t('speak.start'))}</button>`
    : `<p class="hint">${esc(t('speak.off'))}</p>`;
  const heard = session.heard ? `<p class="muted">${esc(t('speak.heard'))}</p><p class="heard" lang="${LANG_ATTR[lang]}">${esc(session.heard)}</p>` : '';
  let result = '';
  if (a) {
    const pct = Math.round(a.score * 100);
    const msg = a.score >= 0.8 ? t('fb.great') : a.score >= 0.5 ? t('fb.close') : t('fb.far');
    result = feedback(a.ok, `<p>${esc(t('speak.score', { n: pct }))} · ${esc(msg)}</p>
      ${a.ok ? '' : `<button type="button" class="btn" data-act="retry-speak">${esc(t('session.retry'))}</button>`}`);
  }
  return `
    <p class="ex-label">${tagHtml} ${esc(t('speak.label'))}</p>
    ${termBlock(term, lang, native, 'xl')}
    <div class="btn-row">${speakBtn(term, lang)}${slowBtn(term, lang)}</div>
    <p class="muted">${meaningText(term, lang, native)}</p>
    ${a ? '' : mic}
    ${heard}
    ${result}
    ${a ? '' : `<button type="button" class="btn btn-ghost" data-act="next">${esc(t('speak.skip'))}</button>`}`;
}

function renderSummary(el, ctx) {
  const { results } = session;
  const lang = session.journey.target;
  const native = session.journey.native;
  const right = results.filter((r) => r.ok).length;
  const fresh = results.filter((r) => r.isNew).length;
  const minutes = Math.max(1, Math.round((Date.now() - session.started) / 60000));
  const missed = [...new Set(results.filter((r) => !r.ok).map((r) => r.id))].map((id) => ctx.db.byId.get(id)).filter(Boolean);

  el.innerHTML = `
    ${practiceTabs()}
    <div class="summary">
      <h1>${esc(t('summary.title'))}</h1>
      <div class="summary-nums">
        <div><b class="num">${right}/${results.length}</b><span>${esc(t('summary.right'))}</span></div>
        <div><b class="num">${fresh}</b><span>${esc(t('summary.new'))}</span></div>
        <div><b class="num">${minutes}</b><span>${esc(t('summary.minutes'))}</span></div>
      </div>
      <section class="panel">
        <h2>${esc(t('summary.again'))}</h2>
        ${missed.length ? `<ul class="review-list">${missed.map((term) => `
          <li>
            <button type="button" class="term-btn" data-open="${esc(term.id)}">
              ${termBlock(term, lang, native, 'sm')}
              <span class="meaning">${meaningText(term, lang, native)}</span>
            </button>
            ${speakBtn(term, lang)}
          </li>`).join('')}</ul>` : `<p class="muted">${esc(t('summary.allGood'))}</p>`}
      </section>
      <div class="btn-row">
        <a class="btn btn-primary" href="#path" data-act="done" data-autofocus>${esc(t('summary.back'))}</a>
        <button type="button" class="btn" data-act="more">${esc(t('summary.more'))}</button>
      </div>
    </div>`;

  el.onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'done') session = null;
    if (act === 'more') {
      const { domain, ids } = session;
      session = null;
      startSession(ctx, { domain, ids });
      if (!session) rerender();
    }
  };
}
