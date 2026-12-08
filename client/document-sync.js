// The canvas is kept in files in the project: a canvas is a folder, a page one file in it (src/pages.js), so a person, an AI agent
// and the command line all work on the same thing. This module opens the page this tab shows (`?canvas=<id>&page=<id>`) and keeps
// it in step with its file, before the canvas builds itself:
//
//   - On load it asks the dev server for the canvas and the page. What the file holds is what the canvas shows (this browser's
//     view of it, the camera and panel sizes, stays this browser's).
//   - Every save of the canvas is sent to the page's file, and every second the page checks whether anything changed on disk:
//     this page (an agent, `tio-canvas do`, another tab, a git checkout) is loaded again once nothing is being dragged or typed;
//     the list of pages (a name, a folder, a new page) is only told to whoever listens (`onPages`), and a page that is
//     deleted moves this tab to another one. A change to another page never disturbs this one.
//   - Without a dev server (a published copy), the browser's own storage is all there is, as before; the build puts the
//     committed canvases beside the page (`canvases/`) for a first visit to start from.
// This is the only place that talks to the page API for the open page; canvas.js only calls `push` and `pushNow`.
import { storageKey } from './screens.js';
import { portableState } from './page-file.js';
import { call, ApiError, canvasUrl, pageUrl, editorUrl } from './canvas-api.js';
import { listRows } from './pages-tree.js';

const query = new URLSearchParams(location.search);
export const canvasId = query.get('canvas') ?? '';
export let pageId = query.get('page') ?? '';
/** What this browser keeps for this page: its view of it (and a copy of the state, for a copy without a server). */
export let pageKey = `${storageKey}:${canvasId}:${pageId}`;
/** { id, name } of the canvas, and the pages list as the server gave it: { pages, folders, order, unreadable }. */
export const canvas = { id: canvasId, name: '' };
export let pages = { pages: [], folders: [], order: {}, unreadable: [] };
/** True when there is a dev server to keep the page in. */
export let connected = false;

const POLL_MS = 1000, PUSH_MS = 250;
// A picture taken by `tio-canvas screenshot` only looks: it never writes the file (its page measures things and would correct them).
const LOOK_ONLY = query.has('tio-canvas-picture');

/** True when this page started from a file that differs from what the browser had (or reloaded because the file changed). */
export let updatedFromFile = false;
let leaving = false, hash = null, structure = null, lastText = null, pushing = 0, timer = 0, pending = null, checking = false;
const listeners = new Set();
const keys = () => ({ dirty: `${pageKey}:dirty`, synced: `${pageKey}:synced`, notice: `${storageKey}:notice` });

/** Asks to be told when the list of pages changes (not their contents). Returns the way to stop. */
export function onPages(listener) { listeners.add(listener); return () => listeners.delete(listener); }
const tell = () => { for (const listener of listeners) listener(pages); };

/** The page for a tab to open when it names none (or one that is gone): the first the Pages list shows. */
export const firstPageId = list => listRows({ items: list.pages, folders: list.folders, order: list.order, open: new Set(list.folders) }).find(row => row.kind === 'page')?.item.id ?? '';
export const pageName = id => pages.pages.find(page => page.id === id)?.name ?? '';

/** Goes to a page of this canvas: in this tab, or in a new one (two tabs on two pages of one canvas stay in step with the file). */
export function openPage(id, { newTab = false, note = '' } = {}) {
  const url = editorUrl(canvasId, id);
  if (newTab) { window.open(url, '_blank', 'noopener'); return; }
  // The tab is on its way: the every-second check must not send it somewhere else meanwhile. `note` is shown once, on the other page.
  leaving = true;
  try { if (note) sessionStorage.setItem(keys().notice, note); } catch { /* the note is only a courtesy */ }
  location.assign(url);
}
// A page brought back from the browser's back-forward cache is live again: the tab is not leaving any more.
addEventListener('pageshow', event => { if (event.persisted) leaving = false; });
/** Goes to the home page, with a note it shows once. */
export function goHome(note) {
  leaving = true;
  try { if (note) sessionStorage.setItem(keys().notice, note); } catch { /* the note is only a courtesy */ }
  location.replace('/canvas/');
}

const readLocal = () => { try { const value = JSON.parse(localStorage.getItem(pageKey)); return value?.version === 1 ? value : null; } catch { return null; } };
const personal = local => Object.fromEntries(['camera', 'layersWidth', 'layersCollapsed', 'layerFolds', 'layersSplit'].filter(name => local?.[name] !== undefined).map(name => [name, local[name]]));
const store = (state, local) => { try { localStorage.setItem(pageKey, JSON.stringify({ ...state, ...personal(local) })); } catch { /* no room: the file still has it */ } };
const getStatic = async url => { try { const response = await fetch(url, { cache: 'no-store' }); return response.ok && /json/.test(response.headers.get('content-type') ?? '') ? await response.json() : null; } catch { return null; } };

async function send(state) {
  const text = JSON.stringify(state);
  pushing++;
  try {
    const answer = await call('PUT', pageUrl(canvasId, pageId), { state, base: hash });
    hash = answer.hash; lastText = text;
    return true;
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) { await adopt(); return false; }
    return false;
  } finally { pushing--; }
}

/** Sends this browser's page to its file at once (for a reload that is about to happen). */
export async function pushNow(state) {
  if (!connected || LOOK_ONLY) return true;
  clearTimeout(timer); timer = 0; pending = null;
  const portable = portableState(state);
  if (JSON.stringify(portable) === lastText) return true;
  const kept = await send(portable);
  if (kept) try { localStorage.removeItem(keys().dirty); } catch { /* nothing to clear */ }
  return kept;
}

/** Called on every save of the canvas: sends it to the file a moment later, when it differs from what the file has. */
export function push(state) {
  if (!connected || LOOK_ONLY) return;
  const portable = portableState(state);
  if (JSON.stringify(portable) === lastText) return;
  // A change not yet kept is marked, so a reload right now does not take the older file over it.
  try { localStorage.setItem(keys().dirty, '1'); } catch { /* the mark is only a guard */ }
  pending = portable;
  if (timer) return;
  timer = setTimeout(async () => { timer = 0; const next = pending; pending = null; if (next && await send(next) && !pending) try { localStorage.removeItem(keys().dirty); } catch { /* nothing to clear */ } }, PUSH_MS);
}

/** The page changed on disk (or refused a write): take it, and show it. */
async function adopt(onlyIfChanged = false) {
  const page = await call('GET', pageUrl(canvasId, pageId)).catch(() => null);
  if (!page) return;
  // Only the page's name changed (its file did, its contents did not): nothing to show again, and the edits in the page (undo) stay.
  if (onlyIfChanged && JSON.stringify(portableState(page.state)) === lastText) { hash = page.hash; return; }
  clearTimeout(timer); timer = 0; pending = null;
  store(page.state, readLocal());
  try { localStorage.removeItem(keys().dirty); sessionStorage.setItem(`${pageKey}:file-updated`, '1'); } catch { /* the page still reloads */ }
  location.reload();
}

const busy = () => {
  const body = document.body, editing = document.activeElement?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"])');
  return ['gesture', 'arrowDrag', 'sectionDrag', 'textDrag', 'layerDrag', 'pageDrag', 'layersResize', 'drawerResize'].some(name => body?.dataset[name] !== undefined) || Boolean(editing) || document.querySelector('dialog[open]') !== null;
};

/** Takes the list of pages again (a rename, a new folder, a page somebody made) and tells whoever shows it. */
export async function refreshPages() {
  const info = await call('GET', canvasUrl(canvasId));
  canvas.name = info.name; pages = { pages: info.pages, folders: info.folders ?? [], order: info.order ?? {}, unreadable: info.unreadable ?? [], folder: info.folder };
  tell();
}

async function check() {
  if (!connected || checking || pushing || timer || document.hidden || leaving) return;
  checking = true;
  try {
    const answer = await call('GET', `${canvasUrl(canvasId)}/version`);
    if (answer.structure !== structure) { structure = answer.structure; await refreshPages(); }
    if (!(pageId in answer.pages)) {
      if (busy()) return;
      const next = firstPageId(pages);
      try { sessionStorage.setItem(keys().notice, 'The page you had open was deleted.'); } catch { /* a courtesy */ }
      if (next) openPage(next); else goHome('That canvas has no pages left.');
      return;
    }
    if (answer.pages[pageId] === hash) return;
    if (busy()) return;
    await adopt(true);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404 && !error.unavailable) { if (!busy()) goHome('That canvas was deleted.'); }
    /* otherwise the server is restarting: try again next second */
  } finally { checking = false; }
}

async function start() {
  if (!canvasId) { location.replace('/canvas/'); await new Promise(() => {}); }
  let info = null;
  try { info = await call('GET', canvasUrl(canvasId)); } catch (error) {
    if (error instanceof ApiError && error.status === 404 && !error.unavailable) { goHome('That canvas does not exist.'); await new Promise(() => {}); }
    /* no dev server */
  }
  if (!info) {
    // A published copy: the committed canvases are where a first visit starts; after that the browser's own is kept.
    const listed = await getStatic(`canvases/${encodeURIComponent(canvasId)}/index.json`);
    if (listed) { canvas.name = listed.name; pages = { pages: listed.pages, folders: listed.folders ?? [], order: listed.order ?? {}, unreadable: [] }; }
    if (!pageId || (listed && !pages.pages.some(page => page.id === pageId))) pageId = listed ? firstPageId(pages) : pageId || 'page';
    pageKey = `${storageKey}:${canvasId}:${pageId}`;
    if (pageId) history.replaceState(null, '', editorUrl(canvasId, pageId) + location.hash);
    if (!readLocal() && listed) { const file = await getStatic(`canvases/${encodeURIComponent(canvasId)}/${encodeURIComponent(pageId)}.json`); if (file?.state?.version === 1) store(file.state, null); }
    return;
  }
  connected = true;
  canvas.name = info.name; pages = { pages: info.pages, folders: info.folders ?? [], order: info.order ?? {}, unreadable: info.unreadable ?? [], folder: info.folder };
  if (!pageId || !pages.pages.some(page => page.id === pageId)) {
    const wanted = pageId;
    pageId = firstPageId(pages);
    if (!pageId) { goHome('That canvas has no pages.'); await new Promise(() => {}); }
    if (wanted) try { sessionStorage.setItem(keys().notice, 'That page does not exist, so the first page opened.'); } catch { /* a courtesy */ }
  }
  pageKey = `${storageKey}:${canvasId}:${pageId}`;
  history.replaceState(null, '', editorUrl(canvasId, pageId) + location.hash);
  const page = await call('GET', pageUrl(canvasId, pageId));
  const local = readLocal();
  hash = page.hash; lastText = JSON.stringify(portableState(page.state));
  let dirty = false;
  try { dirty = localStorage.getItem(keys().dirty) !== null; } catch { /* unreadable: take the file */ }
  if (dirty && local) await pushNow(local);
  else {
    if (local && JSON.stringify(portableState(local)) !== lastText) updatedFromFile = true;
    store(page.state, local);
  }
  try { localStorage.setItem(keys().synced, '1'); } catch { /* only a hint */ }
  structure = (await call('GET', `${canvasUrl(canvasId)}/version`).catch(() => ({}))).structure ?? null;
  setInterval(check, POLL_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  try {
    const note = sessionStorage.getItem(keys().notice); sessionStorage.removeItem(keys().notice);
    const updated = sessionStorage.getItem(`${pageKey}:file-updated`); sessionStorage.removeItem(`${pageKey}:file-updated`);
    if (updated) updatedFromFile = true;
    const message = note ?? (updated ? 'The page changed on disk, so this tab shows it again.' : null), status = document.querySelector('#canvas-status');
    if (message && status) status.textContent = message;
  } catch { /* nothing to say */ }
}

await start();
