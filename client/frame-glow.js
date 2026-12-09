// What a frame shows while its page loads: slow fields of colour drifting under a blur, then the page fades in through them.
// The page inside a frame is an iframe, so nothing is known about what it will hold; the glow needs only the frame's size.
// Tuned in dev/prototypes/loading-frames.jsx (the Mesh glow tab), which is where to change the numbers below.
import { h } from './ui/index.js';

// Shared by both themes. `blur` and the sizes are for a 720 x 450 frame; other frames scale them.
// `seed` is the arrangement used when a frame gives no id.
const GLOW = { fields: 7, size: .7, stretch: 2, wander: .7, speedMs: 3000, breathe: .7, spin: 200, softness: .7, blur: 40, hue: 360, spread: 24, seed: 24 };
// What each theme changes. In the dark the fields light the background (screen) instead of staining it (multiply).
const THEMES = {
  light: { intensity: .24, chroma: .14, lightness: .9, saturation: 1, blend: 'multiply', fieldBlend: 'normal', grain: 0, background: 'oklch(1 0 360)' },
  dark: { intensity: .1, chroma: .16, lightness: .52, saturation: 1.1, blend: 'normal', fieldBlend: 'screen', grain: .08, background: 'oklch(.17 .05 0)' },
};
const REFERENCE = { width: 720, height: 450 };
export const REVEAL_MS = 700, REVEAL_BLUR = 7;

// Each frame draws its own arrangement, the same one every time it loads: the seed comes from its id.
const seedOf = id => { let n = 0; for (const c of String(id)) n = (n * 31 + c.charCodeAt(0)) >>> 0; return n % 997 + 1; };
const random = seed => () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const color = (lightness, chroma, hue, alpha) => `oklch(${lightness} ${chroma} ${((hue % 360) + 360) % 360} / ${alpha})`;
const smooth = (from, to, x) => { const t = Math.min(1, Math.max(0, (x - from) / (to - from))); return t * t * (3 - 2 * t); };
// A radial falloff of many stops, so it has no visible edge: softness 0 is a tight core, 1 spreads the colour to the rim.
function falloff(paint, softness, intensity) {
  const spread = .16 + softness * .5;
  const stops = Array.from({ length: 11 }, (_, i) => {
    const t = i / 10, alpha = Math.exp(-(t * t) / (2 * spread * spread)) * (1 - smooth(.55, 1, t)) * intensity;
    return `${paint(alpha.toFixed(3))} ${t * 100}%`;
  });
  return `radial-gradient(closest-side, ${stops.join(', ')})`;
}

// Each field is three nested boxes: one drifting along x, one along y, one breathing and turning, every one on its own period,
// so a path is a slow tangle that does not repeat. All of it is transforms, which the compositor draws.
function fields(width, height, theme, seed) {
  const rand = random(seed * 7919), unit = Math.min(2.5, Math.max(.35, Math.min(width / REFERENCE.width, height / REFERENCE.height)));
  const blur = GLOW.blur * unit, pad = Math.ceil(blur * 2.2), base = GLOW.size * width, stretch = 1 + (GLOW.stretch - 1) * .5;
  const world = h('div', { class: 'fg-world', style: { width: `${width}px`, height: `${height}px`, left: `${pad}px`, top: `${pad}px` } },
    ...Array.from({ length: GLOW.fields }, (_, i) => {
      const w = base * (1 + (GLOW.stretch - 1) * rand() * .5) * Math.sqrt(stretch), hh = base / Math.sqrt(stretch);
      const hue = GLOW.hue + (GLOW.fields > 1 ? i / (GLOW.fields - 1) - .5 : 0) * GLOW.spread;
      const x = width * (.1 + rand() * .8) - w / 2, y = height * (.1 + rand() * .8) - hh / 2, tilt = rand() * 180, turn = GLOW.spin * (rand() - .5) * 2;
      const paint = alpha => color(theme.lightness, theme.chroma, hue, alpha);
      return h('div', { class: 'fg-x', style: { left: `${x}px`, top: `${y}px`, '--wx': `${GLOW.wander * width * .5 * (.5 + rand() * .5)}px`, animationDuration: `${GLOW.speedMs * (.8 + rand() * .7)}ms`, animationDelay: `${-rand() * GLOW.speedMs}ms` } },
        h('div', { class: 'fg-y', style: { '--wy': `${GLOW.wander * height * .5 * (.5 + rand() * .5)}px`, animationDuration: `${GLOW.speedMs * (.9 + rand() * .8) * 1.13}ms`, animationDelay: `${-rand() * GLOW.speedMs}ms` } },
          h('div', { class: 'fg-s', style: { width: `${w}px`, height: `${hh}px`, background: falloff(paint, GLOW.softness, theme.intensity), mixBlendMode: theme.blend, '--s0': 1 - GLOW.breathe / 2, '--s1': 1 + GLOW.breathe / 2, '--r0': `${tilt - turn / 2}deg`, '--r1': `${tilt + turn / 2}deg`, animationDuration: `${GLOW.speedMs * (1 + rand()) * .77}ms`, animationDelay: `${-rand() * GLOW.speedMs}ms` } })));
    }));
  return h('div', { class: 'fg-field', style: { inset: `${-pad}px`, filter: `blur(${blur}px) saturate(${theme.saturation})`, mixBlendMode: theme.fieldBlend } }, world);
}

/**
 * Puts the glow over `host` (a frame's element), covering its page while it loads. `id` (the frame's id) picks the arrangement of the fields. Returns { reveal(iframe), remove() }:
 * reveal fades the glow away and the page in through it; remove takes it off at once.
 */
export function showFrameGlow(host, { width, height, dark, id }) {
  const theme = THEMES[dark ? 'dark' : 'light'], field = fields(width, height, theme, id ? seedOf(id) : GLOW.seed);
  const overlay = h('div', { class: 'frame-glow', 'aria-hidden': 'true', style: { background: theme.background } }, field);
  if (theme.grain) overlay.append(h('div', { class: 'fg-grain', style: { opacity: theme.grain } }));
  host.append(overlay);
  const remove = () => overlay.remove();
  return {
    remove,
    reveal(iframe) {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) { remove(); return; }
      const timing = { duration: REVEAL_MS, easing: 'ease-out' };
      iframe?.animate([{ opacity: 0, filter: `blur(${REVEAL_BLUR}px)` }, { opacity: 1, filter: 'blur(0px)' }], timing);
      field.animate([{ scale: 1 }, { scale: 1.25 }], { ...timing, fill: 'forwards' });
      overlay.animate([{ opacity: 1 }, { opacity: 0 }], { ...timing, fill: 'forwards' }).finished.then(remove, remove);
    },
  };
}
