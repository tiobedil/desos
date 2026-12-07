// The Layouts drawer's width, by its right edge: it works like the Layers panel's edge. The edge glows while it is
// held, going past the smallest or widest size gives less and less and then springs back, and holding still
// for two seconds shows the width above the pointer. The columns are fractions of the width, so they follow it.
import { h } from './ui/index.js';
import { rubberBand } from './text-format.js';
import { BOUNCE, spring } from './bounce.js';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/**
 * drawer   the dialog; its width is the --canvas-drawer-width it carries
 * grip     the strip on its right edge that takes the drag
 * min      the narrowest width, in px
 * onResize(width)   called with the width the drawer settled on
 */
export function createDrawerResize({ drawer, grip, min, onResize }) {
  const token = name => parseFloat(getComputedStyle(drawer).getPropertyValue(name));
  const setWidth = width => drawer.style.setProperty('--canvas-drawer-width', `${width}px`);
  // The widest it may be: the whole window, less the margin the panels keep.
  const widest = () => Math.max(min, innerWidth - 2 * token('--canvas-panel-inset'));
  let stopSpring = null;
  const sizeTip = h('div', { class: 'ui-tooltip layers-size', popover: 'manual', role: 'status' });
  document.body.append(sizeTip);
  const showSize = (x, y, width) => {
    sizeTip.textContent = `${Math.round(width)} px`;
    if (!sizeTip.matches(':popover-open')) sizeTip.showPopover();
    Object.assign(sizeTip.style, { left: `${x - sizeTip.offsetWidth / 2}px`, top: `${y - sizeTip.offsetHeight - 12}px` });
  };
  grip.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    stopSpring?.();
    grip.setPointerCapture(event.pointerId);
    drawer.dataset.resizing = ''; document.body.dataset.drawerResize = '';
    const max = widest(), pull = token('--canvas-layers-pull');
    const startX = event.clientX, startY = event.clientY, startWidth = drawer.getBoundingClientRect().width;
    let width = startWidth, shown = false;
    const settled = () => clamp(width, min, max);
    const hold = setTimeout(() => { shown = true; showSize(startX, startY, settled()); }, 2000);
    const move = next => {
      if (!shown && Math.hypot(next.clientX - startX, next.clientY - startY) >= 3) clearTimeout(hold);
      const raw = startWidth + next.clientX - startX;
      width = raw > max ? max + rubberBand(raw - max, pull) : raw < min ? min - rubberBand(min - raw, pull) : raw;
      setWidth(width);
      if (shown) showSize(next.clientX, next.clientY, settled());
    };
    const up = () => {
      clearTimeout(hold);
      if (sizeTip.matches(':popover-open')) sizeTip.hidePopover();
      grip.removeEventListener('pointermove', move);
      delete drawer.dataset.resizing; delete document.body.dataset.drawerResize;
      const target = settled();
      onResize(target);
      if (target === width) return;
      if (reduced()) setWidth(target); else stopSpring = spring(width, target, setWidth, BOUNCE);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('lostpointercapture', up, { once: true });
  });
  return { setWidth, widest };
}
