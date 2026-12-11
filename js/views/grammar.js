// Basics and grammar, shown inside the practice page.
// #practice/grammar lists the lessons of one language; #practice/grammar/<id> opens a lesson with its quiz.

import { esc, shuffle, LANG_ATTR, scrollBehavior, decodeParam } from '../util.js';
import { t, tIn, getUi } from '../i18n.js';
import { loadGrammar, langById } from '../data.js';
import { ICON, langLabel, levelPicker } from '../components.js';
import { getState, setOption, recordLesson, setLevel } from '../store.js';
import { pinyinLine } from '../pron.js';
import { BANDS, bandLabel } from '../bands.js';

const LANGS = ['en', 'zh', 'ja'];
let data = null;
let pick = null;       // chosen language; defaults to the learner's target
let quiz = null;       // { id, order, i, picked, right }

/** Lessons read in Thai or English only, chosen on the page (defaults to the interface language). */
const readLang = () => getState().lessonLang ?? (getUi() === 'en' ? 'en' : 'th');
const rl = (obj) => obj?.[readLang()] ?? obj?.th ?? '';
const tr = (key, vars) => tIn(readLang(), key, vars);
const langName = (code) => rl(langById(code)?.label);

function readSwitch() {
  const cur = readLang();
  return `
    <div class="gr-read">
      <span class="muted small" id="gr-read-label">${esc(t('gr.readIn'))}</span>
      <div class="seg seg-sm" role="group" aria-labelledby="gr-read-label">
        <button type="button" data-rlang="th" aria-pressed="${cur === 'th'}" lang="th">ไทย</button>
        <button type="button" data-rlang="en" aria-pressed="${cur === 'en'}" lang="en">English</button>
      </div>
    </div>`;
}

/** Handle the reading switch; returns true when the click was on it. */
function onReadSwitch(e, ctx) {
  const b = e.target.closest('[data-rlang]');
  if (!b) return false;
  setOption('lessonLang', b.dataset.rlang);
  ctx.rerender();
  return true;
}

const lessonId = () => decodeParam(location.hash.slice(1).split('/')[2]);

export function onLeave() {
  quiz = null;
}

/** Render the grammar part of the practice page. tabs is the practice tab bar markup. */
export function render(el, ctx, tabs) {
  if (!data) {
    el.innerHTML = `${tabs}<p class="loading">${esc(t('gr.loading'))}</p>`;
    loadGrammar()
      .then((d) => { data = d; if (location.hash.startsWith('#practice/grammar')) ctx.rerender(); })
      .catch(() => { if (location.hash.startsWith('#practice/grammar')) el.innerHTML = `${tabs}<div class="empty"><h2>${esc(t('gr.loadError'))}</h2></div>`; });
    return;
  }
  const lesson = data.byId.get(lessonId());
  if (lesson) renderLesson(el, ctx, lesson);
  else renderList(el, ctx, tabs);
}

// ---------- list ----------

function currentLang(ctx) {
  if (pick) return pick;
  return LANGS.includes(ctx.journey.target) ? ctx.journey.target : 'en';
}

function lessonsOf(lang) {
  return data.list.filter((l) => l.lang === lang);
}

function card(l, n) {
  const done = getState().lessons[l.id];
  return `
    <li>
      <a class="lesson-card${done ? ' is-done' : ''}" href="#practice/grammar/${encodeURIComponent(l.id)}">
        <span class="lesson-n">${n}</span>
        <span class="lesson-body">
          <span class="lesson-title">${esc(rl(l.title))}</span>
          <span class="lesson-sum">${esc(rl(l.summary))}</span>
        </span>
        ${done ? `<span class="lesson-score" title="${esc(tr('gr.best'))}">✓ ${done.best}/${done.total}</span>` : ''}
      </a>
    </li>`;
}

function renderList(el, ctx, tabs) {
  quiz = null;
  const lang = currentLang(ctx);
  const level = getState().level;
  const all = lessonsOf(lang);
  const shown = all.filter((l) => !level || l.level === level);
  const doneN = all.filter((l) => getState().lessons[l.id]).length;
  const numberOf = new Map(all.map((l, i) => [l.id, i + 1]));
  const basics = shown.filter((l) => l.unit === 'basics');
  const grammarBy = BANDS[lang].map(([band]) => ({ band, items: shown.filter((l) => l.unit === 'grammar' && l.band === band) })).filter((g) => g.items.length);

  el.innerHTML = `
    ${tabs}
    <header class="view-head">
      <h1>${esc(tr('gr.title'))}</h1>
      <p class="lead">${esc(tr('gr.lead'))}</p>
    </header>
    <div class="gr-bar">
      <div class="seg" role="group" aria-label="${esc(t('gr.lang'))}">
        ${LANGS.map((l) => `<button type="button" data-glang="${l}" aria-pressed="${l === lang}">${esc(langLabel(l))}</button>`).join('')}
      </div>
      ${levelPicker(level)}
      ${readSwitch()}
    </div>
    <p class="muted gr-progress">${esc(tr('gr.progress', { done: doneN, n: all.length }))}</p>
    ${grammarBy.length > 1 ? `
      <nav class="gr-jump" aria-label="${esc(tr('gr.jump'))}">
        ${grammarBy.map((g) => `<button type="button" class="chip" data-jump="${esc(g.band)}">${esc(bandLabel(g.band))}</button>`).join('')}
      </nav>` : ''}
    ${basics.length ? `
      <section class="gr-section">
        <h2 class="results-title">${esc(tr('gr.basics'))}</h2>
        <ul class="lesson-list plain">${basics.map((l) => card(l, numberOf.get(l.id))).join('')}</ul>
      </section>` : ''}
    ${grammarBy.map((g) => `
      <section class="gr-section" id="band-${esc(g.band)}" tabindex="-1">
        <h2 class="results-title gr-band"><span class="gr-band-name">${esc(bandLabel(g.band))}</span> ${esc(tr(`band.${g.band}`))}</h2>
        <ul class="lesson-list plain">${g.items.map((l) => card(l, numberOf.get(l.id))).join('')}</ul>
      </section>`).join('')}
    ${shown.length ? '' : `<div class="empty"><h2>${esc(tr('gr.empty'))}</h2></div>`}`;

  el.onclick = (e) => {
    if (onReadSwitch(e, ctx)) return;
    const g = e.target.closest('[data-glang]');
    if (g) { pick = g.dataset.glang; ctx.rerender(); return; }
    const lv = e.target.closest('[data-level-pick]');
    if (lv) { setLevel(Number(lv.dataset.levelPick)); ctx.rerender(); return; }
    const jump = e.target.closest('[data-jump]');
    if (jump) {
      // The page uses the hash for routing, so jump by scrolling instead of a #band link.
      const target = el.querySelector(`#band-${CSS.escape(jump.dataset.jump)}`);
      target?.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
      target?.focus({ preventScroll: true });
    }
  };
}

// ---------- lesson ----------

function exampleRow(l, ex) {
  const rlang = readLang();
  let reading = '';
  if (l.lang === 'zh' && ex.pinyin) reading = pinyinLine(ex.pinyin);
  if (l.lang === 'ja') reading = [ex.kana && ex.kana !== ex.text ? `<span lang="ja">${esc(ex.kana)}</span>` : '', ex.romaji ? `<span>${esc(ex.romaji)}</span>` : ''].filter(Boolean).join('<br>');
  // Translation in the reading language; an English sentence read in English needs none.
  const trans = l.lang === 'en' && rlang === 'en' ? '' : ex[rlang] ?? ex.th;
  const transLang = rlang;
  return `
    <li class="gr-ex">
      <button type="button" class="icon-btn" data-speak-text="${esc(ex.text)}" data-lang="${l.lang}" aria-label="${esc(t('a11y.listen', { word: ex.text }))}">${ICON.speaker}</button>
      <div>
        <p class="gr-ex-text" lang="${LANG_ATTR[l.lang]}">${esc(ex.text)}</p>
        ${reading ? `<p class="gr-ex-read">${reading}</p>` : ''}
        ${trans ? `<p class="gr-ex-trans" lang="${transLang}">${esc(trans)}</p>` : ''}
      </div>
    </li>`;
}

/** The first column holds the target-language item; give it a listen button. */
function firstCell(l, c) {
  // Chinese and Japanese cells may add a romanised hint ("か k"); speak only the script part.
  const say = l.lang === 'en' ? c : c.replace(/\s+[A-Za-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü].*$/, '') || c;
  return `<td lang="${LANG_ATTR[l.lang]}"><span class="gr-cell"><span>${esc(c)}</span><button type="button" class="icon-btn icon-btn-sm" data-speak-text="${esc(say)}" data-lang="${l.lang}" aria-label="${esc(t('a11y.listen', { word: say }))}">${ICON.speaker}</button></span></td>`;
}

/** Other cells: a target-language string, or a { th, en } meaning shown in the reading language. */
function cell(l, c) {
  return typeof c === 'string' ? `<td lang="${LANG_ATTR[l.lang]}">${esc(c)}</td>` : `<td>${esc(rl(c))}</td>`;
}

function tableBlock(l) {
  if (!l.table) return '';
  const head = l.table.head[readLang()] ?? l.table.head.th;
  return `
    <div class="gr-table-wrap">
      <table class="gr-table">
        <thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead>
        <tbody>${l.table.rows.map((r) => `<tr>${r.map((c, i) => (i === 0 ? firstCell(l, c) : cell(l, c))).join('')}</tr>`).join('')}</tbody>
      </table>
    </div>`;
}

function renderLesson(el, ctx, l) {
  const all = lessonsOf(l.lang);
  const i = all.indexOf(l);
  const prev = all[i - 1];
  const next = all[i + 1];
  const done = getState().lessons[l.id];
  const paras = l.explain[readLang()] ?? l.explain.th;
  const rlang = readLang();

  el.innerHTML = `
    <p class="crumbs"><a href="#practice/grammar">${esc(tr('gr.back', { lang: langName(l.lang) }))}</a></p>
    <header class="view-head gr-head">
      <p class="talk-card-tags">
        <span class="tag">${esc(langName(l.lang))}</span>
        <span class="tag">${esc(tr(l.unit === 'basics' ? 'gr.basics' : 'gr.grammar'))}</span>
        <span class="tag">${esc(bandLabel(l.band))}</span>
      </p>
      <h1 lang="${rlang}">${esc(rl(l.title))}</h1>
      <p class="lead" lang="${rlang}">${esc(rl(l.summary))}</p>
      ${readSwitch()}
    </header>
    <article class="gr-lesson" lang="${rlang}">
      <section class="gr-explain">${paras.map((p) => `<p>${esc(p)}</p>`).join('')}</section>
      ${l.pattern ? `
        <section class="gr-pattern" aria-label="${esc(tr('gr.pattern'))}">
          <p class="gr-pattern-text" lang="${LANG_ATTR[l.lang]}">${esc(l.pattern.text)}</p>
          <p class="muted">${esc(rl(l.pattern))}</p>
        </section>` : ''}
      ${tableBlock(l)}
      ${l.tips?.length ? `
        <section class="gr-tips">
          <h2>${esc(tr('gr.tips'))}</h2>
          <ul>${l.tips.map((tip) => `<li>${esc(rl(tip))}</li>`).join('')}</ul>
        </section>` : ''}
      <section>
        <h2>${esc(tr('gr.examples'))}</h2>
        <ul class="gr-examples plain">${l.examples.map((ex) => exampleRow(l, ex)).join('')}</ul>
      </section>
      <section class="gr-quiz" id="gr-quiz" aria-live="polite">${quizBlock(l, done)}</section>
    </article>
    <nav class="gr-nav" aria-label="${esc(tr('gr.nav'))}">
      ${prev ? `<a class="btn" href="#practice/grammar/${encodeURIComponent(prev.id)}">← ${esc(rl(prev.title))}</a>` : '<span></span>'}
      ${next ? `<a class="btn" href="#practice/grammar/${encodeURIComponent(next.id)}">${esc(rl(next.title))} →</a>` : ''}
    </nav>`;

  el.onclick = (e) => {
    if (onReadSwitch(e, ctx)) return;
    const act = e.target.closest('[data-qact]')?.dataset.qact;
    const opt = e.target.closest('[data-qopt]');
    if (act === 'start' || act === 'again') {
      // Shuffle the questions and, inside each, the options, so the answer is never always in the same place.
      quiz = { id: l.id, order: shuffle(l.quiz.map((_, k) => k)), opts: l.quiz.map((q) => shuffle(q.options.map((_, k) => k))), i: 0, picked: null, right: 0 };
      drawQuiz(el, l);
    } else if (opt && quiz && quiz.picked === null) {
      quiz.picked = Number(opt.dataset.qopt);
      if (quiz.picked === l.quiz[quiz.order[quiz.i]].answer) quiz.right += 1;
      drawQuiz(el, l);
    } else if (act === 'next' && quiz) {
      quiz.i += 1;
      quiz.picked = null;
      if (quiz.i >= quiz.order.length) recordLesson(l.id, quiz.right, quiz.order.length);
      drawQuiz(el, l);
    }
  };
}

function drawQuiz(el, l) {
  const box = el.querySelector('#gr-quiz');
  if (!box) return;
  box.innerHTML = quizBlock(l, getState().lessons[l.id]);
  box.querySelector('[data-autofocus]')?.focus({ preventScroll: true });
  box.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() });
}

function quizBlock(l, done) {
  if (!quiz || quiz.id !== l.id) {
    return `
      <h2>${esc(tr('gr.quiz'))}</h2>
      <p class="muted">${esc(done ? tr('gr.quizDone', { best: done.best, n: done.total }) : tr('gr.quizLead', { n: l.quiz.length }))}</p>
      <button type="button" class="btn btn-primary" data-qact="start">${esc(tr(done ? 'gr.quizAgain' : 'gr.quizStart'))}</button>`;
  }
  if (quiz.i >= quiz.order.length) {
    const all = quiz.right === quiz.order.length;
    return `
      <h2>${esc(tr('gr.quizEnd'))}</h2>
      <p class="gr-score">${esc(tr('gr.score', { right: quiz.right, n: quiz.order.length }))}</p>
      <p class="muted">${esc(tr(all ? 'gr.allRight' : 'gr.reviewHint'))}</p>
      <div class="btn-row"><button type="button" class="btn" data-qact="again">${esc(tr('gr.quizAgain'))}</button></div>`;
  }
  const q = l.quiz[quiz.order[quiz.i]];
  const answered = quiz.picked !== null;
  // A sentence to translate comes as { th, en } and follows the reading language.
  const prompt = typeof q.prompt === 'string' ? q.prompt : rl(q.prompt);
  const promptLang = typeof q.prompt === 'string' ? LANG_ATTR[l.lang] : readLang();
  return `
    <p class="muted small">${esc(tr('gr.qOf', { i: quiz.i + 1, n: quiz.order.length }))}</p>
    <h2 class="gr-ask">${esc(rl(q.ask))}</h2>
    <p class="gr-prompt" lang="${promptLang}">${esc(prompt)}</p>
    <ul class="gr-options plain">
      ${quiz.opts[quiz.order[quiz.i]].map((k) => {
        const o = q.options[k];
        const state = !answered ? '' : k === q.answer ? ' is-right' : k === quiz.picked ? ' is-wrong' : '';
        return `<li><button type="button" class="gr-option${state}" data-qopt="${k}" ${answered ? 'disabled' : ''} lang="${LANG_ATTR[l.lang]}">${esc(o)}</button></li>`;
      }).join('')}
    </ul>
    ${answered ? `
      <p class="feedback-line ${quiz.picked === q.answer ? 'ok' : 'bad'}">${esc(tr(quiz.picked === q.answer ? 'gr.right' : 'gr.wrong'))}</p>
      <p class="gr-why">${esc(rl(q.why))}</p>
      <button type="button" class="btn btn-primary" data-qact="next" data-autofocus>${esc(tr(quiz.i + 1 >= quiz.order.length ? 'gr.finish' : 'talk.next'))}</button>` : ''}`;
}
