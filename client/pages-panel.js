// The Pages section of the top left panel: every page of this canvas, in folders that are real folders in the project (the dev
// server writes them, see src/pages.js). The panel (layers.js) draws the rows and handles the pointer the same way for pages as
// for layers; this module owns what a row means: which rows there are, what a click, a drop, a rename or a delete does to the
// files, and the folders a person has unfolded (kept in this browser). A page saves itself, so there is nothing to save.
import { menuKeys } from './ui/index.js';
import { cleanName } from './page-file.js';
import { call, ApiError, canvasUrl, pageUrl } from './canvas-api.js';
import { listRows, customKids, allFolders, parentOf, nameOf, joinPath, within, renamedPath } from './pages-tree.js';

const VIEW_KEY = 'tio-canvas:pages-view';
const PAGE = 'page:', FOLDER = 'folder:';
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const readOpen = () => { try { const stored = JSON.parse(localStorage.getItem(VIEW_KEY)); return Array.isArray(stored?.open) ? stored.open.filter(path => typeof path === 'string') : []; } catch { return []; } };
const saveOpen = open => { try { let stored = {}; try { stored = JSON.parse(localStorage.getItem(VIEW_KEY)) ?? {}; } catch { /* start again */ } localStorage.setItem(VIEW_KEY, JSON.stringify({ ...stored, open: [...open] })); } catch { /* the view is not kept */ } };

/**
 * canvasId   the canvas this tab has open
 * currentId  the page this tab shows (its row is chosen, always)
 * listing()  the pages list the editor has: { pages, folders, order }
 * refresh()  asks the server for that list again (and tells the editor when it arrives)
 * openPage(id, { newTab })   goes to a page
 * say(message, undo)   the message above the toolbar, with an Undo button when there is something to undo
 * changed()  the rows or the choice changed: draw the panel again
 */
export function createPagesPanel({ canvasId, currentId, listing, refresh, openPage, say, changed }) {
  const BASE = canvasUrl(canvasId);
  const pagePath = id => pageUrl(canvasId, id), folderUrl = path => `${BASE}/folders/${encodeURIComponent(path)}`;
  const snapshot = () => { const list = listing(); return { items: list.pages.map(page => ({ ...page })), folders: [...list.folders], order: Object.fromEntries(Object.entries(list.order ?? {}).map(([folder, keys]) => [folder, [...keys]])) }; };
  let model = snapshot();
  const open = new Set(readOpen());
  const here = model.items.find(page => page.id === currentId);
  for (let at = here?.folder ?? ''; at; at = parentOf(at)) open.add(at);
  /** What was chosen with Shift or Command (Ctrl) besides the open page, as row ids. */
  let chosen = new Set();

  // ---- Ids: a page row is "page:<id>", a folder row "folder:<path>" ----
  const isFolder = id => id.startsWith(FOLDER), pathOf = id => id.slice(FOLDER.length), pageOf = id => id.slice(PAGE.length);
  const rowId = row => row.kind === 'folder' ? `${FOLDER}${row.path}` : `${PAGE}${row.item.id}`;
  const levelOf = id => isFolder(id) ? parentOf(pathOf(id)) : model.items.find(page => page.id === pageOf(id))?.folder ?? '';
  const keyOf = id => isFolder(id) ? `${nameOf(pathOf(id))}/` : pageOf(id);
  const nameOfRow = id => isFolder(id) ? nameOf(pathOf(id)) : model.items.find(page => page.id === pageOf(id))?.name ?? '';

  /** The panel's rows, bottom first like every list there, ending with the heading. `folded`: the Pages section is closed. */
  function items(folded) {
    const every = allFolders(model.items, model.folders);
    const kids = path => every.filter(other => parentOf(other) === path).length + model.items.filter(page => (page.folder ?? '') === path).length;
    const rows = folded ? [] : listRows({ items: model.items, folders: model.folders, open, order: model.order }).map(row => row.kind === 'folder'
      ? { id: `${FOLDER}${row.path}`, kind: 'folder', title: row.name, depth: row.depth, parent: parentOf(row.path) ? `${FOLDER}${parentOf(row.path)}` : null, children: kids(row.path), folded: !row.open }
      : { id: `${PAGE}${row.item.id}`, kind: 'page', title: row.item.name, depth: row.depth, parent: row.item.folder ? `${FOLDER}${row.item.folder}` : null });
    // The buttons, left to right: fold or unfold every folder (only when there are folders), a new folder, a new page.
    const anyOpen = every.some(path => open.has(path));
    const actions = [...(every.length && !folded ? [{ name: 'fold-folders', icon: anyOpen ? 'collapse-all' : 'expand-all', label: anyOpen ? 'Collapse all folders' : 'Expand all folders' }] : []),
      { name: 'new-folder', icon: 'folder-plus', label: 'New folder' }, { name: 'new-page', icon: 'plus', label: 'New page' }];
    return [...rows.reverse(), { id: 'group:pages', kind: 'heading', title: 'Pages', depth: 0, parent: null, folded, actions }];
  }
  // A file in the canvas folder that could not be read (a merge may have broken it) is said once, not hidden.
  let warned = '';
  function warnUnreadable() {
    const files = listing().unreadable ?? [], text = files.join(', ');
    if (!files.length || text === warned) { if (!files.length) warned = ''; return; }
    warned = text;
    say(`${plural(files.length, 'file')} in the canvas folder could not be read (${text}). A merge may have broken ${files.length === 1 ? 'it' : 'them'}.`);
  }
  const selected = () => new Set([...(here ? [`${PAGE}${currentId}`] : []), ...chosen]);
  /** The list on screen changed (a name, a new folder, a page somebody made): take it, and draw. */
  function sync() {
    model = snapshot();
    warnUnreadable();
    const exists = new Set([...model.items.map(page => `${PAGE}${page.id}`), ...allFolders(model.items, model.folders).map(path => `${FOLDER}${path}`)]);
    chosen = new Set([...chosen].filter(id => exists.has(id)));
    changed();
  }
  const failed = error => { if (!(error instanceof ApiError)) throw error; say(error.message); };
  const settle = async () => { try { await refresh(); } catch (error) { if (!(error instanceof ApiError)) throw error; } sync(); };

  // ---- Clicking ----
  function toggle(id) {
    const path = pathOf(id);
    if (open.has(path)) open.delete(path); else open.add(path);
    saveOpen(open); changed();
  }
  const unfold = path => { for (let at = path; at; at = parentOf(at)) open.add(at); saveOpen(open); };
  function openRow(id, { newTab = false } = {}) {
    if (isFolder(id)) { toggle(id); return; }
    if (pageOf(id) !== currentId || newTab) openPage(pageOf(id), { newTab });
  }
  function select(ids) { chosen = new Set(ids.filter(id => id !== `${PAGE}${currentId}`)); changed(); }
  /** The rows a menu or a Delete key means: the chosen ones when this row is among them, else this row alone. */
  const groupOf = id => chosen.has(id) && chosen.size > 1 ? [...chosen] : [id];

  // ---- The buttons at the end of the heading ----
  /** A new page or folder goes in the one folder that is chosen, else at the top. */
  const targetFolder = () => { const folders = [...chosen].filter(isFolder); return folders.length === 1 && chosen.size === 1 ? pathOf(folders[0]) : ''; };
  async function newPage() {
    try { const made = await call('POST', `${BASE}/pages`, { folder: targetFolder() }); openPage(made.id); } catch (error) { failed(error); }
  }
  async function newFolder(parent = targetFolder()) {
    try {
      // The server finds a free name ("New folder", "New folder 2"); the person then names it on the spot.
      const made = await call('POST', `${BASE}/folders`, { parent, name: 'New folder' });
      if (parent) unfold(parent);
      chosen = new Set([`${FOLDER}${made.path}`]);
      await settle();
      await new Promise(resolve => requestAnimationFrame(resolve));
      const label = [...document.querySelectorAll('#pages-list [data-layer-id]')].find(button => button.dataset.layerId === `${FOLDER}${made.path}`)?.querySelector('.layer-label');
      if (label) { label.scrollIntoView({ block: 'nearest' }); rename(`${FOLDER}${made.path}`, label); }
    } catch (error) { failed(error); }
  }
  // Folds every folder when any is unfolded, and unfolds them all when none is.
  function foldFolders() {
    const every = allFolders(model.items, model.folders);
    if (every.some(path => open.has(path))) open.clear(); else for (const path of every) open.add(path);
    saveOpen(open); changed();
  }
  const action = name => { if (name === 'new-page') newPage(); else if (name === 'new-folder') newFolder(); else if (name === 'fold-folders') foldFolders(); };

  // ---- Renaming: the name in the row is edited in place ----
  function rename(id, label) {
    if (label.isContentEditable) return;
    const folder = isFolder(id), current = nameOfRow(id);
    label.contentEditable = 'plaintext-only'; label.spellcheck = false; label.setAttribute('role', 'textbox'); label.setAttribute('aria-label', folder ? 'Folder name' : 'Page name');
    label.focus(); getSelection()?.selectAllChildren(label);
    // A space in a folder's name is a dash: folders are real folders, named the way a repository names them.
    const onInput = () => { if (folder && /\s/.test(label.textContent)) { label.textContent = label.textContent.replace(/\s/g, '-'); getSelection()?.selectAllChildren(label); getSelection()?.collapseToEnd(); } };
    let cancelled = false;
    const onKey = event => {
      event.stopPropagation();
      if (event.key === 'Enter') { event.preventDefault(); label.blur(); }
      if (event.key === 'Escape') { event.preventDefault(); cancelled = true; label.blur(); }
    };
    label.addEventListener('keydown', onKey); label.addEventListener('input', onInput);
    label.addEventListener('blur', async () => {
      label.removeAttribute('contenteditable'); label.removeAttribute('role'); label.removeAttribute('aria-label');
      label.removeEventListener('keydown', onKey); label.removeEventListener('input', onInput);
      const name = folder ? label.textContent.replace(/\s+/g, '-').replace(/^-+|-+$/g, '') : cleanName(label.textContent);
      if (cancelled || !name || name === current) { label.textContent = current; changed(); return; }
      label.textContent = name;
      try {
        if (folder) {
          const { path } = await call('PATCH', folderUrl(pathOf(id)), { name });
          const moved = [...open].map(entry => renamedPath(entry, pathOf(id), path)); open.clear(); for (const entry of moved) open.add(entry); saveOpen(open);
        } else await call('PATCH', pagePath(pageOf(id)), { name });
      } catch (error) { failed(error); }
      await settle();
    }, { once: true });
  }

  // ---- Moving rows: dropped into a folder (on top), or in a gap, at the level the pointer chose ----
  async function drop(ids, targetId, before, into) {
    const moving = ids.filter(id => id !== targetId || !into);
    if (!moving.length) return;
    const folder = into ? pathOf(targetId) : levelOf(targetId);
    const movingKeys = moving.map(keyOf);
    const rest = customKids(model, folder).map(kid => kid.kind === 'folder' ? `${nameOf(kid.path)}/` : kid.item.id).filter(key => !movingKeys.includes(key));
    const at = into ? 0 : (() => { const index = rest.indexOf(keyOf(targetId)); return index < 0 ? rest.length : before ? index : index + 1; })();
    const keys = [...rest.slice(0, at), ...movingKeys, ...rest.slice(at)];
    // The panel moves the rows at once; the files follow, and the list is asked for again after.
    const moves = [];
    for (const id of moving) {
      if (levelOf(id) === folder) continue;
      if (isFolder(id)) {
        const from = pathOf(id), to = joinPath(folder, nameOf(from));
        if (to === from || folder === from || folder.startsWith(`${from}/`)) continue;
        model.folders = model.folders.map(path => renamedPath(path, from, to));
        for (const page of model.items) page.folder = renamedPath(page.folder ?? '', from, to);
        model.order = Object.fromEntries(Object.entries(model.order).map(([where, list]) => [renamedPath(where, from, to), list]));
        const moved = [...open].map(entry => renamedPath(entry, from, to)); open.clear(); for (const entry of moved) open.add(entry);
        moves.push(() => call('PATCH', folderUrl(from), { parent: folder }));
      } else {
        const page = model.items.find(item => item.id === pageOf(id));
        if (page) page.folder = folder;
        moves.push(() => call('PATCH', pagePath(pageOf(id)), { folder }));
      }
    }
    model.order[folder] = keys;
    if (folder) unfold(folder); else saveOpen(open);
    chosen = new Set(); changed();
    try {
      for (const move of moves) await move();
      await call('PUT', `${BASE}/order`, { folder, keys });
    } catch (error) { failed(error); }
    await settle();
  }

  // ---- Deleting: kept whole first, so Undo puts the very same files back ----
  const pagesUnder = group => {
    const paths = new Set(group.filter(isFolder).flatMap(id => within(model.folders, pathOf(id))));
    const ids = new Set(group.filter(id => !isFolder(id)).map(pageOf));
    return model.items.filter(page => ids.has(page.id) || paths.has(page.folder ?? ''));
  };
  async function remove(id) {
    const group = groupOf(id);
    const roots = group.filter(isFolder), paths = [...new Set(roots.flatMap(folderId => within(model.folders, pathOf(folderId))))].sort((a, b) => a.split('/').length - b.split('/').length);
    const label = group.length === 1 ? `“${nameOfRow(group[0])}”` : plural(group.length, 'row');
    try {
      const wholes = await Promise.all(pagesUnder(group).map(page => call('GET', pagePath(page.id))));
      // The custom order of the folders this touches, to put back with them.
      const lists = Object.entries(model.order).filter(([where]) => group.some(one => where === levelOf(one) || (isFolder(one) && (where === pathOf(one) || where.startsWith(`${pathOf(one)}/`)))));
      for (const one of group) await call('DELETE', isFolder(one) ? folderUrl(pathOf(one)) : pagePath(pageOf(one)));
      for (const path of paths) open.delete(path);
      saveOpen(open); chosen = new Set();
      await settle();
      say(`Deleted ${label}.`, async () => {
        try {
          // Folders first, outermost first, then each page back in its own folder.
          for (const path of paths) await call('POST', `${BASE}/folders`, { parent: parentOf(path), name: nameOf(path), exact: true });
          for (const whole of wholes) await call('POST', `${BASE}/pages/restore`, whole);
          for (const [where, keys] of lists) await call('PUT', `${BASE}/order`, { folder: where, keys });
          await settle(); say(`Restored ${label}.`);
        } catch (error) { failed(error); await settle(); }
      });
    } catch (error) { failed(error); await settle(); }
  }

  // ---- The menu: right-click a row (or the Menu key on a focused one) ----
  const menu = document.querySelector('#page-menu');
  let target = null;
  menuKeys(menu);
  function menuAt(id, x, y) {
    const group = groupOf(id);
    if (!chosen.has(id) && id !== `${PAGE}${currentId}`) { chosen = new Set([id]); changed(); }
    target = { id, group };
    const single = group.length === 1;
    menu.querySelector('#page-rename').hidden = !single;
    for (const item of ['#page-open-tab', '#page-duplicate']) menu.querySelector(item).hidden = !single || isFolder(id);
    menu.querySelector('#page-new-folder').hidden = !single || !isFolder(id);
    menu.setAttribute('aria-label', !single ? 'Actions for the chosen rows' : isFolder(id) ? 'Folder actions' : 'Page actions');
    menu.showPopover();
    const width = menu.offsetWidth, height = menu.offsetHeight, inset = 8;
    menu.style.left = `${Math.max(inset, Math.min(x, innerWidth - width - inset))}px`;
    menu.style.top = `${y + height > innerHeight - inset ? Math.max(inset, y - height) : y}px`;
    menu.focus({ preventScroll: true });
  }
  menu.addEventListener('click', event => {
    const choice = event.target.closest('#page-open-tab,#page-duplicate,#page-rename,#page-delete,#page-new-folder');
    if (!choice || !target) return;
    const { id } = target; menu.hidePopover();
    if (choice.id === 'page-open-tab') openRow(id, { newTab: true });
    else if (choice.id === 'page-duplicate') duplicate(id);
    else if (choice.id === 'page-delete') remove(id);
    else if (choice.id === 'page-new-folder') newFolder(pathOf(id));
    else setTimeout(() => { const label = [...document.querySelectorAll('#pages-list [data-layer-id]')].find(button => button.dataset.layerId === id)?.querySelector('.layer-label'); if (label) rename(id, label); });
  });
  async function duplicate(id) {
    try { const made = await call('POST', `${pagePath(pageOf(id))}/duplicate`, {}); await settle(); say(`Made “${made.name}”.`); } catch (error) { failed(error); }
  }

  warnUnreadable();
  return { items, selected, sync, open: openRow, select, drop, rename, action, menu: menuAt, remove, toggle };
}
