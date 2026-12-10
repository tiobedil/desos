import { occupiedCorners } from './corners.js';

/**
 * In a fullscreen preview the minimised dials are a floating tab, the same as
 * the preview menu button (fullscreen.js): a white tab on the left or right
 * edge that slides up and down, and a rounded square while it is carried (--lift,
 * 0 to 1, is how far it is off the edge). It keeps clear of the other floating
 * buttons (corners.js). On the canvas the button stays beside its frame and
 * none of this runs.
 *   const float = createDialFloat(panel)     panel: a DialPanel
 *   float.setActive(true)   entering fullscreen      float.sync()   after the panel folds or unfolds
 */
export function createDialFloat(panel) {
  const button = panel.button;
  let active = false, right = true, top = null, drag = null, dragged = false;
  const token = name => parseFloat(getComputedStyle(panel).getPropertyValue(name));
  const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
  const floating = () => active && panel.hasAttribute('data-minimized');
  const metrics = () => ({ zone: token('--canvas-float-dock-zone'), reach: token('--canvas-float-lift-reach'), inset: token('--canvas-preview-inset'), size: panel.offsetWidth, tab: token('--canvas-float-tab-width') });
  // x slides on `translate` (so it can ease when the tab docks or lifts off) and y on `transform` (1:1 while carried).
  const place = (x, y) => { panel.style.translate = `${x}px 0`; panel.style.transform = `translateY(${y}px)`; };
  // The tab keeps clear of the floating buttons that hold a corner on its side.
  function range(onRight) {
    const { inset, size } = metrics(), side = onRight ? 'right' : 'left', taken = occupiedCorners(panel);
    const low = taken.has(`top-${side}`) ? inset * 2 + size : inset;
    const high = innerHeight - inset - size - (taken.has(`bottom-${side}`) ? inset + size : 0);
    return [Math.min(low, high), high];
  }
  // Tell the other floating buttons when the tab sits where one of them would go.
  function markCorner() {
    const { inset, size } = metrics(), side = right ? 'right' : 'left';
    if (top < inset + size) panel.dataset.floatingCorner = `top-${side}`;
    else if (top + size > innerHeight - inset - size) panel.dataset.floatingCorner = `bottom-${side}`;
    else delete panel.dataset.floatingCorner;
  }
  function sync() {
    if (!floating()) {
      for (const name of ['translate', 'transform']) panel.style.removeProperty(name);
      panel.style.removeProperty('--lift'); delete panel.dataset.side; delete panel.dataset.floatingCorner; delete panel.dataset.dragging; drag = null; return;
    }
    const { size } = metrics(), [low, high] = range(right);
    // The first placement is not a move: the tab appears at its edge, it does not fly there.
    const appearing = !panel.style.transform;
    if (appearing) panel.dataset.dragging = '';
    top = clamp(top ?? low, low, high);
    panel.dataset.side = right ? 'right' : 'left'; panel.style.removeProperty('--lift');
    place(right ? innerWidth - size : 0, top);
    markCorner();
    if (appearing) { panel.offsetWidth; delete panel.dataset.dragging; }
  }
  button.addEventListener('pointerdown', event => {
    dragged = false;
    if (!floating() || event.button !== 0) return;
    const rect = panel.getBoundingClientRect();
    // Interrupt a snap from where the tab is painted, not where it is going.
    panel.dataset.dragging = '';
    // Pick up the shape from where it is painted too, so a press during the snap does not jump.
    const { tab, size } = metrics();
    panel.style.setProperty('--lift', clamp((button.getBoundingClientRect().width - tab) / (size - tab), 0, 1));
    place(rect.left, rect.top);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top };
    button.setPointerCapture(event.pointerId);
  });
  button.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!dragged && Math.hypot(dx, dy) < 4) return;
    dragged = true;
    const { inset, size, zone, reach } = metrics();
    const free = clamp(drag.left + dx, 0, innerWidth - size);
    const y = clamp(drag.top + dy, inset, innerHeight - inset - size);
    // Near an edge the tab stays on it and only slides up and down. Past the dock zone it
    // lifts off: it leaves the edge, grows into a rounded square and catches up with the
    // pointer by `reach`. Position and shape are one continuous function of the distance
    // from the edge, so nothing jumps and nothing is eased behind the pointer.
    const fromLeft = free <= innerWidth - size - free, away = fromLeft ? free : innerWidth - size - free;
    const t = clamp((away - zone) / (reach - zone), 0, 1);
    const apart = t >= 1 ? away : reach * (3 * t * t - 2 * t ** 3) + (reach - zone) * (t ** 3 - t * t);
    right = !fromLeft; top = y;
    panel.dataset.side = right ? 'right' : 'left'; delete panel.dataset.floatingCorner;
    panel.style.setProperty('--lift', t * t * (3 - 2 * t));
    place(fromLeft ? apart : innerWidth - size - apart, y);
  });
  function release(event) {
    if (!drag || (event?.pointerId != null && event.pointerId !== drag.id)) return;
    drag = null; delete panel.dataset.dragging; sync();
  }
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('lostpointercapture', release);
  // The click that ends a drag must not open the panel.
  button.addEventListener('click', event => { if (dragged) { dragged = false; event.preventDefault(); } }, true);
  window.addEventListener('blur', () => release());
  window.addEventListener('resize', () => { if (floating()) { release(); sync(); } });
  return { sync, setActive(value) { active = value; sync(); } };
}
