// The home page: every canvas of the project, to open, make, rename, copy, export, import or delete. A canvas is a folder of
// board files in the project (see src/canvases.js); opening one goes to the editor at /canvas/?canvas=<id>.
// /canvas/ always lands here, also when there is one canvas or none: opening a canvas takes its address or a click.
import { h, Icon, Button, Input, Field, Callout, Dialog, DialogBody, DialogFooter, Menu, MenuItem, openDialog, menuKeys } from './ui/index.js';
import './tooltip.js';
import { call, ApiError, API, UNAVAILABLE, editorUrl } from './canvas-api.js';
import { canvasFileName, cleanName } from './board-file.js';
import { matchRange } from './ui/spotlight-model.js';
import { marked } from './ui/spotlight.js';

const FOLDER = 'dev/canvas/canvases';
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
document.title = 'Canvases';

let canvases = [], connected = true, loaded = false, query = '', notice = '', folder = FOLDER;
try { notice = sessionStorage.getItem('tio-canvas:notice') ?? ''; sessionStorage.removeItem('tio-canvas:notice'); } catch { /* a courtesy only */ }

/** "2 hours ago", "yesterday", "12 Dec 2026". */
function ago(ms) {
  if (!ms) return '';
  const seconds = Math.round((Date.now() - ms) / 1000);
  const units = [['year', 31536000], ['month', 2592000], ['day', 86400], ['hour', 3600], ['minute', 60]];
  if (seconds < 45) return 'just now';
  for (const [unit, size] of units) if (seconds >= size) return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(-Math.floor(seconds / size), unit);
  return 'just now';
}

// ---- Page ----
const status = h('p', { class: 'home-status', role: 'status', hidden: true });
const say = (text, { error = false } = {}) => { status.textContent = text; status.hidden = !text; status.dataset.tone = error ? 'error' : 'info'; };
const search = Input({ id: 'home-search', icon: 'search', type: 'search', placeholder: 'Search canvases', 'aria-label': 'Search canvases', autocomplete: 'off', spellcheck: false });
const newButton = Button({ id: 'home-new', variant: 'primary', icon: 'plus' }, 'New canvas');
const importButton = Button({ id: 'home-import', icon: 'upload' }, 'Import canvas file');
const fileInput = h('input', { id: 'home-file', type: 'file', accept: '.json,application/json', hidden: true, 'aria-hidden': 'true', tabindex: '-1' });
const list = h('ul', { class: 'home-list', 'aria-label': 'Canvases' });
const empty = h('section', { class: 'home-empty', hidden: true });
const main = h('main', { class: 'home' },
  h('header', { class: 'home-head' },
    h('span', { class: 'home-logo', role: 'img', 'aria-label': 'Tio' }),
    h('h1', {}, 'Canvases'),
    h('div', { class: 'home-actions' }, importButton, newButton)),
  Callout({ variant: 'neutral', id: 'home-notice', hidden: true }),
  h('div', { class: 'home-bar' }, search),
  status, list, empty, fileInput);

// ---- Dialogs ----
const nameInput = Input({ id: 'home-name', maxlength: 100, autocomplete: 'off', spellcheck: false });
const nameError = h('p', { class: 'home-error', role: 'alert', hidden: true });
const nameDialog = Dialog({ id: 'home-name-dialog', title: 'New canvas', size: 'fit', returnFocus: () => newButton },
  DialogBody({ padded: true },
    h('form', { id: 'home-name-form', novalidate: true }, Field({ label: 'Name' }, nameInput), nameError)),
  DialogFooter({}, Button({ id: 'home-name-cancel' }, 'Cancel'), Button({ id: 'home-name-save', variant: 'primary', type: 'submit', form: 'home-name-form', dataset: { align: 'end' } }, 'Create')));
const sureText = h('p', { id: 'home-delete-text' });
const sureDialog = Dialog({ id: 'home-delete-dialog', title: 'Delete canvas?', size: 'fit', returnFocus: () => newButton },
  DialogBody({ padded: true }, sureText),
  DialogFooter({}, Button({ id: 'home-delete-keep' }, 'Keep it'), Button({ id: 'home-delete-confirm', variant: 'primary', tone: 'danger', dataset: { align: 'end' } }, 'Delete canvas')));
const menu = Menu({ id: 'home-menu', label: 'Canvas actions', popover: 'manual' },
  MenuItem({ id: 'home-rename', icon: 'edit' }, 'Rename'),
  MenuItem({ id: 'home-duplicate', icon: 'duplicate' }, 'Duplicate'),
  MenuItem({ id: 'home-export', icon: 'download' }, 'Export canvas file'),
  MenuItem({ id: 'home-delete', icon: 'trash', danger: true }, 'Delete'));
document.body.append(main, nameDialog, sureDialog, menu);
menuKeys(menu);

// ---- Data ----
async function staticList() {
  try { const response = await fetch('canvases/index.json', { cache: 'no-store' }); return response.ok ? (await response.json()).canvases : null; } catch { return null; }
}
async function load() {
  try {
    const data = await call('GET', `${API}/canvases`);
    canvases = data.canvases; connected = true; folder = data.folder || folder;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.unavailable) { connected = false; canvases = (await staticList()) ?? []; } else say(error.message, { error: true });
  }
  loaded = true;
}

// ---- Rows ----
const shown = () => query.trim() ? canvases.map(item => ({ item, range: matchRange(item.name, query) })).filter(row => row.range) : canvases.map(item => ({ item, range: null }));
function card({ item, range }) {
  const meta = [plural(item.boards, 'board'), item.changed ? `Changed ${ago(item.changed)}` : ''].filter(Boolean).join(' · ');
  const open = h('a', { class: 'home-open', href: editorUrl(item.id) },
    Icon('document', { className: 'home-icon' }),
    h('span', { class: 'home-text' }, h('strong', { class: 'home-name' }, ...marked(item.name, range)), h('span', { class: 'home-meta' }, meta)));
  const more = Button({ icon: 'dots-row', label: `Actions for ${item.name}`, tooltip: 'Actions', 'aria-haspopup': 'menu', 'aria-controls': 'home-menu', variant: 'ghost', className: 'home-more' });
  more.addEventListener('click', () => openMenu(item, more));
  return h('li', { class: 'home-card', dataset: { id: item.id } }, open, ...(connected ? [more] : []));
}
function render() {
  const notes = [];
  if (!connected) notes.push(`${UNAVAILABLE} This copy only shows the canvases that were published with it.`);
  if (notice) notes.push(notice);
  const callout = main.querySelector('#home-notice');
  callout.textContent = notes.join(' '); callout.hidden = !notes.length;
  const none = loaded && !canvases.length;
  empty.hidden = !none; list.hidden = none;
  main.querySelector('.home-bar').hidden = canvases.length < 6;
  newButton.disabled = importButton.disabled = !connected;
  newButton.dataset.tooltipDisabled = importButton.dataset.tooltipDisabled = UNAVAILABLE;
  if (none) {
    empty.replaceChildren(
      h('h2', {}, 'No canvas yet'),
      h('p', {}, `A canvas is a folder of board files in your project (${folder}), so it travels with your code and shows up in git. Make one to start, or import a canvas file you were sent.`),
      h('div', { class: 'home-empty-actions' }, ...(connected ? [Button({ variant: 'primary', icon: 'plus', onClick: () => askName('new') }, 'New canvas'), Button({ icon: 'upload', onClick: () => fileInput.click() }, 'Import canvas file')] : [])));
    list.replaceChildren(); return;
  }
  const rows = shown();
  list.replaceChildren(...(rows.length ? rows.map(card) : [h('li', { class: 'home-none' }, 'No canvas has that name.')]));
}

// ---- Naming: a new canvas, or a new name ----
let naming = null;
function askName(mode, item = null) {
  naming = { mode, item };
  nameDialog.querySelector('#home-name-dialog-title').textContent = mode === 'new' ? 'New canvas' : 'Rename canvas';
  nameDialog.querySelector('#home-name-save').textContent = mode === 'new' ? 'Create' : 'Rename';
  nameInput.value = item?.name ?? '';
  nameError.hidden = true;
  openDialog(nameDialog); nameInput.focus(); nameInput.select();
}
nameInput.addEventListener('input', () => { nameError.hidden = true; });
nameDialog.querySelector('#home-name-cancel').onclick = () => nameDialog.close();
nameDialog.querySelector('#home-name-form').onsubmit = async event => {
  event.preventDefault();
  const name = cleanName(nameInput.value);
  if (!name) { nameError.textContent = 'Give the canvas a name.'; nameError.hidden = false; nameInput.focus(); return; }
  const save = nameDialog.querySelector('#home-name-save'); save.disabled = true;
  try {
    if (naming.mode === 'new') { const made = await call('POST', `${API}/canvases`, { name }); location.assign(editorUrl(made.id)); return; }
    await call('PATCH', `${API}/canvases/${encodeURIComponent(naming.item.id)}`, { name });
    nameDialog.close(); await load(); render(); say(`Renamed to “${name}”.`);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    nameError.textContent = error.message; nameError.hidden = false;
  } finally { save.disabled = false; }
};
newButton.onclick = () => askName('new');

// ---- The menu on a card ----
let target = null;
const isShown = element => element.matches(':popover-open');
function openMenu(item, button) {
  target = { item, button };
  if (isShown(menu)) menu.hidePopover();
  menu.showPopover();
  const box = button.getBoundingClientRect(), width = menu.offsetWidth, height = menu.offsetHeight, inset = 8;
  menu.style.left = `${Math.max(inset, Math.min(box.right - width, innerWidth - width - inset))}px`;
  menu.style.top = `${box.bottom + 4 + height > innerHeight - inset ? Math.max(inset, box.top - 4 - height) : box.bottom + 4}px`;
  menu.focus({ preventScroll: true });
}
const closeMenu = (refocus = false) => { if (isShown(menu)) menu.hidePopover(); if (refocus) target?.button.focus({ preventScroll: true }); };
document.addEventListener('pointerdown', event => { if (isShown(menu) && !menu.contains(event.target) && !event.target.closest('.home-more')) closeMenu(); }, true);
document.addEventListener('keydown', event => { if (event.key === 'Escape' && isShown(menu)) { event.preventDefault(); event.stopPropagation(); closeMenu(true); } }, true);
function download(text, name) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = h('a', { href: url, download: name });
  document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
menu.addEventListener('click', async event => {
  const choice = event.target.closest('#home-rename,#home-duplicate,#home-export,#home-delete');
  if (!choice || !target) return;
  const { item } = target;
  closeMenu();
  try {
    if (choice.id === 'home-rename') askName('rename', item);
    else if (choice.id === 'home-duplicate') { const copy = await call('POST', `${API}/canvases/${encodeURIComponent(item.id)}/duplicate`, {}); await load(); render(); say(`Made “${copy.name}”.`); }
    else if (choice.id === 'home-export') { download(JSON.stringify(await call('GET', `${API}/canvases/${encodeURIComponent(item.id)}/export`), null, 2) + '\n', canvasFileName(item.name)); say(`Exported “${item.name}”.`); }
    else {
      sureText.textContent = `“${item.name}” and all ${plural(item.boards, 'board')} in it will be deleted from the project. The only way back is an earlier commit in git; if it was never committed, it is gone for good.`;
      openDialog(sureDialog); sureDialog.querySelector('#home-delete-keep').focus({ preventScroll: true });
    }
  } catch (error) { if (!(error instanceof ApiError)) throw error; say(error.message, { error: true }); }
});
sureDialog.querySelector('#home-delete-keep').onclick = () => sureDialog.close();
sureDialog.querySelector('#home-delete-confirm').onclick = async () => {
  const { item } = target;
  try {
    await call('DELETE', `${API}/canvases/${encodeURIComponent(item.id)}`);
    sureDialog.close(); await load(); render(); say(`Deleted “${item.name}”.`);
  } catch (error) { if (!(error instanceof ApiError)) throw error; sureDialog.close(); say(error.message, { error: true }); }
};

// ---- Import ----
importButton.onclick = () => fileInput.click();
fileInput.onchange = async () => {
  const file = fileInput.files[0]; fileInput.value = '';
  if (!file) return;
  if (file.size > 20e6) { say('This file is too large to be a canvas file.', { error: true }); return; }
  try {
    const made = await call('POST', `${API}/canvases`, { file: await file.text() });
    location.assign(editorUrl(made.id));
  } catch (error) { if (!(error instanceof ApiError)) throw error; say(error.message, { error: true }); }
};

// ---- Search and a fresh list ----
search.querySelector('input').addEventListener('input', event => { query = event.target.value; render(); });
document.addEventListener('visibilitychange', async () => { if (!document.hidden && connected) { await load(); render(); } });

await load();
render();
