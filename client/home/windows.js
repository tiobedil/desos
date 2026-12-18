// The home screen's windows: each app opens in one window that can be moved by its title bar, resized by any edge or corner,
// closed, and made full screen (above the dock, never over it) with the green button or a double click on the title bar.
// Dragged until the pointer touches the left or right edge, a window snaps to that half; a guide shows where first.
// There is no minimise. The window in front is the one you work in; the others are dimmed,
// and the first click on one only brings it to the front (a button under the pointer is not pressed). Where each window sits
// is kept in this browser. The logic (sizes, keeping it on screen, which is in front) is in windows-model.js.
import { h, Icon } from '../ui/index.js';
import { defaultFrame, clampFrame, moveFrame, resizeFrame, createStack, readFrames, snapFrame, snapSide, unsnapFrame } from './windows-model.js';

const EDGES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
// What in a title bar is a control, not a place to drag or double-click.
const CONTROLS = 'button, input, a, [role="radio"], .os-crumbs [data-place], .ui-input-wrap';

/**
 * The desktop: `layer` holds the windows. apps: [{ id, title, mount(window) }] where mount builds the app into
 * window.body (and may fill window.toolbar, the title bar's free space) and returns { focus?(), refresh?(), close?() }.
 *   const desktop = createDesktop({ layer, apps, storageKey, room: () => ({ width, height, margin, bottom }), onChange })
 *   desktop.open(id)   opens it, or brings it to the front when it is open already
 *   desktop.openApp({ id, title, meta, mount })   opens a window for something made on the fly (a change log); `meta` (plain data) is kept so
 *                      a reload can open it again through revive(id, meta), which returns the same kind of app or null
 */
export function createDesktop({ layer, apps, storageKey, room, originOf = () => null, onChange = () => {}, revive = () => null }) {
  const stack = createStack();
  const open = new Map();
  const saveKey = `${storageKey}:home-windows`;
  let saved = {};
  try { saved = readFrames(localStorage.getItem(saveKey)); } catch { /* private mode: nothing is kept */ }
  const keep = () => { try { localStorage.setItem(saveKey, JSON.stringify(saved)); } catch { /* a courtesy only */ } };
  // Which windows are open, back to front, so a reload opens them again as they were.
  const openKey = `${storageKey}:home-open`;
  const keepOpen = () => { try { localStorage.setItem(openKey, JSON.stringify(stack.order)); } catch { /* a courtesy only */ } };
  // What the windows that are not in the dock were made from, so a reload can make them again.
  const metaKey = `${storageKey}:home-open-meta`;
  const readMeta = () => { try { const value = JSON.parse(localStorage.getItem(metaKey) ?? '{}'); return value && typeof value === 'object' ? value : {}; } catch { return {}; } };
  const keepMeta = (id, meta) => { try { const all = readMeta(); if (meta === null) delete all[id]; else all[id] = meta; localStorage.setItem(metaKey, JSON.stringify(all)); } catch { /* a courtesy only */ } };

  // Where a dragged window would snap: shown while the pointer touches the left or right edge.
  const guide = h('div', { class: 'os-snap-guide', hidden: true, 'aria-hidden': 'true' });
  layer.append(guide);
  function showGuide(mode) {
    guide.hidden = !mode;
    if (!mode) return;
    const frame = snapFrame(mode, room());
    Object.assign(guide.style, { transform: `translate(${frame.x}px, ${frame.y}px)`, width: `${frame.width}px`, height: `${frame.height}px` });
  }
  const remember = win => {
    saved[win.id] = win.mode ? { ...win.frame, mode: win.mode, restore: win.restore, ...(win.mode === 'full' && win.beforeFull ? { beforeFull: win.beforeFull } : {}) } : win.frame;
    keep();
  };
  /** Snaps a window to 'left', 'right' or 'full', or back to the frame it had (null). */
  function setMode(win, mode, restore = win.mode ? win.restore : win.frame) {
    if (mode) { win.restore = restore; win.mode = mode; place(win, snapFrame(mode, room())); }
    else { const back = win.restore; win.mode = null; win.restore = null; if (back) place(win, clampFrame(back, room())); }
    win.el.dataset.mode = win.mode ?? '';
    win.zoom.setAttribute('aria-label', win.mode === 'full' ? 'Exit full screen' : 'Full screen');
    win.zoom.dataset.tooltip = win.mode === 'full' ? 'Exit full screen' : 'Full screen';
    remember(win);
  }
  function place(win, frame) {
    win.frame = frame;
    // The place is also in two properties, so the appear and disappear animations (home.css) keep the window where it is.
    Object.assign(win.el.style, { transform: `translate(${frame.x}px, ${frame.y}px)`, width: `${frame.width}px`, height: `${frame.height}px` });
    win.el.style.setProperty('--os-x', `${frame.x}px`); win.el.style.setProperty('--os-y', `${frame.y}px`);
  }
  function arrange() {
    stack.order.forEach((id, index) => {
      const win = open.get(id);
      win.el.style.zIndex = String(10 + index);
      const front = id === stack.front;
      win.el.toggleAttribute('data-focused', front);
      win.shield.hidden = front;
      win.close.tabIndex = front ? 0 : -1;
      win.zoom.tabIndex = front ? 0 : -1;
      win.el.inert = false;
    });
    keepOpen();
    onChange({ open: [...open.keys()], front: stack.front });
  }
  function focusWindow(id, { moveFocus = true } = {}) {
    const win = open.get(id);
    if (!win) return;
    const was = stack.front;
    stack.raise(id); arrange();
    if (moveFocus && (was !== id || !win.el.contains(document.activeElement))) (win.app.focus ?? (() => win.el.focus({ preventScroll: true })))();
  }

  /** Plays an appear or disappear animation on a window; `done` runs when it ends. It grows from, and shrinks to, the app's dock icon. */
  function animate(win, kind, done = () => {}) {
    const at = originOf(win.id);
    if (at) win.el.style.transformOrigin = `${at.x - win.frame.x}px ${at.y - win.frame.y}px`;
    win.el.dataset.animating = kind;
    let over = false;
    const finish = event => { if (event?.target && event.target !== win.el) return; if (over) return; over = true; clearTimeout(timer); win.el.removeEventListener('animationend', finish); if (win.el.dataset.animating === kind) delete win.el.dataset.animating; done(); };
    const timer = setTimeout(finish, 400);
    win.el.addEventListener('animationend', finish);
  }

  function create(app, { animated = false } = {}) {
    // A window opened on the fly (a change log) cascades from the middle, a little further for each one open.
    const index = app.dynamic ? 1 + (open.size % 6) : apps.indexOf(app);
    const title = h('span', { class: 'os-title', id: `os-title-${app.id}` }, app.title);
    const close = h('button', { type: 'button', class: 'os-close', 'aria-label': `Close ${app.title}`, 'data-tooltip': 'Close' });
    const zoom = h('button', { type: 'button', class: 'os-zoom', 'aria-label': 'Full screen', 'data-tooltip': 'Full screen' });
    // Two triangles: pointing out to the corners to enter full screen, pointing in to the middle to leave it.
    zoom.innerHTML = '<svg viewBox="0 0 12 12" aria-hidden="true"><path class="os-zoom-enter" d="M3 3H6.5L3 6.5ZM9 9H5.5L9 5.5Z"/><path class="os-zoom-exit" d="M5.2 5.2H2L5.2 2ZM6.8 6.8H10L6.8 10Z"/></svg>';
    const toolbar = h('div', { class: 'os-toolbar' });
    const body = h('div', { class: 'os-body' });
    // Over a window that is not in front: takes the first press, which only brings it forward.
    const shield = h('div', { class: 'os-shield', hidden: true, 'aria-hidden': 'true' });
    const titlebar = h('header', { class: 'os-titlebar' }, h('div', { class: 'os-lights' }, close, zoom),
      // The app's own icon, the one on the dock, before its title.
      app.icon ? h('span', { class: 'os-title-icon', 'aria-hidden': 'true' }, h('span', { class: 'os-dock-icon', dataset: { app: app.tone ?? app.id } }, Icon(app.icon))) : null,
      title, toolbar);
    const el = h('section', { class: 'os-window', id: `os-window-${app.id}`, dataset: { app: app.id }, tabIndex: -1, 'aria-labelledby': title.id },
      titlebar, body, shield, ...EDGES.map(edge => h('div', { class: 'os-resize', dataset: { edge }, 'aria-hidden': 'true' })));
    const win = { id: app.id, dynamic: Boolean(app.dynamic), el, title, body, toolbar, titlebar, close, zoom, shield, frame: null, mode: null, restore: null, app: {} };
    open.set(app.id, win);
    layer.append(el);
    const kept = saved[app.id];
    place(win, clampFrame(kept ?? defaultFrame(room(), index), room()));
    // A window made on the fly cascades by how many are open, which a reload cannot repeat: its place is kept from the start.
    if (app.dynamic && !kept) remember(win);
    if (kept?.mode) { win.beforeFull = kept.beforeFull ?? null; setMode(win, kept.mode, kept.restore); }
    win.app = app.mount(win) ?? {};
    if (animated) animate(win, 'in');

    close.addEventListener('click', () => closeWindow(app.id));
    // Full screen and back: back to the half it was snapped to, if it was, or to its own frame.
    const toggleFull = () => {
      if (win.mode === 'full') { const back = win.beforeFull; win.beforeFull = null; if (back) setMode(win, back.mode, back.restore); else setMode(win, null); }
      else { win.beforeFull = win.mode ? { mode: win.mode, restore: win.restore } : null; setMode(win, 'full'); }
    };
    zoom.addEventListener('click', toggleFull);
    titlebar.addEventListener('dblclick', event => { if (!event.target.closest(CONTROLS)) toggleFull(); });
    // A click that ended a move of the window is not a click on what was under the pointer. Only that one click: the next
    // press clears it, whatever the timer does.
    titlebar.addEventListener('pointerdown', () => { movedJustNow = false; }, true);
    titlebar.addEventListener('click', event => { if (movedJustNow) { movedJustNow = false; event.preventDefault(); event.stopPropagation(); } }, true);
    // A press anywhere on a window behind brings it to the front. On the shield (the content) or its close button, that
    // press does nothing else; on the title bar it may also start a move, like a window on a desktop.
    el.addEventListener('pointerdown', event => {
      if (stack.front === app.id) return;
      const onlyFocus = event.target === shield || event.target === close || event.target === zoom;
      focusWindow(app.id);
      if (onlyFocus) { event.preventDefault(); event.stopPropagation(); swallowClick(); }
    }, true);
    el.addEventListener('focusin', () => { if (stack.front !== app.id) focusWindow(app.id, { moveFocus: false }); });
    // Moving: the whole title bar moves the window, its buttons and fields too. A press only becomes a move once the
    // pointer travels a few pixels, so a click still clicks and a field still takes focus. A snapped or full window first
    // goes back to its old size under the pointer; touching the left or right edge shows where it would snap.
    let snapTo = null, before = null, movedJustNow = false;
    drag(titlebar, () => true, {
      threshold: 4,
      begin() { el.dispatchEvent(new Event('windowmove', { bubbles: true })); snapTo = null; win.beforeFull = null; before = win.mode ? win.restore : { ...win.frame }; },
      change(start, dx, dy, next) {
        if (win.mode && Math.hypot(dx, dy) > 3) {
          const back = unsnapFrame(win.restore, win.frame, next.clientX, room());
          win.mode = null; win.restore = null; el.dataset.mode = '';
          Object.assign(start, back, { x: back.x - dx, y: back.y - dy });
        }
        if (win.mode) return;
        place(win, moveFrame(start, dx, dy, room()));
        snapTo = snapSide(next.clientX, room());
        showGuide(snapTo);
      },
      end(cancelled) {
        showGuide(null); if (snapTo && !cancelled) setMode(win, snapTo, before); else remember(win);
        movedJustNow = true; setTimeout(() => { movedJustNow = false; });
      },
    });
    for (const handle of el.querySelectorAll('.os-resize')) drag(handle, () => true, {
      // A resize makes a snapped window an ordinary one, at the size it is given.
      begin() { el.dispatchEvent(new Event('windowmove', { bubbles: true })); if (win.mode) { win.mode = null; win.restore = null; el.dataset.mode = ''; } },
      change: (start, dx, dy) => place(win, resizeFrame(start, handle.dataset.edge, dx, dy, room())),
      end: () => remember(win),
    });
    function drag(handle, accept, { begin, change, end: finish, threshold = 0 }) {
      handle.addEventListener('pointerdown', event => {
        if (event.button !== 0 || !accept(event)) return;
        if (!threshold) event.preventDefault();
        const x = event.clientX, y = event.clientY, pointer = event.pointerId;
        let start = null;
        const go = () => {
          begin();
          start = { ...win.frame };
          handle.setPointerCapture(pointer);
          el.dataset.moving = handle === titlebar ? 'move' : 'resize';
          getSelection()?.removeAllRanges();
        };
        if (!threshold) go();
        const move = next => {
          if (next.pointerId !== pointer) return;
          if (!start) { if (Math.hypot(next.clientX - x, next.clientY - y) < threshold) return; go(); }
          next.preventDefault();
          change(start, next.clientX - x, next.clientY - y, next);
        };
        const end = done => {
          if (done.pointerId !== pointer) return;
          removeEventListener('pointermove', move, true); removeEventListener('pointerup', end, true); removeEventListener('pointercancel', end, true);
          if (!start) return;
          delete el.dataset.moving;
          finish(done.type === 'pointercancel');
        };
        addEventListener('pointermove', move, true); addEventListener('pointerup', end, true); addEventListener('pointercancel', end, true);
      });
    }
    return win;
  }

  function closeWindow(id) {
    const win = open.get(id);
    if (!win) return;
    win.app.close?.();
    if (win.dynamic) { keepMeta(id, null); delete saved[id]; keep(); }
    open.delete(id); stack.remove(id);
    // It is gone for everything but the eye: out of the way of the next press, and its id free for a window opened again at once.
    win.el.inert = true; win.el.removeAttribute('id'); win.el.dataset.closing = '';
    animate(win, 'out', () => win.el.remove());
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
  addEventListener('resize', () => { for (const win of open.values()) place(win, win.mode ? snapFrame(win.mode, room()) : clampFrame(win.frame, room())); });

  /** Opens the windows that were open before the page was reloaded, back to front, without taking focus from nothing. */
  function reopen() {
    let ids = [];
    try { ids = JSON.parse(localStorage.getItem(openKey) ?? '[]'); } catch { ids = []; }
    const metas = readMeta();
    for (const id of Array.isArray(ids) ? ids : []) {
      let app = apps.find(item => item.id === id);
      if (!app && metas[id] !== undefined) { const made = revive(id, metas[id]); if (made) app = { ...made, id, dynamic: true }; }
      if (app && !open.has(id)) { create(app); stack.raise(id); }
    }
    arrange();
  }

  return {
    reopen,
    /** Opens a window for an app that is not in the dock (made when it is needed): { id, title, dynamic: true, mount(window) }. The same id brings the open one to the front. */
    openApp(app) {
      if (!open.has(app.id)) { if (app.meta !== undefined) keepMeta(app.id, app.meta); create({ ...app, dynamic: true }, { animated: true }); }
      focusWindow(app.id);
    },
    open(id) {
      const app = apps.find(item => item.id === id);
      if (!app) return;
      if (!open.has(id)) create(app, { animated: true });
      focusWindow(id);
    },
    close: closeWindow,
    /** The name of an open window as a list shows it: a change log is just what it is of (its quieter "Change log" is left off). */
    titleOf: id => { const win = open.get(id); return win ? [...win.title.children].filter(part => !part.classList.contains('os-title-kind')).map(part => part.textContent).join(' ') || win.title.textContent : ''; },
    focus: focusWindow,
    setMode: (id, mode) => { const win = open.get(id); if (win) setMode(win, mode); },
    get front() { return stack.front; },
    get openIds() { return [...open.keys()]; },
    isOpen: id => open.has(id),
    window: id => open.get(id),
  };
}
