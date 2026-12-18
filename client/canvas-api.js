// The canvases, their boards and folders, as the dev server serves them (src/server.js, canvasesRoute). One small place that
// talks to it, shared by the editor, the Boards section of the panel and the home page.
export const API = '/desos/api';

/** A refusal in words, with the HTTP status; `unavailable` is true when there is no dev server to talk to (a static site, another machine). */
export class ApiError extends Error {
  constructor(message, { status = 0, unavailable = false, hash } = {}) { super(message); this.status = status; this.unavailable = unavailable; this.hash = hash; }
}

export const UNAVAILABLE = 'Changes are kept in the project only when the canvas runs from your dev server, opened as localhost.';

/** One request. The dev server answers in JSON; anything else (a static site, a 404 board) means there is no server. */
export async function call(method, url, body, { keepalive = false } = {}) {
  let response;
  try {
    response = await fetch(url, { method, cache: 'no-store', headers: { 'x-desos': '1', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined, keepalive });
  } catch { throw new ApiError('The dev server could not be reached.', { unavailable: true }); }
  if (response.status === 204) return null;
  if (!(response.headers.get('content-type') ?? '').includes('json')) throw new ApiError(UNAVAILABLE, { status: response.status, unavailable: true });
  const data = await response.json();
  if (!response.ok) throw new ApiError(data?.error ?? 'That could not be done.', { status: response.status, unavailable: response.status === 403, hash: data?.hash });
  return data;
}

export const canvasUrl = canvas => `${API}/canvases/${encodeURIComponent(canvas)}`;
export const boardUrl = (canvas, board) => `${canvasUrl(canvas)}/boards/${encodeURIComponent(board)}`;
/** The address of the editor for a board. */
export const editorUrl = (canvas, board) => `/desos/?canvas=${encodeURIComponent(canvas)}${board ? `&board=${encodeURIComponent(board)}` : ''}`;
/**
 * Opens an editor address in a new tab. That tab starts on the editor, so it has no history and the browser's Back button is off:
 * a canvas in its own tab is a place of its own, not a step on from the home screen.
 */
export const openEditorInNewTab = url => window.open(url, '_blank', 'noopener');
