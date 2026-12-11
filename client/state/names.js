// Names shared by the canvas page, the state frames and Node (src/states). No imports.

export const STATE_PREFIX = "state:";
/** The cookie that tells the dev server (and the server-side mocks) which state a request of a state frame is for. */
export const STATE_COOKIE = "tio-canvas-state";
/** The host the canvas is opened on when a project has states; every state frame is a host under it. */
export const CANVAS_HOST = "canvas.localhost";

export const stateId = (frame, name) => `${STATE_PREFIX}${frame}/${name}`;
/** { frame, name } of "state:<frame>/<name>", or null. */
export function parseStateId(id) {
  if (typeof id !== "string" || !id.startsWith(STATE_PREFIX)) return null;
  const [frame, name, ...rest] = id.slice(STATE_PREFIX.length).split("/");
  return frame && name && !rest.length ? { frame, name } : null;
}

/**
 * The host name of one state frame on the canvas: every frame has its own, so its cookies, storage and service
 * worker are its own. Two frames of the same state are two hosts. (`instance` is the frame's id on the board.)
 */
export function frameLabel(instance) {
  const clean = String(instance).toLowerCase().replace(/[^a-z0-9]/g, "");
  let hash = 0;
  for (const char of String(instance)) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return `s-${clean.slice(0, 40)}${clean ? "-" : ""}${hash.toString(36)}`.slice(0, 63);
}

/** True for the origin of a state frame under the canvas at `canvasOrigin` (same port, one label under canvas.localhost). */
export function isStateOrigin(origin, canvasOrigin) {
  try {
    const url = new URL(origin), canvas = new URL(canvasOrigin);
    return url.protocol === canvas.protocol && url.port === canvas.port && /^s-[a-z0-9-]{1,61}\.canvas\.localhost$/.test(url.hostname);
  } catch { return false; }
}

/** The address a state frame loads first: the boot page on the frame's own host, which sets the state up and goes on to the page. */
export function bootUrl({ protocol = "http:", port, instance, state, canvasOrigin }) {
  const url = new URL(`${protocol}//${frameLabel(instance)}.${CANVAS_HOST}${port ? `:${port}` : ""}/canvas/api/state/boot`);
  url.searchParams.set("state", state);
  if (canvasOrigin) url.searchParams.set("canvas", canvasOrigin);
  return url.href;
}
