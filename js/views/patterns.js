// Sentence patterns, shown inside the practice page.
// #practice/patterns lists the situations; #practice/patterns/<id> opens one.
// Each pattern is a ready-to-say sentence; most have one gap the learner fills by tapping a word under it.

import { esc, LANG_ATTR, decodeParam } from '../util.js';
import { t, label } from '../i18n.js';
import { LANG_CODES, loadPatterns, db } from '../data.js';
import { ICON, langLabel, levelPicker } from '../components.js';
import { getState, setLevel } from '../store.js';
import { pinyinLine } from '../pron.js';
import { fill, slotWord } from '../patterns-core.js';

const SLOT = '{x}';
let data = null;
const view = { show: null, pron: true, trans: true };
const picked = new Map();   // pattern id -> index of the slot word shown

const situationId = () => decodeParam(location.hash.slice(1).split('/')[2]);
const onPage = () => location.hash.startsWith('#practice/patterns');

export function onLeave() {}

/** Render the patterns part of the practice page. tabs is the practice tab bar markup. */
export function render(el, ctx, tabs) {
  if (!data) {
    el.innerHTML = `${tabs}<p class="loading">${esc(t('pt.loading'))}</p>`;
    loadPatterns()
      .then((d) => { data = d; if (onPage()) ctx.rerender(); })
      .catch(() => { if (onPage()) el.innerHTML = `${tabs}<div class="empty"><h2>${esc(t('pt.loadError'))}</h2></div>`; });
    return;
  }
  const sit = data.situations.find((s) => s.id === situationId());
  if (sit) renderSituation(el, ctx, tabs, sit);
  else renderList(el, ctx, tabs);
}

const levelOk = (p, level) => !level || p.level === level;

// ---------- list ----------

function renderList(el, ctx, tabs) {
  const level = getState().level;
  const cards = data.situations
    .map((s) => ({ s, n: data.list.filter((p) => p.sit === s.id && levelOk(p, level)).length }))
    .filter((c) => c.n);

  el.innerHTML = `
    ${tabs}
    <header class="view-head">
      <h1>${esc(t('pt.title'))}</h1>
      <p class="lead">${esc(t('pt.lead'))}</p>
    </header>
    <div class="talk-filters">${levelPicker(level)}</div>
    ${cards.length ? `
      <ul class="talk-cards plain">
        ${cards.map(({ s, n }) => `
          <li>
            <a class="talk-card" href="#practice/patterns/${encodeURIComponent(s.id)}">
              <span class="talk-card-title">${esc(label(s.label))}</span>
              <span class="talk-card-scene">${esc(label(s.lead))}</span>
              <span class="talk-card-meta">${esc(t('pt.count', { n }))}</span>
            </a>
          </li>`).join('')}
      </ul>` : `<div class="empty"><h2>${esc(t('pt.empty'))}</h2></div>`}`;

  el.onclick = (e) => {
    const lv = e.target.closest('[data-level-pick]');
    if (lv) { setLevel(Number(lv.dataset.levelPick)); ctx.rerender(); }
  };
}

// ---------- one situation ----------

function langs(ctx) {
  const show = view.show ?? ctx.journey.target;
  const native = ctx.journey.native;
  const trans = native !== show ? native : (show === 'th' ? 'en' : 'th');
  return { show, trans };
}

/** The sentence with the slot word marked, so the learner sees which part changes. */
function markedText(p, lang, i) {
  const text = p[lang].text;
  if (i === null) return esc(text);
  const [before, after] = text.split(SLOT);
  return `${esc(before)}<mark class="pt-slot">${esc(slotWord(p, i, lang, db().byId))}</mark>${esc(after)}`;
}

function reading(line, lang) {
  if (!view.pron) return '';
  let pron = '';
  if (lang === 'zh') pron = pinyinLine(line.pinyin);
  if (lang === 'ja') pron = `${line.kana && line.kana !== line.text ? `<span class="ln-kana" lang="ja">${esc(line.kana)}</span>` : ''}<span class="ln-rom">${esc(line.romaji)}</span>`;
  if (lang === 'th') pron = `<span class="ln-rom" lang="th-Latn">${esc(line.rom)}</span>`;
  if (lang === 'en') pron = `<span class="ln-rom" lang="th">${esc(line.say)}</span>`;
  return pron ? `<p class="ln-pron">${pron}</p>` : '';
}

function item(p, L) {
  const terms = db().byId;
  const slots = Array.isArray(p.fill) && p.fill.length > 0;
  const i = slots ? Math.min(picked.get(p.id) ?? 0, p.fill.length - 1) : null;
  const line = fill(p, L.show, i, terms);
  const trans = fill(p, L.trans, i, terms);
  return `
    <li class="pt-item" data-pid="${esc(p.id)}">
      <p class="pt-use">${esc(label(p.use))}</p>
      <div class="pt-say">
        <div class="pt-line">
          <p class="ln-text" lang="${LANG_ATTR[L.show]}">${markedText(p, L.show, i)}</p>
          ${reading(line, L.show)}
          ${view.trans ? `<p class="ln-trans" lang="${LANG_ATTR[L.trans]}">${esc(trans.text)}</p>` : ''}
        </div>
        <button type="button" class="icon-btn" data-speak-text="${esc(line.text)}" data-lang="${L.show}" aria-label="${esc(t('a11y.listen', { word: line.text }))}">${ICON.speaker}</button>
      </div>
      ${slots ? `
        <div class="pt-fill" role="group" aria-label="${esc(t('pt.swap', { slot: label(p.slot) }))}">
          <span class="pt-fill-label">${esc(label(p.slot))}</span>
          ${p.fill.map((_, k) => `<button type="button" class="chip" data-fill="${k}" aria-pressed="${k === i}" lang="${LANG_ATTR[L.show]}">${esc(slotWord(p, k, L.show, terms))}</button>`).join('')}
        </div>` : ''}
      ${p.note ? `<p class="pt-note">${esc(label(p.note))}</p>` : ''}
    </li>`;
}

function renderSituation(el, ctx, tabs, sit) {
  const L = langs(ctx);
  const level = getState().level;
  const list = data.list.filter((p) => p.sit === sit.id && levelOk(p, level));
  const others = data.situations.filter((s) => s.id !== sit.id);

  el.innerHTML = `
    ${tabs}
    <p class="crumbs"><a href="#practice/patterns">${esc(t('pt.back'))}</a></p>
    <header class="view-head">
      <h1>${esc(label(sit.label))}</h1>
      <p class="lead">${esc(label(sit.lead))}</p>
    </header>
    <div class="talk-bar">
      <div class="seg seg-sm" role="group" aria-label="${esc(t('glo.showAs'))}">
        ${LANG_CODES.map((l) => `<button type="button" data-show="${l}" aria-pressed="${l === L.show}">${esc(langLabel(l))}</button>`).join('')}
      </div>
      <div class="talk-toggles">
        <label class="check"><input type="checkbox" data-toggle="pron" ${view.pron ? 'checked' : ''}> ${esc(t('talk.showPron'))}</label>
        <label class="check"><input type="checkbox" data-toggle="trans" ${view.trans ? 'checked' : ''}> ${esc(t('talk.showTrans'))}</label>
      </div>
      ${levelPicker(level)}
    </div>
    ${L.show === 'th' ? `<p class="pt-hint">${esc(t('pt.thaiPolite'))}</p>` : ''}
    ${list.length
      ? `<ol class="pt-list plain">${list.map((p) => item(p, L)).join('')}</ol>`
      : `<div class="empty"><h2>${esc(t('pt.empty'))}</h2></div>`}
    <nav class="talk-more" aria-label="${esc(t('pt.more'))}">
      <h2 class="results-title">${esc(t('pt.more'))}</h2>
      <ul class="plain">${others.map((s) => `<li><a href="#practice/patterns/${encodeURIComponent(s.id)}">${esc(label(s.label))}</a></li>`).join('')}</ul>
    </nav>`;

  el.onchange = (e) => {
    const tg = e.target.dataset.toggle;
    if (tg) { view[tg] = e.target.checked; ctx.rerender(); }
  };
  el.onclick = (e) => {
    const sh = e.target.closest('[data-show]');
    if (sh) { view.show = sh.dataset.show; ctx.rerender(); return; }
    const lv = e.target.closest('[data-level-pick]');
    if (lv) { setLevel(Number(lv.dataset.levelPick)); ctx.rerender(); return; }
    const f = e.target.closest('[data-fill]');
    if (f) {
      // Redraw only this sentence, and keep focus on the word button for keyboard users.
      const li = f.closest('[data-pid]');
      const p = data.byId.get(li.dataset.pid);
      const k = Number(f.dataset.fill);
      picked.set(p.id, k);
      li.outerHTML = item(p, L);
      el.querySelector(`[data-pid="${CSS.escape(p.id)}"] [data-fill="${k}"]`)?.focus();
    }
  };
}
