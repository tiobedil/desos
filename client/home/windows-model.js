// The logic of the home screen's windows, with no DOM: where a window opens, how a drag or a resize changes it, how it is
// kept on screen, which one is in front, and how their places are kept in this browser. home/windows.js draws them.

/** The smallest a window gets, and how much of its title bar always stays on screen so it can be dragged back. */
export const MIN_WIDTH = 560, MIN_HEIGHT = 360, KEEP_VISIBLE = 96, TITLE_HEIGHT = 44;

/** The size a window first opens at, when the screen has room for it. */
export const DEFAULT_WIDTH = 900, DEFAULT_HEIGHT = 600;
/** The gap a snapped or full window keeps from the screen's edges and from the dock. */
export const SNAP_GAP = 8;

/**
 * Where a window first opens: 900 × 600 (smaller when the room above the dock is smaller), centred in that room, and each
 * further app a step down and right so two windows never sit exactly on top of each other.
 */
export function defaultFrame(view, index = 0) {
  const room = { width: view.width - 2 * view.margin, height: view.height - view.margin - view.bottom };
  const width = Math.round(Math.min(room.width, DEFAULT_WIDTH));
  const height = Math.round(Math.min(room.height, DEFAULT_HEIGHT));
  const step = 32 * index;
  return clampFrame({ x: Math.round((view.width - width) / 2) + step, y: Math.round(view.margin + (room.height - height) / 2) + step, width, height }, view);
}

/**
 * The frame of a window snapped to the left or right half of the screen (with a small gap all round and between the two),
 * or filling it ('full', no gap at all), above the dock and never over it.
 */
export function snapFrame(mode, view) {
  // Full screen has no margin: edge to edge, from the top down to the room kept for the dock.
  if (mode === 'full') return { x: 0, y: 0, width: Math.round(view.width), height: Math.round(view.height - view.bottom) };
  const top = SNAP_GAP, height = Math.round(view.height - view.bottom - top);
  const full = view.width - 2 * SNAP_GAP;
  const half = Math.round((full - SNAP_GAP) / 2);
  return { x: mode === 'right' ? Math.round(view.width - SNAP_GAP - half) : SNAP_GAP, y: top, width: half, height };
}

/** Which half a window dragged with the pointer at `x` snaps to: 'left' or 'right' while the pointer touches that edge. */
export const snapSide = (x, view, reach = 4) => x <= reach ? 'left' : x >= view.width - 1 - reach ? 'right' : null;

/** Where a snapped or full window goes back to when a drag pulls it away: its old size, with the pointer at the same place across it. */
export function unsnapFrame(restore, current, pointerX, view) {
  const across = (pointerX - current.x) / current.width;
  return clampFrame({ ...restore, x: Math.round(pointerX - across * restore.width), y: current.y }, view);
}

/**
 * A frame kept usable: never smaller than the minimum (or larger than the screen), its title bar never above the top or
 * below the dock, and at least KEEP_VISIBLE pixels of it across inside the screen.
 */
export function clampFrame(frame, view) {
  const width = Math.round(Math.max(Math.min(MIN_WIDTH, view.width), Math.min(frame.width, view.width)));
  const height = Math.round(Math.max(Math.min(MIN_HEIGHT, view.height - view.bottom), Math.min(frame.height, view.height - view.bottom)));
  const x = Math.round(Math.max(KEEP_VISIBLE - width, Math.min(frame.x, view.width - KEEP_VISIBLE)));
  const y = Math.round(Math.max(0, Math.min(frame.y, view.height - view.bottom - TITLE_HEIGHT)));
  return { x, y, width, height };
}

/** A frame moved by a drag of its title bar. */
export const moveFrame = (start, dx, dy, view) => clampFrame({ ...start, x: start.x + dx, y: start.y + dy }, view);

/**
 * A frame resized by a drag of an edge or corner (`edge` is some of 'n', 's', 'e', 'w': "se" is the bottom right corner).
 * The opposite edge stays where it is, also when the minimum size stops the drag.
 */
export function resizeFrame(start, edge, dx, dy, view) {
  let { x, y, width, height } = start;
  const minWidth = Math.min(MIN_WIDTH, view.width), minHeight = Math.min(MIN_HEIGHT, view.height - view.bottom);
  if (edge.includes('e')) width = Math.max(minWidth, Math.min(start.width + dx, view.width - start.x));
  if (edge.includes('s')) height = Math.max(minHeight, Math.min(start.height + dy, view.height - view.bottom - start.y));
  if (edge.includes('w')) { const right = start.x + start.width; x = Math.max(0, Math.min(start.x + dx, right - minWidth)); width = right - x; }
  if (edge.includes('n')) { const bottom = start.y + start.height; y = Math.max(0, Math.min(start.y + dy, bottom - minHeight)); height = bottom - y; }
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

/** Which window is in front: the last of `order`. Raising one moves it to the end; closing one takes it out. */
export function createStack() {
  let order = [];
  return {
    get order() { return [...order]; },
    get front() { return order.at(-1) ?? null; },
    raise(id) { order = [...order.filter(other => other !== id), id]; },
    remove(id) { order = order.filter(other => other !== id); },
    has: id => order.includes(id),
  };
}

/** The saved places of the windows, read back: only well-formed frames survive, with how each was snapped ('left', 'right' or 'full') and the frame it goes back to. */
export function readFrames(text) {
  let data;
  try { data = JSON.parse(text ?? 'null'); } catch { return {}; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  const frameOf = value => value && ['x', 'y', 'width', 'height'].every(key => Number.isFinite(value[key])) ? { x: value.x, y: value.y, width: value.width, height: value.height } : null;
  const out = {};
  for (const [id, saved] of Object.entries(data)) {
    const frame = frameOf(saved);
    if (!frame) continue;
    const mode = ['left', 'right', 'full'].includes(saved.mode) ? saved.mode : null;
    const restore = mode ? frameOf(saved.restore) : null;
    // A full window that was snapped before keeps that, so leaving full screen snaps it back.
    const beforeFull = mode === 'full' && ['left', 'right'].includes(saved.beforeFull?.mode) && frameOf(saved.beforeFull.restore) ? { mode: saved.beforeFull.mode, restore: frameOf(saved.beforeFull.restore) } : null;
    out[id] = mode && restore ? { ...frame, mode, restore, ...(beforeFull ? { beforeFull } : {}) } : frame;
  }
  return out;
}

/** The open windows under each dock icon, in the order they were opened: `appOf(id)` names the icon a window belongs to. */
export function dockGroups(open, appOf) {
  const groups = new Map();
  for (const id of open) { const app = appOf(id); groups.set(app, [...(groups.get(app) ?? []), id]); }
  return groups;
}

/** What the right-click menu of a dock icon closes: its one window, or all of them. */
export const dockCloseLabel = count => count > 1 ? 'Close all' : 'Close';
