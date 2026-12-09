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

/**
 * Puts a floating bar (an inspector, a menu) beside the toolbar: centred on it, above it when it is
 * at the bottom, under it when it is at the top. `bar` is `{ left, right, top, bottom }` of the toolbar.
 */
export function placeBeside(element, main, inset) {
  const half = element.offsetWidth / 2;
  element.style.left = `${Math.max(inset + half, Math.min(innerWidth - inset - half, main.left + main.width / 2))}px`;
  if (toolbarOnTop()) { element.style.bottom = 'auto'; element.style.top = `${main.bottom + inset}px`; }
  else { element.style.top = 'auto'; element.style.bottom = `${innerHeight - main.top + inset}px`; }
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
      if (!moved) { moved = true; dragging = true; document.body.dataset.toolbarMoving = ''; showGuides(width, height); }
      left = Math.max(0, Math.min(innerWidth - width, rect.left + e.clientX - startX));
      top = Math.max(0, Math.min(innerHeight - height, rect.top + e.clientY - startY));
      Object.assign(bar.style, { left: `${left}px`, top: `${top}px` });
      target = nearest(left, top);
      for (const [name, { guide }] of guides) guide.toggleAttribute('data-target', name === target);
    };
    const up = () => {
      grab.removeEventListener('pointermove', move);
      if (!moved) { place(); return; }
      const from = bar.getBoundingClientRect();
      dragging = false;delete document.body.dataset.toolbarMoving;hideGuides();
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
