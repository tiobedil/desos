import { occupiedCorners } from './corners.js';

// Full-page preview keeps the existing iframe mounted, including its page state.
export function createFullscreen({ onEnter, onExit }) {
  const root = document.querySelector('#fullscreen-tools');
  const button = document.querySelector('#fullscreen-toggle');
  const menu = document.querySelector('#fullscreen-menu');
  // The button is a tab on the left or right edge, or a square while it is carried (--lift, 0 to 1, is how far it is off the edge).
  let entry = null, right = false, top = null, drag = null, suppressClick = false;
  const token = name => parseFloat(getComputedStyle(root).getPropertyValue(name));
  const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
  function close(focus = false) {
    menu.hidden = true; button.setAttribute('aria-expanded', 'false');
    if (focus) button.focus({ preventScroll: true });
  }
  // Interface Kit lives inside the previewed page. While its panel is open it
  // takes the corner over, so the control steps aside until the panel closes.
  // The kit marks a collapsed button with data-floating-corner and removes the
  // mark when it opens (build/interface-kit-bundle.mjs).
  let kitObserver = null, kitFrame = null;
  const syncKit = doc => {
    const mount = doc.querySelector('[data-interface-kit]');
    const open = Boolean(mount) && !mount.hasAttribute('data-floating-corner');
    root.toggleAttribute('data-kit-open', open);
    if (open) close();
    else if (entry && !drag) snap();
  };
  function attachKit() {
    kitObserver?.disconnect();
    try {
      const doc = kitFrame?.contentDocument;
      if (!doc) return;
      kitObserver = new MutationObserver(() => syncKit(doc));
      kitObserver.observe(doc.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-floating-corner'] });
      syncKit(doc);
    } catch { /* A cross-origin frame has no kit to watch. */ }
  }
  function watchKit(frame) {
    unwatchKit();
    kitFrame = frame ?? null;
    if (!kitFrame) return;
    kitFrame.addEventListener('load', attachKit);
    attachKit();
  }
  function unwatchKit() {
    kitFrame?.removeEventListener('load', attachKit);
    kitObserver?.disconnect(); kitObserver = null; kitFrame = null;
    root.removeAttribute('data-kit-open');
  }
  const metrics = () => ({ zone: token('--canvas-float-dock-zone'), reach: token('--canvas-float-lift-reach'), inset: token('--canvas-preview-inset'), size: root.offsetWidth, tab: token('--canvas-float-tab-width'), gap: token('--canvas-preview-gap') });
  // x slides on `translate` (so it can ease when the tab docks or lifts off) and y on `transform` (1:1 while carried).
  const place = (x, y) => { root.style.translate = `${x}px 0`; root.style.transform = `translateY(${y}px)`; };
  // The menu opens beside the tab, on the side facing the page, centred on the tab's
  // height, unless that would leave the window: then it rests against the top or bottom inset.
  function positionMenu() {
    const { tab, gap, size, inset } = metrics(), height = menu.offsetHeight, y = top ?? 0;
    const beside = `${tab + gap}px`;
    menu.style.left = right ? 'auto' : beside; menu.style.right = right ? beside : 'auto';
    const wanted = clamp(y + (size - height) / 2, inset, Math.max(inset, innerHeight - inset - height));
    menu.style.top = `${wanted - y}px`; menu.style.bottom = 'auto';
  }
  // The tab keeps clear of the floating buttons that hold a corner on its side.
  function range(onRight) {
    const { inset, size } = metrics(), side = onRight ? 'right' : 'left', taken = occupiedCorners(root);
    const low = taken.has(`top-${side}`) ? inset * 2 + size : inset;
    const high = innerHeight - inset - size - (taken.has(`bottom-${side}`) ? inset + size : 0);
    return [Math.min(low, high), high];
  }
  // Tell the other floating buttons when the tab sits where one of them would go.
  function markCorner() {
    const { inset, size } = metrics(), side = right ? 'right' : 'left';
    if (top < inset + size) root.dataset.floatingCorner = `top-${side}`;
    else if (top + size > innerHeight - inset - size) root.dataset.floatingCorner = `bottom-${side}`;
    else delete root.dataset.floatingCorner;
  }
  function snap() {
    const { size } = metrics(), [low, high] = range(right);
    top = clamp(top ?? low, low, high);
    root.dataset.side = right ? 'right' : 'left'; root.style.removeProperty('--lift');
    place(right ? innerWidth - size : 0, top);
    markCorner(); positionMenu();
  }
  function exit() {
    if (!entry) return;
    close(); unwatchKit(); const previous = entry; entry = null;
    previous.element.removeAttribute('data-fullscreen');
    document.body.removeAttribute('data-fullscreen'); root.hidden = true; delete root.dataset.floatingCorner; delete root.dataset.dragging;
    onExit(previous); previous.fullscreen.focus({ preventScroll: true });
  }
  button.addEventListener('click', () => {
    if (suppressClick) { suppressClick = false; return; }
    if (!menu.hidden) { close(); return; }
    menu.hidden = false; positionMenu(); button.setAttribute('aria-expanded', 'true');
  });
  button.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    const rect = root.getBoundingClientRect();
    // Interrupt a snap from its current painted position, not its destination.
    root.dataset.dragging = '';
    // Pick up the shape from where it is painted too, so a press during the snap does not jump.
    const { tab, size } = metrics();
    root.style.setProperty('--lift', clamp((button.getBoundingClientRect().width - tab) / (size - tab), 0, 1));
    place(rect.left, rect.top);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, moved: false };
    suppressClick = false; button.setPointerCapture(event.pointerId);
  });
  button.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    if (!drag.moved) { drag.moved = true; close(); }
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
    root.dataset.side = right ? 'right' : 'left'; delete root.dataset.floatingCorner;
    root.style.setProperty('--lift', t * t * (3 - 2 * t));
    place(fromLeft ? apart : innerWidth - size - apart, y);
  });
  function release(event) {
    if (!drag || (event?.pointerId != null && event.pointerId !== drag.id)) return;
    suppressClick = drag.moved; drag = null; delete root.dataset.dragging; snap();
  }
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('lostpointercapture', release);
  window.addEventListener('blur', () => release());
  document.addEventListener('pointerdown', event => { if (!root.contains(event.target)) close(); }, true);
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (!menu.hidden) close(true); else exit(); }
  });
  document.querySelector('#fullscreen-back').addEventListener('click', exit);
  window.addEventListener('resize', () => { if (entry) { release(); snap(); } });
  return {
    get entry() { return entry; }, close, exit,
    enter(next) {
      if (entry) exit();
      entry = next; onEnter(next);
      next.element.setAttribute('data-fullscreen', ''); document.body.dataset.fullscreen = '';
      root.hidden = false; snap(); watchKit(next.iframe);
      next.iframe?.contentWindow.dispatchEvent(new Event('canvas-corners-changed'));
      button.focus({ preventScroll: true });
    },
  };
}
