// Pip, the Thankful mascot: a speech-bubble character in the brand gradient.
// mascotSVG() returns markup; attachMascot() adds eye tracking and returns a teardown function.
// All idle motion (float, blink, wave, antenna pulse) is CSS, so reduced-motion turns it off in one place.

let seq = 0;

/** Markup for Pip. `wave` makes the right arm wave on a loop. */
export function mascotSVG({ wave = false } = {}) {
  const id = `pip${++seq}`;
  return `
<svg class="pip${wave ? ' pip-wave' : ''}" viewBox="0 0 200 210" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="${id}-body" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#2363FF"/>
      <stop offset="1" stop-color="#00E6A4"/>
    </linearGradient>
    <radialGradient id="${id}-glow" cx=".5" cy=".5" r=".5">
      <stop offset="0" stop-color="#00E6A4" stop-opacity=".9"/>
      <stop offset="1" stop-color="#00E6A4" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <ellipse class="pip-shadow" cx="100" cy="198" rx="50" ry="7"/>
  <g class="pip-float">
    <g class="pip-antenna">
      <path d="M100 46 V26" stroke="#2363FF" stroke-width="5" stroke-linecap="round"/>
      <circle class="pip-glow" cx="100" cy="20" r="15" fill="url(#${id}-glow)"/>
      <circle cx="100" cy="20" r="7" fill="#00E6A4"/>
    </g>
    <ellipse class="pip-arm pip-arm-l" cx="30" cy="124" rx="11" ry="17" fill="#2F6BFF"/>
    <ellipse class="pip-arm pip-arm-r" cx="171" cy="118" rx="11" ry="17" fill="#00D49A"/>
    <path d="M66 150 L50 182 L96 156 Z" fill="url(#${id}-body)"/>
    <rect x="28" y="44" width="144" height="118" rx="50" fill="url(#${id}-body)"/>
    <ellipse cx="72" cy="66" rx="26" ry="11" fill="#fff" opacity=".22" transform="rotate(-14 72 66)"/>
    <path class="pip-pulse" d="M58 140 h16 l6 -10 l8 18 l7 -14 l4 6 h43" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" opacity=".55"/>
    <g class="pip-arm-up"><ellipse cx="180" cy="94" rx="10.5" ry="18" fill="#00D49A" transform="rotate(32 180 94)"/></g>
    <g class="pip-eye"><ellipse cx="76" cy="96" rx="16" ry="19" fill="#fff"/></g>
    <g class="pip-eye"><ellipse cx="124" cy="96" rx="16" ry="19" fill="#fff"/></g>
    <g class="pip-pupils">
      <g class="pip-eye"><circle cx="78" cy="98" r="8.5" fill="#09162D"/><circle cx="81" cy="94" r="2.8" fill="#fff"/></g>
      <g class="pip-eye"><circle cx="126" cy="98" r="8.5" fill="#09162D"/><circle cx="129" cy="94" r="2.8" fill="#fff"/></g>
    </g>
    <ellipse cx="56" cy="118" rx="9" ry="5" fill="#FF8FB1" opacity=".55"/>
    <ellipse cx="144" cy="118" rx="9" ry="5" fill="#FF8FB1" opacity=".55"/>
    <path class="pip-smile" d="M89 120 Q100 131 111 120" fill="none" stroke="#09162D" stroke-width="5" stroke-linecap="round"/>
    <g class="pip-talk">
      <ellipse cx="100" cy="124" rx="10" ry="8" fill="#09162D"/>
      <ellipse cx="100" cy="128" rx="6" ry="3.5" fill="#FF8FB1"/>
    </g>
  </g>
</svg>`;
}

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = () => window.matchMedia('(pointer: fine)').matches;

/**
 * Make every Pip inside `root` look toward the pointer.
 * Returns a teardown function; call it when the view leaves or re-renders.
 */
export function attachMascot(root) {
  if (reduceMotion() || !finePointer()) return () => {};
  let frame = 0;
  let last = null;

  const update = () => {
    frame = 0;
    if (!last) return;
    for (const svg of root.querySelectorAll('.pip')) {
      const box = svg.getBoundingClientRect();
      if (!box.width) continue;
      const cx = box.left + box.width / 2;
      const cy = box.top + box.height * 0.46;
      const dx = last.x - cx;
      const dy = last.y - cy;
      const dist = Math.hypot(dx, dy) || 1;
      const reach = Math.min(1, dist / 260) * 5;   // svg units
      const pupils = svg.querySelector('.pip-pupils');
      if (pupils) pupils.style.transform = `translate(${(dx / dist) * reach}px, ${(dy / dist) * reach}px)`;
    }
  };

  const onMove = (e) => {
    last = { x: e.clientX, y: e.clientY };
    if (!frame) frame = requestAnimationFrame(update);
  };

  window.addEventListener('pointermove', onMove, { passive: true });
  return () => {
    window.removeEventListener('pointermove', onMove);
    if (frame) cancelAnimationFrame(frame);
  };
}

/** Show the talking mouth and a small hop while `promise` runs (at least `min` ms). */
export function talk(button, promise, min = 900) {
  button.classList.remove('is-hop');
  void button.offsetWidth;   // restart the hop animation
  button.classList.add('is-talking', 'is-hop');
  const started = Date.now();
  const done = () => {
    const wait = Math.max(0, min - (Date.now() - started));
    setTimeout(() => button.classList.remove('is-talking'), wait);
  };
  promise.then(done, done);
}
