// The home screen's windows: each app opens in one window that can be moved by its title bar, resized by any edge or corner
// and closed. There is no minimise and no full screen. The window in front is the one you work in; the others are dimmed,
// and the first click on one only brings it to the front (a button under the pointer is not pressed). Where each window sits
// is kept in this browser. The logic (sizes, keeping it on screen, which is in front) is in windows-model.js.
import { h } from '../ui/index.js';
import { defaultFrame, clampFrame, moveFrame, resizeFrame, createStack, readFrames } from './windows-model.js';

const EDGES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

/**
 * The desktop: `layer` holds the windows. apps: [{ id, title, mount(window) }] where mount builds the app into
 * window.body (and may fill window.toolbar, the title bar's free space) and returns { focus?(), refresh?(), close?() }.
 *   const desktop = createDesktop({ layer, apps, storageKey, room: () => ({ width, height, margin, bottom }), onChange })
 *   desktop.open(id)   opens it, or brings it to the front when it is open already
 */
export function createDesktop({ layer, apps, storageKey, room, onChange = () => {} }) {
  const stack = createStack();
  const open = new Map();
  const saveKey = `${storageKey}:home-windows`;
  let saved = {};
  try { saved = readFrames(localStorage.getItem(saveKey)); } catch { /* private mode: nothing is kept */ }
  const keep = () => { try { localStorage.setItem(saveKey, JSON.stringify(saved)); } catch { /* a courtesy only */ } };

  function place(win, frame) {
    win.frame = frame;
    Object.assign(win.el.style, { transform: `translate(${frame.x}px, ${frame.y}px)`, width: `${frame.width}px`, height: `${frame.height}px` });
  }
  function arrange() {
    stack.order.forEach((id, index) => {
      const win = open.get(id);
      win.el.style.zIndex = String(10 + index);
      const front = id === stack.front;
      win.el.toggleAttribute('data-focused', front);
      win.shield.hidden = front;
      win.close.tabIndex = front ? 0 : -1;
      win.el.inert = false;
    });
    onChange({ open: [...open.keys()], front: stack.front });
  }
  function focusWindow(id, { moveFocus = true } = {}) {
    const win = open.get(id);
    if (!win) return;
    const was = stack.front;
    stack.raise(id); arrange();
    if (moveFocus && (was !== id || !win.el.contains(document.activeElement))) (win.app.focus ?? (() => win.el.focus({ preventScroll: true })))();
  }

  function create(app) {
    const index = apps.indexOf(app);
    const title = h('span', { class: 'os-title', id: `os-title-${app.id}` }, app.title);
    const close = h('button', { type: 'button', class: 'os-close', 'aria-label': `Close ${app.title}`, 'data-tooltip': 'Close' });
    const toolbar = h('div', { class: 'os-toolbar' });
    const body = h('div', { class: 'os-body' });
    // Over a window that is not in front: takes the first press, which only brings it forward.
    const shield = h('div', { class: 'os-shield', hidden: true, 'aria-hidden': 'true' });
    const titlebar = h('header', { class: 'os-titlebar' }, close, title, toolbar);
    const el = h('section', { class: 'os-window', id: `os-window-${app.id}`, dataset: { app: app.id }, tabIndex: -1, 'aria-labelledby': title.id },
      titlebar, body, shield, ...EDGES.map(edge => h('div', { class: 'os-resize', dataset: { edge }, 'aria-hidden': 'true' })));
    const win = { id: app.id, el, body, toolbar, titlebar, close, shield, frame: null, app: {} };
    open.set(app.id, win);
    layer.append(el);
    place(win, clampFrame(saved[app.id] ?? defaultFrame(room(), index), room()));
    win.app = app.mount(win) ?? {};

    close.addEventListener('click', () => closeWindow(app.id));
    // A press anywhere on a window behind brings it to the front. On the shield (the content) or its close button, that
    // press does nothing else; on the title bar it may also start a move, like a window on a desktop.
    el.addEventListener('pointerdown', event => {
      if (stack.front === app.id) return;
      const onlyFocus = event.target === shield || event.target === close;
      focusWindow(app.id);
      if (onlyFocus) { event.preventDefault(); event.stopPropagation(); swallowClick(); }
    }, true);
    el.addEventListener('focusin', () => { if (stack.front !== app.id) focusWindow(app.id, { moveFocus: false }); });
    drag(titlebar, event => !event.target.closest('button, input, a, [role="radio"], .os-crumbs [data-place], .ui-input-wrap'), (start, dx, dy) => place(win, moveFrame(start, dx, dy, room())));
    for (const handle of el.querySelectorAll('.os-resize')) drag(handle, () => true, (start, dx, dy) => place(win, resizeFrame(start, handle.dataset.edge, dx, dy, room())));
    function drag(handle, accept, change) {
      handle.addEventListener('pointerdown', event => {
        if (event.button !== 0 || !accept(event)) return;
        event.preventDefault();
        const start = { ...win.frame }, x = event.clientX, y = event.clientY;
        handle.setPointerCapture(event.pointerId);
        el.dataset.moving = handle === titlebar ? 'move' : 'resize';
        const move = next => change(start, next.clientX - x, next.clientY - y);
        const end = () => {
          handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', end); handle.removeEventListener('pointercancel', end);
          delete el.dataset.moving;
          saved[app.id] = win.frame; keep();
        };
        handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', end); handle.addEventListener('pointercancel', end);
      });
    }
    return win;
  }

  function closeWindow(id) {
    const win = open.get(id);
    if (!win) return;
    win.app.close?.();
    win.el.remove(); open.delete(id); stack.remove(id);
    arrange();
    const next = open.get(stack.front);
    if (next) (next.app.focus ?? (() => next.el.focus({ preventScroll: true })))();
  }

  // The window behind gets the press, never the click that follows it.
  function swallowClick() {
    const stop = event => { event.preventDefault(); event.stopPropagation(); };
    window.addEventListener('click', stop, { capture: true, once: true });
    window.addEventListener('dblclick', stop, { capture: true, once: true });
    setTimeout(() => { window.removeEventListener('click', stop, { capture: true }); window.removeEventListener('dblclick', stop, { capture: true }); }, 400);
  }

  // A smaller window (the browser resized) never leaves a window out of reach.
  addEventListener('resize', () => { for (const win of open.values()) place(win, clampFrame(win.frame, room())); });

  return {
    open(id) {
      const app = apps.find(item => item.id === id);
      if (!app) return;
      if (!open.has(id)) create(app);
      focusWindow(id);
    },
    close: closeWindow,
    focus: focusWindow,
    get front() { return stack.front; },
    isOpen: id => open.has(id),
    window: id => open.get(id),
  };
}
