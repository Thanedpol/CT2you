// Conversations: dialogues for every topic in four languages.
// #talk lists them; #talk/<id> opens one in "read and listen" or "reply" mode.
// In reply mode the learner plays role b: pick the right reply from three, hear it, then say it.

import { esc, shuffle, similarity, LANG_ATTR, scrollBehavior, decodeParam } from '../util.js';
import { t, label } from '../i18n.js';
import { LANG_CODES, groupedDomains, domainById, loadDialogues } from '../data.js';
import { ICON, langLabel, toast, levelPicker } from '../components.js';
import { getState, setLevel } from '../store.js';
import { pinyinLine, normalize } from '../pron.js';
import { speak, canDictate, startListening, stopListening, stopSpeaking } from '../speech.js';

const filters = { domain: 'all' };
const view = { show: null, mode: 'read', pron: true, trans: true };
let data = null;
let state = null;      // reply mode progress for the open dialogue
let playToken = 0;     // cancels "play all"
let ctxRef = null;

const routeId = () => {
  const [, id] = location.hash.slice(1).split('/');
  return decodeParam(id);
};

/** Leaving the page, or opening another dialogue: stop audio and the mic, drop the old dialogue's state. */
export function onLeave() {
  playToken++;
  stopSpeaking();
  if (state?.live) stopListening({ detach: true });
  state = null;
}

export function render(el, ctx) {
  ctxRef = ctx;
  if (!data) {
    el.innerHTML = `<p class="loading">${esc(t('talk.loading'))}</p>`;
    loadDialogues()
      .then((d) => { data = d; if (location.hash.startsWith('#talk')) ctx.rerender(); })
      .catch(() => { if (location.hash.startsWith('#talk')) el.innerHTML = `<div class="empty"><h1>${esc(t('talk.loadError'))}</h1></div>`; });
    return;
  }
  const id = routeId();
  const d = id && data.byId.get(id);
  if (d) renderDialogue(el, ctx, d);
  else renderList(el, ctx);
}

/** Strings that name the learner's role; dialogues where b is just "You" get a version without it. */
function roleT(key, d) {
  if (/^you/i.test(d.roles.b.en)) return t(`${key}You`);
  // "You are the customer": lower-case an English role name inside a sentence (Thai is unaffected).
  const role = label(d.roles.b).replace(/^([A-Z])(?![A-Z])/, (c) => c.toLowerCase());
  return t(key, { role });
}

// ---------- list ----------

function renderList(el, ctx) {
  state = null;
  const level = getState().level;
  const list = data.list.filter((d) => (filters.domain === 'all' || d.domain === filters.domain) && (!level || d.level === level));
  // One row per topic, in the glossary's topic order.
  const groups = groupedDomains().flatMap((g) => g.domains)
    .map((dom) => ({ dom, items: list.filter((d) => d.domain === dom.id) }))
    .filter((g) => g.items.length);

  el.innerHTML = `
    <header class="view-head">
      <h1>${esc(t('talk.title'))}</h1>
      <p class="lead">${esc(t('talk.lead', { n: data.list.length, d: new Set(data.list.map((d) => d.domain)).size }))}</p>
    </header>
    <div class="talk-filters">
      <label>
        <span class="sr">${esc(t('glo.domains'))}</span>
        <select id="tdomain" class="input">
          <option value="all">${esc(t('glo.all'))}</option>
          ${groupedDomains().map((g) => `<optgroup label="${esc(label(g.label) || t('glo.domains'))}">${g.domains.map((x) => `<option value="${esc(x.id)}" ${filters.domain === x.id ? 'selected' : ''}>${esc(label(x.label))}</option>`).join('')}</optgroup>`).join('')}
        </select>
      </label>
      ${levelPicker(level)}
    </div>
    ${groups.length ? groups.map((g) => `
      <section class="talk-group">
        <h2 class="results-title">${esc(label(g.dom.label))}</h2>
        <ul class="talk-cards plain">
          ${g.items.map((d) => `
            <li>
              <a class="talk-card" href="#talk/${encodeURIComponent(d.id)}">
                <span class="talk-card-tags"><span class="tag">${esc(t(`level.${d.level}`))}</span></span>
                <span class="talk-card-title">${esc(label(d.title))}</span>
                <span class="talk-card-scene">${esc(label(d.scene))}</span>
                <span class="talk-card-meta">${esc(t('talk.lines', { n: d.lines.length }))}</span>
              </a>
            </li>`).join('')}
        </ul>
      </section>`).join('') : `<div class="empty"><h2>${esc(t('talk.empty'))}</h2></div>`}`;

  el.onchange = (e) => {
    if (e.target.id === 'tdomain') { filters.domain = e.target.value; ctx.rerender(); }
  };
  el.onclick = (e) => {
    const lv = e.target.closest('[data-level-pick]');
    if (lv) { setLevel(Number(lv.dataset.levelPick)); ctx.rerender(); }
  };
}

// ---------- one dialogue ----------

function langs(ctx) {
  const show = view.show ?? ctx.journey.target;
  const native = ctx.journey.native;
  const trans = native !== show ? native : (show === 'th' ? 'en' : 'th');
  return { show, trans };
}

function lineBlock(line, show) {
  const e = line[show];
  const main = esc(e.text);
  let pron = '';
  // Whole sentences read better with pinyin on its own line than as ruby over each character.
  if (show === 'zh') pron = pinyinLine(e.pinyin);
  if (show === 'ja') pron = `<span class="ln-kana" lang="ja">${esc(e.kana)}</span><span class="ln-rom">${esc(e.romaji)}</span>`;
  if (show === 'th') pron = `<span class="ln-rom" lang="th-Latn">${esc(e.rom)}</span>`;
  return `<p class="ln-text" lang="${LANG_ATTR[show]}">${main}</p>${pron && view.pron ? `<p class="ln-pron">${pron}</p>` : ''}`;
}

function bubble(d, line, i, { show, trans }, extra = '') {
  return `
    <li class="bubble-row who-${line.who}" data-line="${i}">
      <span class="who">${esc(label(d.roles[line.who]))}</span>
      <div class="bubble-msg">
        ${lineBlock(line, show)}
        ${view.trans ? `<p class="ln-trans" lang="${LANG_ATTR[trans]}">${esc(line[trans].text)}</p>` : ''}
        ${extra}
      </div>
      <button type="button" class="icon-btn" data-say="${i}" aria-label="${esc(t('a11y.listen', { word: line[show].text }))}">${ICON.speaker}</button>
    </li>`;
}

function renderDialogue(el, ctx, d) {
  const L = langs(ctx);
  if (view.mode === 'reply' && (!state || state.id !== d.id || state.show !== L.show)) state = newState(d, L.show);
  const others = data.list.filter((x) => x.domain === d.domain && x.id !== d.id);

  el.innerHTML = `
    <p class="crumbs"><a href="#talk">${esc(t('talk.back'))}</a></p>
    <header class="view-head talk-head">
      <p class="talk-card-tags"><span class="tag">${esc(label(domainById(d.domain)?.label))}</span><span class="tag">${esc(t(`level.${d.level}`))}</span></p>
      <h1>${esc(label(d.title))}</h1>
      <p class="lead">${esc(label(d.scene))}</p>
    </header>
    <div class="talk-bar">
      <div class="seg" role="group" aria-label="${esc(t('talk.mode'))}">
        <button type="button" data-mode="read" aria-pressed="${view.mode === 'read'}">${esc(t('talk.read'))}</button>
        <button type="button" data-mode="reply" aria-pressed="${view.mode === 'reply'}">${esc(t('talk.reply'))}</button>
      </div>
      <div class="seg seg-sm" role="group" aria-label="${esc(t('glo.showAs'))}">
        ${LANG_CODES.map((l) => `<button type="button" data-show="${l}" aria-pressed="${l === L.show}">${esc(langLabel(l))}</button>`).join('')}
      </div>
      <div class="talk-toggles">
        <label class="check"><input type="checkbox" data-toggle="pron" ${view.pron ? 'checked' : ''}> ${esc(t('talk.showPron'))}</label>
        <label class="check"><input type="checkbox" data-toggle="trans" ${view.trans ? 'checked' : ''}> ${esc(t('talk.showTrans'))}</label>
      </div>
    </div>
    ${view.mode === 'read' ? readPane(d, L) : replyPane(d, L)}
    ${others.length ? `
      <nav class="talk-more" aria-label="${esc(t('talk.moreTitle'))}">
        <h2 class="results-title">${esc(t('talk.moreTitle'))}</h2>
        <ul class="plain">${others.map((x) => `<li><a href="#talk/${encodeURIComponent(x.id)}">${esc(label(x.title))}</a> <span class="tag">${esc(t(`level.${x.level}`))}</span></li>`).join('')}</ul>
      </nav>` : ''}`;

  el.onchange = (e) => {
    const tg = e.target.dataset.toggle;
    if (tg) { view[tg] = e.target.checked; ctx.rerender(); }
  };
  el.onclick = (e) => onDialogueClick(e, ctx, d, L);
}

function readPane(d, L) {
  return `
    <div class="btn-row talk-actions">
      <button type="button" class="btn btn-primary" data-act="play-all">${ICON.speaker}<span>${esc(t('talk.playAll'))}</span></button>
      <button type="button" class="btn" data-mode="reply">${esc(roleT('talk.tryReply', d))}</button>
    </div>
    <ol class="chat plain">${d.lines.map((line, i) => bubble(d, line, i, L)).join('')}</ol>`;
}

// ---------- reply mode ----------

function newState(d, show) {
  const pool = data.list.filter((x) => x.domain !== d.domain).flatMap((x) => x.lines.filter((l) => l.who === 'b'));
  const options = {};
  d.lines.forEach((line, i) => {
    if (line.who !== 'b') return;
    const used = new Set([line[show].text]);
    const picks = [];
    for (const l of shuffle(pool)) {
      if (picks.length === 2) break;
      if (used.has(l[show].text)) continue;
      used.add(l[show].text);
      picks.push(l);
    }
    options[i] = shuffle([{ line, right: true }, ...picks.map((l) => ({ line: l, right: false }))]);
  });
  // Show a's opening lines up to the learner's first turn.
  const first = d.lines.findIndex((l) => l.who === 'b');
  return { id: d.id, show, at: first, options, picked: {}, said: {}, heard: '', live: false, started: false };
}

function replyPane(d, L) {
  const s = state;
  const done = s.at >= d.lines.length;
  const shown = d.lines.slice(0, Math.min(s.at + (s.picked[s.at] ? 1 : 0), d.lines.length));
  const turn = !done && !s.picked[s.at] ? s.at : -1;
  const answered = !done && s.picked[s.at] ? s.at : -1;
  const right = Object.values(s.picked).filter((p) => p.right).length;
  const turns = Object.keys(s.options).length;

  return `
    <p class="talk-hint">${esc(roleT('talk.replyHint', d))}</p>
    <ol class="chat plain">
      ${shown.map((line, i) => bubble(d, line, i, L, i === answered ? sayBox(line, L.show) : '')).join('')}
    </ol>
    ${turn >= 0 ? `
      <section class="reply-box" aria-labelledby="reply-q">
        <h2 id="reply-q" class="reply-q">${esc(roleT('talk.yourTurn', d))}</h2>
        <ul class="reply-options plain">
          ${s.options[turn].map((o, k) => `
            <li><button type="button" class="reply-option" data-pick="${k}">
              ${lineBlock(o.line, L.show)}
            </button></li>`).join('')}
        </ul>
      </section>` : ''}
    ${answered >= 0 ? `<div class="btn-row talk-actions"><button type="button" class="btn btn-primary" data-act="next" data-autofocus>${esc(t('talk.next'))}</button></div>` : ''}
    ${done ? `
      <section class="talk-done">
        <h2>${esc(t('talk.doneTitle'))}</h2>
        <p>${esc(t('talk.doneScore', { right, n: turns }))}</p>
        <div class="btn-row">
          <button type="button" class="btn btn-primary" data-act="again">${esc(t('talk.again'))}</button>
          <button type="button" class="btn" data-mode="read">${esc(t('talk.read'))}</button>
        </div>
      </section>` : ''}`;
}

/** After picking: the result, then hear it and say it. */
function sayBox(line, show) {
  const p = state.picked[state.at];
  const said = state.said[state.at];
  const heard = state.heard && state.listenAt === state.at ? state.heard : '';
  return `
    <div class="say-box">
      <p class="feedback-line ${p.right ? 'ok' : 'bad'}">${esc(p.right ? t('talk.right') : t('talk.wrong'))}</p>
      <p class="say-q">${esc(t('talk.sayIt'))}</p>
      <div class="btn-row">
        <button type="button" class="btn btn-sm" data-say="${state.at}">${ICON.speaker}<span>${esc(t('talk.listen'))}</span></button>
        <button type="button" class="btn btn-sm" data-say-slow="${state.at}">0.7×</button>
        ${canDictate() ? `<button type="button" class="btn btn-sm${state.live ? ' is-live' : ''}" data-act="mic">${ICON.mic}<span>${esc(state.live ? t('talk.stop') : t('talk.speak'))}</span></button>` : ''}
      </div>
      ${heard ? `<p class="heard">${esc(t('talk.heard'))} <span lang="${LANG_ATTR[show]}">${esc(heard)}</span></p>` : ''}
      ${said ? `<p class="feedback-line ${said.ok ? 'ok' : 'bad'}">${esc(said.ok ? t('talk.saidOk') : t('talk.saidTry'))}</p>` : ''}
      ${canDictate() ? '' : `<p class="muted small">${esc(t('talk.noMic'))}</p>`}
    </div>`;
}

function advance(d) {
  state.at += 1;
  state.heard = '';
  // a's lines play on, up to the learner's next turn.
  while (state.at < d.lines.length && d.lines[state.at].who === 'a') state.at += 1;
}

function onDialogueClick(e, ctx, d, L) {
  const modeBtn = e.target.closest('[data-mode]');
  if (modeBtn) {
    playToken++;
    view.mode = modeBtn.dataset.mode;
    state = null;
    ctx.rerender();
    // Reply mode opens with the other speaker's first lines, read aloud.
    if (view.mode === 'reply') playLines(d.lines.slice(0, state?.at ?? 0), L.show);
    return;
  }
  const showBtn = e.target.closest('[data-show]');
  if (showBtn) {
    playToken++;
    view.show = showBtn.dataset.show;
    state = null;
    ctx.rerender();
    return;
  }
  const sayBtn = e.target.closest('[data-say], [data-say-slow]');
  if (sayBtn) {
    const i = Number(sayBtn.dataset.say ?? sayBtn.dataset.saySlow);
    say(d.lines[i], L.show, sayBtn.hasAttribute('data-say-slow'));
    return;
  }
  const pick = e.target.closest('[data-pick]');
  if (pick && state) {
    const o = state.options[state.at][Number(pick.dataset.pick)];
    state.picked[state.at] = { right: o.right };
    say(d.lines[state.at], L.show);
    ctx.rerender();
    revealTurn();
    return;
  }
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'play-all') playAll(d, L.show, e.target.closest('[data-act]'));
  if (act === 'next') {
    if (state.live) stopListening();
    const from = state.at + 1;
    advance(d);
    ctx.rerender();
    revealTurn();
    // Play the other speaker's lines that just appeared.
    const lines = d.lines.slice(from, state.at).filter((l) => l.who === 'a');
    playLines(lines, L.show);
  }
  if (act === 'again') {
    state = newState(d, L.show);
    ctx.rerender();
  }
  if (act === 'mic') toggleMic(d, L.show);
}

/** Keep the part that needs the learner's attention on screen. */
function revealTurn() {
  const target = document.querySelector('.reply-box, .say-box, .talk-done');
  target?.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() });
}

function say(line, show, slow = false) {
  return speak(line[show].text, show, { slow }).catch(() => toast(t('toast.noVoice', { lang: langLabel(show) })));
}

async function playLines(lines, show) {
  const my = ++playToken;
  for (const line of lines) {
    if (my !== playToken) return;
    // eslint-disable-next-line no-await-in-loop
    await say(line, show);
  }
}

async function playAll(d, show, btn) {
  const my = ++playToken;
  btn?.classList.add('is-playing');
  for (let i = 0; i < d.lines.length; i++) {
    if (my !== playToken) break;
    const row = document.querySelector(`.chat [data-line="${i}"]`);
    row?.classList.add('is-current');
    row?.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() });
    // eslint-disable-next-line no-await-in-loop
    await say(d.lines[i], show);
    row?.classList.remove('is-current');
  }
  btn?.classList.remove('is-playing');
}

function toggleMic(d, show) {
  if (state.live) { stopListening(); return; }
  const at = state.at;
  state.heard = '';
  state.listenAt = at;
  state.live = true;
  const target = d.lines[at][show].text;
  // Results arrive later; ignore them if the learner has moved to another dialogue or page.
  const mine = state;
  const current = () => state === mine;
  const check = () => {
    const score = similarity(normalize(mine.heard, show), normalize(target, show));
    mine.said[at] = { ok: score >= 0.7 };
  };
  // startListening must run synchronously inside this click handler.
  startListening({
    partial: (text) => {
      if (!current()) return;
      mine.heard = text;
      // Update just the transcript while it streams; redraw the page only to add it the first time.
      const live = document.querySelector('.heard [lang]');
      if (live) live.textContent = text;
      else ctxRef.rerender();
    },
    final: (text) => { if (current()) { mine.heard = text; stopListening(); } },
    state: (st) => {
      if (!current()) return;
      const was = mine.live;
      mine.live = st === 'listening';
      if (was && !mine.live && mine.heard.trim()) check();
      ctxRef.rerender();
    },
  }).catch((err) => {
    if (!current()) return;
    mine.live = false;
    if (err?.code === 'not_granted') toast(t('speak.denied'));
    ctxRef.rerender();
  });
  ctxRef.rerender();
}
