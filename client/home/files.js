// One file window of the home screen, shared by the Canvas app and the Page Manager: Back and Forward, the path to where
// you are, a search through every folder, big pictures or a list, folders made, renamed, moved and deleted, and things
// dragged into folders or into a new order. What it lists and what opening one does come from its `source` (canvas-app.js,
// page-manager.js). Every change is a command (src/document/commands/folders.js), the same an agent runs.
// The logic without the DOM is in files-model.js.
import { h, Icon, Button, Input, Field, SegmentedControl, Dialog, DialogBody, DialogFooter, Menu, MenuItem, openDialog, menuKeys } from '../ui/index.js';
import { marked } from '../ui/spotlight.js';
import { cleanFolderName, joinPath, nameOf, parentOf } from '../folder-tree.js';
import { entriesAt, searchEntries, entryId, dropCommands, canDropInto, createHistory, createChoice, stepIndex, folderChoices } from './files-model.js';

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const samePlace = (a, b) => a.space === b.space && a.folder === b.folder;
const DRAG_START = 5;

/**
 * FileBrowser({ id, label, source, run, viewKey, sidebar? }) returns { el, toolbar, focus(), refresh(), close() }.
 *   source.load()                  fetches what it lists (again); throws an ApiError when it cannot
 *   source.start                   the first place: { space, folder }
 *   source.tree(space), source.items(space)    the folder tree and the items ({ id, key?, title, meta?, thumbnail?, icon, badge? })
 *   source.crumbs(place)           [{ label, place }] from the top to where you are
 *   source.scope(space)            { group, args } of the folder commands for that list
 *   source.open(entry, place, { newTab })   what opening an item does; returns a place to go into, or nothing
 *   source.itemMenu(entries, place)  [{ id, label, icon, danger?, run() }] for chosen items (Open is added before them)
 *   source.emptyMenu(place)        [{ id, label, icon, run() }] for a right-click on the empty part of the list
 *   source.actions                 toolbar buttons of its own (New canvas, Import)
 *   source.editable()              false when there is no dev server: nothing can change
 *   source.empty(place, query)     what an empty list says
 *   source.spaces                  the sidebar: [{ id, label, icon }], or none
 *   source.version()               a cheap fingerprint; when it changes, the list loads again
 * defaultView ('grid' or 'list') is how it shows until the person picks the other one (kept in this browser under viewKey).
 */
export function FileBrowser({ id, label, source, run, say, viewKey, defaultView = 'grid' }) {
  let place = { ...source.start }, query = '', view = defaultView, entries = [], dragging = null;
  try { const kept = localStorage.getItem(viewKey); if (kept === 'list' || kept === 'grid') view = kept; } catch { /* a courtesy only */ }
  const history = createHistory(place, samePlace);
  const choice = createChoice();

  // ---- The toolbar (in the window's title bar) ----
  const back = Button({ variant: 'ghost', icon: 'chevron-left', label: 'Back', tooltip: true, shortcut: 'mod+[', className: 'fm-nav' });
  const forward = Button({ variant: 'ghost', icon: 'chevron-right', label: 'Forward', tooltip: true, shortcut: 'mod+]', className: 'fm-nav' });
  const crumbs = h('ol', { class: 'os-crumbs', 'aria-label': 'Where you are' });
  const newFolder = Button({ variant: 'ghost', icon: 'folder-plus', label: 'New folder', tooltip: true, className: 'fm-new-folder' });
  const searchWrap = Input({ id: `${id}-search`, icon: 'search', type: 'search', placeholder: 'Search', 'aria-label': `Search ${label}`, autocomplete: 'off', spellcheck: false });
  const search = searchWrap.querySelector('input');
  const viewToggle = h('div', { class: 'fm-view', role: 'radiogroup', 'aria-label': 'Show as' },
    ...[['grid', 'grid', 'Big pictures'], ['list', 'list', 'List']].map(([value, icon, name]) => Button({ variant: 'ghost', icon, label: name, tooltip: true, role: 'radio', dataset: { value }, className: 'fm-view-option' })));
  const toolbar = h('div', { class: 'fm-toolbar' }, h('div', { class: 'fm-history' }, back, forward), crumbs, h('div', { class: 'fm-actions' }, newFolder, ...(source.actions ?? []), viewToggle), searchWrap);

  // ---- The list ----
  const notice = h('div', { class: 'fm-notice', role: 'status', hidden: true });
  const list = h('div', { class: 'fm-list', id: `${id}-list`, role: 'listbox', 'aria-multiselectable': 'true', 'aria-label': label, tabIndex: 0 });
  const empty = h('div', { class: 'fm-empty', hidden: true });
  const line = h('div', { class: 'fm-drop-line', hidden: true, 'aria-hidden': 'true' });
  const status = h('div', { class: 'fm-status', 'aria-live': 'polite' });
  const content = h('div', { class: 'fm-content' }, notice, list, empty, line);
  const sidebar = source.spaces ? h('nav', { class: 'fm-sidebar', 'aria-label': `${label} lists` },
    ...source.spaces.map(space => h('button', { type: 'button', class: 'fm-space', dataset: { space: space.id } }, Icon(space.icon), h('span', {}, space.label), h('span', { class: 'fm-space-count' })))) : null;
  const el = h('div', { class: 'fm', id, dataset: { view, sidebar: sidebar ? 'true' : 'false' } }, ...(sidebar ? [sidebar] : []), h('div', { class: 'fm-main' }, content, status));

  // ---- Dialogs: a name, Move to ----
  const nameInput = Input({ id: `${id}-name`, maxlength: 100, autocomplete: 'off', spellcheck: false });
  const nameError = h('p', { class: 'fm-error', role: 'alert', hidden: true });
  const nameSave = Button({ id: `${id}-name-save`, variant: 'primary', type: 'submit', form: `${id}-name-form`, dataset: { align: 'end' } }, 'Save');
  const nameDialog = Dialog({ id: `${id}-name-dialog`, title: 'Name', size: 'fit', returnFocus: () => list },
    DialogBody({ padded: true }, h('form', { id: `${id}-name-form`, class: 'fm-name-form', novalidate: true }, Field({ label: 'Name' }, nameInput), nameError)),
    DialogFooter({}, Button({ id: `${id}-name-cancel`, onClick: () => nameDialog.close() }, 'Cancel'), nameSave));
  const moveList = h('div', { class: 'fm-move-list', role: 'listbox', 'aria-label': 'Folders', tabIndex: 0 });
  const moveSave = Button({ id: `${id}-move-save`, variant: 'primary', dataset: { align: 'end' } }, 'Move here');
  const moveDialog = Dialog({ id: `${id}-move-dialog`, title: 'Move to', size: 'fit', returnFocus: () => list },
    DialogBody({}, moveList), DialogFooter({}, Button({ onClick: () => moveDialog.close() }, 'Cancel'), moveSave));
  const menu = Menu({ id: `${id}-menu`, label: `${label} actions`, popover: 'manual', className: 'fm-menu' });
  menuKeys(menu, { onEscape: () => closeMenu(true) });
  document.body.append(nameDialog, moveDialog, menu);

  // ---- Drawing ----
  const editable = () => source.editable?.() !== false;
  const searching = () => Boolean(query.trim());
  const tree = () => source.tree(place.space);
  function compute() {
    const items = source.items(place.space);
    entries = searching() ? searchEntries(tree(), items, query) : entriesAt(tree(), items, place.folder);
    if (!searching()) for (const entry of entries) entry.in = place.folder;
  }
  const ids = () => entries.map(entryId);
  const chosenEntries = () => entries.filter(entry => choice.has(entryId(entry)));

  function tile(entry) {
    const key = entryId(entry), folder = entry.kind === 'folder', item = entry.item;
    const picture = folder ? h('span', { class: 'fm-icon fm-folder-icon' }, Icon('folder'))
      : item.thumbnail ? h('span', { class: 'fm-thumb' }, image(item)) : h('span', { class: 'fm-icon' }, Icon(item.icon ?? 'document'));
    const name = folder ? entry.name : item.title;
    const meta = folder ? plural(entry.count, 'item') : item.meta ?? '';
    const where = searching() && entry.in ? h('span', { class: 'fm-where' }, entry.in.split('/').join(' / ')) : null;
    // The badge has a place of its own on every row, empty or not, so the columns of a list line up.
    const badge = !folder && item.badge ? h('span', { class: 'fm-badge', dataset: { tooltip: item.badge.tooltip ?? '' } }, Icon(item.badge.icon), h('span', {}, item.badge.text)) : null;
    return h('div', { class: 'fm-entry', role: 'option', id: `${id}-entry-${entries.indexOf(entry)}`, dataset: { id: key, kind: entry.kind }, 'aria-selected': String(choice.has(key)), 'aria-label': `${folder ? 'Folder ' : ''}${name}` },
      picture,
      h('span', { class: 'fm-text' }, h('span', { class: 'fm-name' }, ...marked(name, entry.range)), where, h('span', { class: 'fm-meta' }, meta)),
      h('span', { class: 'fm-badge-slot' }, badge));
  }
  function image(item) {
    const img = h('img', { src: item.thumbnail, alt: '', loading: 'lazy', decoding: 'async', draggable: false });
    img.addEventListener('error', () => img.replaceWith(Icon(item.icon ?? 'document')), { once: true });
    return img;
  }
  let active = null;
  function render() {
    compute();
    choice.keep(ids());
    if (active && !ids().includes(active)) active = null;
    el.dataset.view = view;
    for (const option of viewToggle.querySelectorAll('[role="radio"]')) option.setAttribute('aria-checked', String(option.dataset.value === view));
    back.disabled = !history.canBack; forward.disabled = !history.canForward;
    newFolder.hidden = !editable();
    for (const button of source.actions ?? []) button.disabled = !editable();
    // The path: each folder on it opens it, and takes a drop.
    const path = source.crumbs(place);
    crumbs.replaceChildren(...path.map((crumb, index) => h('li', {}, h('button', { type: 'button', class: 'os-crumb', dataset: { place: JSON.stringify(crumb.place) }, 'aria-current': index === path.length - 1 ? 'location' : undefined }, crumb.label))));
    if (sidebar) for (const button of sidebar.querySelectorAll('.fm-space')) {
      const mine = button.dataset.space === place.space || place.space.startsWith('states:') && source.spaceOf?.(place.space) === button.dataset.space;
      button.toggleAttribute('data-current', mine); button.setAttribute('aria-current', mine ? 'page' : 'false');
      button.querySelector('.fm-space-count').textContent = String(source.items(button.dataset.space).length);
    }
    const note = source.notice?.();
    notice.hidden = !note; notice.textContent = note ?? '';
    list.replaceChildren(...entries.map(tile));
    list.hidden = !entries.length;
    empty.hidden = Boolean(entries.length);
    if (!entries.length) empty.replaceChildren(...[].concat(source.empty(place, query)));
    list.setAttribute('aria-label', `${label}: ${path.map(crumb => crumb.label).join(' / ')}`);
    showChoice();
  }
  function showChoice() {
    for (const node of list.children) {
      const chosen = choice.has(node.dataset.id);
      node.setAttribute('aria-selected', String(chosen));
      node.toggleAttribute('data-active', node.dataset.id === active);
    }
    const node = active && list.querySelector(`[data-id="${CSS.escape(active)}"]`);
    if (node) { list.setAttribute('aria-activedescendant', node.id); node.scrollIntoView({ block: 'nearest' }); } else list.removeAttribute('aria-activedescendant');
    const count = entries.length, picked = choice.ids.size;
    status.textContent = searching() ? `${plural(count, 'result')}${picked ? `, ${picked} chosen` : ''}` : `${plural(count, 'item')}${picked ? `, ${picked} chosen` : ''}`;
  }

  // ---- Going places ----
  function go(next, { record = true } = {}) {
    if (record && !history.go(next)) return;
    place = next; active = null; choice.clear();
    if (query) { query = ''; search.value = ''; }
    // The path is drawn again, so a crumb or a Back button that had focus is gone or disabled: the list takes it, so no
    // stray focus ring is left on the toolbar.
    const lost = toolbar.contains(document.activeElement) && document.activeElement !== search || sidebar?.contains(document.activeElement);
    render();
    if (lost || !el.contains(document.activeElement) && document.activeElement === document.body) list.focus({ preventScroll: true });
  }
  back.addEventListener('click', () => { const next = history.back(); if (next) go(next, { record: false }); });
  forward.addEventListener('click', () => { const next = history.forward(); if (next) go(next, { record: false }); });
  crumbs.addEventListener('click', event => { const crumb = event.target.closest('[data-place]'); if (crumb) go(JSON.parse(crumb.dataset.place)); });
  sidebar?.addEventListener('click', event => { const button = event.target.closest('.fm-space'); if (button) go({ space: button.dataset.space, folder: '' }); });
  viewToggle.addEventListener('click', event => {
    const option = event.target.closest('[data-value]');
    if (!option) return;
    view = option.dataset.value;
    try { localStorage.setItem(viewKey, view); } catch { /* a courtesy only */ }
    render();
  });
  search.addEventListener('input', () => { query = search.value; active = null; choice.clear(); render(); });
  search.addEventListener('keydown', event => {
    if (event.key === 'Escape' && search.value) { event.preventDefault(); event.stopPropagation(); search.value = ''; query = ''; render(); }
    else if (event.key === 'ArrowDown' && entries.length) { event.preventDefault(); active = ids()[0]; choice.set([active]); list.focus({ preventScroll: true }); showChoice(); }
  });

  /** Opening: a folder goes in; an item does what its source says (a canvas opens, a page with states shows them). */
  function openEntry(entry, { newTab = false } = {}) {
    if (entry.kind === 'folder') { go({ space: place.space, folder: entry.path }); return; }
    const next = source.open(entry, place, { newTab });
    if (next) go(next);
  }

  // ---- Choosing ----
  // A picture is never dragged by the browser itself: the drag below carries a small label, the same for every file.
  el.addEventListener('dragstart', event => event.preventDefault());
  list.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    const node = event.target.closest('.fm-entry');
    const modifiers = { add: event.metaKey || event.ctrlKey, range: event.shiftKey };
    if (!node) { if (!modifiers.add && !modifiers.range) { choice.clear(); active = null; showChoice(); } return; }
    choice.press(ids(), node.dataset.id, modifiers);
    active = node.dataset.id;
    showChoice();
    startDrag(event, node);
  });
  list.addEventListener('click', event => {
    const node = event.target.closest('.fm-entry');
    if (!node || dragged || event.metaKey || event.ctrlKey || event.shiftKey) return;
    // A plain click on one of several chosen: only that one stays chosen (once it is clear no drag began).
    if (choice.ids.size > 1) { choice.click(ids(), node.dataset.id); showChoice(); }
  });
  list.addEventListener('dblclick', event => {
    const node = event.target.closest('.fm-entry');
    if (!node || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const entry = entries.find(item => entryId(item) === node.dataset.id);
    if (entry) openEntry(entry);
  });

  // ---- Keys ----
  const columns = () => {
    if (view === 'list') return 1;
    const nodes = [...list.children];
    const top = nodes[0]?.offsetTop;
    const first = nodes.findIndex(node => node.offsetTop !== top);
    return first < 0 ? nodes.length || 1 : first;
  };
  // The window's own keys work from the toolbar too; the list's keys only while the list has focus.
  function onKey(event) {
    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.key.toLowerCase() === 'f') { event.preventDefault(); search.focus(); search.select(); return; }
    if (mod && event.key === '[') { event.preventDefault(); back.click(); return; }
    if (mod && event.key === ']') { event.preventDefault(); forward.click(); return; }
    if (mod && event.key === 'ArrowUp' && !event.target.closest('input')) { event.preventDefault(); upOne(); return; }
    if (event.target !== list) return;
    const order = ids(), index = order.indexOf(active);
    if (['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) && !mod) {
      event.preventDefault();
      const next = order[stepIndex(index, event.key, order.length, columns())];
      if (!next) return;
      if (event.shiftKey) choice.click(order, next, { range: true }); else choice.set([next]);
      active = next; showChoice();
    } else if (mod && event.key === 'ArrowDown' || event.key === 'Enter') {
      const entry = entries.find(item => entryId(item) === active) ?? (choice.ids.size === 1 ? chosenEntries()[0] : null);
      if (entry) { event.preventDefault(); openEntry(entry); }
    } else if (mod && event.key.toLowerCase() === 'a') { event.preventDefault(); choice.all(order); showChoice(); }
    else if (event.key === 'F2' && editable()) { const [entry] = chosenEntries(); if (entry) { event.preventDefault(); rename(entry); } }
    else if ((event.key === 'Delete' || event.key === 'Backspace') && editable()) {
      const folders = chosenEntries().filter(entry => entry.kind === 'folder');
      if (folders.length && folders.length === choice.ids.size) { event.preventDefault(); removeFolders(folders); }
    } else if (event.key === 'Escape' && choice.ids.size) { event.preventDefault(); choice.clear(); showChoice(); }
    else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault();
      const node = active && list.querySelector(`[data-id="${CSS.escape(active)}"]`);
      const box = (node ?? list).getBoundingClientRect();
      openMenu(box.left + 24, box.top + 24, Boolean(node));
    }
  }
  el.addEventListener('keydown', onKey);
  toolbar.addEventListener('keydown', onKey);
  function upOne() {
    if (searching()) return;
    if (place.folder) go({ space: place.space, folder: parentOf(place.folder) });
    else { const path = source.crumbs(place); if (path.length > 1) go(path.at(-2).place); }
  }

  // ---- Commands ----
  async function send(commands, done) {
    if (!commands.length) return true;
    try {
      const answer = await run(commands);
      await refresh();
      if (done) say(typeof done === 'function' ? done(answer) : done);
      return answer;
    } catch (error) { say(error.message, { error: true }); await refresh().catch(() => {}); return false; }
  }
  const scope = () => source.scope(place.space);
  const folderCommand = (name, args) => ({ command: `${scope().group}.${name}`, ...scope().args, ...args });

  /** A name for something new or a new name: one small dialog. Resolves with the name, or null when cancelled. */
  let naming = null;
  function askName({ title, value, action, check }) {
    nameDialog.querySelector(`#${id}-name-dialog-title`).textContent = title;
    nameSave.textContent = action;
    nameInput.value = value; nameError.hidden = true;
    openDialog(nameDialog); nameInput.focus(); nameInput.select();
    return new Promise(resolve => { naming = { resolve, check }; });
  }
  nameDialog.addEventListener('close', () => { naming?.resolve(null); naming = null; });
  nameInput.addEventListener('input', () => { nameError.hidden = true; });
  nameDialog.querySelector(`#${id}-name-form`).addEventListener('submit', async event => {
    event.preventDefault();
    const problem = naming?.check?.(nameInput.value);
    if (problem) { nameError.textContent = problem; nameError.hidden = false; nameInput.focus(); return; }
    const value = nameInput.value, pending = naming; naming = null;
    nameDialog.close(); pending?.resolve(value);
  });
  const folderNameProblem = value => cleanFolderName(value) ? '' : 'Give the folder a name (a "/" cannot be part of it).';

  async function makeFolder() {
    if (!editable()) return;
    const name = await askName({ title: 'New folder', value: 'New folder', action: 'Create', check: folderNameProblem });
    if (name === null) return;
    const answer = await send([folderCommand('create', { path: joinPath(searching() ? '' : place.folder, cleanFolderName(name)) })]);
    if (answer) { const made = answer.results[0].path; active = `folder:${made}`; choice.set([active]); showChoice(); say(`Made the folder “${nameOf(made)}”.`); }
  }
  newFolder.addEventListener('click', makeFolder);

  async function rename(entry) {
    if (entry.kind !== 'folder') { source.rename?.(entry, { done: refresh }); return; }
    const name = await askName({ title: 'Rename folder', value: entry.name, action: 'Rename', check: folderNameProblem });
    if (name === null || cleanFolderName(name) === entry.name) return;
    const answer = await send([folderCommand('rename', { path: entry.path, name: cleanFolderName(name) })]);
    if (answer) {
      const to = answer.results[0].path;
      // Inside the folder that was renamed: stay there, under its new name.
      if (place.folder === entry.path || place.folder.startsWith(`${entry.path}/`)) { place = { ...place, folder: to + place.folder.slice(entry.path.length) }; history.replace(place); render(); }
      active = `folder:${to}`; choice.set([active]); showChoice();
      say(`Renamed to “${nameOf(to)}”.`);
    }
  }

  async function removeFolders(folders) {
    const commands = folders.map(entry => folderCommand('delete', { path: entry.path }));
    const inside = folders.some(entry => place.folder === entry.path || place.folder.startsWith(`${entry.path}/`));
    const answer = await send(commands);
    if (!answer) return;
    if (inside) go({ space: place.space, folder: parentOf(folders[0].path) });
    const where = parentOf(folders[0].path);
    say(folders.length === 1 ? `Deleted the folder “${folders[0].name}”. What it held is now in ${where ? `“${nameOf(where)}”` : 'the top level'}.` : `Deleted ${folders.length} folders. What they held moved up one level.`);
  }

  // ---- Move to ----
  let moving = [], target = '';
  function moveTo(chosen) {
    moving = chosen; target = null;
    const choices = folderChoices(tree(), source.topName?.(place.space) ?? 'Top level');
    moveList.replaceChildren(...choices.map(folder => {
      const allowed = canDropInto(chosen, folder.path);
      return h('div', { class: 'fm-move-option', role: 'option', 'aria-selected': 'false', 'aria-disabled': String(!allowed), dataset: { path: folder.path }, style: { '--depth': String(folder.depth) } },
        Icon(folder.depth ? 'folder' : 'folder-open'), h('span', {}, folder.name));
    }));
    moveDialog.querySelector(`#${id}-move-dialog-title`).textContent = `Move ${chosen.length === 1 ? `“${chosen[0].kind === 'folder' ? chosen[0].name : chosen[0].item.title}”` : plural(chosen.length, 'item')} to`;
    moveSave.disabled = true;
    openDialog(moveDialog); moveList.focus();
  }
  function pickTarget(option) {
    if (!option || option.getAttribute('aria-disabled') === 'true') return;
    target = option.dataset.path;
    for (const node of moveList.children) node.setAttribute('aria-selected', String(node === option));
    option.scrollIntoView({ block: 'nearest' });
    moveSave.disabled = false;
  }
  moveList.addEventListener('click', event => pickTarget(event.target.closest('.fm-move-option')));
  moveList.addEventListener('dblclick', event => { pickTarget(event.target.closest('.fm-move-option')); if (target !== null) moveSave.click(); });
  moveList.addEventListener('keydown', event => {
    const options = [...moveList.children].filter(node => node.getAttribute('aria-disabled') !== 'true');
    const at = options.findIndex(node => node.getAttribute('aria-selected') === 'true');
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); pickTarget(options[Math.max(0, Math.min(options.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)))] ?? options[0]); }
    else if (event.key === 'Enter' && target !== null) { event.preventDefault(); moveSave.click(); }
  });
  moveSave.addEventListener('click', async () => {
    if (target === null) return;
    moveDialog.close();
    const commands = dropCommands(scope(), moving.map(entry => ({ ...entry, from: entry.in })), { into: target });
    if (!commands.length) { say('They are in that folder already.'); return; }
    const name = target ? `“${nameOf(target)}”` : 'the top level';
    await send(commands, `Moved ${plural(moving.length, 'item')} to ${name}.`);
  });

  // ---- The right-click menu ----
  let menuFor = [];
  function openMenu(x, y, onEntry) {
    menuFor = onEntry ? chosenEntries() : [];
    const rows = [];
    const add = (key, text, icon, action, { danger = false, disabled = false } = {}) => rows.push({ key, text, icon, action, danger, disabled });
    if (menuFor.length) {
      const one = menuFor.length === 1 ? menuFor[0] : null;
      if (one?.kind === 'folder') add('open', 'Open', 'open', () => openEntry(one));
      for (const action of one?.kind === 'item' || menuFor.every(entry => entry.kind === 'item') ? source.itemMenu(menuFor.filter(entry => entry.kind === 'item'), place) : []) add(action.id, action.label, action.icon, action.run, action);
      if (editable()) {
        if (one?.kind === 'folder') add('rename', 'Rename', 'edit', () => rename(one));
        add('move', 'Move to…', 'folder', () => moveTo(menuFor));
        const folders = menuFor.filter(entry => entry.kind === 'folder');
        if (folders.length && folders.length === menuFor.length) add('delete-folder', folders.length === 1 ? 'Delete folder' : 'Delete folders', 'trash', () => removeFolders(folders), { danger: true });
      }
    } else if (editable()) {
      add('new-folder', 'New folder', 'folder-plus', makeFolder);
      for (const action of source.emptyMenu?.(place) ?? []) add(action.id, action.label, action.icon, action.run);
    }
    if (!rows.length) return;
    menu.replaceChildren(...rows.map(row => MenuItem({ icon: row.icon, danger: row.danger, disabled: row.disabled, dataset: { action: row.key } }, row.text)));
    menu.onclick = event => {
      const item = event.target.closest('[data-action]');
      const row = item && rows.find(entry => entry.key === item.dataset.action);
      if (!row) return;
      closeMenu(); row.action();
    };
    if (menu.matches(':popover-open')) menu.hidePopover();
    menu.showPopover();
    const width = menu.offsetWidth, height = menu.offsetHeight, inset = 8;
    menu.style.left = `${Math.max(inset, Math.min(x, innerWidth - width - inset))}px`;
    menu.style.top = `${y + height > innerHeight - inset ? Math.max(inset, y - height) : y}px`;
    menu.querySelector('.ui-menu-item:not(:disabled)')?.focus({ preventScroll: true });
  }
  function closeMenu(refocus = false) { if (menu.matches(':popover-open')) menu.hidePopover(); if (refocus) list.focus({ preventScroll: true }); }
  el.addEventListener('contextmenu', event => {
    if (!list.contains(event.target) && !content.contains(event.target)) return;
    event.preventDefault();
    const node = event.target.closest('.fm-entry');
    if (node && !choice.has(node.dataset.id)) { choice.set([node.dataset.id]); }
    if (node) active = node.dataset.id; else { choice.clear(); active = null; }
    showChoice();
    openMenu(event.clientX, event.clientY, Boolean(node));
  });
  document.addEventListener('pointerdown', event => { if (menu.matches(':popover-open') && !menu.contains(event.target)) closeMenu(); }, true);
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && menu.matches(':popover-open')) { event.preventDefault(); event.stopPropagation(); closeMenu(true); } }, true);

  // ---- Dragging: into a folder, a crumb or a list in the sidebar, or between two entries for a new order ----
  let dragged = false, ghost = null;
  function startDrag(event, node) {
    if (!editable()) return;
    const x = event.clientX, y = event.clientY, pointer = event.pointerId;
    const move = next => {
      if (next.pointerId !== pointer) return;
      if (!dragging) {
        if (Math.hypot(next.clientX - x, next.clientY - y) < DRAG_START) return;
        dragging = { entries: chosenEntries().length ? chosenEntries() : entries.filter(entry => entryId(entry) === node.dataset.id), drop: null };
        dragged = true;
        ghost = h('div', { class: 'fm-ghost', 'aria-hidden': 'true' }, Icon(dragging.entries[0].kind === 'folder' ? 'folder' : dragging.entries[0].item.icon ?? 'document'),
          h('span', {}, dragging.entries.length === 1 ? (dragging.entries[0].kind === 'folder' ? dragging.entries[0].name : dragging.entries[0].item.title) : plural(dragging.entries.length, 'item')));
        document.body.append(ghost);
        el.dataset.dragging = 'true';
      }
      ghost.style.transform = `translate(${next.clientX + 12}px, ${next.clientY + 12}px)`;
      dragging.drop = dropAt(next.clientX, next.clientY);
      showDrop(dragging.drop);
    };
    const end = async next => {
      if (next.pointerId !== pointer) return;
      removeEventListener('pointermove', move, true); removeEventListener('pointerup', end, true); removeEventListener('pointercancel', end, true);
      const drag = dragging; dragging = null;
      ghost?.remove(); ghost = null; delete el.dataset.dragging; showDrop(null);
      setTimeout(() => { dragged = false; });
      if (!drag || next.type === 'pointercancel' || !drag.drop) return;
      if (drag.drop.refuse) { say(drag.drop.refuse, { error: true }); return; }
      const commands = dropCommands(scope(), drag.entries.map(entry => ({ ...entry, from: entry.in })), drag.drop.target);
      if (!commands.length) return;
      const into = drag.drop.target.into;
      await send(commands, into !== undefined ? `Moved ${plural(drag.entries.length, 'item')} to ${into ? `“${nameOf(into)}”` : 'the top level'}.` : null);
    };
    addEventListener('pointermove', move, true); addEventListener('pointerup', end, true); addEventListener('pointercancel', end, true);
  }
  /** What is under the pointer: { target, node?, before?, refuse? } or null. */
  function dropAt(x, y) {
    const under = document.elementFromPoint(x, y), frame = el.closest('.os-window') ?? el;
    if (!under || !frame.contains(under)) return null;
    const carried = dragging.entries;
    const crumb = under.closest('.os-crumb, .fm-space');
    if (crumb) {
      const to = crumb.dataset.place ? JSON.parse(crumb.dataset.place) : { space: crumb.dataset.space, folder: '' };
      if (to.space !== place.space) return { node: crumb, refuse: source.refuseSpace?.(place.space, to.space) ?? 'They can only move inside this list.' };
      if (!canDropInto(carried, to.folder)) return null;
      return { node: crumb, crumb: true, target: { into: to.folder } };
    }
    const node = under.closest('.fm-entry');
    if (node) {
      const entry = entries.find(item => entryId(item) === node.dataset.id);
      if (!entry || carried.includes(entry)) return null;
      const box = node.getBoundingClientRect();
      const along = view === 'list' ? (y - box.top) / box.height : (x - box.left) / box.width;
      const edge = entry.kind === 'folder' ? (along < 0.25 ? 'before' : along > 0.75 ? 'after' : null) : (along < 0.5 ? 'before' : 'after');
      if (entry.kind === 'folder' && !edge) return canDropInto(carried, entry.path) ? { node, target: { into: entry.path } } : null;
      // A new order only in a folder as it is (a search mixes folders).
      if (searching()) return entry.kind === 'folder' && canDropInto(carried, entry.path) ? { node, target: { into: entry.path } } : null;
      const keys = entries.map(item => item.key), at = entries.indexOf(entry);
      const before = edge === 'before' ? entry.key : entries[at + 1]?.key ?? null;
      return { node, edge, target: { reorder: { folder: place.folder, keys, before } } };
    }
    if (content.contains(under) && !searching()) {
      // Past the last entry: to the end of this folder (or into it, for what comes from elsewhere).
      return { node: null, target: { reorder: { folder: place.folder, keys: entries.map(item => item.key), before: null } } };
    }
    return null;
  }
  function showDrop(drop) {
    for (const node of el.querySelectorAll('[data-drop]')) delete node.dataset.drop;
    line.hidden = true;
    if (!drop?.node) return;
    if (drop.refuse) { drop.node.dataset.drop = 'refuse'; return; }
    if (drop.target.into !== undefined) { drop.node.dataset.drop = 'into'; return; }
    const box = drop.node.getBoundingClientRect(), frame = content.getBoundingClientRect();
    line.hidden = false;
    line.dataset.axis = view === 'list' ? 'row' : 'column';
    if (view === 'list') Object.assign(line.style, { left: `${box.left - frame.left}px`, top: `${(drop.edge === 'before' ? box.top : box.bottom) - frame.top + content.scrollTop - 1}px`, width: `${box.width}px`, height: '' });
    else Object.assign(line.style, { left: `${(drop.edge === 'before' ? box.left - 6 : box.right + 4) - frame.left}px`, top: `${box.top - frame.top + content.scrollTop}px`, height: `${box.height}px`, width: '' });
  }

  // ---- Keeping in step with the project ----
  let version = null, timer = null;
  async function refresh() {
    await source.load();
    version = await source.version?.().catch(() => null) ?? version;
    // A folder that went away under you (an agent deleted it): go up to one that is still there.
    if (place.folder && !tree().folders.includes(place.folder)) {
      let up = place.folder;
      while (up && !tree().folders.includes(up)) up = parentOf(up);
      place = { ...place, folder: up }; history.replace(place);
    }
    if (!source.has?.(place.space)) { place = { ...source.start }; history.replace(place); }
    render();
  }
  async function poll() {
    if (document.hidden || dragging || nameDialog.open || moveDialog.open) return;
    const next = await source.version?.().catch(() => null);
    if (next && next !== version) { await refresh().catch(() => {}); }
  }
  timer = setInterval(poll, 1500);

  return {
    el, toolbar,
    focus() { (list.hidden ? search : list).focus({ preventScroll: true }); },
    refresh,
    render,
    close() { clearInterval(timer); nameDialog.remove(); moveDialog.remove(); menu.remove(); ghost?.remove(); },
    get place() { return place; },
    go,
  };
}
