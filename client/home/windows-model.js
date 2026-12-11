// The logic of the home screen's windows, with no DOM: where a window opens, how a drag or a resize changes it, how it is
// kept on screen, which one is in front, and how their places are kept in this browser. home/windows.js draws them.

/** The smallest a window gets, and how much of its title bar always stays on screen so it can be dragged back. */
export const MIN_WIDTH = 560, MIN_HEIGHT = 360, KEEP_VISIBLE = 96, TITLE_HEIGHT = 44;

/**
 * Where a window first opens: about three quarters of the room above the dock (never smaller than the minimum, never larger
 * than the room), centred, and each further app a step down and right so two windows never sit exactly on top of each other.
 */
export function defaultFrame(view, index = 0) {
  const room = { width: view.width - 2 * view.margin, height: view.height - view.margin - view.bottom };
  const width = Math.round(Math.min(room.width, Math.max(MIN_WIDTH, view.width * 0.75)));
  const height = Math.round(Math.min(room.height, Math.max(MIN_HEIGHT, (view.height - view.bottom) * 0.78)));
  const step = 32 * index;
  return clampFrame({ x: Math.round((view.width - width) / 2) + step, y: Math.round(view.margin + (room.height - height) / 2) + step, width, height }, view);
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

/** The saved places of the windows, read back: only well-formed frames survive. */
export function readFrames(text) {
  let data;
  try { data = JSON.parse(text ?? 'null'); } catch { return {}; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  const out = {};
  for (const [id, frame] of Object.entries(data)) {
    if (frame && ['x', 'y', 'width', 'height'].every(key => Number.isFinite(frame[key]))) out[id] = { x: frame.x, y: frame.y, width: frame.width, height: frame.height };
  }
  return out;
}
