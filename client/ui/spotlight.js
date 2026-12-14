import { h } from './dom.js';
import { Icon, Chevron } from './icons.js';
import { Input } from './field.js';
import { Button } from './button.js';
import { Checkbox } from './list.js';
import { Pill } from './content.js';
import { searchGroups, createSpotlightState, entryId, NO_RESULTS } from './spotlight-model.js';

const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** The matched part of a text, marked. */
export function marked(text, range) {
  if (!range) return [text];
  return [text.slice(0, range[0]), h('mark', {}, text.slice(range[0], range[1])), text.slice(range[1])];
}

/**
 * A search panel that floats above the toolbar (like macOS Spotlight) and adds
 * several of a list of items at once. No scrim: the canvas behind stays usable.
 *
 *   const spotlight = Spotlight({ id: 'add-pages', label: 'Add pages', trigger: button,
 *     groups: [{ id: 'production', label: 'Production' }],
 *     items: [{ id, group, title }],
 *     thumbnail: item => url, count: item => n, remaining: () => slots left,
 *     onAdd: ids => true | false, empty: node })
 *   document.body.append(spotlight)
 *
 * Several lists share one panel as tabs: pass `tabs` in place of groups and items.
 *   tabs: [{ id: 'pages', label: 'Pages', noun: ['page', 'pages'], groups, items, thumbnail, count, empty, banner, isNew, nested }]
 * An item with a `parent` is nested under that item: the parent's row has a pill that counts them (`nested` names
 * them, ['state', 'states']) and unfolds them, one level in. A query that finds a nested item unfolds its parent.
 * With an empty query, Right and Left unfold and fold the highlighted row.
 * Folders: a tab's `trees` (an object, or a function that returns one) sorts its items into folders that unfold in place,
 * as searchGroups in spotlight-model.js describes (a group id, or "states:<parent id>" for the items nested under one; an
 * item sits in a tree by its `key`, its id by default). A folder row is never selected or added: clicking it, or Enter or
 * Right and Left on it, folds it in and out. With a query, a row inside folders says which ones ("Auth / Login").
 * `isNew(id)`, when given, marks a row with a small "New" pill.
 * A tab may carry a banner, { text, action, onAction }: a line with one button, shown above that tab's list.
 * Pass a function that returns one (or null) when the banner can change while the page is open.
 * Small tabs sit under the divider below the search field and Tab moves between them. Each tab keeps
 * its own highlight and its own selection: a selection never follows you to
 * another tab, and it is still there when you come back. Enter adds from the tab
 * in view only, and onAdd gets that tab's id as its second argument.
 *
 * A query matches an item's title or a group's name. There is no footer: the keys are in the Guide. Up and Down move the
 * highlight, Shift with them selects a range, Enter adds the selection (or the
 * highlighted row), Escape clears the selection, then the query, then closes.
 * The query survives closing. Cmd or Ctrl+K opens and closes it.
 *   trigger     the button that opens it; it shows aria-expanded
 *   enabled     () => boolean; false stops the shortcut (a dialog is open, say)
 *   empty       what to show when `items` is empty
 *   noun        [one, many] of what the list holds, for its messages; ['page', 'pages'] by default
 *   onOpen, onClose
 *   onDrag      (ids, tabId, event) => boolean; a row pulled out of the panel past a few pixels
 *               starts a drag of it (or of the whole selection when the row is selected) and the
 *               panel closes. Return false to refuse it. The drag's own move and release events
 *               are the host's to follow.
 * The returned element has open(), close(), toggle() and refresh().
 */
export function Spotlight({ id, label, placeholder = 'Search', tabs, groups, items, thumbnail, count, empty, noun, remaining = () => Infinity, onAdd, onDrag, trigger, enabled = () => true, onOpen, onClose }) {
  // One pane per tab: its list, its rows, its own highlight and selection.
  const panes = (tabs ?? [{ id: 'items', label, groups, items, thumbnail, count, empty, noun }]).map(tab => ({
    count: () => 0, noun: ['page', 'pages'], nested: ['item', 'items'], ...tab, state: createSpotlightState(), rows: new Map(), folderRows: new Map(), entries: new Map(), unfolded: false, open: new Set(), folded: new Set(),
    order: tab.groups.flatMap(group => tab.items.filter(item => item.group === group.id)).map(item => item.id),
  }));
  const tabbed = panes.length > 1;
  let current = panes[0];
  let reachable = [], error = '', opened = false;

  const input = Input({ id: `${id}-search`, role: 'combobox', 'aria-label': label, 'aria-controls': `${id}-list`, 'aria-expanded': 'true', 'aria-autocomplete': 'list', autocomplete: 'off', spellcheck: 'false', placeholder, disabled: !tabbed && !current.items.length });
  // Shown at the end of the search row while something is selected: adds the selection, like Enter.
  const addButton = Button({ variant: 'primary', size: 'sm', tabIndex: -1, hidden: true }, 'Add to canvas');
  const notice = h('p', { class: 'ui-spotlight-notice', role: 'status', hidden: true });
  // A tab's own banner: one line and one action (the button never takes focus, like the tabs).
  const bannerText = h('span', {}), bannerAction = Button({ size: 'xs', tabIndex: -1 });
  const bannerEl = h('div', { class: 'ui-spotlight-banner', role: 'status', hidden: true }, bannerText, bannerAction);
  addButton.addEventListener('click', () => commit());
  const bannerOf = pane => typeof pane.banner === 'function' ? pane.banner() : pane.banner;
  bannerAction.addEventListener('click', () => bannerOf(current)?.onAction?.());
  // Shown while a search hides some selected pages: counts the ones the results do not show and unfolds to list them.
  const chosenBox = Checkbox({ label: 'Unselect the other selected items', checked: true, tabIndex: -1 });
  const chosenText = h('span', {});
  const chosenToggle = h('button', { type: 'button', class: 'ui-spotlight-chosen-toggle', tabIndex: -1, 'aria-expanded': 'false', 'aria-controls': `${id}-chosen` }, chosenText, Chevron());
  const chosenList = h('div', { id: `${id}-chosen`, class: 'ui-spotlight-chosen-list', hidden: true });
  const hiddenBar = h('div', { class: 'ui-spotlight-hidden', hidden: true }, h('div', { class: 'ui-spotlight-chosen-head' }, chosenBox, chosenToggle), chosenList);
  const list = h('div', { id: `${id}-list`, class: 'ui-spotlight-list', role: 'listbox', 'aria-multiselectable': 'true', 'aria-label': label });
  const emptyEl = h('div', { class: 'ui-spotlight-empty', role: 'status', hidden: true });
  // The tabs never take focus (it stays in the search field); each shows how many of its rows are selected.
  for (const pane of panes) {
    pane.tabCount = h('span', { class: 'ui-spotlight-tab-count', hidden: true });
    pane.tab = h('button', { type: 'button', role: 'tab', class: 'ui-spotlight-tab', id: `${id}-tab-${pane.id}`, tabIndex: -1, 'aria-selected': 'false', 'aria-controls': `${id}-list`, dataset: { tab: pane.id } }, pane.label, pane.tabCount);
  }
  const tabBar = h('div', { class: 'ui-spotlight-tabs', role: 'tablist', 'aria-label': label, hidden: !tabbed }, ...panes.map(pane => pane.tab));
  const root = h('div', { id, class: 'ui-spotlight', popover: 'manual', role: 'dialog', 'aria-label': label },
    h('div', { class: 'ui-spotlight-search' }, Icon('search'), input, addButton), tabBar, bannerEl, notice, hiddenBar, list, emptyEl);

  // One row per item, built once and moved as the query changes (so thumbnails do not reload).
  // A thumbnail is asked for only when its row is first shown.
  for (const pane of panes) pane.items.forEach((item, index) => {
    const url = pane.thumbnail?.(item);
    const image = url ? h('img', { src: url, alt: '', loading: 'lazy', decoding: 'async', draggable: false }) : null;
    image?.addEventListener('error', () => image.remove(), { once: true });
    const row = {
      item, title: h('span', { class: 'ui-spotlight-title' }), pill: Pill({ hidden: true, className: 'ui-spotlight-count' }), fresh: Pill({ hidden: true }, 'New'),
      check: Checkbox({ label: `Select ${item.title}`, tabIndex: -1, 'aria-hidden': 'true' }),
    };
    // A row with nested items: a pill that counts them and folds them in and out (it never takes focus, like the tabs).
    const nested = pane.items.filter(other => other.parent === item.id).length;
    if (nested) { row.foldText = h('span', {}); row.fold = h('button', { type: 'button', class: 'ui-pill ui-spotlight-nested', tabIndex: -1, 'aria-expanded': 'false' }, row.foldText, Chevron()); }
    row.el = h('div', { class: 'ui-row ui-spotlight-row', role: 'option', id: `${id}-option-${pane.id}-${index}`, dataset: { id: item.id, ...(item.parent ? { depth: '1' } : {}) } },
      row.check, h('span', { class: 'ui-spotlight-thumb', 'aria-hidden': 'true' }, image),
      h('span', { class: 'ui-spotlight-label' }, row.title, row.path = h('span', { class: 'ui-spotlight-path', hidden: true })), row.fresh, row.pill, ...(row.fold ? [row.fold] : []));
    pane.rows.set(item.id, row);
  });

  /** The row of a folder, made the first time it shows and kept (its key names the tree and the path). */
  function folderRow(pane, folder) {
    let row = pane.folderRows.get(folder.key);
    if (row) return row;
    row = { title: h('span', { class: 'ui-spotlight-title' }), count: h('span', { class: 'ui-spotlight-folder-count' }), chevron: Chevron() };
    row.el = h('div', { class: 'ui-row ui-spotlight-row ui-spotlight-folder', role: 'option', id: `${id}-folder-${pane.id}-${pane.folderRows.size}`, 'aria-selected': 'false', dataset: { id: folder.key, folder: 'true' } },
      h('span', { class: 'ui-spotlight-folder-chevron', 'aria-hidden': 'true' }, row.chevron), h('span', { class: 'ui-spotlight-thumb ui-spotlight-folder-icon', 'aria-hidden': 'true' }, Icon('folder-fill')),
      h('span', { class: 'ui-spotlight-label' }, row.title), row.count);
    pane.folderRows.set(folder.key, row);
    return row;
  }
  const treesOf = pane => (typeof pane.trees === 'function' ? pane.trees() : pane.trees) ?? {};
  const isFolder = key => typeof key === 'string' && key.startsWith('folder:');
  const depthOf = depth => String(Math.min(depth, 8));

  function message() {
    const left = remaining();
    if (error) return error;
    const [one, many] = current.noun;
    if (left <= 0) return `The canvas is full. Remove frames to add more ${many}.`;
    if (current.state.size > left) return `Only ${plural(left, `more ${one} fits`, `more ${many} fit`)}. Select fewer ${many}.`;
    return '';
  }

  /** Build the list of the tab in view for the current query. */
  function render() {
    const { groups, items, rows, count, empty, noun } = current;
    const query = input.value;
    if (!query.trim()) for (const pane of panes) pane.folded.clear();
    const results = searchGroups(groups, items, query, current.open, { trees: treesOf(current), folded: current.folded });
    current.entries = new Map(results.flatMap(group => group.items.map(entry => [entryId(entry), entry])));
    root.dataset.tab = current.id;
    const banner = bannerOf(current);
    bannerEl.hidden = !banner;
    if (banner) { bannerText.textContent = banner.text; bannerAction.textContent = banner.action; }
    for (const pane of panes) pane.tab.setAttribute('aria-selected', String(pane === current));
    list.setAttribute('aria-labelledby', current.tab.id);
    const full = remaining() <= 0;
    reachable = full ? [] : results.flatMap(group => group.items.map(entryId));
    list.replaceChildren(...results.map(({ group, range, items: found }) => h('div', { class: 'ui-spotlight-group', role: 'group', 'aria-labelledby': `${id}-group-${group.id}` },
      h('div', { id: `${id}-group-${group.id}`, class: 'ui-spotlight-heading' }, h('span', {}, ...marked(group.label, range)), h('span', { class: 'ui-spotlight-heading-count' }, String(found.filter(entry => entry.item && !entry.item.parent).length))),
      ...found.map(({ item, folder, range: at, open, children, depth, path, count: inside }) => {
        if (folder) {
          const row = folderRow(current, folder);
          row.title.replaceChildren(...marked(folder.name, at));
          row.count.textContent = String(inside);
          row.el.dataset.depth = depthOf(depth);
          row.el.setAttribute('aria-expanded', String(open));
          row.el.setAttribute('aria-label', `Folder ${folder.name}, ${plural(inside, current.noun[0], current.noun[1])}`);
          return row.el;
        }
        const row = rows.get(item.id);
        row.title.replaceChildren(...marked(item.title, at));
        row.el.dataset.depth = depthOf(depth);
        // With a query, a row in folders says which: the rows above it show them too, but a long list scrolls them away.
        // A nested item's path starts with its parent's ("Auth / Login / Error").
        const parent = item.parent ? current.entries.get(item.parent) : null;
        const full = [...(parent?.path ? parent.path.split('/') : []), ...(parent ? [parent.item.title] : []), ...(path ? path.split('/') : [])];
        row.path.hidden = !query.trim() || !full.length;
        row.path.textContent = full.join(' / ');
        // The pill counts the nested rows this search keeps; a search that keeps none hides it.
        if (row.fold) {
          row.fold.hidden = !children;
          row.foldText.textContent = children ? plural(children, current.nested[0], current.nested[1]) : '';
          row.fold.setAttribute('aria-expanded', String(open === true)); row.fold.setAttribute('aria-label', `${open ? 'Hide' : 'Show'} the ${current.nested[1]} of ${item.title}`);
        }
        return row.el;
      }))));
    for (const row of rows.values()) {
      const number = count(row.item.id);
      row.fresh.hidden = !current.isNew?.(row.item.id);
      row.pill.hidden = !number;
      // Just the number, in the accent colour; the words are for screen readers and the tooltip.
      row.pill.textContent = number ? String(number) : '';
      if (number) { row.pill.setAttribute('aria-label', `${number} on canvas`); row.pill.dataset.tooltip = `${number} on canvas`; }
      row.el.toggleAttribute('data-disabled', full);
      row.el.setAttribute('aria-disabled', String(full));
    }
    const none = items.length > 0 && !results.length;
    root.dataset.state = !items.length ? 'empty' : none ? 'none' : 'results';
    list.hidden = !results.length;
    emptyEl.hidden = !(none || !items.length);
    if (!items.length) emptyEl.replaceChildren(empty ?? `No ${noun[1]}`);
    else if (none) emptyEl.replaceChildren(h('strong', {}, NO_RESULTS.title), h('p', {}, NO_RESULTS.text));
    sync();
  }

  const visibleIds = () => [...current.rows.keys()].filter(key => list.contains(current.rows.get(key).el));

  /** Reflect the highlight and the selection on screen. */
  function sync(scroll = false) {
    const { state, rows, order, noun } = current;
    for (const pane of panes) { pane.tabCount.hidden = !pane.state.size; pane.tabCount.textContent = String(pane.state.size); }
    for (const [rowId, row] of rows) {
      const active = rowId === state.active && reachable.includes(rowId), chosen = state.selected.has(rowId);
      row.el.toggleAttribute('data-active', active);
      row.el.dataset.checked = String(chosen);
      row.el.setAttribute('aria-selected', String(chosen));
      row.check.setAttribute('aria-checked', String(chosen));
      if (active) { input.setAttribute('aria-activedescendant', row.el.id); if (scroll) row.el.scrollIntoView({ block: 'nearest' }); }
    }
    for (const [key, row] of current.folderRows) {
      const active = key === state.active && reachable.includes(key);
      row.el.toggleAttribute('data-active', active);
      if (active) { input.setAttribute('aria-activedescendant', row.el.id); if (scroll) row.el.scrollIntoView({ block: 'nearest' }); }
    }
    if (!reachable.includes(state.active)) input.removeAttribute('aria-activedescendant');
    const hiddenIds = state.hidden(visibleIds());
    hiddenBar.hidden = !hiddenIds.length;
    chosenText.textContent = plural(hiddenIds.length, `more selected ${noun[0]}`, `more selected ${noun[1]}`);
    chosenToggle.setAttribute('aria-expanded', String(current.unfolded));
    hiddenBar.dataset.open = String(current.unfolded);
    chosenList.hidden = !current.unfolded || !hiddenIds.length;
    if (!chosenList.hidden) {
      chosenList.replaceChildren(...order.filter(key => hiddenIds.includes(key)).map(key => h('div', { class: 'ui-spotlight-chosen-row', dataset: { id: key } },
        Checkbox({ label: `Unselect ${rows.get(key).item.title}`, checked: true, tabIndex: -1, 'aria-hidden': 'true' }), h('span', {}, rows.get(key).item.title))));
    }
    addButton.hidden = !state.size;
    const text = message();
    notice.hidden = !text; notice.textContent = text;
  }

  function commit(ids) {
    const { state, order } = current;
    if (!ids && !state.size && isFolder(state.active) && reachable.includes(state.active)) { fold(state.active); return; }
    const chosen = ids ?? (state.size ? order.filter(key => state.selected.has(key)) : state.active && reachable.includes(state.active) && !isFolder(state.active) ? [state.active] : []);
    if (!chosen.length || remaining() <= 0 || chosen.length > remaining()) { sync(); return; }
    if (onAdd(chosen, current.id) === false) { error = `Cannot add these ${current.noun[1]}. Remove frames or select fewer ${current.noun[1]}.`; sync(); return; }
    input.value = ''; state.clear();
    close();
  }

  function open() {
    if (opened) return;
    opened = true; error = '';
    onOpen?.();
    for (const menu of document.querySelectorAll('.ui-menu:popover-open')) menu.hidePopover();
    root.showPopover();
    trigger?.setAttribute('aria-expanded', 'true');
    render(); current.state.reset(reachable); sync(true);
    input.focus({ preventScroll: true }); input.select();
  }
  /** Show another tab. Its selection is as it was left; the query is shared. */
  function show(pane) {
    if (pane === current) return;
    current = pane; error = '';
    render(); current.state.keep(reachable); sync(true);
    list.scrollTop = 0;
    const active = current.rows.get(current.state.active);
    if (active && reachable.includes(current.state.active)) active.el.scrollIntoView({ block: 'nearest' });
  }
  function close() {
    if (!opened) return;
    opened = false; error = '';
    for (const pane of panes) pane.state.clear();
    root.hidePopover();
    trigger?.setAttribute('aria-expanded', 'false');
    onClose?.();
  }
  const toggle = () => (opened ? close() : open());
  /** Draws the list again (a tab's trees changed, say), keeping the highlight where it can. */
  const refresh = () => { if (!opened) return; render(); current.state.keep(reachable); sync(); };
  Object.assign(root, { open, close, toggle, refresh, showTab: tabId => { const pane = panes.find(item => item.id === tabId); if (pane) show(pane); } });
  tabBar.addEventListener('click', event => {
    const pane = panes.find(item => item.tab === event.target.closest('.ui-spotlight-tab'));
    if (pane) show(pane);
  });
  trigger?.setAttribute('aria-haspopup', 'dialog'); trigger?.setAttribute('aria-expanded', 'false'); trigger?.setAttribute('aria-controls', id);
  trigger?.addEventListener('click', toggle);

  input.addEventListener('input', () => { error = ''; for (const pane of panes) pane.folded.clear(); render(); current.state.reset(reachable); sync(true); });
  input.addEventListener('keydown', event => {
    if (event.isComposing) return;
    const key = event.key, mod = event.metaKey || event.ctrlKey, state = current.state;
    // Tab walks the tabs; focus never leaves the search field.
    if (key === 'Tab' && tabbed && !mod && !event.altKey) {
      event.preventDefault();
      show(panes[(panes.indexOf(current) + (event.shiftKey ? -1 : 1) + panes.length) % panes.length]);
      return;
    }
    if (key !== 'Enter') error = '';
    if (key === 'ArrowDown' || key === 'ArrowUp') { event.preventDefault(); state.move(reachable, key === 'ArrowDown' ? 1 : -1, event.shiftKey); state.only(rowId => !isFolder(rowId)); sync(true); }
    else if ((key === 'ArrowRight' || key === 'ArrowLeft') && !input.value && !mod && !event.shiftKey && state.active) {
      const entry = current.entries.get(state.active);
      if (!entry) return;
      event.preventDefault();
      // Left on a row inside a folder (or under a page) goes up to it; on an open one it folds it first.
      const up = entry.item ? (entry.path ? `folder:${entry.item.parent ? `states:${entry.item.parent}` : entry.item.group}:${entry.path}` : entry.item.parent ?? null)
        : entry.folder.path.includes('/') ? `folder:${entry.folder.tree}:${entry.folder.path.slice(0, entry.folder.path.lastIndexOf('/'))}` : entry.folder.tree.startsWith('states:') ? entry.folder.tree.slice('states:'.length) : null;
      const foldable = entry.folder || entry.children;
      if (key === 'ArrowRight') { if (foldable) fold(state.active, true); }
      else if (foldable && entry.open) fold(state.active, false);
      else if (up) { state.highlight(up); sync(true); }
    }
    else if ((key === 'Home' || key === 'End') && !mod) { event.preventDefault(); state.move(reachable, key.toLowerCase(), event.shiftKey); state.only(rowId => !isFolder(rowId)); sync(true); }
    else if (key === 'Enter') { event.preventDefault(); commit(); }
    else if (key === 'Escape') {
      event.preventDefault();
      if (state.size) { state.clear(); sync(); }
      else if (input.value) { input.value = ''; for (const pane of panes) pane.folded.clear(); render(); state.reset(reachable); sync(true); }
      else close();
    }
  });

  // Focus stays in the search field; a click never takes it away.
  root.addEventListener('pointerdown', event => { if (event.target !== input) event.preventDefault(); });
  const rowOf = event => event.target.closest?.('.ui-spotlight-row');
  // Only a real mouse move moves the highlight. Scrolling the list under a resting
  // pointer makes the browser fire pointermove too; that must not undo the arrow keys.
  let pointerX = -1, pointerY = -1;
  list.addEventListener('pointermove', event => {
    const moved = event.clientX !== pointerX || event.clientY !== pointerY;
    pointerX = event.clientX; pointerY = event.clientY;
    const row = rowOf(event);
    if (!moved || !row || row.hasAttribute('data-disabled') || row.dataset.id === current.state.active) return;
    current.state.highlight(row.dataset.id); sync();
  });
  // A press on a row that moves a few pixels is a drag out to the canvas, not a click.
  let press = null, dragged = false;
  list.addEventListener('pointerdown', event => {
    const row = rowOf(event);
    press = onDrag && event.button === 0 && row && !row.dataset.folder && !row.hasAttribute('data-disabled') && !event.target.closest('.ui-checkbox, .ui-spotlight-nested') ? { row, x: event.clientX, y: event.clientY } : null;
  });
  document.addEventListener('pointermove', event => {
    if (!press || Math.hypot(event.clientX - press.x, event.clientY - press.y) < 5) return;
    const rowId = press.row.dataset.id, { state, order } = current; press = null;
    const ids = state.selected.has(rowId) ? order.filter(key => state.selected.has(key)) : [rowId];
    if (ids.length > remaining()) return;
    if (onDrag(ids, current.id, event) === false) return;
    dragged = true; input.value = ''; state.clear(); close();
  });
  document.addEventListener('pointerup', () => { press = null; setTimeout(() => { dragged = false; }); });
  /** Folds a row's nested items in or out, keeping the highlight on a row that is still there. */
  function fold(rowId, open = !(current.entries.get(rowId)?.open ?? current.open.has(rowId))) {
    // With a query, what it unfolded folds through `folded`, forgotten when the query changes; without one, `open` is kept.
    if (input.value.trim()) { if (open) { current.folded.delete(rowId); current.open.add(rowId); } else current.folded.add(rowId); }
    else if (open) current.open.add(rowId); else current.open.delete(rowId);
    render(); current.state.keep(reachable); sync();
  }
  list.addEventListener('click', event => {
    if (dragged) return;
    const nestedPill = event.target.closest('.ui-spotlight-nested');
    if (nestedPill) { fold(nestedPill.closest('.ui-spotlight-row').dataset.id); return; }
    const row = rowOf(event);
    if (!row || row.hasAttribute('data-disabled')) return;
    error = '';
    const rowId = row.dataset.id, state = current.state;
    if (row.dataset.folder) { state.highlight(rowId); fold(rowId); return; }
    if (event.shiftKey) { state.rangeTo(reachable, rowId); state.only(key => !isFolder(key)); }
    else if (event.target.closest('.ui-checkbox') || state.size) state.toggle(rowId);
    else { commit([rowId]); return; }
    sync();
  });
  hiddenBar.addEventListener('click', event => {
    const chosen = event.target.closest('.ui-spotlight-chosen-row'), state = current.state;
    if (chosen) state.remove(chosen.dataset.id);
    else if (event.target.closest('.ui-checkbox')) state.unselectHidden(visibleIds());
    else current.unfolded = !current.unfolded;
    if (!state.hidden(visibleIds()).length) current.unfolded = false;
    sync();
  });

  // Outside the panel: a click closes it, and Cmd or Ctrl+K opens and closes it.
  document.addEventListener('pointerdown', event => {
    if (opened && !root.contains(event.target) && !trigger?.contains(event.target)) close();
  }, true);
  document.addEventListener('keydown', event => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'k') return;
    if (event.target !== input && event.target.closest?.(TYPING)) return;
    if (!opened && !enabled()) return;
    event.preventDefault();
    toggle();
  });
  return root;
}
