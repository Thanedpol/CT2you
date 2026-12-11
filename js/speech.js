// Text-to-speech and dictation.
// TTS order: a native browser voice for the language, then the Claude `tts` capability.
// Dictation uses the Claude `dictation` capability only (the page frame blocks the raw mic API).

const VOICE_LANG = { en: 'en-US', th: 'th-TH', zh: 'zh-CN', ja: 'ja-JP' };

let claudeTts = null;
let dictation = null;
let listener = null;   // current dictation handlers { partial, final, state }
let onChange = () => {};

export function initSpeech(changed) {
  onChange = changed;
  const claude = window.claude;
  if (claude && typeof claude.use === 'function') {
    claude.use('tts').then((t) => { claudeTts = t; onChange(); }).catch(() => {});
    claude.use('dictation').then((d) => {
      if (!d) return;
      dictation = d;
      d.onPartial(({ text }) => listener?.partial?.(text));
      d.onFinal(({ text }) => listener?.final?.(text));
      d.onState(({ state, reason }) => listener?.state?.(state, reason));
      onChange();
    }).catch(() => {});
  }
  if ('speechSynthesis' in window) {
    window.speechSynthesis.addEventListener?.('voiceschanged', () => onChange());
    window.speechSynthesis.getVoices();
  }
}

function browserVoice(lang) {
  if (!('speechSynthesis' in window)) return null;
  const want = VOICE_LANG[lang];
  let voices = window.speechSynthesis.getVoices();
  // Offline, a network voice (such as Chrome's "Google" voices) stays silent: use one installed on the device.
  if (navigator.onLine === false && voices.some((v) => v.localService)) voices = voices.filter((v) => v.localService);
  const norm = (v) => v.lang.replace('_', '-');
  return voices.find((v) => norm(v) === want)
    ?? voices.find((v) => norm(v).toLowerCase().startsWith(`${lang}-`))
    ?? voices.find((v) => norm(v).toLowerCase() === lang)
    ?? null;
}

export const canDictate = () => Boolean(dictation);

/**
 * Speak text in a language. Call straight from a click or key handler.
 * Resolves when speech ends; rejects with Error('no_voice') if nothing can speak it.
 */
export function speak(text, lang, { slow = false } = {}) {
  const voice = browserVoice(lang);
  if (voice) {
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = slow ? 0.65 : 0.95;
    return new Promise((resolve) => {
      u.onend = resolve;
      u.onerror = resolve;
      synth.speak(u);
    });
  }
  if (claudeTts) {
    return claudeTts.speak(text, { language: lang, rate: slow ? 0.7 : 1 }).catch((err) => {
      if (err?.code === 'not_granted') { claudeTts = null; onChange(); }
      throw err;
    });
  }
  return Promise.reject(new Error('no_voice'));
}

/** Start dictation. Must be called directly from a click, nothing awaited before it. */
export function startListening(handlers) {
  if (!dictation) return Promise.reject(new Error('unavailable'));
  listener = handlers;
  return dictation.start();
}

/**
 * Stop dictation. detach: also drop the current handlers, for when the page that started it
 * goes away, so late results can't write into a view that is no longer shown.
 */
export function stopListening({ detach = false } = {}) {
  if (detach) listener = null;
  if (!dictation) return Promise.resolve();
  return dictation.stop().catch(() => {});
}

/** Cut off any speech in progress (browser voices; the Claude voice ends by itself). */
export function stopSpeaking() {
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}
