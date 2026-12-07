// Saving a layout and loading one back: the Save dialog, the Layouts drawer, and the
// request that replaces the canvas. Layouts are kept in the project (the dev server
// writes them, see src/layouts.js), in folders that are real folders there, or travel as a downloaded file.
import { h, Icon, setIcon, Button, openDialog, menuKeys } from './ui/index.js';
import { marked } from './ui/spotlight.js';
import { watchToast } from './toast.js';
import { layoutFile, layoutFileName, parseLayoutFile, cleanName, defaultLayoutName } from './layout-file.js';
import { listRows, parentOf, nameOf, joinPath, within, dropProblem, renamedPath } from './layouts-tree.js';
import { middleParts, measurer } from './middle-ellipsis.js';
import { createDrawerResize } from './layouts-resize.js';

const BASE = '/canvas/api/layouts';
const UNAVAILABLE = 'Saving into the project needs the canvas to run from your dev server, opened as localhost.';

class ApiError extends Error {
  constructor(message, { unavailable = false } = {}) { super(message); this.unavailable = unavailable; }
}

// The dev server answers in JSON. Anything else (a static site, a 404 page) means there is no server to save to.
async function call(method, url, body) {
  let response;
  try {
    response = await fetch(url, { method, cache: 'no-store', headers: { 'x-tio-canvas': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch { throw new ApiError('The dev server could not be reached.', { unavailable: true }); }
  if (response.status === 204) return null;
  if (!(response.headers.get('content-type') ?? '').includes('json')) throw new ApiError(UNAVAILABLE, { unavailable: true });
  const data = await response.json();
  if (!response.ok) throw new ApiError(data?.error ?? 'The layout could not be kept.', { unavailable: response.status === 403 });
  return data;
}

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const when = iso => { const date = new Date(iso); return Number.isNaN(+date) ? '' : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); };

// What the drawer remembers about how a person likes it: its width, whether it fills the screen, and which folders are
// unfolded. Kept in this browser only. The columns are not sized by hand: they share the drawer's width.
const VIEW_KEY = 'tio-canvas:layouts-view';
const DRAWER_MIN = 500;
const COLUMNS = ['Name', 'Author', 'Created', 'Screens', 'Sections'];
const number = value => typeof value === 'number' && Number.isFinite(value) ? value : null;
function readView() {
  try {
    const stored = JSON.parse(localStorage.getItem(VIEW_KEY));
    if (!stored || typeof stored !== 'object') return {};
    return { width: number(stored.width) !== null ? Math.max(DRAWER_MIN, stored.width) : undefined, full: stored.full === true, open: Array.isArray(stored.open) ? stored.open.filter(path => typeof path === 'string') : [] };
  } catch { return {}; }
}

/**
 * getState()    the canvas state to keep
 * hasContent()  whether there is anything on the canvas to lose
 * apply(state)  replaces the canvas with a state (the page reloads); throws, with words, when it cannot
 * status(text)  a short message for the person
 */
export function createLayouts({ getState, hasContent, apply, status }) {
  const $ = selector => document.querySelector(selector);
  const saveDialog = $('#save-layout-dialog'), nameInput = $('#save-layout-name'), saveError = $('#save-layout-error');
  const projectButton = $('#save-layout-project'), downloadButton = $('#save-layout-download');
  const drawer = $('#layouts-drawer'), search = $('#layouts-search'), list = $('#layouts-list'), note = $('#layouts-note'), fileInput = $('#load-layout-file');
  const confirm = $('#load-layout-dialog');

  // ---- The dev server ----
  let available = null, folder = 'the layouts folder', items = [], folders = [], unreadable = [], loading = false, lastFailure = '';
  async function fetchList() {
    try {
      const data = await call('GET', BASE);
      available = true; items = data.layouts; folders = data.folders ?? []; unreadable = data.unreadable ?? []; folder = data.folder || folder; lastFailure = '';
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      available = error.unavailable ? false : available; lastFailure = error.message; items = []; folders = []; unreadable = [];
    }
    return available;
  }

  // ---- Save ----
  let afterSave = null;
  function syncSaveDialog() {
    projectButton.disabled = available === false;
    projectButton.dataset.tooltipDisabled = UNAVAILABLE;
    $('#save-layout-hint').textContent = available === false
      ? 'Download file gives you a JSON file you can load again or share.'
      : `Save to project keeps it in ${folder}, so anyone on this branch can load it once you commit it. Download file gives you a JSON file instead.`;
  }
  const showSaveError = text => { saveError.textContent = text; saveError.hidden = !text; };
  function openSave(onSaved = null) {
    afterSave = onSaved;
    showSaveError('');
    nameInput.value = defaultLayoutName();
    syncSaveDialog();
    openDialog(saveDialog);
    nameInput.focus(); nameInput.select();
    fetchList().then(syncSaveDialog);
  }
  $('#save-layout-cancel').onclick = () => saveDialog.close();
  function download() {
    const url = URL.createObjectURL(new Blob([layoutFile(getState())], { type: 'application/json' }));
    const link = h('a', { href: url, download: layoutFileName() });
    document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  downloadButton.onclick = () => { download(); saveDialog.close(); status('Layout downloaded.'); afterSave?.(); };
  $('#save-layout-form').onsubmit = async event => {
    event.preventDefault();
    if (projectButton.disabled) return;
    const name = cleanName(nameInput.value);
    if (!name) { showSaveError('Give the layout a name.'); nameInput.focus(); return; }
    showSaveError(''); projectButton.disabled = true;
    try {
      await call('POST', BASE, { name, state: getState() });
      saveDialog.close(); status(`Saved “${name}” to the project.`); afterSave?.();
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (error.unavailable) available = false;
      showSaveError(error.message);
    } finally { syncSaveDialog(); }
  };
  nameInput.addEventListener('input', () => showSaveError(''));

  // ---- Replacing the canvas ----
  let pending = null;
  function showConfirm({ text, error = false }) {
    $('#load-layout-text').textContent = text;
    const cancel = $('#load-layout-cancel'); cancel.textContent = error ? 'Close' : 'Cancel';
    if (error) cancel.dataset.align = 'end'; else delete cancel.dataset.align;
    for (const id of ['#load-layout-save', '#load-layout-replace']) $(id).hidden = error;
    const first = $('#load-layout-save'); first.disabled = false; first.textContent = 'Save current layout first';
    if (!confirm.open) openDialog(confirm);
  }
  const run = state => { try { apply(state); } catch (error) { showConfirm({ text: error.message, error: true }); } };
  /** Load a state. An empty canvas takes it at once; one with content asks first. */
  function request(state, label) {
    if (!hasContent()) { run(state); return; }
    pending = state;
    showConfirm({ text: `Loading ${label} replaces everything on this canvas. Anything you have not saved is lost.` });
  }
  $('#load-layout-cancel').onclick = () => confirm.close();
  confirm.addEventListener('close', () => { pending = null; });
  $('#load-layout-save').onclick = () => openSave(() => { const first = $('#load-layout-save'); first.disabled = true; first.textContent = 'Saved'; });
  $('#load-layout-replace').onclick = () => { if (pending) run(pending); };

  // ---- Upload ----
  $('#layouts-upload').onclick = () => fileInput.click();
  fileInput.onchange = async () => {
    const file = fileInput.files[0]; fileInput.value = '';
    if (!file) return;
    const result = file.size > 5e6 ? { error: 'This file is too large to be a saved layout.' } : parseLayoutFile(await file.text());
    if (result.error) { pending = null; showConfirm({ text: result.error, error: true }); return; }
    request(result.state, `“${file.name}”`);
  };

  // ---- The drawer ----
  const view = { open: [], ...readView() };
  const saveView = () => { try { localStorage.setItem(VIEW_KEY, JSON.stringify({ ...view, width: view.width ?? null })); } catch { /* no room: the view is not kept */ } };
  const open = new Set(view.open);
  const table = $('#layouts-table'), head = $('#layouts-head'), bodyEl = drawer.querySelector('.layouts-body'), drop = $('#layouts-drop'), ghost = $('#layouts-ghost');
  const newFolderButton = $('#layouts-new-folder'), expandButton = $('#layouts-expand');
  let shown = [], rowOf = new Map(), activeKey = null;

  // The header row: one label per column. The columns are fractions of the width (see .layouts-table), so they
  // follow the drawer when it is resized.
  head.append(...COLUMNS.map(label => h('div', { class: 'layouts-th' }, h('span', {}, label))));

  // Text that does not fit is cut in the middle, where the start and the end stay. The full text is the tooltip.
  function fit(span, room, width) {
    const full = span.dataset.full, range = span.dataset.range ? span.dataset.range.split(',').map(Number) : null;
    const parts = middleParts(full, width, room);
    const slice = (text, from) => {
      const local = range && range[0] < from + text.length && range[1] > from ? [Math.max(0, range[0] - from), Math.min(text.length, range[1] - from)] : null;
      return marked(text, local);
    };
    if (!parts.ellipsis) { span.replaceChildren(...slice(full, 0)); delete span.dataset.tooltip; return; }
    span.replaceChildren(...slice(parts.head, 0), '…', ...slice(parts.tail, full.length - parts.tail.length));
    span.dataset.tooltip = full;
  }
  function fitAll() {
    const spans = [...list.querySelectorAll('.layout-text')];
    if (!spans.length || !drawer.open) return;
    const width = measurer(spans[0]), rooms = spans.map(span => span.clientWidth);
    spans.forEach((span, index) => fit(span, rooms[index] - 1, width));
  }
  new ResizeObserver(() => fitAll()).observe(table);

  // Width and size of the drawer. Opening it is the only time the width is read from what is remembered.
  const resizer = createDrawerResize({ drawer, grip: $('#layouts-grip'), min: DRAWER_MIN, onResize: width => { view.width = Math.round(width); saveView(); } });
  const applyWidth = () => { if (view.width) resizer.setWidth(Math.min(view.width, resizer.widest())); else drawer.style.removeProperty('--canvas-drawer-width'); };
  function setExpanded(value, animate = true) {
    const before = drawer.getBoundingClientRect();
    drawer.toggleAttribute('data-expanded', value);
    expandButton.setAttribute('aria-pressed', String(value));
    expandButton.setAttribute('aria-label', value ? 'Exit full screen' : 'Full screen');
    expandButton.dataset.tooltip = expandButton.getAttribute('aria-label');
    setIcon(expandButton.querySelector('svg'), value ? 'fullscreen-exit' : 'fullscreen');
    if (!animate || !drawer.open || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const after = drawer.getBoundingClientRect();
    const box = rect => ({ left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
    if (before.width !== after.width || before.height !== after.height) drawer.animate([box(before), box(after)], { duration: 160, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
  }
  expandButton.onclick = () => { view.full = !drawer.hasAttribute('data-expanded'); setExpanded(view.full); saveView(); };

  // ---- Rows ----
  const setNote = text => { note.textContent = text; note.hidden = !text; };
  function noteFor() {
    const parts = [];
    if (loading) parts.push('Loading layouts…');
    else if (available === false) parts.push(`${lastFailure || UNAVAILABLE} You can still upload a file.`);
    else if (lastFailure) parts.push(lastFailure);
    else if (!items.length && !folders.length) parts.push('No layouts are saved in the project yet. Choose Save, then Save to project, to add one.');
    else if (!shown.length) parts.push(`Nothing matches “${search.value.trim()}”.`);
    if (unreadable.length) parts.push(`${plural(unreadable.length, 'file')} in the folder could not be read (${unreadable.join(', ')}). A merge may have broken ${unreadable.length === 1 ? 'it' : 'them'}.`);
    setNote(parts.join(' '));
  }
  const textCell = (text, className = '', range = null) => h('span', { class: `layout-cell layout-text ${className}`, dataset: { full: text, ...(range ? { range: range.join(',') } : {}) } }, text);
  const count = value => String(value ?? 0);
  function rowEl(row, index) {
    const folder = row.kind === 'folder', id = `layout-row-${index}`;
    const name = h('span', { class: 'layout-cell layout-name', style: { '--depth': row.depth } },
      folder ? h('span', { class: 'layout-chevron', dataset: { open: String(row.open) }, 'aria-hidden': 'true' }, Icon('chevron-down')) : h('span', { class: 'layout-chevron', 'aria-hidden': 'true' }),
      Icon(folder ? (row.open ? 'folder-open' : 'folder') : 'document', { className: 'layout-icon' }),
      textCell(folder ? row.name : row.item.name, 'layout-title', row.range));
    // A folder has a name and nothing else: its other columns are empty.
    const cells = folder ? [name, h('span', { class: 'layout-cell' }), h('span', { class: 'layout-cell' }), h('span', { class: 'layout-cell' }), h('span', { class: 'layout-cell' })]
      : [name, textCell(row.item.createdBy || '--'), textCell(when(row.item.createdAt) || '--'), textCell(count(row.item.screens)), textCell(count(row.item.sections))];
    const button = h('button', { type: 'button', id, class: 'layout-open', 'aria-label': folder ? `Folder ${row.name}` : `Load ${row.item.name}`, ...(folder ? { 'aria-expanded': String(row.open) } : {}) }, ...cells);
    return h('li', { class: 'layout-row', dataset: { key: row.key, kind: row.kind } }, button);
  }
  // The highlighted row is only for the keyboard (Up and Down in the search field). A pointer's highlight is plain :hover,
  // so a row never stays lit after the pointer has left it; moving the pointer hands the highlight back to it.
  function highlight(key, scroll = false) {
    for (const el of list.querySelectorAll('[data-active]')) el.removeAttribute('data-active');
    activeKey = rowOf.has(key) ? key : null;
    const el = rowOf.get(activeKey);
    if (!el) { search.removeAttribute('aria-activedescendant'); return; }
    el.setAttribute('data-active', '');
    search.setAttribute('aria-activedescendant', el.firstElementChild.id);
    if (scroll) el.scrollIntoView({ block: 'nearest' });
  }
  // Rows chosen with Shift: only rows at the same level (in the same folder) can be chosen together.
  const selection = new Set();
  let anchor = null;
  const levelOf = row => row.kind === 'folder' ? parentOf(row.path) : row.item.folder ?? '';
  function markSelection() {
    for (const [key, li] of rowOf) li.toggleAttribute('data-selected', selection.has(key));
    drawer.toggleAttribute('data-selecting', selection.size > 0);
  }
  function clearSelection() { selection.clear(); anchor = null; markSelection(); }
  /** Shift+click: the rows from the last one clicked to this one, among those at this row's level. */
  function selectTo(row) {
    const first = rowAt(anchor);
    if (!first || levelOf(first) !== levelOf(row)) { selection.clear(); selection.add(row.key); anchor = row.key; }
    else {
      const siblings = shown.filter(other => levelOf(other) === levelOf(row)).map(other => other.key);
      const [a, b] = [siblings.indexOf(anchor), siblings.indexOf(row.key)].sort((x, y) => x - y);
      selection.clear(); for (const key of siblings.slice(a, b + 1)) selection.add(key);
    }
    markSelection();
  }
  const selectedRows = () => shown.filter(row => selection.has(row.key));
  function render() {
    closeMenu();
    shown = listRows({ items, folders, open, query: search.value });
    const byKey = new Map(shown.map(row => [row.key, row]));
    list.replaceChildren(...shown.map(rowEl));
    rowOf = new Map([...list.children].map(el => [el.dataset.key, el]));
    rowData = byKey;
    for (const key of [...selection]) if (!byKey.has(key)) selection.delete(key);
    if (!selection.size) anchor = null;
    markSelection();
    noteFor();
    highlight(drawer.hasAttribute('data-keys') && rowOf.has(activeKey) ? activeKey : null);
    fitAll();
  }
  let rowData = new Map();
  const rowAt = key => rowData.get(key);

  // The drawer's own toast: a message, and an Undo button when there is something to undo.
  const toastText = $('#layouts-toast-text'), undoButton = $('#layouts-toast-undo');
  let undo = null;
  watchToast({ toast: $('#layouts-toast'), text: toastText, close: $('#layouts-toast-close'), onHide() { undo = null; undoButton.hidden = true; } });
  function say(message, onUndo) { undo = onUndo ?? null; undoButton.hidden = !undo; toastText.textContent = message; }
  undoButton.addEventListener('click', () => { const run = undo; toastText.textContent = ''; run?.(); });

  // ---- The menu: right-click a row ----
  // One menu serves every row: New folder (folders only), Rename and Delete for the row it was opened on. Delete opens a
  // small confirmation under the menu. Both are popover="manual", so nothing closes them but the rules here: a press
  // outside the confirmation closes only the confirmation; a press outside the menu closes the menu; Escape closes the
  // topmost one. Neither ever closes the drawer.
  const menu = $('#layout-menu'), sure = $('#layout-confirm'), deleteItem = $('#layout-delete'), newFolderItem = $('#layout-new-folder');
  let target = null;
  const isShown = element => element.matches(':popover-open');
  function place(element, left, top, { right = false, gap = 4 } = {}) {
    const width = element.offsetWidth, height = element.offsetHeight, inset = 8;
    const x = right ? left - width : left;
    element.style.left = `${Math.max(inset, Math.min(x, innerWidth - width - inset))}px`;
    element.style.top = `${top + gap + height > innerHeight - inset ? Math.max(inset, top - gap - height) : top + gap}px`;
    element.style.transformOrigin = right ? 'top right' : 'top left';
  }
  function openMenu(li, x, y) {
    closeMenu();
    const row = rowAt(li.dataset.key);
    if (!row) return;
    // On a row that is part of a group of chosen rows the menu is for the group; anywhere else it is for that row alone.
    if (!selection.has(row.key)) clearSelection();
    const group = selection.size > 1 ? selectedRows() : [row];
    target = { li, row, group };
    for (const chosen of group) rowOf.get(chosen.key)?.setAttribute('data-menu', '');
    newFolderItem.hidden = group.length > 1 || row.kind !== 'folder';
    $('#layout-rename').hidden = group.length > 1;
    menu.setAttribute('aria-label', group.length > 1 ? 'Actions for the chosen rows' : row.kind === 'folder' ? 'Folder actions' : 'Layout actions');
    menu.showPopover();
    place(menu, x, y, { gap: 0 });
    menu.focus({ preventScroll: true });
  }
  function openSure() {
    const { row, group } = target;
    const inside = layoutsUnder(group).length - group.filter(chosen => chosen.kind === 'layout').length;
    const folderCount = group.filter(chosen => chosen.kind === 'folder').length;
    let text = 'Delete this layout?';
    if (group.length > 1) text = folderCount ? `Delete these ${group.length} rows and everything in their folders?` : `Delete these ${group.length} layouts?`;
    else if (row.kind === 'folder') text = inside ? `Delete this folder and the ${plural(inside, 'layout')} in it?` : 'Delete this empty folder?';
    $('#layout-confirm-text').textContent = text;
    sure.setAttribute('aria-label', text);
    sure.showPopover();
    const box = menu.getBoundingClientRect();
    place(sure, box.right, box.bottom, { right: true, gap: 8 });
    deleteItem.setAttribute('aria-expanded', 'true');
    $('#layout-confirm-keep').focus({ preventScroll: true });
  }
  // `refocus`: where focus goes. The menu's Delete item after the confirmation closes alone.
  function closeSure(refocus = true) {
    if (!isShown(sure)) return;
    sure.hidePopover(); deleteItem.setAttribute('aria-expanded', 'false');
    if (refocus && isShown(menu)) deleteItem.focus({ preventScroll: true });
  }
  function closeMenu(refocus = false) {
    closeSure(false);
    for (const li of list.querySelectorAll('[data-menu]')) li.removeAttribute('data-menu');
    if (!isShown(menu)) return;
    menu.hidePopover();
    if (refocus && target?.li.isConnected) target.li.firstElementChild.focus({ preventScroll: true });
  }
  menuKeys(menu);
  sure.addEventListener('keydown', event => event.stopPropagation());
  let swallow = false;
  document.addEventListener('pointerdown', event => {
    if (!isShown(menu) || sure.contains(event.target) || menu.contains(event.target)) return;
    if (isShown(sure)) { closeSure(); if (event.button === 0) swallow = true; return; }
    closeMenu();
    // A press only closes the menu: it must not also load a layout or close the drawer. A right-click goes on to open
    // its own menu, so it is let through.
    if (event.button === 0) swallow = true;
  }, true);
  document.addEventListener('click', event => { if (swallow) { swallow = false; event.stopPropagation(); event.preventDefault(); } }, true);
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !isShown(menu)) return;
    event.preventDefault(); event.stopPropagation();
    if (isShown(sure)) closeSure(); else closeMenu(true);
  }, true);
  drawer.addEventListener('cancel', event => { if (isShown(menu)) event.preventDefault(); });
  drawer.addEventListener('close', () => { closeMenu(); cancelDrag(); });
  list.addEventListener('contextmenu', event => {
    const li = event.target.closest('.layout-row');
    if (!li) return;
    event.preventDefault();
    // From the keyboard the event has no position: the menu opens under the row.
    const box = li.getBoundingClientRect(), keyboard = event.clientX === 0 && event.clientY === 0;
    openMenu(li, keyboard ? box.left + 24 : event.clientX, keyboard ? box.bottom : event.clientY);
  });
  menu.addEventListener('click', event => {
    const choice = event.target.closest('#layout-rename,#layout-delete,#layout-new-folder');
    if (!choice || !target) return;
    if (choice.id === 'layout-delete') { if (isShown(sure)) closeSure(); else openSure(); return; }
    const { li, row } = target; closeMenu();
    if (choice.id === 'layout-rename') beginRename(li, row); else makeFolder(row.path);
  });
  $('#layout-confirm-keep').addEventListener('click', () => closeSure());
  $('#layout-confirm-delete').addEventListener('click', () => { const { group } = target; closeMenu(); deleteRows(group); });

  // ---- Talking to the dev server ----
  const failed = error => { if (!(error instanceof ApiError)) throw error; if (error.unavailable) available = false; lastFailure = error.message; };
  const folderUrl = path => `${BASE}/folders/${encodeURIComponent(path)}`;
  async function refresh() { loading = !items.length && !folders.length; render(); await fetchList(); loading = false; render(); }
  async function loadFromProject(item) {
    try {
      const layout = await call('GET', `${BASE}/${item.id}`);
      const result = parseLayoutFile(JSON.stringify({ format: 'tio-canvas-layout', state: layout.state }));
      if (result.error) { showConfirm({ text: result.error, error: true }); return; }
      request(result.state, `“${item.name}”`);
    } catch (error) { failed(error); render(); }
  }
  const unfold = path => { for (let at = path; at; at = parentOf(at)) open.add(at); view.open = [...open]; saveView(); };

  // ---- Folders ----
  async function makeFolder(parent = '') {
    try {
      // The server finds a free name ("New folder", "New folder 2"); the person then names it on the spot.
      const made = await call('POST', `${BASE}/folders`, { parent, name: 'New folder' });
      if (search.value) search.value = '';
      if (parent) unfold(parent);
      await fetchList(); render();
      const li = rowOf.get(`folder:${made.path}`);
      li?.scrollIntoView({ block: 'nearest' });
      const row = rowAt(`folder:${made.path}`);
      if (li && row) beginRename(li, row);
    } catch (error) { failed(error); render(); }
  }
  newFolderButton.onclick = () => makeFolder('');
  /** The layouts that go with these rows: the layouts among them, and every layout in a folder among them. */
  const layoutsUnder = group => {
    const paths = new Set(group.filter(row => row.kind === 'folder').flatMap(row => within(folders, row.path)));
    const ids = new Set(group.filter(row => row.kind === 'layout').map(row => row.item.id));
    return items.filter(item => ids.has(item.id) || paths.has(item.folder ?? ''));
  };
  /** Delete layouts and folders (a folder with all it holds). Kept whole first, so Undo puts the very same files back. */
  async function deleteRows(group) {
    const roots = group.filter(row => row.kind === 'folder'), paths = [...new Set(roots.flatMap(row => within(folders, row.path)))].sort((a, b) => a.split('/').length - b.split('/').length);
    const label = group.length === 1 ? `“${group[0].kind === 'folder' ? group[0].name : group[0].item.name}”` : `${group.length} rows`;
    try {
      const wholes = await Promise.all(layoutsUnder(group).map(item => call('GET', `${BASE}/${item.id}`)));
      for (const row of group) await call('DELETE', row.kind === 'folder' ? folderUrl(row.path) : `${BASE}/${row.item.id}`);
      await fetchList();
      for (const path of paths) open.delete(path);
      clearSelection();
      say(`Deleted ${label}.`, async () => {
        try {
          // Folders first, outermost first, then each layout back in its own folder.
          for (const path of paths) await call('POST', `${BASE}/folders`, { parent: parentOf(path), name: nameOf(path), exact: true });
          for (const whole of wholes) await call('PUT', `${BASE}/${whole.id}`, whole);
          await fetchList(); say(`Restored ${label}.`);
        } catch (error) { failed(error); say(lastFailure); }
        render();
      });
    } catch (error) { failed(error); }
    render();
  }
  function beginRename(li, row) {
    const folder = row.kind === 'folder', current = folder ? row.name : row.item.name;
    const input = h('input', { class: 'ui-input layout-rename', value: current, maxlength: folder ? 60 : 100, 'aria-label': `New name for ${current}`, autocomplete: 'off', spellcheck: false });
    // A space in a folder's name is a dash: folders are real folders, named the way a repository names them.
    if (folder) input.addEventListener('input', () => { const at = input.selectionStart; input.value = input.value.replace(/\s/g, '-'); input.setSelectionRange(at, at); });
    let done = false;
    const finish = async save => {
      if (done) return; done = true;
      const name = folder ? input.value.replace(/\s+/g, '-').replace(/^-+|-+$/g, '') : cleanName(input.value);
      if (!save || !name || name === current) { render(); return; }
      input.disabled = true;
      try {
        if (folder) {
          const { path } = await call('PATCH', folderUrl(row.path), { name });
          const moved = [...open].map(entry => renamedPath(entry, row.path, path)); open.clear(); for (const entry of moved) open.add(entry); view.open = [...open]; saveView();
        } else await call('PATCH', `${BASE}/${row.item.id}`, { name });
        await fetchList();
      } catch (error) { failed(error); }
      render();
    };
    input.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.key === 'Enter') { event.preventDefault(); finish(true); }
      else if (event.key === 'Escape') { event.preventDefault(); finish(false); }
    });
    // The field sits inside the row's button, and a button treats the Space key coming up as a click on itself: that
    // folded the folder and closed the field after the first space. Keys typed in the field stay in the field.
    input.addEventListener('keyup', event => { event.stopPropagation(); if (event.key === ' ') event.preventDefault(); });
    input.addEventListener('click', event => event.stopPropagation());
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('pointerdown', event => event.stopPropagation());
    li.querySelector('.layout-title').replaceWith(input);
    li.firstElementChild.disabled = false;
    input.focus(); input.select();
  }

  // ---- Activating a row ----
  let justDragged = false;
  function activate(row) {
    if (row.kind === 'folder') {
      if (open.has(row.path)) open.delete(row.path); else open.add(row.path);
      view.open = [...open]; saveView();
      if (drawer.hasAttribute('data-keys')) activeKey = row.key;
      render();
    } else loadFromProject(row.item);
  }
  // A click loads a layout or folds a folder. Shift+click chooses rows instead (see selectTo); while rows are chosen, a
  // plain click only lets them go.
  list.addEventListener('click', event => {
    const li = event.target.closest('.layout-row');
    if (!li || event.target.closest('.layout-rename')) return;
    if (justDragged) { event.preventDefault(); return; }
    const row = rowAt(li.dataset.key);
    if (!row) return;
    if (event.shiftKey) { selectTo(row); return; }
    if (selection.size) { clearSelection(); return; }
    activate(row);
  });
  // The pointer takes the highlight back from the keyboard when it really moves. Scrolling the list under a resting
  // pointer makes the browser fire pointermove too; that must not undo the arrow keys.
  let pointerX = -1, pointerY = -1;
  drawer.addEventListener('pointermove', event => {
    const moved = event.clientX !== pointerX || event.clientY !== pointerY;
    pointerX = event.clientX; pointerY = event.clientY;
    if (moved && drawer.hasAttribute('data-keys')) { drawer.removeAttribute('data-keys'); highlight(null); }
  });

  // ---- Moving a row: press and drag it onto a folder, or out of one ----
  // It works like the Layers panel: a drag starts after a few pixels, a card follows the pointer, the row stays behind
  // faded, the place it will land is outlined in the accent colour, the list scrolls at its edges, Escape cancels.
  // A row dropped on a folder, or on any row inside one, goes into that folder; dropped on the top level, it goes there.
  let drag = null, scrollFrame = 0;
  const FLIP = { duration: 180, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' };
  function dropTarget(x, y) {
    const area = bodyEl.getBoundingClientRect(), top = head.getBoundingClientRect().bottom;
    if (x < area.left || x > area.right || y < top || y > area.bottom) return null;
    for (const [key, li] of rowOf) {
      const box = li.getBoundingClientRect();
      if (y < box.top || y >= box.bottom) continue;
      const row = rowAt(key);
      return row.kind === 'folder' ? row.path : row.item.folder ?? '';
    }
    return '';
  }
  function outline(folder) {
    if (folder === null) { drop.hidden = true; return; }
    const base = table.getBoundingClientRect();
    if (folder === '') {
      const box = list.getBoundingClientRect();
      Object.assign(drop.style, { top: `${box.top - base.top}px`, height: `${Math.max(box.height, 40)}px` });
      drop.hidden = false;
      return;
    }
    const li = rowOf.get(`folder:${folder}`), depth = rowAt(`folder:${folder}`).depth;
    let last = li;
    for (let next = li.nextElementSibling; next && rowAt(next.dataset.key).depth > depth; next = next.nextElementSibling) last = next;
    const a = li.getBoundingClientRect(), b = last.getBoundingClientRect();
    Object.assign(drop.style, { top: `${a.top - base.top}px`, height: `${b.bottom - a.top}px` });
    drop.hidden = false;
  }
  function preview() {
    if (!drag?.moved) return;
    const found = dropTarget(drag.x, drag.y);
    // Every row being moved must be allowed in; the drop does nothing when all of them are there already.
    const problems = found === null ? [] : drag.rows.map(row => dropProblem(row.kind === 'folder' ? { kind: 'folder', path: row.path } : { kind: 'layout', folder: row.item.folder ?? '' }, found));
    drag.target = found !== null && !problems.includes('inside') && problems.includes(null) ? found : null;
    outline(drag.target);
    const box = drawer.getBoundingClientRect();
    ghost.style.transform = `translate(${drag.x - box.left - drag.offsetX}px, ${drag.y - box.top - drag.offsetY}px)`;
  }
  function autoScroll() {
    scrollFrame = 0;
    if (!drag?.moved) return;
    const area = bodyEl.getBoundingClientRect(), edge = 24, top = head.getBoundingClientRect().bottom;
    const delta = drag.y < top + edge ? -10 : drag.y > area.bottom - edge ? 10 : 0;
    if (delta) { bodyEl.scrollTop += delta; preview(); }
    scrollFrame = requestAnimationFrame(autoScroll);
  }
  function cancelDrag() {
    const old = drag; drag = null;
    cancelAnimationFrame(scrollFrame); scrollFrame = 0;
    drop.hidden = true; ghost.hidden = true; delete document.body.dataset.layoutDrag;
    for (const li of list.querySelectorAll('[data-dragging]')) li.removeAttribute('data-dragging');
    if (old && drawer.hasPointerCapture(old.id)) drawer.releasePointerCapture(old.id);
  }
  list.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.target.closest('.layout-rename')) return;
    const li = event.target.closest('.layout-row');
    if (!li || !rowAt(li.dataset.key)) return;
    drag = { id: event.pointerId, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, row: rowAt(li.dataset.key), li, moved: false, target: null };
  });
  drawer.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return;
    drag.x = event.clientX; drag.y = event.clientY;
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 4) return;
    event.preventDefault();
    if (!drag.moved) {
      closeMenu();
      drawer.setPointerCapture(event.pointerId);
      drag.moved = true;
      document.body.dataset.layoutDrag = '';
      // Pressing a row that is one of the chosen rows takes all of them; any other row goes alone.
      if (!selection.has(drag.row.key)) clearSelection();
      drag.rows = selection.size > 1 ? selectedRows() : [drag.row];
      for (const row of drag.rows) rowOf.get(row.key)?.setAttribute('data-dragging', '');
      const name = drag.li.querySelector('.layout-name'), box = name.getBoundingClientRect();
      drag.offsetX = drag.startX - box.left; drag.offsetY = drag.startY - box.top;
      // One card for each row, up to five, stacked like the Layers panel's.
      const cards = drag.rows.slice(0, 5).map(row => { const card = rowOf.get(row.key).querySelector('.layout-name').cloneNode(true); card.style.removeProperty('--depth'); return h('div', { class: 'layout-ghost-card' }, card); });
      ghost.replaceChildren(...cards, ...(drag.rows.length > 5 ? [h('div', { class: 'layout-ghost-card layout-ghost-more' }, `+ ${drag.rows.length - 5} more`)] : []));
      ghost.style.width = `${Math.min(box.width, 320)}px`; ghost.hidden = false;
      scrollFrame = requestAnimationFrame(autoScroll);
    }
    preview();
  });
  drawer.addEventListener('pointerup', event => {
    if (!drag || event.pointerId !== drag.id) return;
    const old = drag; cancelDrag();
    if (!old.moved) return;
    justDragged = true; setTimeout(() => { justDragged = false; });
    if (old.target !== null) dropOn(old.rows, old.target);
  });
  drawer.addEventListener('pointercancel', cancelDrag);
  drawer.addEventListener('lostpointercapture', () => { if (drag?.moved) cancelDrag(); });
  window.addEventListener('blur', cancelDrag);
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancelDrag(); });
  window.addEventListener('keydown', event => { if (event.key === 'Escape' && drag?.moved) { event.preventDefault(); event.stopImmediatePropagation(); cancelDrag(); } }, true);
  async function dropOn(rows, folder) {
    const tops = new Map([...rowOf].map(([key, li]) => [key, li.getBoundingClientRect().top]));
    try {
      for (const row of rows) {
        if (dropProblem(row.kind === 'folder' ? { kind: 'folder', path: row.path } : { kind: 'layout', folder: row.item.folder ?? '' }, folder)) continue;
        if (row.kind === 'layout') await call('PATCH', `${BASE}/${row.item.id}`, { folder });
        else {
          const { path } = await call('PATCH', folderUrl(row.path), { parent: folder });
          const moved = [...open].map(entry => renamedPath(entry, row.path, path)); open.clear(); for (const entry of moved) open.add(entry);
        }
      }
      clearSelection();
      if (folder) unfold(folder); else { view.open = [...open]; saveView(); }
      await fetchList();
    } catch (error) { failed(error); await fetchList().catch(() => {}); }
    render();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const [key, li] of rowOf) {
      const delta = tops.get(key) - li.getBoundingClientRect().top;
      if (delta) li.animate([{ transform: `translateY(${delta}px)` }, { transform: 'none' }], FLIP);
    }
  }

  // ---- Search: it works like the search in the Add panel ----
  // Letters in order, skipped letters allowed, the matched span coloured; folders match too, and a matching folder shows
  // all it holds. Up and Down move the highlight, Enter loads a layout or unfolds a folder, Escape clears the query.
  function openLoad() {
    toastText.textContent = '';
    search.value = '';
    activeKey = null; clearSelection(); drawer.removeAttribute('data-keys');
    applyWidth(); setExpanded(view.full === true, false);
    openDialog(drawer);
    // Focus rests on the list, not on the search field: typing or an arrow key still goes to the search.
    bodyEl.focus({ preventScroll: true });
    refresh();
  }
  search.addEventListener('input', () => { activeKey = null; drawer.removeAttribute('data-keys'); render(); bodyEl.scrollTop = 0; });
  function searchKey(event) {
    const { key } = event;
    const move = by => {
      if (!shown.length) return;
      drawer.setAttribute('data-keys', '');
      const at = shown.findIndex(row => row.key === activeKey);
      highlight(shown[at < 0 ? (by > 0 ? 0 : shown.length - 1) : (at + by + shown.length) % shown.length].key, true);
    };
    if (key === 'ArrowDown' || key === 'ArrowUp') { event.preventDefault(); move(key === 'ArrowDown' ? 1 : -1); }
    else if ((key === 'Home' || key === 'End') && !event.metaKey && !event.ctrlKey) { event.preventDefault(); if (shown.length) { drawer.setAttribute('data-keys', ''); highlight(shown[key === 'Home' ? 0 : shown.length - 1].key, true); } }
    else if ((key === 'ArrowRight' || key === 'ArrowLeft') && !search.value) {
      const row = rowAt(activeKey);
      if (row?.kind === 'folder' && open.has(row.path) !== (key === 'ArrowRight')) { event.preventDefault(); activate(row); }
    }
    else if (key === 'Enter') { event.preventDefault(); const row = rowAt(activeKey); if (row) activate(row); }
    else if (key === 'ContextMenu' || (key === 'F10' && event.shiftKey)) {
      const li = rowOf.get(activeKey);
      if (li) { event.preventDefault(); const box = li.getBoundingClientRect(); openMenu(li, box.left + 24, box.bottom); }
    }
    else if (key === 'Escape') {
      if (search.value) { event.stopPropagation(); event.preventDefault(); search.value = ''; activeKey = null; render(); bodyEl.scrollTop = 0; }
      else if (selection.size) { event.stopPropagation(); event.preventDefault(); clearSelection(); }
    }
  }
  search.addEventListener('keydown', searchKey);
  // With focus on the list, the first key typed or the first arrow pressed goes to the search field.
  bodyEl.addEventListener('keydown', event => {
    if (event.target !== bodyEl || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key.length === 1 && event.key !== ' ') search.focus({ preventScroll: true });
    else if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'Escape'].includes(event.key)) { search.focus({ preventScroll: true }); searchKey(event); }
  });

  return { openSave, openLoad };
}
