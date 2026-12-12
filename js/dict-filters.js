// Filter controls for the big dictionary, shared by the dictionary page and the practice page.
// A filter is { pos, thai, single, chars } (see js/dict.js); controls only show what the chosen
// dictionary can filter by.

import { esc } from './util.js';
import { t } from './i18n.js';
import { POS, ZH_CHARS, isFiltering } from './dict.js';

const chip = (attr, value, on, text) =>
  `<button type="button" class="chip" ${attr}="${value}" aria-pressed="${on}">${esc(text)}</button>`;

/** Markup for the filters of one dictionary. withClear adds a "clear filters" button when any is on. */
export function filterControls(lang, f, { withClear = true } = {}) {
  const pos = POS[lang];
  return `
    <div class="dict-filters" role="group" aria-label="${esc(t('dict.filters'))}">
      ${pos.length ? `
        <div class="dict-filter" role="group" aria-label="${esc(t('dict.pos'))}">
          <span class="dict-filter-name">${esc(t('dict.pos'))}</span>
          ${chip('data-fpos', '', !pos.includes(f.pos), t('dict.pos.all'))}
          ${pos.map((p) => chip('data-fpos', p, f.pos === p, t(`dict.pos.${p}`))).join('')}
        </div>` : ''}
      ${lang === 'zh' ? `
        <div class="dict-filter" role="group" aria-label="${esc(t('dict.chars'))}">
          <span class="dict-filter-name">${esc(t('dict.chars'))}</span>
          ${chip('data-fchars', 0, !ZH_CHARS.includes(f.chars), t('dict.chars.0'))}
          ${ZH_CHARS.map((n) => chip('data-fchars', n, f.chars === n, t(`dict.chars.${n}`))).join('')}
        </div>` : ''}
      <div class="dict-filter dict-filter-checks">
        <label class="check"><input type="checkbox" data-fcheck="thai" ${f.thai ? 'checked' : ''}> ${esc(t('dict.fThai'))}</label>
        ${lang === 'en' ? `<label class="check"><input type="checkbox" data-fcheck="single" ${f.single ? 'checked' : ''}> ${esc(t('dict.fSingle'))}</label>` : ''}
        ${withClear && isFiltering(lang, f) ? `<button type="button" class="btn btn-ghost btn-sm" data-fclear>${esc(t('dict.fClear'))}</button>` : ''}
      </div>
    </div>`;
}

/** Apply a click on a filter chip or the clear button to f. Returns true when f changed. */
export function filterClick(e, f) {
  const p = e.target.closest('[data-fpos]');
  if (p) { f.pos = p.dataset.fpos; return true; }
  const c = e.target.closest('[data-fchars]');
  if (c) { f.chars = Number(c.dataset.fchars); return true; }
  if (e.target.closest('[data-fclear]')) { Object.assign(f, { pos: '', thai: false, single: false, chars: 0 }); return true; }
  return false;
}

/** Apply a change of a filter checkbox to f. Returns true when f changed. */
export function filterChange(e, f) {
  const k = e.target.dataset?.fcheck;
  if (!k) return false;
  f[k] = e.target.checked;
  return true;
}
