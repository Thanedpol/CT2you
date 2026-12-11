// Offline use: registers sw.js (which stores the site on the device) and reports when the connection drops.
// Skipped inside a frame (the claude.ai copy), where the page cannot keep its own offline copy.

let changed = () => {};

export const isOffline = () => navigator.onLine === false;

/**
 * Start offline support. `onStatus` runs when the connection drops or returns;
 * `onReady` runs once, the first time the site has been stored for offline use.
 */
export function initOffline({ onStatus, onReady }) {
  changed = onStatus;
  window.addEventListener('online', () => changed());
  window.addEventListener('offline', () => changed());

  if (!('serviceWorker' in navigator) || !window.isSecureContext || window.self !== window.top) return;
  const firstInstall = !navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    if (!firstInstall) return;
    // The worker takes over this page once it has stored every file: that is the moment offline use works.
    navigator.serviceWorker.addEventListener('controllerchange', () => onReady(), { once: true });
    return reg;
  }).catch(() => {});
}
