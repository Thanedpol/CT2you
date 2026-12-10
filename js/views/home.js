// Home: what the platform is, how it works, and a way in. Pip the mascot greets in four languages.

import { esc } from '../util.js';
import { t, label } from '../i18n.js';
import { LANG_CODES, groupedDomains } from '../data.js';
import { speak } from '../speech.js';
import { renderZh } from '../pron.js';
import { termBlock, speakBtn, langLabel, toast } from '../components.js';
import { mascotSVG, attachMascot, talk } from '../mascot.js';
import { showDomain } from './glossary.js';

/** Full-width bands: the router leaves .wrap off the article and each section adds its own. */
export const fullBleed = true;

const GREETINGS = [
  { lang: 'th', text: 'สวัสดี', pron: 'sà-wàt-dii' },
  { lang: 'en', text: 'Hello', pron: '/həˈloʊ/' },
  { lang: 'zh', text: '你好', pinyin: 'nǐ hǎo' },
  { lang: 'ja', text: 'こんにちは', pron: 'konnichiwa' },
];
const LANG_ATTR = { en: 'en', th: 'th', zh: 'zh-Hans', ja: 'ja' };

/** One word shown in all four languages to compare the pronunciation systems. */
const SHOWCASE_ID = 'ai-01';

/** A mix of everyday words, specialist terms and names, each shown in a different language. */
const TICKER = [
  ['ppl-05', 'zh'], ['ai-03', 'ja'], ['food-01', 'th'], ['law-06', 'zh'], ['sci-07', 'ja'],
  ['ppl-09', 'ja'], ['med-03', 'zh'], ['plc-01', 'th'], ['news-01', 'zh'], ['ai-07', 'en'],
  ['biz-05', 'ja'], ['ppl-01', 'zh'], ['tech-09', 'zh'], ['sci-03', 'en'], ['travel-08', 'zh'],
  ['ppl-12', 'th'], ['law-05', 'ja'], ['ppl-07', 'zh'], ['plc-07', 'ja'], ['daily-01', 'th'],
];

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let teardown = [];
let greetIndex = 0;

function cleanup() {
  for (const fn of teardown) fn();
  teardown = [];
}

export function onLeave() {
  cleanup();
}

// ----- Pieces -----

function greetingHTML(g) {
  const word = g.lang === 'zh' ? renderZh(g.text, g.pinyin) : esc(g.text);
  const pron = g.lang === 'zh' ? '' : `<span class="bubble-pron">${esc(g.pron)}</span>`;
  return `<span class="bubble-word" lang="${LANG_ATTR[g.lang]}">${word}</span>${pron}`;
}

function heroHTML(ctx) {
  const { db, isDemo } = ctx;
  const g = GREETINGS[greetIndex];
  const primary = isDemo
    ? `<a class="btn btn-primary btn-lg" href="#journey">${esc(t('home.ctaSetup'))}</a>
       <a class="btn btn-lg" href="#practice">${esc(t('home.ctaTry'))}</a>`
    : `<a class="btn btn-primary btn-lg" href="#path">${esc(t('home.ctaContinue'))}</a>
       <a class="btn btn-lg" href="#glossary">${esc(t('home.ctaGlossary'))}</a>`;
  return `
  <section class="hero" aria-labelledby="home-title">
    <div class="hero-glow" aria-hidden="true"></div>
    <div class="wrap hero-grid">
      <div class="hero-copy">
        <p class="eyebrow">${LANG_CODES.map((l) => esc(langLabel(l))).join('<span aria-hidden="true"> · </span>')}</p>
        <h1 id="home-title"><span>${esc(t('home.title1'))}</span> <span>${esc(t('home.title2'))}</span></h1>
        <p class="lead">${esc(t('home.lead'))}</p>
        <div class="btn-row">${primary}</div>
        <dl class="hero-stats">
          <div><dt>${esc(t('home.statTerms'))}</dt><dd class="num">${db.terms.length}</dd></div>
          <div><dt>${esc(t('home.statDomains'))}</dt><dd class="num">${db.domains.length}</dd></div>
          <div><dt>${esc(t('home.statLangs'))}</dt><dd class="num">${db.languages.length}</dd></div>
        </dl>
      </div>
      <div class="hero-stage">
        <span class="orb orb-1" aria-hidden="true" lang="en">A</span>
        <span class="orb orb-2" aria-hidden="true" lang="th">ก</span>
        <span class="orb orb-3" aria-hidden="true" lang="zh-Hans">字</span>
        <span class="orb orb-4" aria-hidden="true" lang="ja">あ</span>
        <div class="bubble hero-bubble" aria-hidden="true">${greetingHTML(g)}</div>
        <button type="button" class="mascot hero-mascot" data-act="greet" aria-label="${esc(t('mascot.label'))}">
          ${mascotSVG({ wave: false })}
        </button>
        <p class="stage-hint">${esc(t('mascot.hint'))}</p>
      </div>
    </div>
  </section>`;
}

function tickerHTML(ctx) {
  const { db, journey: j } = ctx;
  const items = TICKER
    .map(([id, lang]) => ({ term: db.byId.get(id), lang }))
    .filter((x) => x.term);
  const set = (hidden) => `
    <ul class="ticker-set plain"${hidden ? ' aria-hidden="true" inert' : ''}>
      ${items.map(({ term, lang }) => `
        <li><button type="button" class="ticker-item" data-open="${esc(term.id)}" data-show-lang="${lang}">
          ${termBlock(term, lang, j.native, 'sm')}
          <span class="ticker-dom">${esc(label(db.domains.find((d) => d.id === term.domain)?.label))}</span>
        </button></li>`).join('')}
    </ul>`;
  return `
  <section class="ticker" aria-label="${esc(t('home.tickerLabel'))}">
    <div class="ticker-track">${set(false)}${set(true)}</div>
  </section>`;
}

function pronHTML(ctx) {
  const { db, journey: j } = ctx;
  const term = db.byId.get(SHOWCASE_ID) ?? db.terms[0];
  const order = ['zh', 'ja', 'en', 'th'];
  return `
  <section class="band" aria-labelledby="pron-title">
    <div class="wrap">
      <header class="band-head reveal">
        <h2 id="pron-title">${esc(t('home.pronTitle'))}</h2>
        <p class="lead">${esc(t('home.pronLead'))}</p>
      </header>
      <ol class="pron-grid plain">
        ${order.map((lang, i) => `
          <li class="pron-card reveal" style="--i:${i}">
            <div class="pron-top">
              <span class="tag">${esc(langLabel(lang))}</span>
              ${speakBtn(term, lang)}
            </div>
            ${termBlock(term, lang, j.native, 'lg')}
            <p class="pron-note">${esc(t(`home.pron.${lang}`))}</p>
          </li>`).join('')}
      </ol>
    </div>
  </section>`;
}

function stepsHTML() {
  const steps = [1, 2, 3];
  return `
  <section class="band band-alt" aria-labelledby="steps-title">
    <div class="wrap">
      <header class="band-head reveal">
        <h2 id="steps-title">${esc(t('home.stepsTitle'))}</h2>
        <p class="lead">${esc(t('home.stepsLead'))}</p>
      </header>
      <ol class="line plain reveal">
        ${steps.map((n) => `
          <li class="line-stop" style="--i:${n - 1}">
            <span class="line-dot num" aria-hidden="true">${n}</span>
            <h3>${esc(t(`home.step${n}`))}</h3>
            <p>${esc(t(`home.step${n}d`))}</p>
          </li>`).join('')}
      </ol>
    </div>
  </section>`;
}

function topicsHTML(ctx) {
  const { db } = ctx;
  return `
  <section class="band" aria-labelledby="topics-title">
    <div class="wrap">
      <header class="band-head reveal">
        <h2 id="topics-title">${esc(t('home.topicsTitle', { n: db.domains.length }))}</h2>
        <p class="lead">${esc(t('home.topicsLead'))}</p>
      </header>
      ${groupedDomains().map((g) => `
        <section class="topic-group" aria-label="${esc(label(g.label))}">
          ${g.label ? `<h3 class="topic-group-title reveal">${esc(label(g.label))}</h3>` : ''}
          <ul class="topics plain">
            ${g.domains.map((d, i) => `
              <li class="reveal" style="--i:${i % 6}">
                <button type="button" class="topic" data-topic="${esc(d.id)}">
                  <span>${esc(label(d.label))}</span>
                  <span class="topic-count num">${esc(t('home.topicCount', { n: (db.byDomain[d.id] ?? []).length }))}</span>
                </button>
              </li>`).join('')}
          </ul>
        </section>`).join('')}
    </div>
  </section>`;
}

function endHTML(ctx) {
  const href = ctx.isDemo ? '#journey' : '#path';
  const cta = ctx.isDemo ? t('home.ctaSetup') : t('home.ctaContinue');
  return `
  <section class="band" aria-labelledby="end-title">
    <div class="wrap">
      <div class="end reveal">
        <div class="end-mascot" aria-hidden="true">${mascotSVG({ wave: true })}</div>
        <div class="end-copy">
          <h2 id="end-title">${esc(t('home.endTitle'))}</h2>
          <p class="lead">${esc(t('home.endLead'))}</p>
          <div class="btn-row"><a class="btn btn-green btn-lg" href="${href}">${esc(cta)}</a></div>
        </div>
      </div>
    </div>
  </section>`;
}

// ----- Behaviour -----

function setGreeting(el, index) {
  greetIndex = index % GREETINGS.length;
  const bubble = el.querySelector('.hero-bubble');
  if (!bubble) return;
  if (reduceMotion()) { bubble.innerHTML = greetingHTML(GREETINGS[greetIndex]); return; }
  bubble.classList.add('is-swap');
  const id = setTimeout(() => {
    bubble.innerHTML = greetingHTML(GREETINGS[greetIndex]);
    bubble.classList.remove('is-swap');
  }, 250);
  teardown.push(() => clearTimeout(id));
}

function startGreetingLoop(el) {
  if (reduceMotion()) return;
  const id = setInterval(() => {
    if (!document.hidden) setGreeting(el, greetIndex + 1);
  }, 3600);
  teardown.push(() => clearInterval(id));
}

function greet(el, button) {
  const g = GREETINGS[greetIndex];
  const p = speak(g.text, g.lang);
  talk(button, p);
  p.catch(() => toast(t('toast.noVoice', { lang: langLabel(g.lang) })));
  setGreeting(el, greetIndex + 1);
}

/** Fade sections in as they scroll into view. Without IntersectionObserver or with reduced motion, show all at once. */
function revealOnScroll(el) {
  const items = el.querySelectorAll('.reveal');
  if (reduceMotion() || !('IntersectionObserver' in window)) {
    for (const n of items) n.classList.add('is-in');
    return;
  }
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting) {
        e.target.classList.add('is-in');
        io.unobserve(e.target);
      }
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
  for (const n of items) io.observe(n);
  teardown.push(() => io.disconnect());
}

export function render(el, ctx) {
  cleanup();
  el.innerHTML = heroHTML(ctx) + tickerHTML(ctx) + pronHTML(ctx) + stepsHTML() + topicsHTML(ctx) + endHTML(ctx);

  el.onclick = (e) => {
    const mascot = e.target.closest('[data-act="greet"]');
    if (mascot) { greet(el, mascot); return; }
    const topic = e.target.closest('[data-topic]');
    if (topic) {
      showDomain(topic.dataset.topic);
      location.hash = '#glossary';
    }
  };

  teardown.push(attachMascot(el));
  startGreetingLoop(el);
  revealOnScroll(el);
}
