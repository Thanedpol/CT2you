// Flashcards for dictionary words: the word and its sound first, then the reading and meaning.
// Used by "My words" (kept words), the dictionary's A–Z list and the practice page (random words).
// A page owns a deck and passes clicks to deckClick; the deck tells it when to redraw or close.

import { esc, LANG_ATTR } from './util.js';
import { t } from './i18n.js';
import { ICON, toast } from './components.js';
import { gradeSaved, isSaved, toggleSaved } from './store.js';
import { lookup, gist, thaiOf, readingOf } from './dict.js';
import { pinyinLine } from './pron.js';

/** list: [{ lang, word, gist? }]; options.stopLabel names the button that leaves the cards. */
export function createDeck(list, { stopLabel = t('words.backToList') } = {}) {
  return { list, i: 0, flipped: false, knew: 0, stopLabel };
}

/** A short meaning to keep with a saved word: Thai first, else the English definition. */
export function shortGist(lang, entry) {
  const thai = thaiOf(lang, entry, 3).join(', ');
  const en = gist(lang, entry);
  return thai ? `${thai} · ${en}` : en;
}

function saveBtn(x) {
  const on = isSaved(x.lang, x.word);
  return `<button type="button" class="icon-btn" data-deck="save" aria-pressed="${on}" aria-label="${esc(t(on ? 'words.unsave' : 'words.save', { word: x.word }))}">${ICON.star}</button>`;
}

export function renderDeck(deck, box) {
  const c = deck;
  if (c.i >= c.list.length) {
    box.innerHTML = `
      <div class="talk-done">
        <h2>${esc(t('words.cardsDone'))}</h2>
        <p>${esc(t('words.cardsScore', { right: c.knew, n: c.list.length }))}</p>
        <div class="btn-row">
          <button type="button" class="btn btn-primary" data-deck="again" data-autofocus>${esc(t('talk.again'))}</button>
          <button type="button" class="btn" data-deck="stop">${esc(c.stopLabel)}</button>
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
        <div class="flash-tools">
          <button type="button" class="icon-btn" data-speak-text="${esc(x.word)}" data-lang="${x.lang}" aria-label="${esc(t('a11y.listen', { word: x.word }))}">${ICON.speaker}</button>
          ${saveBtn(x)}
        </div>
        ${c.flipped ? `<div class="flash-back" id="flash-back">${x.gist ? `<p>${esc(x.gist)}</p>` : `<p class="muted">${esc(t('dict.searching'))}</p>`}</div>` : ''}
      </div>
      <div class="btn-row flash-actions">
        ${c.flipped ? `
          <button type="button" class="btn" data-deck="again-card">${esc(t('words.notYet'))}</button>
          <button type="button" class="btn btn-primary" data-deck="knew" data-autofocus>${esc(t('words.knew'))}</button>
          <a class="btn btn-ghost" href="#dict/${x.lang}/${encodeURIComponent(x.word)}">${esc(t('words.openDict'))}</a>` : `
          <button type="button" class="btn btn-primary" data-deck="flip" data-autofocus>${esc(t('card.reveal'))}</button>`}
        <button type="button" class="btn btn-ghost" data-deck="stop">${esc(c.stopLabel)}</button>
      </div>
    </div>`;
  // Fill in the reading and a fuller meaning from the dictionary when the card is turned.
  if (c.flipped) {
    lookup(x.lang, x.word).then((entry) => {
      const back = box.querySelector('#flash-back');
      if (!back || !entry) return;
      const thai = thaiOf(x.lang, entry);
      const reading = readingOf(x.lang, entry);
      const readHtml = x.lang === 'zh' && entry.py?.[0] ? pinyinLine(entry.py[0]) : esc(reading);
      back.innerHTML = `
        ${reading && reading !== x.word ? `<p class="flash-read">${readHtml}</p>` : ''}
        ${thai.length ? `<p class="flash-th" lang="th">${esc(thai.join(', '))}</p>` : ''}
        <p lang="en">${esc(gist(x.lang, entry))}</p>`;
    }).catch(() => {});
  }
}

/**
 * Handle a click inside the deck. Returns 'redraw', 'stop' or 'again' (the page builds a new deck),
 * or null when the click was not for the deck.
 */
export function deckClick(deck, e) {
  const act = e.target.closest('[data-deck]')?.dataset.deck;
  if (!act) return null;
  const x = deck.list[deck.i];
  if (act === 'flip') { deck.flipped = true; return 'redraw'; }
  if (act === 'knew' || act === 'again-card') {
    const knew = act === 'knew';
    gradeSaved(x.lang, x.word, knew);    // only kept words keep a score
    if (knew) deck.knew += 1;
    deck.i += 1;
    deck.flipped = false;
    return 'redraw';
  }
  if (act === 'save') {
    const finish = (g) => {
      const on = toggleSaved(x.lang, x.word, g);
      toast(on ? t('toast.starOn') : t('toast.starOff'));
      const btn = e.target.closest('[data-deck]');
      btn?.setAttribute('aria-pressed', String(on));
      btn?.setAttribute('aria-label', t(on ? 'words.unsave' : 'words.save', { word: x.word }));
    };
    if (x.gist || isSaved(x.lang, x.word)) finish(x.gist ?? '');
    else lookup(x.lang, x.word).then((entry) => finish(entry ? shortGist(x.lang, entry) : '')).catch(() => finish(''));
    return 'none';
  }
  return act === 'stop' || act === 'again' ? act : null;
}
