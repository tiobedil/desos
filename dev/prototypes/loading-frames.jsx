// Prototype for the canvas itself: what a frame shows while its page loads. The page inside a frame is an iframe, so
// nothing is known about what it will contain: every look here works on the whole frame and needs nothing from the page.
// Four looks side by side, each with its own dials: a shimmer sweeping over a flat frame; a blurred thumbnail of the
// page (the canvas already makes a small one per page) with a shimmer over it; a thin bar sliding along the top over a
// veiled page; and a spinner on a blank frame. When "loading" ends the page is revealed; the reveal is shared.
// The stand-in page below is only there so there is something to reveal. Not part of the published package.
import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit } from 'dialkit';
import 'dialkit/styles.css';
import { h } from '../../client/ui/index.js';

// The stand-in page, in frame pixels (480 x 300), drawn only so there is something to reveal.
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
const page = () => h('div', { class: 'mock-content' }, ...shapes.map(s => h('i', { class: `pg pg-${s.kind}`, style: box(s) })));
const sweep = () => h('div', { class: 'sweep' });

// `content` is when the page shows: 'always' (under the loader) or only once loaded ('hidden').
const variants = {
  shimmer: { title: 'Shimmer', content: 'hidden', loader: () => h('div', { class: 'mock-loader' }, sweep()) },
  // In the canvas this layer is the page's own thumbnail; here the stand-in page, blurred, plays that part.
  thumbnail: { title: 'Thumbnail', content: 'hidden', loader: () => h('div', { class: 'mock-loader' }, h('div', { class: 'thumb' }, page()), sweep()) },
  bar: { title: 'Top bar', content: 'always', loader: () => h('div', { class: 'mock-loader' }, h('div', { class: 'bar-track' }, h('div', { class: 'bar-seg' }))) },
  spinner: { title: 'Spinner', content: 'hidden', loader: () => h('div', { class: 'mock-loader' }, h('div', { class: 'spin' }, h('div', { class: 'ring' }), h('span', { class: 'spin-label' }, 'Loading'))) },
};

const stage = h('main', { class: 'stage' });
const frames = {};
for (const [name, variant] of Object.entries(variants)) {
  const frame = h('div', { class: `mock mock-${name}`, 'data-state': 'loading', 'data-content': variant.content }, page(), variant.loader());
  frames[name] = frame;
  stage.append(h('section', { class: 'cell' }, h('h3', {}, variant.title), frame));
}
document.body.append(stage);
// The sweeps' keyframes change with their pause, so they are written out here.
const sweepStyle = document.head.appendChild(h('style', {}));

// Loading runs for `load` ms, the page shows for `hold` ms, then (when it loops) it starts again.
const run = { load: 2400, hold: 1600, loop: true };
let timers = [];
function cycle() {
  timers.forEach(clearTimeout); timers = [];
  for (const frame of Object.values(frames)) frame.dataset.state = 'loading';
  timers.push(setTimeout(() => {
    for (const frame of Object.values(frames)) frame.dataset.state = 'ready';
    if (run.loop) timers.push(setTimeout(cycle, run.hold));
  }, run.load));
}
cycle();

const vars = (element, values) => { for (const [name, value] of Object.entries(values)) element.style.setProperty(`--${name}`, value); };

function Controls() {
  const v = useDialKit('Frame loading', {
    timing: {
      loadMs: [run.load, 300, 10000, 100],
      holdMs: [run.hold, 0, 6000, 100],
      loop: run.loop,
      // How the finished page appears: the loader fades out over this long, and the page can sharpen in from a blur.
      revealMs: [240, 0, 1200, 10],
      revealBlur: [0, 0, 24, 1],
      replay: { type: 'action', label: 'Replay' },
    },
    shimmer: {
      durationMs: [1600, 400, 4000, 50],
      pauseMs: [0, 0, 2000, 50],
      easing: { type: 'select', options: ['linear', 'ease-in-out', 'ease-out', 'cubic-bezier(.65,0,.35,1)'], default: 'ease-in-out' },
      angle: [100, 0, 180, 1],
      band: [40, 5, 100, 1],
      // How much darker than the frame the flat surface is, and how bright the band is on it.
      base: [6, 0, 30, .5],
      highlight: [60, 0, 100, 1],
    },
    thumbnail: {
      blur: [6, 0, 24, .5],
      saturation: [.7, 0, 1.5, .01],
      opacity: [.9, 0, 1, .01],
      durationMs: [1800, 400, 4000, 50],
      pauseMs: [200, 0, 2000, 50],
      easing: { type: 'select', options: ['linear', 'ease-in-out', 'ease-out', 'cubic-bezier(.65,0,.35,1)'], default: 'ease-in-out' },
      angle: [100, 0, 180, 1],
      band: [40, 5, 100, 1],
      highlight: [35, 0, 100, 1],
    },
    topBar: {
      height: [3, 1, 8, .5],
      segment: [35, 10, 80, 1],
      durationMs: [1200, 300, 4000, 50],
      easing: { type: 'select', options: ['ease-in-out', 'linear', 'ease-out', 'cubic-bezier(.65,0,.35,1)'], default: 'ease-in-out' },
      // The page underneath: how much a veil hides it, and how much it is blurred.
      veil: [.55, 0, 1, .01],
      blur: [1, 0, 12, .5],
    },
    spinner: {
      size: [28, 12, 72, 1],
      thickness: [3, 1, 10, .5],
      arc: [28, 5, 90, 1],
      durationMs: [800, 300, 3000, 50],
      label: true,
      gap: [10, 0, 24, 1],
    },
    theme: { type: 'select', options: ['light', 'dark'], default: 'light' },
  }, { onAction: () => cycle() });

  useEffect(() => {
    Object.assign(run, { load: v.timing.loadMs, hold: v.timing.holdMs, loop: v.timing.loop });
    vars(stage, { 'reveal-ms': `${v.timing.revealMs}ms`, 'reveal-blur': `${v.timing.revealBlur}px` });
  }, [v.timing]);
  useEffect(() => {
    const keyframes = (name, o) => {
      const total = o.durationMs + o.pauseMs, end = Math.round(o.durationMs / total * 1000) / 10;
      return `@keyframes ${name} { 0% { translate: -100% } ${end}% { translate: 100% } 100% { translate: 100% } }`;
    };
    sweepStyle.textContent = keyframes('sweep-shimmer', v.shimmer) + keyframes('sweep-thumbnail', v.thumbnail);
    const set = (frame, o, extra) => vars(frame, { dur: `${o.durationMs + o.pauseMs}ms`, ease: o.easing, angle: `${o.angle}deg`, band: `${o.band}%`, hi: `${o.highlight}%`, ...extra });
    set(frames.shimmer, v.shimmer, { base: `${v.shimmer.base}%` });
    set(frames.thumbnail, v.thumbnail, { blur: `${v.thumbnail.blur}px`, sat: v.thumbnail.saturation, 'thumb-opacity': v.thumbnail.opacity });
  }, [v.shimmer, v.thumbnail]);
  useEffect(() => {
    const b = v.topBar;
    vars(frames.bar, { h: `${b.height}px`, seg: b.segment, dur: `${b.durationMs}ms`, ease: b.easing, veil: b.veil, blur: `${b.blur}px` });
  }, [v.topBar]);
  useEffect(() => {
    const s = v.spinner;
    vars(frames.spinner, { size: `${s.size}px`, t: `${s.thickness}px`, arc: `${s.arc}%`, dur: `${s.durationMs}ms`, gap: `${s.gap}px` });
    frames.spinner.toggleAttribute('data-nolabel', !s.label);
  }, [v.spinner]);
  useEffect(() => { document.documentElement.toggleAttribute('data-dark', v.theme === 'dark'); }, [v.theme]);
  return <DialRoot theme={v.theme} />;
}
createRoot(document.body.appendChild(document.createElement('div'))).render(<Controls />);
