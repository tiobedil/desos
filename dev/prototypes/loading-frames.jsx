// Prototype for the canvas itself: what a frame shows while its page loads. The page inside a frame is an iframe, so
// nothing is known about what it will contain: every look here works on the whole frame and needs nothing from the
// page. One look per tab, each with its own dials. "Loop loading" keeps a frame loading for ever, to study it; turned
// off, the frame loads, reveals the page, holds, and starts over. The stand-in page is only there so there is something
// to reveal. Not part of the published package.
// All four are colour meshes, made different ways:
//   Mesh glow      soft colour fields drifting on paths that never quite repeat, with stretch, breathing and a hue that wanders.
//   Aurora         long, thin, tilted ribbons sweeping across, with faint vertical streaks.
//   Edge glow      a band of colour running around the frame's rim, bleeding in, like light from behind a screen.
//   Mesh gradient  a true gradient mesh: a few moving colour points blended into one smooth surface (drawn small, then enlarged).
// What makes a glow read as natural, and has a dial: how softly each field falls off (softness), a real blur on top (blur),
// fields that are not round and that turn and breathe, two motions at different periods per field, a slowly shifting hue, how
// the fields mix where they overlap (blend), and a little grain so the gradient never bands.
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit } from 'dialkit';
import 'dialkit/styles.css';
import { h } from '../../client/ui/index.js';

const W = 720, H = 450, PAGE = 1.5;
// The stand-in page, in 480 x 300 page pixels shown at PAGE x.
const shapes = [
  { kind: 'logo', x: 24, y: 20, w: 28, h: 28 },
  { kind: 'pill', x: 250, y: 26, w: 56, h: 16 }, { kind: 'pill', x: 318, y: 26, w: 56, h: 16 }, { kind: 'pill', x: 386, y: 26, w: 70, h: 16 },
  { kind: 'title', x: 24, y: 76, w: 260, h: 22 }, { kind: 'title', x: 24, y: 106, w: 200, h: 22 },
  { kind: 'line', x: 24, y: 142, w: 290, h: 10 }, { kind: 'line', x: 24, y: 160, w: 230, h: 10 },
  { kind: 'button', x: 24, y: 186, w: 96, h: 32 },
  { kind: 'image', x: 330, y: 76, w: 126, h: 142 },
  { kind: 'card', x: 24, y: 236, w: 136, h: 48 }, { kind: 'card', x: 172, y: 236, w: 136, h: 48 }, { kind: 'card', x: 320, y: 236, w: 136, h: 48 },
];
const box = s => ({ left: `${s.x}px`, top: `${s.y}px`, width: `${s.w}px`, height: `${s.h}px` });

const html = markup => { const t = document.createElement('template'); t.innerHTML = markup.trim(); return t.content.firstElementChild; };
const random = seed => () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const css = (element, name) => getComputedStyle(element).getPropertyValue(name).trim();
const run = { forever: true, load: 2000, hold: 1000, reveal: 700 };
// The page's theme, which a look may draw differently (set by the Preview dials).
const view = { theme: 'light', dials: null };

// ---- The looks. build(loader, frame) draws the loader and returns { apply(dials), onState(state), stop() }. ----------

const BLENDS = ['normal', 'multiply', 'soft-light', 'overlay', 'screen', 'plus-lighter'];
const lch = (l, c, hue, a = 1) => `oklch(${l} ${c} ${((hue % 360) + 360) % 360} / ${a})`;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// A radial falloff with many stops, so it has no visible edge: softness 0 is a tight core, 1 spreads the colour out to the rim.
const falloff = (color, softness, intensity) => {
  const s = .16 + softness * .5;
  return `radial-gradient(closest-side, ${Array.from({ length: 11 }, (_, i) => {
    const t = i / 10, alpha = Math.exp(-(t * t) / (2 * s * s)) * (1 - smooth(.55, 1, t)) * intensity;
    return `${color(alpha.toFixed(3))} ${t * 100}%`;
  }).join(', ')})`;
};
const grainLayer = () => h('div', { class: 'gr' });

// Fields of colour: each is three nested boxes, one moving along x, one along y and one breathing and turning, every one on its
// own period, so the path is a slow tangle that does not repeat. All of it is transforms, which the compositor does.
function field(frame, loader, d, { fields, width, height, x, y, wanderX, wanderY, tilt, hueOf, rand }) {
  const pad = Math.ceil(d.blur * 2.2);
  frame.style.setProperty('--pad', `${pad}px`);
  const world = h('div', { class: 'bl-world', style: { '--hd': `${d.hueDrift}deg`, '--hue-ms': `${d.speedMs * 2.4}ms` } }, ...Array.from({ length: fields }, (_, i) => {
    const w = width(i), hh = height(i), hue = hueOf(i), px = x(i) - w / 2, py = y(i) - hh / 2, r0 = tilt(i), turn = d.spin * (rand() - .5) * 2;
    const grad = falloff(a => lch(d.lightness, d.chroma, hue, a), d.softness, d.intensity);
    return h('div', { class: 'bl-x', style: { left: `${px}px`, top: `${py}px`, '--wx': `${wanderX * (.5 + rand() * .5)}px`, animationDuration: `${d.speedMs * (.8 + rand() * .7)}ms`, animationDelay: `${-rand() * d.speedMs}ms` } },
      h('div', { class: 'bl-y', style: { '--wy': `${wanderY * (.5 + rand() * .5)}px`, animationDuration: `${d.speedMs * (.9 + rand() * .8) * 1.13}ms`, animationDelay: `${-rand() * d.speedMs}ms` } },
        h('div', { class: 'bl-s', style: { width: `${w}px`, height: `${hh}px`, background: grad, mixBlendMode: d.blend, '--s0': 1 - d.breathe / 2, '--s1': 1 + d.breathe / 2, '--r0': `${r0 - turn / 2}deg`, '--r1': `${r0 + turn / 2}deg`, animationDuration: `${d.speedMs * (1 + rand()) * .77}ms`, animationDelay: `${-rand() * d.speedMs}ms` } })));
  }));
  const box = h('div', { class: 'bl-field', style: { inset: `${-pad}px`, filter: `blur(${d.blur}px) saturate(${d.saturation})`, mixBlendMode: d.fieldBlend ?? 'normal' } }, world);
  loader.replaceChildren(box, grainLayer());
  loader.lastChild.style.opacity = d.grain;
  return box;
}

const FIELD_BLENDS = ['normal', 'screen', 'plus-lighter', 'soft-light', 'overlay', 'hard-light', 'color-dodge', 'lighten'];
const mesh = {
  id: 'mesh', title: 'Mesh glow',
  dials: {
    fields: [7, 2, 10, 1], size: [.7, .25, 1.5, .01], stretch: [2, 1, 4, .05],
    // How far each field wanders, how long one lap takes, how much it breathes, and how far it turns.
    wander: [.7, 0, 1, .01], speedMs: [3000, 2000, 40000, 500], breathe: [.7, 0, 1, .01], spin: [200, 0, 360, 1],
    // softness: how gently each field falls off. blur: a real blur over everything (costs more the larger it is).
    softness: [.7, 0, 1, .01], blur: [40, 0, 80, 1], intensity: [.24, .1, 1, .01],
    hue: [360, 0, 360, 1], spread: [24, 0, 240, 1], hueDrift: [0, 0, 180, 1], chroma: [.14, 0, .3, .005], lightness: [.9, .3, .97, .01], saturation: [1, .4, 2, .01],
    // blend: how the fields mix with each other. fieldBlend: how all of them together mix with the background.
    blend: { type: 'select', options: BLENDS, default: 'multiply' },
    fieldBlend: { type: 'select', options: FIELD_BLENDS, default: 'normal' },
    grain: [0, 0, .5, .01], seed: [24, 1, 60, 1],
    // The colour behind the glow. 'tinted' takes the glow's hue (turned by hueShift) at the chroma and lightness below, so
    // the two always belong together; 'frame' leaves the frame's own surface. These are the light theme's values.
    background: {
      mode: { type: 'select', options: ['tinted', 'frame'], default: 'tinted' },
      hueShift: [0, -180, 180, 1], chroma: [0, 0, .15, .002], lightness: [1, .2, 1, .005],
    },
    // The dark theme draws the glow on its own terms: a mix like screen or plus-lighter lights the dark instead of
    // staining it, and the fields need less lightness and more chroma to stay rich on it. These replace the values above.
    dark: {
      bgLightness: [.17, .05, .5, .005], bgChroma: [.05, 0, .15, .002], bgHueShift: [0, -180, 180, 1],
      lightness: [.52, .2, .95, .01], chroma: [.16, 0, .3, .005], intensity: [.1, .1, 1, .01], saturation: [1.1, .4, 2, .01],
      blend: { type: 'select', options: BLENDS, default: 'normal' },
      fieldBlend: { type: 'select', options: FIELD_BLENDS, default: 'screen' },
      grain: [.08, 0, .5, .01],
    },
  },
  build(loader, frame) {
    return {
      apply(all) {
        const dark = view.theme === 'dark', k = all.dark, bg = all.background;
        const d = dark ? { ...all, lightness: k.lightness, chroma: k.chroma, intensity: k.intensity, saturation: k.saturation, blend: k.blend, fieldBlend: k.fieldBlend, grain: k.grain } : all;
        const rand = random(d.seed * 7919), base = d.size * W;
        field(frame, loader, d, {
          fields: d.fields, rand,
          width: () => base * (1 + (d.stretch - 1) * rand() * .5) * Math.sqrt(1 + (d.stretch - 1) * .5), height: () => base / Math.sqrt(1 + (d.stretch - 1) * .5),
          x: () => W * (.1 + rand() * .8), y: () => H * (.1 + rand() * .8),
          wanderX: d.wander * W * .5, wanderY: d.wander * H * .5,
          tilt: () => rand() * 180, hueOf: i => d.hue + (d.fields > 1 ? i / (d.fields - 1) - .5 : 0) * d.spread,
        });
        // The loader is its own stacking context, so the glow can mix with this colour rather than with the page behind it.
        loader.style.background = bg.mode === 'frame' ? '' : dark ? lch(k.bgLightness, k.bgChroma, d.hue + k.bgHueShift) : lch(bg.lightness, bg.chroma, d.hue + bg.hueShift);
      },
      onState() {}, stop() { loader.style.background = ''; },
    };
  },
};

const aurora = {
  id: 'aurora', title: 'Aurora',
  dials: {
    ribbons: [4, 1, 8, 1], length: [1.3, .5, 2.2, .01], thickness: [.28, .08, .7, .01], tilt: [-10, -45, 45, 1],
    wander: [.35, 0, 1, .01], speedMs: [11000, 2000, 40000, 500], breathe: [.4, 0, 1, .01], sway: [12, 0, 90, 1],
    softness: [.7, 0, 1, .01], blur: [26, 0, 80, 1], intensity: [.85, .1, 1, .01],
    // Faint vertical streaks across the ribbons, like curtains.
    streaks: [.35, 0, 1, .01],
    hue: [170, 0, 360, 1], spread: [130, 0, 240, 1], hueDrift: [50, 0, 180, 1], chroma: [.15, 0, .3, .005], lightness: [.8, .3, .97, .01], saturation: [1.1, .4, 2, .01],
    blend: { type: 'select', options: BLENDS, default: 'normal' },
    grain: [.12, 0, .5, .01], seed: [11, 1, 60, 1],
  },
  build(loader, frame) {
    return {
      apply(d) {
        const rand = random(d.seed * 6151);
        const box = field(frame, loader, { ...d, spin: d.sway }, {
          fields: d.ribbons, rand,
          width: () => W * d.length * (.7 + rand() * .6), height: () => H * d.thickness * (.7 + rand() * .6),
          x: () => W * (.2 + rand() * .6), y: i => H * (d.ribbons > 1 ? .22 + .56 * i / (d.ribbons - 1) : .5),
          wanderX: d.wander * W * .45, wanderY: d.wander * H * .12,
          tilt: () => d.tilt + (rand() - .5) * 12, hueOf: i => d.hue + (d.ribbons > 1 ? i / (d.ribbons - 1) - .5 : 0) * d.spread,
        });
        const streaks = Array.from({ length: 28 }, (_, i) => `rgb(0 0 0 / ${(1 - d.streaks * rand()).toFixed(2)}) ${(i / 27 * 100).toFixed(1)}%`).join(', ');
        box.style.maskImage = box.style.webkitMaskImage = d.streaks > 0 ? `linear-gradient(90deg, ${streaks})` : 'none';
      },
      onState() {}, stop() {},
    };
  },
};

const edge = {
  id: 'edge', title: 'Edge glow',
  dials: {
    thickness: [12, 2, 60, 1], blur: [14, 0, 60, 1], spill: [.55, 0, 1, .01], reach: [3.2, 1, 8, .1],
    speedMs: [8000, 1500, 30000, 250], breathe: [.25, 0, 1, .01], intensity: [.95, .1, 1, .01],
    hue: [320, 0, 360, 1], spread: [180, 0, 360, 1], chroma: [.19, 0, .3, .005], lightness: [.74, .3, .97, .01], saturation: [1.1, .4, 2, .01],
    grain: [.1, 0, .5, .01],
  },
  build(loader, frame) {
    return {
      apply(d) {
        const stops = Array.from({ length: 7 }, (_, i) => `${lch(d.lightness, d.chroma, d.hue + d.spread * Math.sin(i / 6 * Math.PI * 2))} ${(i / 6 * 100).toFixed(1)}%`).join(', ');
        const D = Math.hypot(W, H);
        // One ring: a band of the frame's rim (a mask of the border box minus the content box) filled by a colour wheel that turns.
        const ring = (thick, blur, opacity) => h('div', { class: 'eg-blur', style: { filter: `blur(${blur}px) saturate(${d.saturation})`, opacity } },
          h('div', { class: 'eg-clip', style: { padding: `${thick}px`, '--bo': 1 - d.breathe } },
            h('div', { class: 'eg-spin', style: { width: `${D}px`, height: `${D}px`, margin: `${-D / 2}px 0 0 ${-D / 2}px`, background: `conic-gradient(${stops})`, animationDuration: `${d.speedMs}ms` } })));
        // The tight ring, and a wider, fainter one that bleeds inward.
        loader.replaceChildren(ring(d.thickness, d.blur, d.intensity), ring(d.thickness * d.reach, d.blur * d.reach, d.spill * d.intensity), grainLayer());
        loader.lastChild.style.opacity = d.grain;
      },
      onState() {}, stop() {},
    };
  },
};

// Weights of the colour points fade with distance, so the surface is a smooth blend of all of them, not a set of spots.
const srgb = (l, c, hue) => {
  const a = c * Math.cos(hue * Math.PI / 180), b = c * Math.sin(hue * Math.PI / 180);
  const L = (l + .3963377774 * a + .2158037573 * b) ** 3, M = (l - .1055613458 * a - .0638541728 * b) ** 3, S = (l - .0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [4.0767416621 * L - 3.3077115913 * M + .2309699292 * S, -1.2684380046 * L + 2.6097574011 * M - .3413193965 * S, -.0041960863 * L - .7034186147 * M + 1.707614701 * S];
  return lin.map(v => 255 * Math.min(1, Math.max(0, v <= .0031308 ? 12.92 * v : 1.055 * Math.max(0, v) ** (1 / 2.4) - .055)));
};
const meshGradient = {
  id: 'gradient', title: 'Mesh gradient',
  dials: {
    points: [6, 3, 12, 1], softness: [.55, 0, 1, .01], wander: [.28, 0, .6, .01], periodMs: [16000, 3000, 60000, 500],
    // How much of the frame stays the frame's own colour, between the points.
    fill: [.15, 0, 1, .01],
    hue: [330, 0, 360, 1], spread: [110, 0, 360, 1], hueDrift: [40, 0, 180, 1], chroma: [.16, 0, .3, .005], lightness: [.8, .3, .97, .01],
    // Drawn at this many columns, then enlarged smoothly: fewer is softer and cheaper.
    resolution: [56, 16, 160, 1],
    grain: [.12, 0, .5, .01], seed: [9, 1, 60, 1],
  },
  build(loader, frame) {
    const canvas = h('canvas', { class: 'mgc' }), grain = grainLayer();
    loader.replaceChildren(canvas, grain);
    let d = null, id = 0, panel = [255, 255, 255], points = [], image = null, g = null;
    const start = performance.now();
    function setup(next) {
      d = next; const rand = random(d.seed * 3571), cols = d.resolution, rows = Math.max(8, Math.round(cols * H / W));
      canvas.width = cols; canvas.height = rows; g = canvas.getContext('2d'); image = g.createImageData(cols, rows);
      // The frame's own colour, read once through a 1 x 1 canvas so any CSS colour works.
      const probe = document.createElement('canvas').getContext('2d'); probe.canvas.width = probe.canvas.height = 1;
      probe.fillStyle = css(frame, '--canvas-panel'); probe.fillRect(0, 0, 1, 1); panel = [...probe.getImageData(0, 0, 1, 1).data].slice(0, 3);
      points = Array.from({ length: d.points }, (_, i) => ({ x: .1 + rand() * .8, y: .1 + rand() * .8, fx: 1 + rand() * 1.5, fy: 1 + rand() * 1.5, px: rand() * 6.28, py: rand() * 6.28, hue: d.points > 1 ? i / (d.points - 1) - .5 : 0, ph: rand() * 6.28 }));
      grain.style.opacity = d.grain;
    }
    function draw(now) {
      id = requestAnimationFrame(draw);
      if (!d) return;
      const t = (now - start) / d.periodMs * Math.PI * 2, cols = image.width, rows = image.height, sigma = .1 + d.softness * .45, k = 1 / (2 * sigma * sigma), aspect = W / H;
      const colors = points.map(p => srgb(d.lightness, d.chroma, d.hue + p.hue * d.spread + d.hueDrift * Math.sin(t * .5 + p.ph)));
      const pos = points.map(p => [p.x + d.wander * Math.sin(t * p.fx + p.px), p.y + d.wander * Math.cos(t * p.fy + p.py)]);
      const bg = d.fill * 2.5, data = image.data;
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        const u = (x + .5) / cols, v = (y + .5) / rows;
        let r = panel[0] * bg, gg = panel[1] * bg, b = panel[2] * bg, sum = bg;
        for (let i = 0; i < pos.length; i++) {
          const dx = (u - pos[i][0]) * aspect, dy = v - pos[i][1], w = Math.exp(-(dx * dx + dy * dy) * k);
          r += colors[i][0] * w; gg += colors[i][1] * w; b += colors[i][2] * w; sum += w;
        }
        const o = (y * cols + x) * 4; data[o] = r / sum; data[o + 1] = gg / sum; data[o + 2] = b / sum; data[o + 3] = 255;
      }
      g.putImageData(image, 0, 0);
    }
    id = requestAnimationFrame(draw);
    return { apply: setup, onState() {}, stop() { cancelAnimationFrame(id); } };
  },
};

const variants = [mesh, aurora, edge, meshGradient];

// ---- The frame, the tabs and the dials ------------------------------------------------------------------------------

const frame = h('div', { class: 'mock', 'data-state': 'loading', 'data-v': variants[0].id },
  h('div', { class: 'mock-content' }, h('div', { class: 'page' }, ...shapes.map(s => h('i', { class: `pg pg-${s.kind}`, style: box(s) })))),
  h('div', { class: 'mock-loader' }));
const loader = frame.querySelector('.mock-loader');
const status = h('span', { class: 'status' });
const stage = h('main', { class: 'stage' }, h('div', { id: 'tabs' }), h('div', { class: 'view' }, frame, status));
document.body.append(stage);

let ctl = null, timers = [];
function setState(state) {
  ctl?.onState(state);
  frame.dataset.state = state;
  status.textContent = state === 'ready' ? 'Loaded' : 'Loading…';
}
// Loading, then (when not looping) the reveal, the hold, and again.
function cycle() {
  timers.forEach(clearTimeout); timers = [];
  setState('loading');
  if (run.forever) return;
  timers.push(setTimeout(() => { setState('ready'); timers.push(setTimeout(cycle, run.reveal + run.hold)); }, run.load));
}

// One look at a time. Leaving a tab drops its loader; its dial values stay (see the fixed id) for when it comes back.
function Dials({ look }) {
  const v = useDialKit(look.title, look.dials, { id: `loading-${look.id}` });
  const latest = useRef(v); latest.current = v; view.dials = v;
  useEffect(() => {
    frame.dataset.v = look.id;
    for (const name of [...frame.style]) if (name.startsWith('--') && !['--reveal-ms', '--reveal-blur'].includes(name)) frame.style.removeProperty(name);
    ctl = look.build(loader, frame); ctl.apply(latest.current);
    cycle();
    return () => { ctl?.stop(); ctl = null; };
  }, [look]);
  useEffect(() => { ctl?.apply(v); }, [v]);
  return null;
}

function Controls() {
  const [tab, setTab] = useState(variants[0].id);
  const look = variants.find(item => item.id === tab);
  const p = useDialKit('Preview', {
    // On: the frame keeps loading, to study the look. Off: it loads, reveals the page, holds, and starts over.
    loopLoading: true,
    loadMs: [run.load, 300, 10000, 100], holdMs: [run.hold, 0, 6000, 100],
    revealMs: [run.reveal, 0, 2000, 10], revealBlur: [7, 0, 24, 1],
    replay: { type: 'action', label: 'Replay' },
    theme: { type: 'select', options: ['light', 'dark'], default: 'light' },
  }, { id: 'loading-preview', onAction: () => cycle() });
  useEffect(() => {
    Object.assign(run, { forever: p.loopLoading, load: p.loadMs, hold: p.holdMs, reveal: p.revealMs });
    stage.style.setProperty('--reveal-ms', `${p.revealMs}ms`); stage.style.setProperty('--reveal-blur', `${p.revealBlur}px`);
    cycle();
  }, [p.loopLoading, p.loadMs, p.holdMs, p.revealMs, p.revealBlur]);
  useEffect(() => {
    document.documentElement.toggleAttribute('data-dark', p.theme === 'dark');
    view.theme = p.theme;
    // The colours of a look can depend on the theme, so it draws again.
    if (view.dials) ctl?.apply(view.dials);
  }, [p.theme]);
  return <>
    <div className="tabs" role="tablist" aria-label="Looks">
      {variants.map(item => <button key={item.id} role="tab" aria-selected={item.id === tab} onClick={() => setTab(item.id)}>{item.title}</button>)}
    </div>
    <Dials key={tab} look={look} />
    <DialRoot theme={p.theme} />
  </>;
}
createRoot(stage.querySelector('#tabs')).render(<Controls />);
