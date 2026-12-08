// The Pages drawer: every page of this canvas, in folders that are real folders in the project (the dev server writes them,
// see src/pages.js). Opening a page goes to it in this tab, or in a new one; there is nothing to save, because a page saves itself.
import { h, Icon, setIcon, Button, MenuItem, openDialog, menuKeys } from './ui/index.js';
import { marked } from './ui/spotlight.js';
import { watchToast } from './toast.js';
import { cleanName } from './page-file.js';
import { call, ApiError, canvasUrl, pageUrl, UNAVAILABLE } from './canvas-api.js';
import { listRows, allFolders, customKids, orderKey, CUSTOM, parentOf, nameOf, joinPath, within, dropProblem, renamedPath, cleanSort, nextSort, isDefaultSort } from './pages-tree.js';
import { middleParts, measurer } from './middle-ellipsis.js';
import { createDrawerResize } from './pages-resize.js';

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const when = iso => { const date = new Date(iso); return Number.isNaN(+date) ? '' : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); };

// What the drawer remembers about how a person likes it: its width, whether it fills the frame, how the list is sorted
// and which folders are unfolded. Kept in this browser only. The columns are not sized by hand: they share the drawer's width.
const VIEW_KEY = 'tio-canvas:pages-view';
const DRAWER_MIN = 500;
const COLUMNS = [['name', 'Name'], ['author', 'Author'], ['created', 'Created'], ['frames', 'Frames'], ['sections', 'Sections']];
const number = value => typeof value === 'number' && Number.isFinite(value) ? value : null;
function readView() {
  try {
    const stored = JSON.parse(localStorage.getItem(VIEW_KEY));
    if (!stored || typeof stored !== 'object') return {};
    return { width: number(stored.width) !== null ? Math.max(DRAWER_MIN, stored.width) : undefined, full: stored.full === true, sort: stored.sortV === 2 ? cleanSort(stored.sort) : cleanSort(), open: Array.isArray(stored.open) ? stored.open.filter(path => typeof path === 'string') : [] };
  } catch { return {}; }
}

/**
 * canvasId   the canvas this tab has open
 * currentId  the page this tab shows (its row is marked)
 * listing()  the pages list the editor already has: { pages, folders, order, unreadable } (shown when the server cannot be asked)
 * openPage(id, { newTab })   goes to a page
 */
export function createPages({ canvasId, currentId, listing, openPage }) {
  const $ = selector => document.querySelector(selector);
  const drawer = $('#pages-drawer'), search = $('#pages-search'), list = $('#pages-list'), note = $('#pages-note');
  const BASE = canvasUrl(canvasId);

  const pagePath = id => pageUrl(canvasId, id);

  // ---- The dev server ----
  let available = null, items = [], folders = [], order = {}, unreadable = [], loading = false, lastFailure = '';
  function take(data) { items = data.pages; folders = data.folders ?? []; order = data.order ?? {}; unreadable = data.unreadable ?? []; }
  async function fetchList() {
    try {
      take(await call('GET', BASE));
      available = true; lastFailure = '';
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      available = error.unavailable ? false : available; lastFailure = error.message;
      if (error.unavailable) take(listing()); else { items = []; folders = []; order = {}; unreadable = []; }
    }
    return available;
  }

  // ---- The drawer ----
  const view = { open: [], sort: cleanSort(), ...readView() };
  const saveView = () => { try { localStorage.setItem(VIEW_KEY, JSON.stringify({ ...view, sortV: 2, width: view.width ?? null })); } catch { /* no room: the view is not kept */ } };
  const open = new Set(view.open);
  const table = $('#pages-table'), head = $('#pages-head'), bodyEl = drawer.querySelector('.pages-body'), ghost = $('#pages-ghost');
  const newPageButton = $('#pages-new'), newFolderButton = $('#pages-new-folder'), expandButton = $('#pages-expand');
  let shown = [], rowOf = new Map(), activeKey = null;

  // The header row: one label per column. The columns are fractions of the width (see .pages-table), so they
  // follow the drawer when it is resized.
  // A title is a button: it sorts the list by that column, and pressing it again turns the order around. Name, ascending,
  // is where the list starts, so it shows nothing; any other order lights its whole column and shows the way it runs.
  const sortBg = $('#pages-sort-bg');
  const headCells = COLUMNS.map(([key, label]) => {
    const cell = h('button', { type: 'button', class: 'pages-th', dataset: { col: key, tooltip: 'Sort by this column. Press again to reverse it.' } }, h('span', {}, label), Icon('arrow-up', { className: 'pages-sort-icon' }));
    cell.onclick = () => { view.sort = nextSort(view.sort, key); saveView(); activeKey = null; render(); bodyEl.scrollTop = 0; };
    return cell;
  });
  head.append(...headCells);
  function showSort() {
    const lit = !isDefaultSort(view.sort);
    for (const cell of headCells) {
      const mine = cell.dataset.col === view.sort.key;
      cell.toggleAttribute('data-sorted', lit && mine);
      cell.setAttribute('aria-label', `Sort by ${cell.textContent}${mine ? `, ${view.sort.dir === 'asc' ? 'ascending' : 'descending'}` : ''}`);
      if (mine) setIcon(cell.querySelector('svg'), view.sort.dir === 'asc' ? 'arrow-up' : 'arrow-down');
    }
    placeSort();
  }
  /** The column's tint runs from the header down to the bottom of the drawer, so it sits behind the rows as one band. */
  function placeSort() {
    const cell = headCells.find(one => one.hasAttribute('data-sorted'));
    sortBg.hidden = !cell;
    if (!cell) return;
    const base = table.getBoundingClientRect(), box = cell.getBoundingClientRect();
    Object.assign(sortBg.style, { left: `${box.left - base.left}px`, width: `${box.width}px` });
  }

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
    const spans = [...list.querySelectorAll('.page-text')];
    if (!spans.length || !drawer.open) return;
    const width = measurer(spans[0]), rooms = spans.map(span => span.clientWidth);
    spans.forEach((span, index) => fit(span, rooms[index] - 1, width));
  }
  new ResizeObserver(() => { fitAll(); placeSort(); }).observe(table);

  // Width and size of the drawer. Opening it is the only time the width is read from what is remembered.
  const resizer = createDrawerResize({ drawer, grip: $('#pages-grip'), min: DRAWER_MIN, onResize: width => { view.width = Math.round(width); saveView(); } });
  const applyWidth = () => { if (view.width) resizer.setWidth(Math.min(view.width, resizer.widest())); else drawer.style.removeProperty('--canvas-drawer-width'); };
  function setExpanded(value, animate = true) {
    const before = drawer.getBoundingClientRect();
    drawer.toggleAttribute('data-expanded', value);
    expandButton.setAttribute('aria-pressed', String(value));
    expandButton.setAttribute('aria-label', value ? 'Exit full frame' : 'Full frame');
    expandButton.dataset.tooltip = expandButton.getAttribute('aria-label');
    setIcon(expandButton.querySelector('svg'), value ? 'fullscreen-exit' : 'fullscreen');
    if (!animate || !drawer.open || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const after = drawer.getBoundingClientRect();
    const box = rect => ({ left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
    if (before.width !== after.width || before.height !== after.height) drawer.animate([box(before), box(after)], { duration: 160, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
  }
  expandButton.onclick = () => { view.full = !drawer.hasAttribute('data-expanded'); setExpanded(view.full); saveView(); };

  // ---- Rows ----
  function noteFor() {
    const parts = []; let none = false;
    if (loading) parts.push('Loading pages…');
    else if (available === false) parts.push(`${lastFailure || UNAVAILABLE} Changes to pages are not kept in this copy.`);
    else if (lastFailure) parts.push(lastFailure);
    else if (!shown.length) none = true;
    if (unreadable.length) parts.push(`${plural(unreadable.length, 'file')} in the folder could not be read (${unreadable.join(', ')}). A merge may have broken ${unreadable.length === 1 ? 'it' : 'them'}.`);
    const nodes = [];
    if (none) nodes.push(h('strong', {}, 'No results'), h('p', {}, 'Try a page, folder or author name.'));
    if (parts.length) nodes.push(h('p', {}, parts.join(' ')));
    note.replaceChildren(...nodes); note.hidden = !nodes.length;
  }
  const textCell = (text, className = '', range = null) => h('span', { class: `page-cell page-text ${className}`, dataset: { full: text, ...(range ? { range: range.join(',') } : {}) } }, text);
  const count = value => String(value ?? 0);
  function rowEl(row, index) {
    const folder = row.kind === 'folder', id = `page-row-${index}`;
    const name = h('span', { class: 'page-cell page-name', style: { '--depth': row.depth } },
      folder ? h('span', { class: 'page-chevron', dataset: { open: String(row.open) }, 'aria-hidden': 'true' }, Icon('chevron-down')) : h('span', { class: 'page-chevron', 'aria-hidden': 'true' }),
      Icon(folder ? (row.open ? 'folder-open' : 'folder') : 'document', { className: 'page-icon' }),
      textCell(folder ? row.name : row.item.name, 'page-title', row.range));
    // A folder has a name and nothing else: its other columns are empty.
    const cells = folder ? [name, h('span', { class: 'page-cell' }), h('span', { class: 'page-cell' }), h('span', { class: 'page-cell' }), h('span', { class: 'page-cell' })]
      : [name, textCell(row.item.createdBy || '--'), textCell(when(row.item.createdAt) || '--'), textCell(count(row.item.screens)), textCell(count(row.item.sections))];
    const button = h('button', { type: 'button', id, class: 'page-open', 'aria-label': folder ? `Folder ${row.name}` : `Open ${row.item.name}`, ...(folder ? { 'aria-expanded': String(row.open) } : {}) }, ...cells);
    return h('li', { class: 'page-row', dataset: { key: row.key, kind: row.kind, ...(!folder && row.item.id === currentId ? { current: '' } : {}) } }, button);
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
  // Choosing rows works as in a file explorer: Cmd (Ctrl) + click adds or removes one row, Shift + click chooses every row
  // between the last one clicked and this one. Only rows at the same level (in the same folder) can be chosen together:
  // a click on another level starts a new choice.
  const selection = new Set();
  let anchor = null;
  const levelOf = row => row.kind === 'folder' ? parentOf(row.path) : row.item.folder ?? '';
  function markSelection() {
    // Chosen rows that touch (next to each other in the list) are drawn as one block, as in a file explorer.
    const rows = [...list.children];
    rows.forEach((li, index) => {
      const here = selection.has(li.dataset.key);
      li.toggleAttribute('data-selected', here);
      li.toggleAttribute('data-join-prev', here && index > 0 && selection.has(rows[index - 1].dataset.key));
      li.toggleAttribute('data-join-next', here && index < rows.length - 1 && selection.has(rows[index + 1].dataset.key));
    });
    drawer.toggleAttribute('data-selecting', selection.size > 0);
  }
  function clearSelection() { selection.clear(); anchor = null; markSelection(); }
  const sameLevel = row => [...selection].every(key => { const other = rowAt(key); return other && levelOf(other) === levelOf(row); });
  /** A plain click: this row alone is chosen. */
  function chooseOnly(row) { selection.clear(); selection.add(row.key); anchor = row.key; markSelection(); }
  /** Cmd/Ctrl+click: this row joins the choice, or leaves it. */
  function toggleRow(row) {
    if (!sameLevel(row)) selection.clear();
    if (selection.has(row.key)) selection.delete(row.key); else selection.add(row.key);
    anchor = row.key;
    markSelection();
  }
  /** Shift+click: every row from the last one clicked to this one, among those at this row's level. `add` keeps the rest of the choice. */
  function selectTo(row, add = false) {
    const first = rowAt(anchor);
    if (!first || levelOf(first) !== levelOf(row)) { selection.clear(); selection.add(row.key); anchor = row.key; }
    else {
      const siblings = shown.filter(other => levelOf(other) === levelOf(row)).map(other => other.key);
      const [a, b] = [siblings.indexOf(anchor), siblings.indexOf(row.key)].sort((x, y) => x - y);
      if (!add) selection.clear();
      for (const key of siblings.slice(a, b + 1)) selection.add(key);
    }
    markSelection();
  }
  const selectedRows = () => shown.filter(row => selection.has(row.key));
  function render() {
    closeMenu();
    shown = listRows({ items, folders, open, query: search.value, order, sort: view.sort });
    const byKey = new Map(shown.map(row => [row.key, row]));
    list.replaceChildren(...shown.map(rowEl));
    rowOf = new Map([...list.children].map(el => [el.dataset.key, el]));
    rowData = byKey;
    for (const key of [...selection]) if (!byKey.has(key)) selection.delete(key);
    if (!selection.size) anchor = null;
    markSelection();
    noteFor();
    showSort();
    highlight(drawer.hasAttribute('data-keys') && rowOf.has(activeKey) ? activeKey : null);
    fitAll();
  }
  let rowData = new Map();
  const rowAt = key => rowData.get(key);

  // The drawer's own toast: a message, and an Undo button when there is something to undo.
  const toastText = $('#pages-toast-text'), undoButton = $('#pages-toast-undo');
  let undo = null;
  watchToast({ toast: $('#pages-toast'), text: toastText, close: $('#pages-toast-close'), onHide() { undo = null; undoButton.hidden = true; } });
  function say(message, onUndo) { undo = onUndo ?? null; undoButton.hidden = !undo; toastText.textContent = message; }
  undoButton.addEventListener('click', () => { const run = undo; toastText.textContent = ''; run?.(); });

  // ---- The menu: right-click a row ----
  // One menu serves every row: Open in new tab and Duplicate (a page), New folder (a folder), Rename and Delete for the row it was opened on. Delete opens a
  // small confirmation under the menu. Both are popover="manual", so nothing closes them but the rules here: a press
  // outside the confirmation closes only the confirmation; a press outside the menu closes the menu; Escape closes the
  // topmost one. Neither ever closes the drawer.
  const menu = $('#page-menu'), sure = $('#page-confirm'), deleteItem = $('#page-delete'), newFolderItem = $('#page-new-folder');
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
    if (!selection.has(row.key)) chooseOnly(row);
    const group = selection.size > 1 ? selectedRows() : [row];
    target = { li, row, group };
    for (const chosen of group) rowOf.get(chosen.key)?.setAttribute('data-menu', '');
    newFolderItem.hidden = group.length > 1 || row.kind !== 'folder';
    $('#page-rename').hidden = group.length > 1;
    for (const id of ['#page-open-tab', '#page-duplicate']) $(id).hidden = group.length > 1 || row.kind !== 'page';
    menu.setAttribute('aria-label', group.length > 1 ? 'Actions for the chosen rows' : row.kind === 'folder' ? 'Folder actions' : 'Page actions');
    menu.showPopover();
    place(menu, x, y, { gap: 0 });
    menu.focus({ preventScroll: true });
  }
  function openSure() {
    const { row, group } = target;
    const inside = pagesUnder(group).length - group.filter(chosen => chosen.kind === 'page').length;
    const folderCount = group.filter(chosen => chosen.kind === 'folder').length;
    let text = 'Delete this page?';
    if (group.length > 1) text = folderCount ? `Delete these ${group.length} rows and everything in their folders?` : `Delete these ${group.length} pages?`;
    else if (row.kind === 'folder') text = inside ? `Delete this folder and the ${plural(inside, 'page')} in it?` : 'Delete this empty folder?';
    $('#page-confirm-text').textContent = text;
    sure.setAttribute('aria-label', text);
    sure.showPopover();
    const box = menu.getBoundingClientRect();
    place(sure, box.right, box.bottom, { right: true, gap: 8 });
    deleteItem.setAttribute('aria-expanded', 'true');
    $('#page-confirm-keep').focus({ preventScroll: true });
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
    // A press only closes the menu: it must not also load a page or close the drawer. A right-click goes on to open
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
    const li = event.target.closest('.page-row');
    if (!li) return;
    event.preventDefault();
    // From the keyboard the event has no position: the menu opens under the row.
    const box = li.getBoundingClientRect(), keyboard = event.clientX === 0 && event.clientY === 0;
    openMenu(li, keyboard ? box.left + 24 : event.clientX, keyboard ? box.bottom : event.clientY);
  });
  menu.addEventListener('click', event => {
    const choice = event.target.closest('#page-open-tab,#page-duplicate,#page-rename,#page-delete,#page-new-folder');
    if (!choice || !target) return;
    if (choice.id === 'page-open-tab') { const { row } = target; closeMenu(); loadFromProject(row.item, true); return; }
    if (choice.id === 'page-duplicate') { const { row } = target; closeMenu(); copyPage(row.item); return; }
    if (choice.id === 'page-delete') { if (isShown(sure)) closeSure(); else openSure(); return; }
    const { li, row } = target; closeMenu();
    if (choice.id === 'page-rename') beginRename(li, row); else makeFolder(row.path);
  });
  $('#page-confirm-keep').addEventListener('click', () => closeSure());
  $('#page-confirm-delete').addEventListener('click', () => { const { group } = target; closeMenu(); deleteRows(group); });

  // ---- Talking to the dev server ----
  const failed = error => { if (!(error instanceof ApiError)) throw error; if (error.unavailable) available = false; lastFailure = error.message; };
  const folderUrl = path => `${BASE}/folders/${encodeURIComponent(path)}`;
  async function refresh() { loading = !items.length && !folders.length; render(); await fetchList(); loading = false; render(); }
  const loadFromProject = (item, newTab = false) => { if (newTab || item.id !== currentId) openPage(item.id, { newTab }); else drawer.close(); };
  /** A new page, opened at once (as in a design tool): the drawer's New page button. */
  async function newPage(folderPath = '') {
    try { const made = await call('POST', `${BASE}/pages`, { folder: folderPath }); openPage(made.id); } catch (error) { failed(error); render(); }
  }
  async function copyPage(item) {
    try { const made = await call('POST', `${pagePath(item.id)}/duplicate`, {}); await fetchList(); render(); say(`Made “${made.name}”.`); } catch (error) { failed(error); render(); }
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
  newPageButton.onclick = () => newPage('');
  /** The pages that go with these rows: the pages among them, and every page in a folder among them. */
  const pagesUnder = group => {
    const paths = new Set(group.filter(row => row.kind === 'folder').flatMap(row => within(folders, row.path)));
    const ids = new Set(group.filter(row => row.kind === 'page').map(row => row.item.id));
    return items.filter(item => ids.has(item.id) || paths.has(item.folder ?? ''));
  };
  /** Delete pages and folders (a folder with all it holds). Kept whole first, so Undo puts the very same files back. */
  async function deleteRows(group) {
    const roots = group.filter(row => row.kind === 'folder'), paths = [...new Set(roots.flatMap(row => within(folders, row.path)))].sort((a, b) => a.split('/').length - b.split('/').length);
    const label = group.length === 1 ? `“${group[0].kind === 'folder' ? group[0].name : group[0].item.name}”` : `${group.length} rows`;
    try {
      const wholes = await Promise.all(pagesUnder(group).map(item => call('GET', pagePath(item.id))));
      // The custom order of the folders this touches, to put back with them.
      const lists = Object.entries(order).filter(([where]) => group.some(row => where === levelOf(row) || (row.kind === 'folder' && (where === row.path || where.startsWith(`${row.path}/`)))));
      for (const row of group) await call('DELETE', row.kind === 'folder' ? folderUrl(row.path) : pagePath(row.item.id));
      await fetchList();
      for (const path of paths) open.delete(path);
      clearSelection();
      say(`Deleted ${label}.`, async () => {
        try {
          // Folders first, outermost first, then each page back in its own folder.
          for (const path of paths) await call('POST', `${BASE}/folders`, { parent: parentOf(path), name: nameOf(path), exact: true });
          for (const whole of wholes) await call('POST', `${BASE}/pages/restore`, whole);
          for (const [where, keys] of lists) await call('PUT', `${BASE}/order`, { folder: where, keys });
          await fetchList(); say(`Restored ${label}.`);
        } catch (error) { failed(error); say(lastFailure); }
        render();
      });
    } catch (error) { failed(error); }
    render();
  }
  function beginRename(li, row) {
    const folder = row.kind === 'folder', current = folder ? row.name : row.item.name;
    const input = h('input', { class: 'ui-input page-rename', value: current, maxlength: folder ? 60 : 100, 'aria-label': `New name for ${current}`, autocomplete: 'off', spellcheck: false });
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
        } else await call('PATCH', pagePath(row.item.id), { name });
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
    li.querySelector('.page-title').replaceWith(input);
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
  // As in a file explorer, a click chooses a row and a double click opens it: a page is loaded, a folder is unfolded or folded.
  // The arrow at the left of a folder folds it with one click. Cmd+click and Shift+click choose several rows (see toggleRow,
  // selectTo). A click on empty space lets go of the choice.
  list.addEventListener('click', event => {
    const li = event.target.closest('.page-row');
    if (!li || event.target.closest('.page-rename')) return;
    if (justDragged) { event.preventDefault(); return; }
    const row = rowAt(li.dataset.key);
    if (!row) return;
    if (event.shiftKey) { selectTo(row, event.metaKey || event.ctrlKey); return; }
    if (event.metaKey || event.ctrlKey) { toggleRow(row); return; }
    if (row.kind === 'folder' && event.target.closest('.page-chevron')) { activate(row); return; }
    chooseOnly(row);
  });
  list.addEventListener('dblclick', event => {
    const li = event.target.closest('.page-row');
    if (!li || event.target.closest('.page-rename') || event.shiftKey || event.metaKey || event.ctrlKey || event.target.closest('.page-chevron')) return;
    const row = rowAt(li.dataset.key);
    if (row) activate(row);
  });
  bodyEl.addEventListener('click', event => { if (event.target === bodyEl || event.target === table || event.target === list) clearSelection(); });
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
  // Where a drop lands. With the custom order (and no search typed) it works like the Layers panel: over the middle of a folder's
  // row it goes into that folder, outlined; anywhere else it goes into the gap nearest the pointer, shown as a line that starts
  // where a row at the chosen level starts, and the pointer's sideways position picks the level. With a column sort there is no
  // place among the rows to give, so a drop only picks the folder, outlined together with what is shown inside it (the whole
  // list for the top level). A drop that would change nothing shows nothing. The gaps between rows belong to the row above.
  const drop = $('#pages-drop'), line = $('#pages-drop-line');
  const reorderable = () => view.sort.key === CUSTOM && !search.value.trim();
  const nest = () => parseFloat(getComputedStyle(drawer).getPropertyValue('--canvas-layer-nest')) || 16;
  const levelStart = row => { const box = rowOf.get(row.key).querySelector('.page-name'); return box.getBoundingClientRect().left + parseFloat(getComputedStyle(box).paddingLeft) - row.depth * nest(); };
  const inGoing = (row, moving) => moving.some(m => m.key === row.key || (m.kind === 'folder' && (levelOf(row) === m.path || levelOf(row).startsWith(`${m.path}/`))));
  function dropTarget(x, y, moving) {
    const area = bodyEl.getBoundingClientRect(), top = head.getBoundingClientRect().bottom;
    if (x < area.left || x > area.right || y < top || y > area.bottom) return null;
    if (!reorderable()) {
      for (const [key, li] of rowOf) {
        if (y >= li.getBoundingClientRect().bottom + 2) continue;
        const row = rowAt(key);
        return { folder: row.kind === 'folder' ? row.path : row.item.folder ?? '' };
      }
      return { folder: '' };
    }
    const visible = shown.filter(row => !inGoing(row, moving));
    if (!visible.length) return { folder: '', before: null };
    let gap = visible.length;
    for (const [index, row] of visible.entries()) {
      const box = rowOf.get(row.key).getBoundingClientRect();
      if (y >= box.bottom + 1) continue;
      if (row.kind === 'folder' && y > box.top + box.height / 4 && y < box.bottom - box.height / 4) return { folder: row.path, before: null, into: row.key };
      gap = y < box.top + box.height / 2 ? index : index + 1;
      break;
    }
    const above = visible[gap - 1] ?? null, below = visible[gap] ?? null;
    const opensEmpty = above?.kind === 'folder' && above.open && (!below || below.depth <= above.depth);
    const min = below ? below.depth : 0, max = Math.max(min, above ? above.depth + (opensEmpty ? 1 : 0) : 0);
    const depth = Math.min(max, Math.max(min, Math.floor((x - levelStart(visible[0])) / nest())));
    const folder = depth === 0 ? '' : visible.slice(0, gap).reverse().find(row => row.kind === 'folder' && row.depth === depth - 1)?.path ?? '';
    // The next row at this level after the gap is what the moved rows go in front of; none means the end of the folder.
    let before = null;
    for (const row of visible.slice(gap)) { if (row.depth < depth) break; if (row.depth === depth) { before = orderKey(row); break; } }
    return { folder, before, gap, depth, above, below };
  }
  /** What dropping `rows` there does: null when it cannot or would change nothing, else the folder and (with a custom order) the folder's new order. */
  function planDrop(found, rows) {
    if (found === null) return null;
    const asDragged = row => row.kind === 'folder' ? { kind: 'folder', path: row.path } : { kind: 'page', folder: row.item.folder ?? '' };
    const problems = rows.map(row => dropProblem(asDragged(row), found.folder));
    if (problems.includes('inside')) return null;
    const movesFolder = problems.includes(null);
    if (!reorderable()) return movesFolder ? { folder: found.folder, found } : null;
    const existing = customKids({ items, folders, order }, found.folder).map(orderKey);
    const moving = rows.map(orderKey), rest = existing.filter(key => !moving.includes(key));
    const at = found.before === null || found.before === undefined ? rest.length : Math.max(0, rest.indexOf(found.before));
    const keys = [...rest.slice(0, at), ...moving, ...rest.slice(at)];
    if (!movesFolder && keys.join('\n') === existing.join('\n')) return null;
    return { folder: found.folder, keys, found };
  }
  function showDrop(plan) {
    const found = plan?.found;
    for (const li of list.querySelectorAll('[data-drop-into]')) li.removeAttribute('data-drop-into');
    if (!plan) { drop.hidden = true; line.hidden = true; return; }
    const base = table.getBoundingClientRect();
    if (found.into) { rowOf.get(found.into)?.setAttribute('data-drop-into', ''); drop.hidden = true; line.hidden = true; return; }
    if (reorderable()) {
      drop.hidden = true;
      if (!found.above && !found.below) { line.hidden = true; return; }
      const edge = found.below ? rowOf.get(found.below.key).getBoundingClientRect().top - 1 : rowOf.get(found.above.key).getBoundingClientRect().bottom + 1;
      const left = levelStart(found.below ?? found.above) + found.depth * nest() - base.left, right = list.getBoundingClientRect().right - base.left;
      const first = line.hidden;
      if (first) { line.style.transition = 'none'; line.hidden = false; }
      Object.assign(line.style, { left: `${left}px`, width: `${Math.max(0, right - left)}px`, transform: `translateY(${edge - base.top - 1}px)` });
      if (first) { line.offsetWidth; line.style.transition = ''; }
      return;
    }
    line.hidden = true;
    let top, height;
    if (found.folder === '') {
      const box = list.getBoundingClientRect();
      top = box.top - base.top; height = Math.max(box.height, 40);
    } else {
      const li = rowOf.get(`folder:${found.folder}`), depth = rowAt(`folder:${found.folder}`).depth;
      let last = li;
      for (let next = li.nextElementSibling; next && rowAt(next.dataset.key).depth > depth; next = next.nextElementSibling) last = next;
      const a = li.getBoundingClientRect(), b = last.getBoundingClientRect();
      top = a.top - base.top; height = b.bottom - a.top;
    }
    // Appearing, it is placed first and shown after; moving between places, it slides.
    if (drop.hidden) { drop.style.transition = 'none'; Object.assign(drop.style, { top: `${top}px`, height: `${height}px` }); drop.hidden = false; drop.offsetWidth; drop.style.transition = ''; }
    else Object.assign(drop.style, { top: `${top}px`, height: `${height}px` });
  }
  function preview() {
    if (!drag?.moved) return;
    drag.plan = planDrop(dropTarget(drag.x, drag.y, drag.rows), drag.rows);
    showDrop(drag.plan);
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
    showDrop(null); ghost.hidden = true; delete document.body.dataset.pageDrag;
    for (const li of list.querySelectorAll('[data-dragging]')) li.removeAttribute('data-dragging');
    if (old && drawer.hasPointerCapture(old.id)) drawer.releasePointerCapture(old.id);
  }
  list.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.target.closest('.page-rename')) return;
    const li = event.target.closest('.page-row');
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
      document.body.dataset.pageDrag = '';
      // Pressing a row that is one of the chosen rows takes all of them; any other row goes alone.
      if (!selection.has(drag.row.key)) clearSelection();
      drag.rows = selection.size > 1 ? selectedRows() : [drag.row];
      for (const row of drag.rows) rowOf.get(row.key)?.setAttribute('data-dragging', '');
      const name = drag.li.querySelector('.page-name'), box = name.getBoundingClientRect();
      drag.offsetX = drag.startX - box.left; drag.offsetY = drag.startY - box.top;
      // One card for each row, up to five, stacked like the Layers panel's.
      const cards = drag.rows.slice(0, 5).map(row => { const card = rowOf.get(row.key).querySelector('.page-name').cloneNode(true); card.style.removeProperty('--depth'); return h('div', { class: 'page-ghost-card' }, card); });
      ghost.replaceChildren(...cards, ...(drag.rows.length > 5 ? [h('div', { class: 'page-ghost-card page-ghost-more' }, `+ ${drag.rows.length - 5} more`)] : []));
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
    if (old.plan) dropOn(old.rows, old.plan);
  });
  drawer.addEventListener('pointercancel', cancelDrag);
  drawer.addEventListener('lostpointercapture', () => { if (drag?.moved) cancelDrag(); });
  window.addEventListener('blur', cancelDrag);
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancelDrag(); });
  window.addEventListener('keydown', event => { if (event.key === 'Escape' && drag?.moved) { event.preventDefault(); event.stopImmediatePropagation(); cancelDrag(); } }, true);
  async function dropOn(rows, { folder, keys }) {
    const tops = new Map([...rowOf].map(([key, li]) => [key, li.getBoundingClientRect().top]));
    try {
      for (const row of rows) {
        if (dropProblem(row.kind === 'folder' ? { kind: 'folder', path: row.path } : { kind: 'page', folder: row.item.folder ?? '' }, folder)) continue;
        if (row.kind === 'page') await call('PATCH', pagePath(row.item.id), { folder });
        else {
          const { path } = await call('PATCH', folderUrl(row.path), { parent: folder });
          const moved = [...open].map(entry => renamedPath(entry, row.path, path)); open.clear(); for (const entry of moved) open.add(entry);
        }
      }
      clearSelection();
      if (folder) unfold(folder); else { view.open = [...open]; saveView(); }
      // The new order of the folder it went into is kept on the server (and so in git), the moves having been made first.
      if (keys) await call('PUT', `${BASE}/order`, { folder, keys });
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
  // all it holds. Up and Down move the highlight, Enter loads a page or unfolds a folder, Escape clears the query.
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
    else if (key === 'Enter') { event.preventDefault(); const row = rowAt(activeKey) ?? (selection.size === 1 ? rowAt([...selection][0]) : null); if (row) activate(row); }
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

  /** The list changed on disk (somebody added, renamed or moved a page): bring an open drawer up to date. */
  async function changed() { if (!drawer.open || loading) return; await fetchList(); render(); }
  return { open: openLoad, changed };
}
