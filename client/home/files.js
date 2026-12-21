// One file window of the home screen, shared by the Canvas app and the Page Manager: Back and Forward, the path to where
// you are, a search through every folder, big pictures or a list, folders made, renamed, moved and deleted, and things
// dragged into folders or into a new order. What it lists and what opening one does come from its `source` (canvas-app.js,
// page-manager.js). Every change is a command (src/document/commands/folders.js), the same an agent runs.
// The logic without the DOM is in files-model.js.
import { h, Icon, Button, Input, SegmentedControl, Dialog, DialogBody, DialogFooter, Menu, MenuItem, openDialog, menuKeys } from '../ui/index.js';
import { marked } from '../ui/spotlight.js';
import { cleanFolderName, joinPath, nameOf, parentOf, treeKey } from '../folder-tree.js';
import { entriesAt, searchEntries, entryId, dropCommands, canDropInto, createHistory, createChoice, createUndo, stepIndex, folderChoices, marqueeHits, rowsAt, reopenAs } from './files-model.js';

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
 *   source.folderMeta(entry, space)  the line under a folder's name, in place of its item count (optional)
 *   source.children(item)          { space, tree, items } when the item unfolds in a list into rows of another list (a page's states), else null
 *   source.itemMenu(entries, place)  [{ id, label, icon, danger?, run() }] for chosen items (Open is added before them)
 *   source.emptyMenu(place)        [{ id, label, icon, run() }] for a right-click on the empty part of the list
 *   source.actionsFirst            toolbar buttons of its own that sit before New folder (Import)
 *   source.actions                 toolbar buttons of its own that sit after it (New canvas)
 *   source.editable()              false when there is no dev server: nothing can change
 *   source.notice()                a line above the list: text, or { text, action } with a button at its right
 *   source.empty(place, query)     what an empty list says
 *   source.spaces                  the sidebar: [{ id, label, icon, divider? }], or none; `divider` draws a line under that entry
 *   source.count(space)            the number at the right of a sidebar entry, when it is not the number of items (optional)
 *   source.panel(space, host)      a panel of its own that fills the window in place of the list for that space, or null
 *                                  ({ el, toolbar?, show(), hide(), search(query), invalidate(), focus(), close() }; `host.status(text)` sets the status bar;
 *                                  `toolbar` is a node the window puts left of its search field while the panel shows)
 *   source.searchStates            true: a search also finds the rows an item holds (a page's states), under the item that holds them
 *   source.close()                 called when the window closes (optional)
 *   source.version()               a cheap fingerprint; when it changes, the list loads again
 * Every change made here can be undone (Command-Z) and redone (Command-Shift-Z): a change of folders is set back as a whole
 * tree, refused when someone changed it since. The source adds steps of its own with `remember({ label, undo, redo })`.
 * defaultView ('grid' or 'list') is how it shows until the person picks the other one (kept in this browser under viewKey).
 */
export function FileBrowser({ id, label, source, run, say, viewKey, defaultView = 'grid' }) {
  let place = { ...source.start }, query = '', view = defaultView, entries = [], dragging = null;
  try { const kept = localStorage.getItem(viewKey); if (kept === 'list' || kept === 'grid') view = kept; } catch { /* a courtesy only */ }
  const history = createHistory(place, samePlace);
  const choice = createChoice();
  const steps = createUndo();

  // ---- The toolbar (in the window's title bar) ----
  const back = Button({ variant: 'ghost', icon: 'arrow-left', label: 'Back', tooltip: true, shortcut: 'mod+[', className: 'fm-nav' });
  const forward = Button({ variant: 'ghost', icon: 'arrow-right', label: 'Forward', tooltip: true, shortcut: 'mod+]', className: 'fm-nav' });
  const crumbs = h('ol', { class: 'os-crumbs', 'aria-label': 'Where you are' });
  const newFolder = Button({ variant: 'ghost', icon: 'folder-plus', label: 'New folder', tooltip: true, className: 'fm-new-folder' });
  const searchWrap = Input({ id: `${id}-search`, icon: 'search', type: 'search', placeholder: 'Search', 'aria-label': `Search ${label}`, autocomplete: 'off', spellcheck: false });
  const search = searchWrap.querySelector('input');
  const viewToggle = h('div', { class: 'fm-view', role: 'radiogroup', 'aria-label': 'Show as' },
    ...[['grid', 'grid', 'Big pictures'], ['list', 'list', 'List']].map(([value, icon, name]) => Button({ variant: 'ghost', icon, label: name, tooltip: true, role: 'radio', dataset: { value }, className: 'fm-view-option' })));
  const toolbar = h('div', { class: 'fm-toolbar' }, h('div', { class: 'fm-history' }, back, forward), crumbs, h('div', { class: 'fm-actions' }, ...(source.actionsFirst ?? []), newFolder, ...(source.actions ?? []), viewToggle), searchWrap);

  // ---- The list ----
  const notice = h('div', { class: 'fm-notice', role: 'status', hidden: true });
  const list = h('div', { class: 'fm-list', id: `${id}-list`, role: 'listbox', 'aria-multiselectable': 'true', 'aria-label': label, tabIndex: 0 });
  const empty = h('div', { class: 'fm-empty', hidden: true });
  const line = h('div', { class: 'fm-drop-line', hidden: true, 'aria-hidden': 'true' });
  const status = h('div', { class: 'fm-status', 'aria-live': 'polite' });
  const content = h('div', { class: 'fm-content' }, notice, list, empty, line);
  const sidebar = source.spaces ? h('nav', { class: 'fm-sidebar', 'aria-label': `${label} lists` },
    ...source.spaces.flatMap(space => [h('button', { type: 'button', class: 'fm-space', dataset: { space: space.id } }, Icon(space.icon), h('span', {}, space.label), h('span', { class: 'fm-space-count' })),
      ...(space.divider ? [h('hr', { class: 'fm-space-divider' })] : [])])) : null;
  const el = h('div', { class: 'fm', id, dataset: { view, sidebar: sidebar ? 'true' : 'false', panel: 'false' } }, ...(sidebar ? [sidebar] : []), h('div', { class: 'fm-main' }, content, status));
  // A space can draw a panel of its own in place of the list (the Product change log's All changes); it says its own status line.
  let shownPanel = null, panelStatus = '';
  const panelHost = { status(text) { panelStatus = text; if (shownPanel) status.textContent = text; } };

  // ---- Dialogs: Move to (a name is typed in place, see "Names") ----
  const moveList = h('div', { class: 'fm-move-list', role: 'listbox', 'aria-label': 'Folders', tabIndex: 0 });
  const moveSave = Button({ id: `${id}-move-save`, variant: 'primary', dataset: { align: 'end' } }, 'Move here');
  const moveDialog = Dialog({ id: `${id}-move-dialog`, title: 'Move to', size: 'fit', returnFocus: () => list },
    DialogBody({}, moveList), DialogFooter({}, Button({ onClick: () => moveDialog.close() }, 'Cancel'), moveSave));
  const menu = Menu({ id: `${id}-menu`, label: `${label} actions`, popover: 'manual', className: 'fm-menu' });
  menuKeys(menu, { onEscape: () => closeMenu(true) });
  document.body.append(moveDialog, menu);

  // ---- Drawing ----
  const editable = () => source.editable?.() !== false;
  const searching = () => Boolean(query.trim());
  const tree = () => source.tree(place.space);
  function compute() {
    const items = source.items(place.space);
    // In a list, folders unfold in place; big pictures and a search show one level (a search shows where each result is).
    // An item that has a list of its own (a page with states) unfolds in place too: its rows follow it, read only.
    const expand = item => {
      const inner = source.children?.(item);
      return inner && { ...inner, open: opened(inner.space), unfolded: opened(itemFolds(place.space)).has(item.key ?? item.id) };
    };
    // A search through pages can also find their states (a source that says so): the state, under the page that holds it.
    const inside = source.searchStates ? item => { const inner = source.children?.(item); return inner && { space: inner.space, items: inner.items }; } : null;
    entries = searching() ? searchEntries(tree(), items, query, inside) : view === 'list' ? rowsAt(tree(), items, place.folder, opened(), expand) : entriesAt(tree(), items, place.folder).map(entry => ({ ...entry, depth: 0, in: place.folder, under: [] }));
  }
  // Which folders are unfolded in the list, and which items (a page showing its states): kept in this browser, by list.
  const openKey = `${viewKey}:open`;
  let unfolded = {};
  try { unfolded = JSON.parse(localStorage.getItem(openKey)) ?? {}; } catch { unfolded = {}; }
  const itemFolds = space => `${space}#items`;
  const opened = (space = place.space) => new Set(unfolded[space] ?? []);
  function setOpened(set, space = place.space) {
    unfolded = { ...unfolded, [space]: [...set] };
    try { localStorage.setItem(openKey, JSON.stringify(unfolded)); } catch { /* a courtesy only */ }
  }
  const unfoldable = () => view === 'list' && !searching();
  /** Folders and items that hold rows fold: which set remembers it, and under what. */
  const foldOf = entry => entry.kind === 'folder' ? { space: entry.space ?? place.space, key: entry.path } : { space: itemFolds(place.space), key: entry.key };
  const foldable = entry => entry.kind === 'folder' || Boolean(entry.foldable);
  const isUnfolded = entry => { const { space, key } = foldOf(entry); return opened(space).has(key); };
  function toggleFold(entry, open = !isUnfolded(entry)) {
    const { space, key } = foldOf(entry), set = opened(space);
    if (open) set.add(key); else set.delete(key);
    setOpened(set, space);
    // A row inside something that folds up cannot stay chosen: what folds takes its place.
    const id = entryId(entry);
    if (!open) { const gone = entries.filter(row => row.under?.includes(id)).map(entryId); if (gone.some(row => choice.has(row) || row === active)) { choice.set([...[...choice.ids].filter(row => !gone.includes(row)), id]); if (gone.includes(active)) active = id; } }
    render();
  }
  const ids = () => entries.map(entryId);
  const chosenEntries = () => entries.filter(entry => choice.has(entryId(entry)));

  function tile(entry) {
    const key = entryId(entry), folder = entry.kind === 'folder', item = entry.item;
    const picture = folder ? h('span', { class: 'fm-icon fm-folder-icon' }, Icon('folder-fill'))
      : item.thumbnail ? h('span', { class: 'fm-thumb' }, image(item)) : h('span', { class: 'fm-icon' }, Icon(item.icon ?? 'document'));
    const name = folder ? entry.name : item.title;
    const meta = folder ? (source.folderMeta ? source.folderMeta(entry, entry.space ?? place.space) : plural(entry.count, 'item')) : item.meta ?? '';
    const where = searching() && (entry.in || entry.of) ? h('span', { class: 'fm-where' }, entry.in ? entry.in.split('/').join(' / ') : entry.of) : null;
    // The badge has a place of its own on every row, empty or not, so the columns of a list line up.
    const badge = !folder && item.badge ? h('span', { class: 'fm-badge', dataset: { tooltip: item.badge.tooltip ?? '' } }, Icon(item.badge.icon), h('span', {}, item.badge.text)) : null;
    // In a list every row has a place at its left for the fold arrow, a folder's own or an empty one, and a row inside a folder sits further in.
    const folds = unfoldable() && foldable(entry), open = folds && isUnfolded(entry);
    const twisty = unfoldable() ? h('span', { class: 'fm-twisty', dataset: { depth: String(entry.depth ?? 0) }, 'aria-hidden': 'true' },
      ...(folds ? [Icon(open ? 'chevron-up' : 'chevron-down')] : [])) : null;
    twisty?.style.setProperty('--depth', String(entry.depth ?? 0));
    if (twisty && folds) twisty.dataset.fold = open ? 'open' : 'closed';
    return h('div', { class: 'fm-entry', role: 'option', id: `${id}-entry-${entries.indexOf(entry)}`, dataset: { id: key, kind: entry.kind, ...(entry.readonly ? { readonly: '' } : {}), ...(searching() && entry.depth ? { nested: '' } : {}) }, 'aria-selected': String(choice.has(key)), 'aria-label': `${folder ? 'Folder ' : ''}${name}`, ...(folds ? { 'aria-expanded': String(open) } : {}) },
      ...(twisty ? [twisty] : []),
      picture,
      h('span', { class: 'fm-text' }, h('span', { class: 'fm-name' }, ...(editing?.key === key ? [editing.input] : marked(name, entry.range))), where, h('span', { class: 'fm-meta' }, meta)),
      h('span', { class: 'fm-badge-slot' }, badge));
  }
  function image(item) {
    const img = h('img', { src: item.thumbnail, alt: '', loading: 'lazy', decoding: 'async', draggable: false });
    img.addEventListener('error', () => img.replaceWith(Icon(item.icon ?? 'document')), { once: true });
    return img;
  }
  let active = null, editing = null, drawing = false;
  function render() {
    compute();
    choice.keep(ids());
    if (active && !ids().includes(active)) active = null;
    el.dataset.view = view;
    for (const option of viewToggle.querySelectorAll('[role="radio"]')) option.setAttribute('aria-checked', String(option.dataset.value === view));
    back.disabled = !history.canBack; forward.disabled = !history.canForward;
    newFolder.hidden = !editable();
    for (const button of [...(source.actionsFirst ?? []), ...(source.actions ?? [])]) button.disabled = !editable();
    // The path: each folder on it opens it, and takes a drop.
    const path = source.crumbs(place);
    crumbs.replaceChildren(...path.map((crumb, index) => h('li', {}, ...(index ? [Icon('chevron-right', { className: 'os-crumb-sep' })] : []), h('button', { type: 'button', class: 'os-crumb', dataset: { place: JSON.stringify(crumb.place) }, 'aria-current': index === path.length - 1 ? 'location' : undefined }, crumb.label))));
    if (sidebar) for (const button of sidebar.querySelectorAll('.fm-space')) {
      const mine = button.dataset.space === place.space || place.space.startsWith('states:') && source.spaceOf?.(place.space) === button.dataset.space;
      button.toggleAttribute('data-current', mine); button.setAttribute('aria-current', mine ? 'page' : 'false');
      button.querySelector('.fm-space-count').textContent = String(source.count?.(button.dataset.space) ?? source.items(button.dataset.space).length);
    }
    const panel = source.panel?.(place.space, panelHost) ?? null;
    if (panel !== shownPanel) {
      shownPanel?.hide(); shownPanel?.toolbar?.remove();
      shownPanel = panel;
      if (panel) {
        if (panel.el.parentElement !== content) content.insertBefore(panel.el, list);
        if (panel.toolbar) toolbar.insertBefore(panel.toolbar, searchWrap);
        panel.show();
      }
    }
    el.dataset.panel = String(Boolean(panel));
    // A panel has no big pictures or list to switch between.
    viewToggle.toggleAttribute('data-off', Boolean(panel));
    panel?.search(query);
    const note = source.notice?.();
    // A notice is text, or { text, action } with a node (a button) at its right.
    notice.hidden = !note; notice.replaceChildren(...(note ? [typeof note === 'string' ? note : h('span', { class: 'fm-notice-text' }, note.text), ...(note.action ? [note.action] : [])] : []));
    drawing = true;
    list.replaceChildren(...entries.map(tile));
    drawing = false;
    list.hidden = Boolean(shownPanel) || !entries.length;
    empty.hidden = Boolean(shownPanel) || Boolean(entries.length);
    if (!entries.length && !shownPanel) empty.replaceChildren(...[].concat(source.empty(place, query)));
    list.setAttribute('aria-label', `${label}: ${path.map(crumb => crumb.label).join(' / ')}`);
    showChoice();
    if (editing) { if (entries.some(entry => entryId(entry) === editing.key)) { if (document.activeElement !== editing.input && !editing.busy) editing.input.focus({ preventScroll: true }); } else editing = null; }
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
    status.textContent = shownPanel ? panelStatus : searching() ? `${plural(count, 'result')}${picked ? `, ${picked} chosen` : ''}` : `${plural(count, 'item')}${picked ? `, ${picked} chosen` : ''}`;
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
    if (entry.kind === 'folder') { go({ space: entry.space ?? place.space, folder: entry.path }); return; }
    const next = source.open(entry, place, { newTab });
    if (next) go(next);
  }

  // ---- Choosing ----
  // A picture is never dragged by the browser itself: the drag below carries a small label, the same for every file.
  el.addEventListener('dragstart', event => event.preventDefault());
  list.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.target.closest('.fm-rename') || event.target.closest('.fm-twisty[data-fold]')) return;
    const node = event.target.closest('.fm-entry');
    const modifiers = { add: event.metaKey || event.ctrlKey, range: event.shiftKey };
    if (!node) { if (!modifiers.add && !modifiers.range) { choice.clear(); active = null; showChoice(); } return; }
    choice.press(ids(), node.dataset.id, modifiers);
    active = node.dataset.id;
    showChoice();
    // What is shown inside another list (the states of a page) is looked at and opened here, never dragged.
    if (!node.hasAttribute('data-readonly')) startDrag(event, node);
  });
  list.addEventListener('click', event => {
    // The fold arrow only folds or unfolds: the folder is not chosen, and nothing else happens.
    const twisty = event.target.closest('.fm-twisty[data-fold]');
    if (twisty) { event.stopPropagation(); const entry = entries.find(item => entryId(item) === twisty.closest('.fm-entry').dataset.id); if (entry) toggleFold(entry); return; }
    const node = event.target.closest('.fm-entry');
    if (!node || dragged || event.metaKey || event.ctrlKey || event.shiftKey) return;
    // A plain click on one of several chosen: only that one stays chosen (once it is clear no drag began).
    if (choice.ids.size > 1) { choice.click(ids(), node.dataset.id); showChoice(); }
  });
  list.addEventListener('dblclick', event => {
    if (event.target.closest('.fm-rename') || event.target.closest('.fm-twisty[data-fold]')) return;
    const node = event.target.closest('.fm-entry');
    if (!node || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const entry = entries.find(item => entryId(item) === node.dataset.id);
    if (entry) openEntry(entry);
  });

  // ---- Drag select: press on bare space and drag a box; what it touches is chosen (Shift or Command keeps what was chosen) ----
  let boxing = null;
  list.parentElement.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.pointerType === 'touch' || event.target.closest('.fm-entry, button, a, input')) return;
    const area = list.parentElement, bounds = () => area.getBoundingClientRect();
    const keep = event.metaKey || event.ctrlKey || event.shiftKey ? [...choice.ids] : [];
    const at = point => ({ x: point.clientX - bounds().left + area.scrollLeft, y: point.clientY - bounds().top + area.scrollTop });
    const start = at(event), pointer = event.pointerId;
    let latest = event, shown = null, frame = 0;
    list.focus({ preventScroll: true });
    event.preventDefault();
    // A press on bare space (no Shift or Command) lets go of what was chosen, even if no box follows.
    if (!keep.length && choice.ids.size) { choice.clear(); active = null; showChoice(); }
    const update = () => {
      const edge = 28, box = bounds();
      // Near the top or bottom edge the list scrolls on, so a box can reach what is out of sight.
      if (boxing) { if (latest.clientY < box.top + edge) area.scrollTop -= 12; else if (latest.clientY > box.bottom - edge) area.scrollTop += 12; }
      const now = at(latest);
      if (!boxing) {
        if (Math.hypot(now.x - start.x, now.y - start.y) < DRAG_START) return;
        shown = h('div', { class: 'fm-marquee', 'aria-hidden': 'true' });
        area.append(shown);
        boxing = true; dragged = true;
      }
      Object.assign(shown.style, { left: `${Math.min(start.x, now.x)}px`, top: `${Math.min(start.y, now.y)}px`, width: `${Math.abs(now.x - start.x)}px`, height: `${Math.abs(now.y - start.y)}px` });
      const origin = bounds();
      const hits = marqueeHits(start, now, [...list.children].map(node => {
        const rect = node.getBoundingClientRect();
        return { id: node.dataset.id, left: rect.left - origin.left + area.scrollLeft, right: rect.right - origin.left + area.scrollLeft, top: rect.top - origin.top + area.scrollTop, bottom: rect.bottom - origin.top + area.scrollTop };
      }));
      choice.set([...new Set([...keep, ...hits])]);
      active = null;
      showChoice();
    };
    const move = next => { if (next.pointerId !== pointer) return; latest = next; if (!boxing) update(); };
    const begin = () => { if (boxing) { removeEventListener('pointermove', begin, true); frame = requestAnimationFrame(tick); } };
    const tick = () => { if (!boxing) return; update(); frame = requestAnimationFrame(tick); };
    const end = next => {
      if (next.pointerId !== pointer) return;
      removeEventListener('pointermove', move, true); removeEventListener('pointermove', begin, true); removeEventListener('pointerup', end, true); removeEventListener('pointercancel', end, true);
      cancelAnimationFrame(frame);
      if (boxing) update();
      shown?.remove(); boxing = null;
      setTimeout(() => { dragged = false; });
      const chosen = ids().filter(id => choice.has(id));
      active = chosen.at(-1) ?? null;
      showChoice();
    };
    addEventListener('pointermove', move, true); addEventListener('pointerup', end, true); addEventListener('pointercancel', end, true);
    // Once the box has begun a frame loop keeps it going: it follows the pointer even when it rests at an edge, and scrolls.
    addEventListener('pointermove', begin, true);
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
    // In a list, Right unfolds a folder and Left folds it (or goes to the folder a row is in); anywhere else the arrows move.
    if (unfoldable() && (event.key === 'ArrowRight' || event.key === 'ArrowLeft') && !mod && !event.shiftKey) {
      const entry = entries.find(item => entryId(item) === active);
      const open = Boolean(entry && foldable(entry) && isUnfolded(entry));
      if (entry && foldable(entry) && event.key === 'ArrowRight' && !open) { event.preventDefault(); toggleFold(entry, true); return; }
      if (entry && event.key === 'ArrowLeft') {
        if (open) { event.preventDefault(); toggleFold(entry, false); return; }
        // Left on a row inside something goes to the row it sits in.
        const parent = entry.under?.at(-1);
        if (parent) { event.preventDefault(); active = parent; choice.set([active]); showChoice(); return; }
      }
    }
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
    else if (event.key === 'F2' && editable()) { const [entry] = chosenEntries(); if (entry && !entry.readonly) { event.preventDefault(); rename(entry); } }
    else if ((event.key === 'Delete' || event.key === 'Backspace') && editable()) {
      const folders = chosenEntries().filter(entry => entry.kind === 'folder' && !entry.readonly);
      if (folders.length && folders.length === choice.ids.size) { event.preventDefault(); removeFolders(folders); }
    } else if (event.key === 'Escape' && choice.ids.size) { event.preventDefault(); choice.clear(); showChoice(); }
    else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault();
      const node = active && list.querySelector(`[data-id="${CSS.escape(active)}"]`);
      const box = (node ?? list).getBoundingClientRect();
      openMenu(box.left + 24, box.top + 24, Boolean(node));
    }
  }
  // The focus ring on the list shows after the keyboard (Tab, or the arrow keys, Home and End), never after a mouse press or a drag select.
  el.addEventListener('keydown', event => { if (['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) el.dataset.keyboard = ''; }, true);
  el.addEventListener('pointerdown', () => { delete el.dataset.keyboard; }, true);
  el.addEventListener('keydown', onKey);
  toolbar.addEventListener('keydown', onKey);
  function upOne() {
    if (searching()) return;
    if (place.folder) go({ space: place.space, folder: parentOf(place.folder) });
    else { const path = source.crumbs(place); if (path.length > 1) go(path.at(-2).place); }
  }

  // ---- Commands ----
  // A change of folders is kept as the tree before and after it, so Undo sets the old tree back (refused when it changed since).
  const LABELS = { create: 'the new folder', rename: 'the rename', move: 'the move', put: 'the move', order: 'the new order', delete: 'the folder delete' };
  async function send(commands, done) {
    if (!commands.length) return true;
    const at = { ...place }, { group, args } = source.scope(at.space), before = source.tree(at.space);
    try {
      const answer = await run(commands);
      await refresh();
      const after = source.tree(at.space);
      if (treeKey(before) !== treeKey(after)) {
        const set = (tree, expect) => run([{ command: `${group}.set`, ...args, tree, expect }]);
        // A drop is a put and an order together: it is still "the move".
        const kinds = new Set(commands.map(entry => entry.command.split('.').pop()));
        const label = kinds.has('delete') ? LABELS.delete : kinds.size === 1 ? LABELS[[...kinds][0]] ?? 'the change' : 'the move';
        remember({ label, place: at, undo: () => set(before, after), redo: () => set(after, before) });
      }
      if (done) say(typeof done === 'function' ? done(answer) : done);
      return answer;
    } catch (error) { say(error.message, { error: true }); await refresh().catch(() => {}); return false; }
  }

  // ---- Undo, Redo ----
  /** Adds a step: `undo()` and `redo()` run its commands and throw when they cannot (a change since); `label` says what it was. */
  function remember({ label, undo, redo, place: at = place }) { steps.push({ label, undo, redo, place: { ...at } }); }
  let stepping = false;
  async function step(direction) {
    if (stepping || !editable()) return;
    const next = steps.take(direction);
    if (!next) { say(direction === 'undo' ? 'Nothing to undo.' : 'Nothing to redo.'); return; }
    stepping = true;
    try {
      // The change was made in another list of this window: go there, so you see it come back.
      if (next.place.space !== place.space && source.has?.(next.place.space)) go(next.place);
      await next[direction]();
      steps.done(next, direction);
      await refresh();
      say(`${direction === 'undo' ? 'Undid' : 'Redid'} ${next.label}.`);
    } catch (error) {
      // What is on disk is not what the step remembers any more: older steps would not fit either.
      steps.clear();
      say(error.message, { error: true });
      await refresh().catch(() => {});
    } finally { stepping = false; }
  }
  const scope = () => source.scope(place.space);
  const folderCommand = (name, args) => ({ command: `${scope().group}.${name}`, ...scope().args, ...args });

  // ---- Names: typed in place ----
  const folderNameProblem = value => cleanFolderName(value) ? '' : 'Give the folder a name (a "/" cannot be part of it).';

  /**
   * Turns the name of `entry` into a field you type in, right where it is. Enter (or leaving the field) saves it, Escape
   * puts the old name back. `check(name)` returns a problem to show (and keep editing) or ''; `save(name)` does the work.
   */
  function edit(entry, { value, check, save }) {
    stopEditing();
    const key = entryId(entry);
    const input = h('input', { class: 'fm-rename', type: 'text', maxlength: 100, value, autocomplete: 'off', spellcheck: false, 'aria-label': 'Name' });
    editing = { key, input, busy: false };
    const finish = async ({ keep }) => {
      if (!editing || editing.input !== input || editing.busy) return;
      const name = input.value.trim();
      if (!keep || name === value) { stopEditing(); return; }
      const problem = check(name);
      if (problem) { if (keep === 'enter') { say(problem, { error: true }); input.focus(); } else stopEditing(); return; }
      editing.busy = true; input.disabled = true;
      try { await save(name); } finally { if (editing?.input === input) stopEditing(); }
    };
    input.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.key === 'Enter') { event.preventDefault(); finish({ keep: 'enter' }); }
      else if (event.key === 'Escape') { event.preventDefault(); finish({ keep: false }); }
    });
    input.addEventListener('blur', () => { if (!drawing && !editing?.busy) finish({ keep: 'blur' }); });
    active = key; choice.set([key]);
    render();
    input.focus({ preventScroll: true }); input.select();
  }
  function stopEditing() {
    if (!editing) return;
    const hadFocus = document.activeElement === editing.input;
    editing = null;
    render();
    if (hadFocus) list.focus({ preventScroll: true });
  }

  async function makeFolder() {
    if (!editable()) return;
    // A search lists only what it finds, so a folder made under it would not show: the search ends first, and the folder is made where you are.
    if (searching()) { query = ''; search.value = ''; active = null; choice.clear(); render(); }
    const answer = await send([folderCommand('create', { path: joinPath(place.folder, 'New folder') })]);
    if (!answer) return;
    // The folder is there with a name of its own; the name is already open to type over.
    const made = answer.results[0].path, entry = entries.find(item => entryId(item) === `folder:${made}`);
    if (entry) renameFolder(entry); else { active = `folder:${made}`; choice.set([active]); showChoice(); }
  }
  newFolder.addEventListener('click', makeFolder);

  function renameFolder(entry) {
    edit(entry, { value: entry.name, check: folderNameProblem, save: async name => {
      const answer = await send([folderCommand('rename', { path: entry.path, name: cleanFolderName(name) })]);
      if (!answer) return;
      const to = answer.results[0].path;
      setOpened(reopenAs(opened(), entry.path, to));
      // Inside the folder that was renamed: stay there, under its new name.
      if (place.folder === entry.path || place.folder.startsWith(`${entry.path}/`)) { place = { ...place, folder: to + place.folder.slice(entry.path.length) }; history.replace(place); render(); }
      active = `folder:${to}`; choice.set([active]); showChoice();
      say(`Renamed to “${nameOf(to)}”.`);
    } });
  }
  function rename(entry) {
    if (entry.kind === 'folder') renameFolder(entry);
    else source.rename?.(entry, { edit });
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
      // Rows shown inside another list cannot be renamed, moved or deleted from here.
      if (editable() && !menuFor.some(entry => entry.readonly)) {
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
    if (event.target.closest('.fm-rename')) return;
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
        const carried = chosenEntries().filter(entry => !entry.readonly);
        dragging = { entries: carried.length ? carried : entries.filter(entry => entryId(entry) === node.dataset.id), drop: null };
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
    // In a list the line is always there, at the level the pointer picks (see levelDrop).
    if (view === 'list' && !searching() && content.contains(under)) return levelDrop(x, y, carried);
    const node = under.closest('.fm-entry');
    if (node) {
      const entry = entries.find(item => entryId(item) === node.dataset.id);
      if (!entry || entry.readonly || carried.includes(entry)) return null;
      const box = node.getBoundingClientRect();
      const along = view === 'list' ? (y - box.top) / box.height : (x - box.left) / box.width;
      let edge = entry.kind === 'folder' ? (along < 0.25 ? 'before' : along > 0.75 ? 'after' : null) : (along < 0.5 ? 'before' : 'after');
      // The bottom of a folder that is unfolded is its own inside, not the place after it: its rows are right below.
      if (edge === 'after' && foldable(entry) && unfoldable() && isUnfolded(entry)) edge = entry.kind === 'folder' ? null : 'skip';
      if (edge === 'skip') return null;
      if (entry.kind === 'folder' && !edge) return canDropInto(carried, entry.path) ? { node, target: { into: entry.path } } : null;
      // A new order only in a folder as it is (a search mixes folders).
      if (searching()) return entry.kind === 'folder' && canDropInto(carried, entry.path) ? { node, target: { into: entry.path } } : null;
      // A new order among the rows of the same folder: a row inside an unfolded folder is ordered there, not at the top.
      if (!canDropInto(carried, entry.in)) return null;
      const siblings = entries.filter(item => !item.space && item.in === entry.in), keys = siblings.map(item => item.key), at = siblings.indexOf(entry);
      const before = edge === 'before' ? entry.key : siblings[at + 1]?.key ?? null;
      return { node, edge, target: { reorder: { folder: entry.in, keys, before } } };
    }
    if (content.contains(under) && !searching()) {
      // Past the last entry: to the end of this folder (or into it, for what comes from elsewhere).
      return { node: null, target: { reorder: { folder: place.folder, keys: entries.filter(item => !item.space && item.in === place.folder).map(item => item.key), before: null } } };
    }
    return null;
  }
  /**
   * A drop in a list, like the Layers and Boards sections: the pointer picks a gap between two rows, and how far right it is
   * picks the level of the gap (inside the folder above, or one folder out, or two). The middle of a folder row drops into it.
   * Rows that are moving do not count, and the rows of another list shown under a page (its states) belong to that page, so
   * a gap among them is the gap after the page. Returns { node?, target, line? } where line = { x, y, right } is where it draws.
   */
  const NEST = 20;
  function levelDrop(x, y, carried) {
    const nodes = new Map([...list.children].map(node => [node.dataset.id, node]));
    const byId = new Map(entries.map(entry => [entryId(entry), entry]));
    const carriedIds = new Set(carried.map(entryId));
    const moves = entry => carriedIds.has(entryId(entry)) || entry.under.some(id => carriedIds.has(id));
    const logical = entries.filter(entry => !entry.readonly && !moves(entry));
    const rect = entry => nodes.get(entryId(entry)).getBoundingClientRect();
    // The bottom of a row with the rows of another list under it.
    const ownerOf = row => byId.get([...row.under].reverse().find(id => !byId.get(id)?.readonly));
    const blockBottom = entry => { let bottom = rect(entry).bottom; for (const other of entries) if (other.readonly && ownerOf(other) === entry) bottom = Math.max(bottom, rect(other).bottom); return bottom; };
    const here = [...list.children].length ? list.getBoundingClientRect() : content.getBoundingClientRect();
    const first = entries[0] && nodes.get(entryId(entries[0]))?.querySelector('.fm-twisty');
    const base = first ? first.getBoundingClientRect().left : here.left;
    const keysIn = folder => entries.filter(entry => !entry.space && entry.in === folder).map(entry => entry.key);
    let gap = logical.length;
    for (const [index, entry] of logical.entries()) {
      const box = rect(entry);
      if (y >= blockBottom(entry)) continue;
      if (entry.kind === 'folder' && y > box.top + box.height / 4 && y < box.bottom - box.height / 4) {
        const node = nodes.get(entryId(entry));
        return canDropInto(carried, entry.path) ? { node, target: { into: entry.path } } : null;
      }
      gap = y < box.top + box.height / 2 ? index : index + 1;
      break;
    }
    const above = logical[gap - 1], below = logical[gap];
    const emptyOpen = above?.kind === 'folder' && isUnfolded(above) && !logical.some(entry => entry.in === above.path);
    const min = below ? below.depth : 0, max = Math.max(min, above ? above.depth + (emptyOpen ? 1 : 0) : 0);
    const depth = Math.min(max, Math.max(min, Math.floor((x - base) / NEST)));
    let folder = place.folder, before = null;
    if (below && below.depth === depth) { folder = below.in; before = below.key; }
    else if (above && depth === above.depth + 1) { folder = above.path; }
    else {
      let at = above;
      while (at && at.depth > depth) at = byId.get(at.under.at(-1));
      if (at) folder = at.in;
    }
    if (!canDropInto(carried, folder)) return null;
    const top = above ? blockBottom(above) : below ? rect(below).top : here.top;
    return { target: { reorder: { folder, keys: keysIn(folder), before } }, line: { x: base + depth * NEST, y: top, right: here.right } };
  }
  function showDrop(drop) {
    for (const node of el.querySelectorAll('[data-drop]')) delete node.dataset.drop;
    line.hidden = true;
    if (drop?.line) {
      const frame = content.getBoundingClientRect();
      line.hidden = false; line.dataset.axis = 'row';
      Object.assign(line.style, { left: `${drop.line.x - frame.left}px`, top: `${drop.line.y - frame.top + content.scrollTop - 1}px`, width: `${Math.max(24, drop.line.right - drop.line.x)}px`, height: '' });
      return;
    }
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
    if (document.hidden || dragging || boxing || editing || moveDialog.open) return;
    const next = await source.version?.().catch(() => null);
    if (next && next !== version) { await refresh().catch(() => {}); }
  }
  timer = setInterval(poll, 1500);

  return {
    el, toolbar,
    focus() { if (shownPanel) shownPanel.focus(); else (list.hidden ? search : list).focus({ preventScroll: true }); },
    refresh,
    render,
    rename,
    remember,
    /** Undo ('undo') or Redo ('redo') the last change made in this window. The home screen sends Command-Z here. */
    step,
    close() { clearInterval(timer); moveDialog.remove(); menu.remove(); ghost?.remove(); shownPanel?.hide(); source.close?.(); },
    get place() { return place; },
    go,
  };
}
