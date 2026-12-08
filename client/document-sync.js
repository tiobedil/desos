// The canvas is kept in a file in the project (`canvas.json`, beside the config), so the canvas in this browser, an AI agent
// and the command line all work on the same thing. This module keeps the two in step, before the canvas builds itself:
//
//   - On load it asks the dev server for the file. When there is one, it is what the canvas shows (this browser's view
//     of it, the camera and panel sizes, stays this browser's). When there is none, what this browser kept is
//     written to it, so nothing a person drew is lost.
//   - Every save of the canvas is sent to the file (`push`), and every second the page checks whether the file changed
//     on disk (an agent, `tio-canvas do`, a git checkout) and, once nothing is being dragged or typed, loads the new one.
//   - Without a dev server (a published copy), the browser's own storage is all there is, as before; the build puts the
//     committed canvas beside the page (`document.json`) for a first visit to start from.
// This is the only place that talks to the document API; canvas.js only calls `push` and `pushNow`.
import { storageKey, screens as pages } from './screens.js';
import { portableState } from './layout-file.js';

const API = '/canvas/api/document', LAYOUTS = '/canvas/api/layouts';
const DIRTY = `${storageKey}:dirty`, SYNCED = `${storageKey}:synced`;
const POLL_MS = 1000, PUSH_MS = 250;
// A picture taken by `tio-canvas screenshot` only looks: it never writes the file (its page measures things and would correct them).
const LOOK_ONLY = new URLSearchParams(location.search).has('tio-canvas-picture');
const WRITE = { 'content-type': 'application/json', 'x-tio-canvas': '1' };

/** True when this page started from a canvas file that differs from what the browser had (or reloaded because the file changed). */
export let updatedFromFile = false;
let active = false, hash = null, lastText = null, pushing = 0, timer = 0, pending = null, checking = false;

const readLocal = () => { try { const value = JSON.parse(localStorage.getItem(storageKey)); return value?.version === 1 ? value : null; } catch { return null; } };
const personal = local => Object.fromEntries(['camera', 'layersWidth', 'layersCollapsed', 'layerFolds'].filter(name => local?.[name] !== undefined).map(name => [name, local[name]]));
const store = (state, local) => { try { localStorage.setItem(storageKey, JSON.stringify({ ...state, ...personal(local) })); } catch { /* no room: the file still has it */ } };
const getJson = async url => { const response = await fetch(url, { cache: 'no-store' }); if (!response.ok || !/json/.test(response.headers.get('content-type') ?? '')) return null; return response.json(); };

/** What this browser kept before the file existed or took over is not thrown away: it is saved as a layout in the project. */
async function keepAside(local) {
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
  try { await fetch(LAYOUTS, { method: 'POST', headers: WRITE, body: JSON.stringify({ name: `Canvas from this browser ${stamp}`, state: portableState(local) }) }); } catch { /* the layouts folder is not reachable */ }
}

async function send(state) {
  const text = JSON.stringify(state);
  pushing++;
  try {
    const response = await fetch(API, { method: 'PUT', headers: WRITE, body: JSON.stringify({ state, base: hash }) });
    if (response.status === 409) { await adopt(); return false; }
    if (!response.ok) return false;
    hash = (await response.json()).hash; lastText = text;
    return true;
  } catch { return false; } finally { pushing--; }
}

/** Sends this browser's canvas to the file at once (for a layout loaded, or a reload that is about to happen). */
export async function pushNow(state) {
  if (!active || LOOK_ONLY) return true;
  clearTimeout(timer); timer = 0; pending = null;
  const portable = portableState(state);
  if (JSON.stringify(portable) === lastText) return true;
  const kept = await send(portable);
  if (kept) try { localStorage.removeItem(DIRTY); } catch { /* nothing to clear */ }
  return kept;
}

/** Nothing drawn, no page on it: a canvas nobody has touched. It does not create a file by itself. */
const untouched = state => !['texts', 'arrows', 'decisions', 'sections', 'instances'].some(name => state[name]?.length) && pages.every(page => state.removedSources?.includes(page.id));

/** Called on every save of the canvas: sends it to the file a moment later, when it differs from what the file has. */
export function push(state) {
  if (!active || LOOK_ONLY) return;
  const portable = portableState(state);
  if (JSON.stringify(portable) === lastText) return;
  if (hash === null && untouched(portable)) return;
  // A change not yet kept is marked, so a reload right now does not take the older file over it.
  try { localStorage.setItem(DIRTY, '1'); } catch { /* the mark is only a guard */ }
  pending = portable;
  if (timer) return;
  timer = setTimeout(async () => { timer = 0; const next = pending; pending = null; if (next && await send(next) && !pending) try { localStorage.removeItem(DIRTY); } catch { /* nothing to clear */ } }, PUSH_MS);
}

/** The file changed on disk (or refused a write): take it, and show it. */
async function adopt() {
  const document_ = await getJson(API).catch(() => null);
  if (!document_?.exists) return;
  clearTimeout(timer); timer = 0; pending = null;
  store(document_.state, readLocal());
  try { localStorage.removeItem(DIRTY); sessionStorage.setItem(`${storageKey}:file-updated`, '1'); } catch { /* the page still reloads */ }
  location.reload();
}

const busy = () => {
  const body = document.body, editing = document.activeElement?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"])');
  return ['gesture', 'arrowDrag', 'sectionDrag', 'textDrag', 'layerDrag', 'layoutDrag', 'layersResize', 'drawerResize'].some(name => body?.dataset[name] !== undefined) || Boolean(editing) || document.querySelector('dialog[open]') !== null;
};

async function check() {
  if (!active || checking || pushing || timer || document.hidden) return;
  checking = true;
  try {
    const answer = await getJson(`${API}/version`);
    if (!answer || answer.hash === hash) return;
    if (answer.hash === null) { hash = null; return; }
    if (busy()) return;
    await adopt();
  } catch { /* the server is restarting: try again next second */ } finally { checking = false; }
}

async function start() {
  let document_ = null;
  try { document_ = await getJson(API); } catch { /* no dev server */ }
  if (!document_) {
    // A published copy: the committed canvas is where a first visit starts; after that the browser's own is kept.
    if (!readLocal()) try { const file = await getJson('document.json'); if (file?.state?.version === 1) store(file.state, null); } catch { /* an empty canvas, as before */ }
    return;
  }
  active = true;
  const local = readLocal();
  if (document_.exists) {
    hash = document_.hash; lastText = JSON.stringify(portableState(document_.state));
    let dirty = false;
    try { dirty = localStorage.getItem(DIRTY) !== null; } catch { /* unreadable: take the file */ }
    if (dirty && local) await pushNow(local);
    else {
      let synced = false;
      try { synced = localStorage.getItem(SYNCED) !== null; } catch { /* treated as new */ }
      if (local && !synced && JSON.stringify(portableState(local)) !== lastText) await keepAside(local);
      if (local && JSON.stringify(portableState(local)) !== lastText) updatedFromFile = true;
      store(document_.state, local);
    }
  } else if (local) await pushNow(local);
  try { localStorage.setItem(SYNCED, '1'); } catch { /* only a hint */ }
  setInterval(check, POLL_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  try { if (sessionStorage.getItem(`${storageKey}:file-updated`)) { updatedFromFile = true; sessionStorage.removeItem(`${storageKey}:file-updated`); const status = document.querySelector('#canvas-status'); if (status) status.textContent = 'The canvas was updated from its file.'; } } catch { /* no message */ }
}

await start();
