import { springConstants } from './bounce.js';

// Where the main toolbar (#edit-tools) sits. It docks in one of six places: three along the bottom
// and three along the top. A person can pull it anywhere with its grabber; it snaps to the nearest
// place on release. The places beside the Layers panel follow the panel as it opens and closes.
export const SLOTS = ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'];
const DEFAULT = 'bottom-center', KEY = 'canvas:toolbar-slot', DRAG_FROM = 3;
// How the toolbar moves. Tuned live in dev/prototypes/toolbar-motion.jsx.
//   snap    into a place: a spring on the way there; `overshoot` is how far (px) it goes past the place, the same
//           for a short move and a long one, and 0 means it never goes past. `visualDuration` (s) and `bounce` shape it.
//   follow  beside the Layers panel, when the panel opens or closes: it eases to its new spot over `ms`,
//           the ease being 1 - (1 - t)^power.
export const dockMotion = { snap: { visualDuration: .3, bounce: .3, overshoot: 6 }, follow: { ms: 200, power: 6 } };

// Narrow windows keep the toolbar above the zoom controls (canvas.css), so the dock stays out of it.
let wide;
const css = (element, name) => parseFloat(getComputedStyle(element).getPropertyValue(name)) || 0;
const stored = () => { try { const value = localStorage.getItem(KEY); return SLOTS.includes(value) ? value : DEFAULT; } catch { return DEFAULT; } };

/** True when the toolbar is docked along the top, so what opens beside it goes under it. */
export const toolbarOnTop = () => document.body.dataset.toolbarSide === 'top';

// The bars placed beside the toolbar, so they can be moved along with it while it is dragged.
const followers = new Map();
// True while the toolbar is being dragged.
let holding = false;
// When the toolbar last docked: what sits beside it glides to its new place with it.
let dockedAt = -Infinity;

/**
 * Where the toolbar is laid out, not where a glide has it for the moment, so what sits beside it never follows
 * the glide (it would be placed beside the spot the toolbar was let go at, and stay there).
 */
export function toolbarBox(bar = document.querySelector('#edit-tools')) {
  const left = parseFloat(bar.style.left), top = parseFloat(bar.style.top);
  if (Number.isNaN(left) || Number.isNaN(top)) return bar.getBoundingClientRect();
  const width = bar.offsetWidth, height = bar.offsetHeight;
  return { left, top, width, height, right: left + width, bottom: top + height };
}

// How far a bar beside the toolbar is still to travel (its `translate`) after it jumped to a new side or edge or to the
// toolbar's new place, and the clock that brings it to 0. The bar's own position always follows the toolbar at once.
const states = new WeakMap();
function carry(element, state, x, y, curve, ms) {
  Object.assign(state, { ox: x, oy: y, x0: x, y0: y, from: performance.now(), curve, ms });
  element.style.translate = `${x}px ${y}px`;
  if (state.frame) return;
  const step = now => {
    const t = (now - state.from) / state.ms;
    if (t >= 1) { state.ox = state.oy = 0; element.style.translate = ''; state.frame = 0; return; }
    const left = 1 - state.curve(t);
    state.ox = state.x0 * left;state.oy = state.y0 * left;
    element.style.translate = `${state.ox}px ${state.oy}px`;
    state.frame = requestAnimationFrame(step);
  };
  state.frame = requestAnimationFrame(step);
}

/**
 * Puts a floating bar (an inspector) beside the toolbar: above it when it is at the bottom, under it when it is at
 * the top. Along the toolbar it lines up with the edge the toolbar is docked to: flush with its left edge in a left
 * place, with its right edge in a right place, and centred on it in the middle (always inside the window). The bar
 * follows the toolbar while it is dragged; when it changes side or edge, or the toolbar docks, it glides there.
 */
export function placeBeside(element, inset, main = toolbarBox()) {
  followers.set(element, inset);
  const width = element.offsetWidth, height = element.offsetHeight, column = document.body.dataset.toolbarColumn ?? 'center', top = toolbarOnTop();
  const wanted = column === 'left' ? main.left : column === 'right' ? main.right - width : main.left + (main.width - width) / 2;
  const x = Math.max(inset, Math.min(innerWidth - inset - width, wanted)), y = top ? main.bottom + inset : main.top - inset - height;
  element.style.left = `${x}px`;
  if (top) { element.style.bottom = 'auto'; element.style.top = `${y}px`; }
  else { element.style.top = 'auto'; element.style.bottom = `${innerHeight - main.top + inset}px`; }
  const state = states.get(element) ?? {}, now = performance.now(), key = `${top}/${column}`, docking = now - dockedAt < 100;
  states.set(element, state);
  // A bar that was not shown a moment ago has nothing to glide from.
  if (state.key !== undefined && (holding || docking || now - state.at < 400) && (key !== state.key || docking) && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const dx = state.nx - x, dy = state.ny - y, distance = Math.hypot(dx, dy);
    if (distance >= 1) {
      const x0 = (state.ox ?? 0) + dx, y0 = (state.oy ?? 0) + dy;
      if (docking) { const { progress, seconds } = springCurve(dockMotion.snap, Math.hypot(x0, y0)); carry(element, state, x0, y0, t => progress[Math.min(progress.length - 1, Math.round(t * (progress.length - 1)))], seconds * 1000); }
      else carry(element, state, x0, y0, t => 1 - (1 - t) ** dockMotion.follow.power, dockMotion.follow.ms);
    }
  }
  Object.assign(state, { key, nx: x, ny: y, at: now });
}

/**
 * A spring from 0 to 1 sampled about every 8 ms, as fractions of the move. `overshoot` px past the end is the most it goes
 * (scaled from the spring's own overshoot, so a long move and a short one bounce the same). Returns { progress, seconds }.
 */
export function springCurve({ visualDuration, bounce, overshoot }, distance) {
  const { stiffness, damping } = springConstants({ visualDuration, bounce }), step = 1 / 240, every = 2;
  let value = 1, velocity = 0, peak = 0;
  const raw = [0];
  for (let i = 1; i < 240 * 3; i++) {
    velocity += (-stiffness * value - damping * velocity) * step;value += velocity * step;
    peak = Math.max(peak, -value);
    if (i % every === 0) raw.push(1 - value);
    if (Math.abs(value) < .0005 && Math.abs(velocity) < .01) break;
  }
  raw.push(1);
  const scale = peak > 0 ? overshoot / Math.max(1, distance) / peak : 0;
  return { progress: raw.map(p => p > 1 ? 1 + (p - 1) * scale : p), seconds: (raw.length - 1) * every * step };
}

export function createToolbarDock({ bar = document.querySelector('#edit-tools'), grab = document.querySelector('#toolbar-grab'), layers = document.querySelector('#layers'), corner = document.querySelector('#corner-tools'), onChange, remember = true } = {}) {
  if (!bar || !grab || !layers) return null;
  wide = matchMedia('(min-width: 1001px)');
  let slot = remember ? stored() : DEFAULT, guides = null, dragging = false;

  // The top left corner of the toolbar in each place, for a toolbar of `width` x `height`.
  function spot(name, width, height) {
    const inset = css(bar, '--canvas-panel-inset'), bottom = css(bar, '--canvas-toolbar-bottom');
    const panel = layers.getBoundingClientRect(), collapsed = layers.hasAttribute('data-collapsed');
    const [row, column] = name.split('-');
    const x = {
      left: row === 'top' || !collapsed ? panel.right + inset : inset,
      center: (innerWidth - width) / 2,
      right: row === 'top' || !corner ? innerWidth - inset - width : corner.getBoundingClientRect().left - inset - width,
    }[column];
    return { left: Math.max(inset, x), top: row === 'top' ? inset : innerHeight - bottom - height };
  }

  // `cur` is where the toolbar is drawn now. Moves caused by the panel resizing are followed smoothly (`follow`);
  // everything else (a new place, the window resizing, the toolbar growing) is placed at once.
  let cur = null, chase = 0, ease = null;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const draw = () => Object.assign(bar.style, { left: `${cur.left}px`, top: `${cur.top}px` });
  function place(smooth = false) {
    document.body.dataset.toolbarSide = wide.matches && slot.startsWith('top') ? 'top' : 'bottom';
    document.body.dataset.toolbarColumn = wide.matches ? slot.split('-')[1] : 'right';
    // Dragging the panel's own edge is followed at once; only opening and closing it is eased.
    const easing = smooth && cur && !reduced() && !('layersResize' in document.body.dataset);
    // While an ease is running it already heads for wherever the panel ends up.
    if (easing && chase) return;
    cancelAnimationFrame(chase);chase = 0;
    if (!wide.matches) { bar.removeAttribute('data-docked'); Object.assign(bar.style, { left: '', top: '' }); cur = null; return; }
    bar.dataset.docked = '';
    if (!easing) { cur = spot(slot, bar.offsetWidth, bar.offsetHeight); draw(); return; }
    const from = { ...cur }, started = performance.now(), { ms, power } = dockMotion.follow;
    const step = now => {
      const t = Math.min(1, (now - started) / Math.max(1, ms)), k = 1 - (1 - t) ** power;
      const target = spot(slot, bar.offsetWidth, bar.offsetHeight);
      cur = t === 1 ? target : { left: from.left + (target.left - from.left) * k, top: from.top + (target.top - from.top) * k };
      draw();onChange?.();
      chase = t === 1 ? 0 : requestAnimationFrame(step);
    };
    chase = requestAnimationFrame(step);
  }
  const refresh = smooth => { if (!dragging) { place(smooth); onChange?.(); } };
  new ResizeObserver(() => refresh(true)).observe(layers);
  new ResizeObserver(() => refresh(false)).observe(bar);
  addEventListener('resize', () => refresh(false));
  wide.addEventListener('change', () => refresh(false));
  place();

  // Moves to a place: from where it is now, not from where it was docked.
  let glide = null;
  const stopGlide = () => { glide?.cancel();glide = null; };
  function dock(next, from = bar.getBoundingClientRect()) {
    stopGlide();
    dockedAt = performance.now();
    slot = next;
    if (remember) try { localStorage.setItem(KEY, slot); } catch { /* the place is only a convenience */ }
    place();
    const to = bar.getBoundingClientRect();
    onChange?.();
    const dx = from.left - to.left, dy = from.top - to.top, distance = Math.hypot(dx, dy);
    if (reduced() || !distance) return;
    // A spring along the line to the place. Past the place it is scaled to a fixed overshoot in px (see dockMotion).
    const ux = -dx / distance, uy = -dy / distance, { progress, seconds } = springCurve(dockMotion.snap, distance), frames = progress.map(p => {
      const travelled = distance * p;
      return { translate: `${dx + ux * travelled}px ${dy + uy * travelled}px` };
    });
    glide = bar.animate(frames, { duration: seconds * 1000, easing: 'linear' });
    glide.onfinish = glide.oncancel = () => { glide = null; };
  }

  // One dashed outline per place while the toolbar is being moved; the one it would snap to is filled.
  function showGuides(width, height) {
    guides = new Map(SLOTS.map(name => {
      const at = spot(name, width, height), guide = document.createElement('div');
      guide.className = 'toolbar-guide';guide.setAttribute('aria-hidden', 'true');
      Object.assign(guide.style, { left: `${at.left}px`, top: `${at.top}px`, width: `${width}px`, height: `${height}px` });
      document.body.append(guide);
      return [name, { guide, at }];
    }));
  }
  const nearest = (left, top) => {
    let best = slot, distance = Infinity;
    for (const [name, { at }] of guides) {
      const d = Math.hypot(at.left - left, at.top - top);
      if (d < distance) { distance = d; best = name; }
    }
    return best;
  };
  const hideGuides = () => { for (const { guide } of guides?.values() ?? []) guide.remove(); guides = null; };

  grab.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    stopGlide();cancelAnimationFrame(chase);chase = 0;
    const rect = bar.getBoundingClientRect(), startX = event.clientX, startY = event.clientY, width = rect.width, height = rect.height;
    let left = rect.left, top = rect.top, moved = false, target = slot;
    grab.setPointerCapture(event.pointerId);
    const move = e => {
      if (!moved && Math.hypot(e.clientX - startX, e.clientY - startY) < DRAG_FROM) return;
      if (!moved) { moved = true; dragging = true; holding = true; document.body.dataset.toolbarMoving = ''; showGuides(width, height); }
      left = Math.max(0, Math.min(innerWidth - width, rect.left + e.clientX - startX));
      top = Math.max(0, Math.min(innerHeight - height, rect.top + e.clientY - startY));
      Object.assign(bar.style, { left: `${left}px`, top: `${top}px` });
      target = nearest(left, top);
      for (const [name, { guide }] of guides) guide.toggleAttribute('data-target', name === target);
      // What sits beside the toolbar is carried along, and takes the side and edge of the place it would snap to.
      document.body.dataset.toolbarSide = target.startsWith('top') ? 'top' : 'bottom';
      document.body.dataset.toolbarColumn = target.split('-')[1];
      for (const [element, inset] of followers) if (!element.hidden) placeBeside(element, inset);
    };
    const up = () => {
      grab.removeEventListener('pointermove', move);
      if (!moved) { place(); return; }
      const from = bar.getBoundingClientRect();
      dragging = false;holding = false;delete document.body.dataset.toolbarMoving;hideGuides();
      dock(target, from);
    };
    grab.addEventListener('pointermove', move);
    grab.addEventListener('lostpointercapture', up, { once: true });
  });

  // From the keyboard the arrow keys step through the places: left and right along a row, up and down between rows.
  grab.addEventListener('keydown', event => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step) return;
    event.preventDefault();
    const [row, column] = slot.split('-'), columns = ['left', 'center', 'right'], rows = ['top', 'bottom'];
    const next = `${rows[Math.max(0, Math.min(1, rows.indexOf(row) + step[1]))]}-${columns[Math.max(0, Math.min(2, columns.indexOf(column) + step[0]))]}`;
    if (next !== slot) dock(next);
  });

  return { get slot() { return slot; }, dock, slots: SLOTS };
}
