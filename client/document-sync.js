// The canvas is kept in files in the project: a canvas is a folder, a board one file in it (src/boards.js), so a person, an AI agent
// and the command line all work on the same thing. This module opens the board this tab shows (`?canvas=<id>&board=<id>`) and keeps
// it in step with its file, before the canvas builds itself:
//
//   - On load it asks the dev server for the canvas and the board. What the file holds is what the canvas shows (this browser's
//     view of it, the camera and panel sizes, stays this browser's).
//   - Every save of the canvas is sent to the board's file. The tab checks whether anything changed on disk the moment the dev
//     server says so (a stream of events from a watcher on the boards folder) and every second as well, in case the stream is cut:
//     this board (an agent, `desos do`, another tab, a git checkout) is loaded again once nothing is being dragged or typed;
//     the list of boards (a name, a folder, a new board) is only told to whoever listens (`onBoards`), and a board that is
//     deleted moves this tab to another one. A change to another board never disturbs this one.
//   - A change that could not be sent (the server restarting) is kept and tried again; one still waiting when the tab is hidden or
//     closed is sent at once. When the file changed meanwhile, the two are merged piece by piece (state-merge.js), so neither side's
//     work is lost: a change of this tab never silently replaces one from the file, nor the other way round.
//   - Without a dev server (a published copy), the browser's own storage is all there is, as before; the build puts the
//     committed canvases beside the board (`canvases/`) for a first visit to start from.
// This is the only place that talks to the board API for the open board; canvas.js only calls `push` and `pushNow`.
import { storageKey } from './screens.js';
import { portableState } from './board-file.js';
import { call, ApiError, canvasUrl, boardUrl, editorUrl, openEditorInNewTab } from './canvas-api.js';
import { listRows } from './boards-tree.js';
import { mergeStates } from './state-merge.js';

const query = new URLSearchParams(location.search);
export const canvasId = query.get('canvas') ?? '';
// `?page=` is what the address said while boards were called pages (before 2.0); old links still open the board.
export let boardId = query.get('board') ?? query.get('page') ?? '';
/** What this browser keeps for this board: its view of it (and a copy of the state, for a copy without a server). */
export let boardKey = `${storageKey}:${canvasId}:${boardId}`;
/** { id, name } of the canvas, and the boards list as the server gave it: { boards, folders, order, unreadable }. */
export const canvas = { id: canvasId, name: '' };
export let boards = { boards: [], folders: [], order: {}, unreadable: [] };
/** True when there is a dev server to keep the board in. */
export let connected = false;

const POLL_MS = 1000, PUSH_MS = 250, RETRY_MS = 1000;
// A picture taken by `desos screenshot` only looks: it never writes the file (its tab measures things and would correct them).
const LOOK_ONLY = query.has('desos-picture');
export { LOOK_ONLY as lookOnly };

/** True when this board started from a file that differs from what the browser had (or reloaded because the file changed). */
export let updatedFromFile = false;
let leaving = false, hash = null, structure = null, lastText = null, pushing = 0, timer = 0, pending = null, checking = false;
// `lastState` is what the file held when this tab last sent or read it (the common start of a merge), `again` that a look was asked
// for while one could not run, and `shownStale` that the file holds something this tab has not shown yet.
let lastState = null, again = false, shownStale = null, reloading = false, holders = [];

/** Lets the canvas say there is a change of its own it has not handed over yet (its own short wait before saving): the file is not taken over it meanwhile. */
export function holdWhile(waiting) { holders.push(waiting); }
const listeners = new Set();
const keys = () => ({ dirty: `${boardKey}:dirty`, base: `${boardKey}:base`, synced: `${boardKey}:synced`, notice: `${storageKey}:notice` });

/** Asks to be told when the list of boards changes (not their contents). Returns the way to stop. */
export function onBoards(listener) { listeners.add(listener); return () => listeners.delete(listener); }
const tell = () => { for (const listener of listeners) listener(boards); };

/** The board for a tab to open when it names none (or one that is gone): the first the Boards list shows. */
export const firstBoardId = list => listRows({ items: list.boards, folders: list.folders, order: list.order, open: new Set(list.folders) }).find(row => row.kind === 'board')?.item.id ?? '';
export const boardName = id => boards.boards.find(board => board.id === id)?.name ?? '';

/** Goes to a board of this canvas: in this tab, or in a new one (two tabs on two boards of one canvas stay in step with the file). */
export function openBoard(id, { newTab = false, note = '' } = {}) {
  const url = editorUrl(canvasId, id);
  if (newTab) { openEditorInNewTab(url); return; }
  // The tab is on its way: the every-second check must not send it somewhere else meanwhile. `note` is shown once, on the other board.
  leaving = true;
  try { if (note) sessionStorage.setItem(keys().notice, note); } catch { /* the note is only a courtesy */ }
  location.assign(url);
}
// A tab brought back from the browser's back-forward cache is live again: the tab is not leaving any more.
/** Goes to the home page, with a note it shows once. */
export function goHome(note) {
  leaving = true;
  try { if (note) sessionStorage.setItem(keys().notice, note); } catch { /* the note is only a courtesy */ }
  location.replace('/desos/');
}

const readLocal = () => { try { const value = JSON.parse(localStorage.getItem(boardKey)); return value?.version === 1 ? value : null; } catch { return null; } };
const personal = local => Object.fromEntries(['camera', 'layersWidth', 'layersCollapsed', 'layerFolds', 'layersSplit'].filter(name => local?.[name] !== undefined).map(name => [name, local[name]]));
const store = (state, local) => { try { localStorage.setItem(boardKey, JSON.stringify({ ...state, ...personal(local) })); } catch { /* no room: the file still has it */ } };
const getStatic = async url => { try { const response = await fetch(url, { cache: 'no-store' }); return response.ok && /json/.test(response.headers.get('content-type') ?? '') ? await response.json() : null; } catch { return null; } };

// What the browser keeps while changes are not in the file: that they are not (with the file's hash and state they started from),
// so a reload, or a tab opened later, takes them up again instead of the older file.
function markDirty() {
  try {
    if (localStorage.getItem(keys().dirty) === null) { localStorage.setItem(keys().dirty, hash ?? '1'); localStorage.setItem(keys().base, JSON.stringify(lastState)); }
  } catch { /* the mark is only a guard */ }
}
function clearDirty() { try { localStorage.removeItem(keys().dirty); localStorage.removeItem(keys().base); } catch { /* nothing to clear */ } }

async function send(state, { closing = false } = {}) {
  pushing++;
  try {
    const answer = await call('PUT', boardUrl(canvasId, boardId), { state, base: hash }, { keepalive: closing });
    hash = answer.hash; lastText = JSON.stringify(state); lastState = state;
    return true;
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) return await reconcile(state);
    return false;
  } finally { pushing--; if (again && !timer) { again = false; check(); } }
}

/** The file changed since this tab read it, and this tab has changes too: keep both (see state-merge.js) and send that. */
async function reconcile(mine, attempts = 3) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const board = await call('GET', boardUrl(canvasId, boardId)).catch(() => null);
    if (!board) return false;
    const theirs = portableState(board.state), merged = mergeStates(lastState ?? theirs, mine, theirs);
    if (JSON.stringify(merged) === JSON.stringify(theirs)) { hash = board.hash; lastText = JSON.stringify(theirs); lastState = theirs; showMerged(theirs); return true; }
    try {
      const answer = await call('PUT', boardUrl(canvasId, boardId), { state: merged, base: board.hash });
      hash = answer.hash; lastText = JSON.stringify(merged); lastState = merged;
      if (JSON.stringify(merged) !== JSON.stringify(mine)) showMerged(merged);
      return true;
    } catch (error) { if (!(error instanceof ApiError && error.status === 409)) return false; }
  }
  return false;
}

/** Sends a merged state over the file as it is now (when the tab starts, before anything is shown). */
async function pushMerged(merged, base) {
  try {
    const answer = await call('PUT', boardUrl(canvasId, boardId), { state: merged, base });
    hash = answer.hash; lastText = JSON.stringify(merged); lastState = merged; clearDirty();
    return true;
  } catch { return false; }
}

/** The file holds more than this tab shows (an agent's changes merged with this tab's): show it once nothing is being dragged or typed. */
function showMerged(state) { shownStale = state; if (busy()) soon(); else show(); }
function show() {
  const state = shownStale; shownStale = null;
  if (!state) return;
  // From here on this tab is on its way out: nothing it still holds may be sent over the file it is taking.
  reloading = true;
  clearTimeout(timer); timer = 0; pending = null;
  store(state, readLocal());
  try { clearDirty(); sessionStorage.setItem(`${boardKey}:file-updated`, '1'); } catch { /* the tab still reloads */ }
  location.reload();
}

/** Sends this browser's board to its file at once (for a reload that is about to happen). */
export async function pushNow(state) {
  if (!connected || LOOK_ONLY || reloading) return true;
  clearTimeout(timer); timer = 0; pending = null;
  const portable = portableState(state);
  if (JSON.stringify(portable) === lastText) return true;
  const kept = await send(portable);
  if (kept) clearDirty();
  return kept;
}

/**
 * Sends a change that is waiting for its moment, now: the tab is being hidden or closed (`leaving`: the request may outlive the
 * board). One that fails stays and is tried again.
 */
export function flush({ leaving: closing = false } = {}) {
  if (!connected || LOOK_ONLY || reloading || !pending) return;
  const next = pending; pending = null; clearTimeout(timer); timer = 0;
  send(next, { closing }).then(kept => {
    if (kept) { if (!pending && !timer) clearDirty(); return; }
    pending ??= next;
    if (!timer && !closing) timer = setTimeout(sendWaiting, RETRY_MS);
  });
}

async function sendWaiting() {
  timer = 0;
  const next = pending; pending = null;
  if (!next) return;
  if (await send(next)) { if (!pending && !timer) clearDirty(); return; }
  // Not kept (the server is restarting, say): the change stays and is tried again. A newer change replaces it.
  pending ??= next;
  if (!timer) timer = setTimeout(sendWaiting, RETRY_MS);
}

/** Called on every save of the canvas: sends it to the file a moment later, when it differs from what the file has. */
export function push(state) {
  if (!connected || LOOK_ONLY || reloading) return;
  const portable = portableState(state);
  if (JSON.stringify(portable) === lastText) {
    // Back to what the file has (an edit and its undo): nothing is waiting any more.
    if (pending) { pending = null; clearTimeout(timer); timer = 0; clearDirty(); }
    return;
  }
  // A change not yet kept is marked, so a reload right now does not take the older file over it.
  markDirty();
  pending = portable;
  if (!timer) timer = setTimeout(sendWaiting, PUSH_MS);
}

/** The board changed on disk: take it, and show it. */
async function adopt(onlyIfChanged = false) {
  const board = await call('GET', boardUrl(canvasId, boardId)).catch(() => null);
  if (!board) return;
  // Only the board's name changed (its file did, its contents did not): nothing to show again, and the edits in the board (undo) stay.
  if (onlyIfChanged && JSON.stringify(portableState(board.state)) === lastText) { hash = board.hash; lastState = portableState(board.state); return; }
  shownStale = board.state;
  show();
}

// Something is being dragged or typed: look again in a moment rather than at the next look a second away.
let soonTimer = 0;
const soon = () => { if (!soonTimer) soonTimer = setTimeout(() => { soonTimer = 0; check(); }, 250); };
const busy = () => {
  if (holders.some(waiting => waiting())) return true;
  const body = document.body, editing = document.activeElement?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"])');
  return ['gesture', 'arrowDrag', 'sectionDrag', 'textDrag', 'layerDrag', 'boardDrag', 'layersResize', 'drawerResize'].some(name => body?.dataset[name] !== undefined) || Boolean(editing) || document.querySelector('dialog[open]') !== null;
};

/** Takes the list of boards again (a rename, a new folder, a board somebody made) and tells whoever shows it. */
export async function refreshBoards() {
  const info = await call('GET', canvasUrl(canvasId));
  canvas.name = info.name; boards = { boards: info.boards, folders: info.folders ?? [], order: info.order ?? {}, unreadable: info.unreadable ?? [], folder: info.folder };
  tell();
}

async function check() {
  if (!connected || document.hidden || leaving) return;
  if (checking || pushing || timer) { again = true; return; }
  if (shownStale) { if (busy()) soon(); else show(); return; }
  checking = true;
  try {
    const answer = await call('GET', `${canvasUrl(canvasId)}/version`);
    if (answer.structure !== structure) { structure = answer.structure; await refreshBoards(); }
    if (!(boardId in answer.boards)) {
      if (busy()) { soon(); return; }
      const next = firstBoardId(boards);
      try { sessionStorage.setItem(keys().notice, 'The board you had open was deleted.'); } catch { /* a courtesy */ }
      if (next) openBoard(next); else goHome('That canvas has no boards left.');
      return;
    }
    if (answer.boards[boardId] === hash) return;
    if (busy()) { soon(); return; }
    await adopt(true);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404 && !error.unavailable) { if (!busy()) goHome('That canvas was deleted.'); }
    /* otherwise the server is restarting: try again next second */
  } finally { checking = false; if (again) { again = false; check(); } }
}

async function start() {
  if (!canvasId) { location.replace('/desos/'); await new Promise(() => {}); }
  let info = null;
  try { info = await call('GET', canvasUrl(canvasId)); } catch (error) {
    if (error instanceof ApiError && error.status === 404 && !error.unavailable) { goHome('That canvas does not exist.'); await new Promise(() => {}); }
    /* no dev server */
  }
  if (!info) {
    // A published copy: the committed canvases are where a first visit starts; after that the browser's own is kept.
    const listed = await getStatic(`canvases/${encodeURIComponent(canvasId)}/index.json`);
    if (listed) { canvas.name = listed.name; boards = { boards: listed.boards, folders: listed.folders ?? [], order: listed.order ?? {}, unreadable: [] }; }
    if (!boardId || (listed && !boards.boards.some(board => board.id === boardId))) boardId = listed ? firstBoardId(boards) : boardId || 'board';
    boardKey = `${storageKey}:${canvasId}:${boardId}`;
    if (boardId) history.replaceState(null, '', editorUrl(canvasId, boardId) + location.hash);
    if (!readLocal() && listed) { const file = await getStatic(`canvases/${encodeURIComponent(canvasId)}/${encodeURIComponent(boardId)}.json`); if (file?.state?.version === 1) store(file.state, null); }
    return;
  }
  connected = true;
  canvas.name = info.name; boards = { boards: info.boards, folders: info.folders ?? [], order: info.order ?? {}, unreadable: info.unreadable ?? [], folder: info.folder };
  if (!boardId || !boards.boards.some(board => board.id === boardId)) {
    const wanted = boardId;
    boardId = firstBoardId(boards);
    if (!boardId) { goHome('That canvas has no boards.'); await new Promise(() => {}); }
    if (wanted) try { sessionStorage.setItem(keys().notice, 'That board does not exist, so the first board opened.'); } catch { /* a courtesy */ }
  }
  boardKey = `${storageKey}:${canvasId}:${boardId}`;
  history.replaceState(null, '', editorUrl(canvasId, boardId) + location.hash);
  const board = await call('GET', boardUrl(canvasId, boardId));
  const local = readLocal();
  hash = board.hash; lastState = portableState(board.state); lastText = JSON.stringify(lastState);
  let dirty = null, base = null;
  try { dirty = localStorage.getItem(keys().dirty); base = JSON.parse(localStorage.getItem(keys().base)); } catch { /* unreadable: take the file */ }
  if (dirty !== null && local) {
    // This browser has changes the file never got. If the file is what they started from, send them; if it changed since (a pull, an
    // agent), merge the two instead of letting either replace the other.
    if (dirty !== '1' && dirty !== board.hash && base) {
      const mine = portableState(local), merged = mergeStates(base, mine, lastState);
      if (await pushMerged(merged, board.hash)) { updatedFromFile = true; store(merged, local); } else store(local, local);
    } else await pushNow(local);
  } else {
    if (local && JSON.stringify(portableState(local)) !== lastText) updatedFromFile = true;
    store(board.state, local);
  }
  try { localStorage.setItem(keys().synced, '1'); } catch { /* only a hint */ }
  structure = (await call('GET', `${canvasUrl(canvasId)}/version`).catch(() => ({}))).structure ?? null;
  setInterval(check, POLL_MS);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); else check(); });
  // The dev server says when something in the boards folder changed, so a change from outside shows within a moment instead of at
  // the next look. If the stream is not there (a proxy, a published copy) the look every second is all there is.
  if (typeof EventSource === 'function') {
    const events = new EventSource(`${canvasUrl(canvasId)}/events`);
    events.onmessage = () => check();
    addEventListener('pagehide', () => events.close());
    addEventListener('pageshow', event => { if (event.persisted) { leaving = false; check(); } });
  }
  try {
    const note = sessionStorage.getItem(keys().notice); sessionStorage.removeItem(keys().notice);
    const updated = sessionStorage.getItem(`${boardKey}:file-updated`); sessionStorage.removeItem(`${boardKey}:file-updated`);
    if (updated) updatedFromFile = true;
    const message = note ?? (updated ? 'The board changed on disk, so this tab shows it again.' : null), status = document.querySelector('#canvas-status');
    if (message && status) status.textContent = message;
  } catch { /* nothing to say */ }
}

await start();
