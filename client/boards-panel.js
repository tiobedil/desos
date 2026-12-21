// The Boards section of the top left panel: every board of this canvas, in folders that are real folders in the project (the dev
// server writes them, see src/boards.js). The panel (layers.js) draws the rows and handles the pointer the same way for boards as
// for layers; this module owns what a row means: which rows there are, what a click, a drop, a rename or a delete does to the
// files, and the folders a person has unfolded (kept in this browser). A board saves itself, so there is nothing to save.
import { menuKeys } from './ui/index.js';
import { cleanName } from './board-file.js';
import { call, ApiError, canvasUrl, boardUrl } from './canvas-api.js';
import { listRows, customKids, allFolders, parentOf, nameOf, joinPath, within, renamedPath } from './boards-tree.js';
import { createBoardHistory } from './board-history.js';

const VIEW_KEY = 'desos:boards-view';
const BOARD = 'board:', FOLDER = 'folder:';
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const readOpen = () => { try { const stored = JSON.parse(localStorage.getItem(VIEW_KEY)); return Array.isArray(stored?.open) ? stored.open.filter(path => typeof path === 'string') : []; } catch { return []; } };
const saveOpen = open => { try { let stored = {}; try { stored = JSON.parse(localStorage.getItem(VIEW_KEY)) ?? {}; } catch { /* start again */ } localStorage.setItem(VIEW_KEY, JSON.stringify({ ...stored, open: [...open] })); } catch { /* the view is not kept */ } };

/**
 * canvasId   the canvas this tab has open
 * currentId  the board this tab shows (its row is always marked as the open one)
 * listing()  the boards list the editor has: { boards, folders, order }
 * refresh()  asks the server for that list again (and tells the editor when it arrives)
 * openBoard(id, { newTab })   goes to a board
 * goHome(note)   goes to the home page (a canvas with no board left)
 * say(message, undo)   the message above the toolbar, with an Undo button when there is something to undo
 * changed()  the rows or the choice changed: draw the panel again
 * expand()   opens the Boards section when it is closed (a new board or folder must be seen)
 * edits      the edits inside the open board, whose Undo and Redo share the line with the steps here: see board-history.js
 * session    a name for this load of the board
 * historyChanged()   the Undo and Redo buttons may need to change
 *
 * What a person does to boards and folders (a new board or folder, a rename, a move, a delete) is kept as a step in `history`, so
 * Undo and Redo take it back and do it again, and the open board's own edits come in the order they happened.
 */
export function createBoardsPanel({ canvasId, currentId, listing, refresh, openBoard, goHome, say, changed, expand = () => {}, edits, session, historyChanged = () => {}, storage = sessionStorage }) {
  const BASE = canvasUrl(canvasId);
  const boardPath = id => boardUrl(canvasId, id), folderUrl = path => `${BASE}/folders/${encodeURIComponent(path)}`;
  const snapshot = () => { const list = listing(); return { items: list.boards.map(board => ({ ...board })), folders: [...list.folders], order: Object.fromEntries(Object.entries(list.order ?? {}).map(([folder, keys]) => [folder, [...keys]])) }; };
  let model = snapshot();
  const open = new Set(readOpen());
  const here = model.items.find(board => board.id === currentId);
  // The folders around the open board are unfolded so it is seen, and that is kept: going to another board reloads the page,
  // and a folder that was only unfolded for this board would otherwise come back folded.
  const revealed = open.size;
  for (let at = here?.folder ?? ''; at; at = parentOf(at)) open.add(at);
  if (open.size !== revealed) saveOpen(open);
  /** What was chosen with Shift or Command (Ctrl), as row ids. The open board is in it only when it was chosen too. */
  let chosen = new Set();

  // ---- Ids: a board row is "board:<id>", a folder row "folder:<path>" ----
  const isFolder = id => id.startsWith(FOLDER), pathOf = id => id.slice(FOLDER.length), boardOf = id => id.slice(BOARD.length);
  const rowId = row => row.kind === 'folder' ? `${FOLDER}${row.path}` : `${BOARD}${row.item.id}`;
  const levelOf = id => isFolder(id) ? parentOf(pathOf(id)) : model.items.find(board => board.id === boardOf(id))?.folder ?? '';
  const keyOf = id => isFolder(id) ? `${nameOf(pathOf(id))}/` : boardOf(id);
  const nameOfRow = id => isFolder(id) ? nameOf(pathOf(id)) : model.items.find(board => board.id === boardOf(id))?.name ?? '';

  /** The panel's rows, bottom first like every list there, ending with the heading. `folded`: the Boards section is closed. */
  function items(folded) {
    const every = allFolders(model.items, model.folders);
    const kids = path => every.filter(other => parentOf(other) === path).length + model.items.filter(board => (board.folder ?? '') === path).length;
    // A folded folder with the open board somewhere inside it (`holdsOpenBoard`) gets a dot. Only the outermost folded folder is a row at all, so that is where it sits.
    const openFolder = model.items.find(board => board.id === currentId)?.folder ?? '';
    const holds = path => openFolder === path || openFolder.startsWith(`${path}/`);
    // `chosen` marks a row picked with Shift or Command (the open board too, when it was picked); `active` is the board this tab shows.
    const rows = folded ? [] : listRows({ items: model.items, folders: model.folders, open, order: model.order }).map(row => row.kind === 'folder'
      ? { id: `${FOLDER}${row.path}`, kind: 'folder', title: row.name, depth: row.depth, parent: parentOf(row.path) ? `${FOLDER}${parentOf(row.path)}` : null, children: kids(row.path), folded: !row.open, ...(!row.open && holds(row.path) ? { holdsOpenBoard: true } : {}), ...(chosen.has(`${FOLDER}${row.path}`) ? { chosen: true } : {}) }
      : { id: `${BOARD}${row.item.id}`, kind: 'board', title: row.item.name, depth: row.depth, parent: row.item.folder ? `${FOLDER}${row.item.folder}` : null, ...(row.item.id === currentId ? { active: true } : {}), ...(chosen.has(`${BOARD}${row.item.id}`) ? { chosen: true } : {}) });
    // The buttons, left to right: a new folder, a new board, then fold or unfold every folder (only when there are folders).
    const anyOpen = every.some(path => open.has(path));
    const actions = [{ name: 'new-folder', icon: 'folder-plus', label: 'New folder' }, { name: 'new-board', icon: 'plus', label: 'New board' },
      ...(every.length && !folded ? [{ name: 'fold-folders', icon: anyOpen ? 'collapse-all' : 'expand-all', label: anyOpen ? 'Collapse all folders' : 'Expand all folders' }] : [])];
    return [...rows.reverse(), { id: 'group:boards', kind: 'heading', title: folded ? model.items.find(board => board.id === currentId)?.name || 'Boards' : 'Boards', depth: 0, parent: null, folded, actions }];
  }
  // A file in the canvas folder that could not be read (a merge may have broken it) is said once, not hidden.
  let warned = '';
  function warnUnreadable() {
    const files = listing().unreadable ?? [], text = files.join(', ');
    if (!files.length || text === warned) { if (!files.length) warned = ''; return; }
    warned = text;
    say(`${plural(files.length, 'file')} in the canvas folder could not be read (${text}). A merge may have broken ${files.length === 1 ? 'it' : 'them'}.`);
  }
  const selected = () => new Set([...(here ? [`${BOARD}${currentId}`] : []), ...chosen]);
  /** The list on screen changed (a name, a new folder, a board somebody made): take it, and draw. */
  function sync() {
    model = snapshot();
    warnUnreadable();
    const exists = new Set([...model.items.map(board => `${BOARD}${board.id}`), ...allFolders(model.items, model.folders).map(path => `${FOLDER}${path}`)]);
    chosen = new Set([...chosen].filter(id => exists.has(id)));
    changed();
  }
  const failed = error => { if (!(error instanceof ApiError)) throw error; say(error.message); };
  const settle = async () => { try { await refresh(); } catch (error) { if (!(error instanceof ApiError)) throw error; } sync(); };
  const history = createBoardHistory({
    storage, key: `desos:board-history:${canvasId}`, session, edits, changed: historyChanged,
    apply: (op, direction) => applyOp(op, direction),
    go: answer => answer.home ? goHome(answer.home) : openBoard(answer.goto, { note: answer.note }),
  });

  // ---- Clicking ----
  function toggle(id) {
    const path = pathOf(id);
    if (open.has(path)) open.delete(path); else open.add(path);
    saveOpen(open); changed();
  }
  const unfold = path => { for (let at = path; at; at = parentOf(at)) open.add(at); saveOpen(open); };
  function openRow(id, { newTab = false } = {}) {
    if (isFolder(id)) { toggle(id); return; }
    if (boardOf(id) !== currentId || newTab) openBoard(boardOf(id), { newTab });
  }
  function select(ids) { chosen = new Set(ids); changed(); }
  /** The rows a menu or a Delete key means: the chosen ones when this row is among them, else this row alone. */
  const groupOf = id => chosen.has(id) && chosen.size > 1 ? [...chosen] : [id];

  // ---- The buttons at the end of the heading ----
  /** A new board or folder goes in the one folder that is chosen, else at the top. */
  const targetFolder = () => { const folders = [...chosen].filter(isFolder); return folders.length === 1 && chosen.size === 1 ? pathOf(folders[0]) : ''; };
  async function newBoard() {
    expand();
    try {
      const made = await call('POST', `${BASE}/boards`, { folder: targetFolder() });
      history.record({ type: 'board.create', id: made.id, from: currentId, go: true });
      openBoard(made.id);
    } catch (error) { failed(error); }
  }
  async function newFolder(parent = targetFolder()) {
    expand();
    try {
      // The server finds a free name ("New folder", "New folder 2"); the person then names it on the spot.
      const made = await call('POST', `${BASE}/folders`, { parent, name: 'New folder' });
      history.record({ type: 'folder.create', parent, name: nameOf(made.path) });
      if (parent) unfold(parent);
      // It is not chosen: it goes straight to being named.
      await settle();
      await new Promise(resolve => requestAnimationFrame(resolve));
      const label = [...document.querySelectorAll('#boards-list [data-layer-id]')].find(button => button.dataset.layerId === `${FOLDER}${made.path}`)?.querySelector('.layer-label');
      if (label) { label.scrollIntoView({ block: 'nearest' }); rename(`${FOLDER}${made.path}`, label); }
    } catch (error) { failed(error); }
  }
  // Folds every folder when any is unfolded, and unfolds them all when none is.
  function foldFolders() {
    const every = allFolders(model.items, model.folders);
    if (every.some(path => open.has(path))) open.clear(); else for (const path of every) open.add(path);
    saveOpen(open); changed();
  }
  const action = name => { if (name === 'new-board') newBoard(); else if (name === 'new-folder') newFolder(); else if (name === 'fold-folders') foldFolders(); };

  // ---- Renaming: the name in the row is edited in place ----
  /** Renames a folder and keeps the folders the person has open open under their new names. Answers the new path. */
  async function renameFolderTo(path, name) {
    const { path: next } = await call('PATCH', folderUrl(path), { name });
    const moved = [...open].map(entry => renamedPath(entry, path, next)); open.clear(); for (const entry of moved) open.add(entry); saveOpen(open);
    return next;
  }
  function rename(id, label) {
    if (label.isContentEditable) return;
    const folder = isFolder(id), current = nameOfRow(id);
    label.contentEditable = 'plaintext-only'; label.spellcheck = false; label.setAttribute('role', 'textbox'); label.setAttribute('aria-label', folder ? 'Folder name' : 'Board name');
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
          const from = pathOf(id), to = await renameFolderTo(from, name);
          // A folder named right after it was made is still the one step of making it.
          if (!history.amend(op => op.type === 'folder.create' && joinPath(op.parent, op.name) === from, op => { op.name = nameOf(to); })) history.record({ type: 'rename', kind: 'folder', parent: parentOf(from), from: current, to: nameOf(to) });
        } else {
          const done = await call('PATCH', boardPath(boardOf(id)), { name });
          history.record({ type: 'rename', kind: 'board', id: boardOf(id), from: current, to: done?.name ?? name });
        }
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
    const moves = [], steps = [], orders = {};
    for (const level of [folder, ...moving.map(levelOf)]) orders[level] ??= [...(model.order[level] ?? [])];
    for (const id of moving) {
      if (levelOf(id) === folder) continue;
      if (isFolder(id)) {
        const from = pathOf(id), to = joinPath(folder, nameOf(from));
        if (to === from || folder === from || folder.startsWith(`${from}/`)) continue;
        model.folders = model.folders.map(path => renamedPath(path, from, to));
        for (const board of model.items) board.folder = renamedPath(board.folder ?? '', from, to);
        model.order = Object.fromEntries(Object.entries(model.order).map(([where, list]) => [renamedPath(where, from, to), list]));
        const moved = [...open].map(entry => renamedPath(entry, from, to)); open.clear(); for (const entry of moved) open.add(entry);
        moves.push(() => call('PATCH', folderUrl(from), { parent: folder }));
        steps.push({ kind: 'folder', leaf: nameOf(from), parent: folder, oldParent: parentOf(from) });
      } else {
        const board = model.items.find(item => item.id === boardOf(id));
        steps.push({ kind: 'board', board: boardOf(id), folder, oldFolder: board?.folder ?? '' });
        if (board) board.folder = folder;
        moves.push(() => call('PATCH', boardPath(boardOf(id)), { folder }));
      }
    }
    model.order[folder] = keys;
    if (folder) unfold(folder); else saveOpen(open);
    chosen = new Set(); changed();
    try {
      for (const move of moves) await move();
      await call('PUT', `${BASE}/order`, { folder, keys });
      if (steps.length || JSON.stringify(orders[folder]) !== JSON.stringify(keys)) history.record({ type: 'move', moves: steps, target: folder, keys, before: orders });
    } catch (error) { failed(error); }
    await settle();
  }

  // ---- Deleting: kept whole first, so Undo puts the very same files back ----
  /** The boards a delete takes away: the ones in the group itself. A folder's boards are not among them, they move up. */
  const boardsUnder = group => { const ids = new Set(group.filter(id => !isFolder(id)).map(boardOf)); return model.items.filter(board => ids.has(board.id)); };
  /** A canvas keeps at least one board: when a delete would take them all, the open board stays. */
  function spareOpenBoard(group) {
    return here && boardsUnder(group).length >= model.items.length ? group.filter(id => id !== `${BOARD}${currentId}`) : group;
  }
  const labelOf = (group, names = group.map(nameOfRow)) => group.length === 1 ? `“${names[0]}”` : plural(group.length, 'row');
  /** What a delete takes away, kept whole: the boards in the group, the folders (outermost first) and the order lists of the places it touches. */
  async function captureDeletion(group) {
    const paths = group.filter(isFolder).map(pathOf).sort((a, b) => a.split('/').length - b.split('/').length);
    const wholes = await Promise.all(boardsUnder(group).map(board => call('GET', boardPath(board.id))));
    const lists = Object.entries(model.order).filter(([where]) => group.some(one => where === levelOf(one) || (isFolder(one) && where === pathOf(one))));
    return { paths, wholes, lists, hoisted: [] };
  }
  /** Boards go first, then the folders, innermost first: what a folder held moves up, and `snap.hoisted` keeps where it went. */
  async function deleteGroup(group, snap) {
    snap.hoisted = [];
    for (const one of group.filter(id => !isFolder(id))) await call('DELETE', boardPath(boardOf(one)));
    for (const path of [...snap.paths].reverse()) snap.hoisted.push(await call('DELETE', folderUrl(path)));
    for (const path of snap.paths) open.delete(path);
    saveOpen(open); chosen = new Set();
  }
  async function restoreDeletion(snap) {
    // Last folder first: it comes back, then what moved up out of it goes back in. Then the boards that were deleted, then the order.
    for (const step of [...(snap.hoisted ?? [])].reverse()) {
      await call('POST', `${BASE}/folders`, { parent: parentOf(step.path), name: nameOf(step.path), exact: true });
      for (const id of step.boards) await call('PATCH', boardPath(id), { folder: step.path });
      for (const { from, to } of step.folders) {
        await call('PATCH', folderUrl(joinPath(step.parent, to)), { parent: step.path });
        if (to !== from) await call('PATCH', folderUrl(joinPath(step.path, to)), { name: from });
      }
    }
    for (const whole of snap.wholes) await call('POST', `${BASE}/boards/restore`, whole);
    for (const [where, keys] of snap.lists) await call('PUT', `${BASE}/order`, { folder: where, keys });
  }
  /** Where the tab goes when its board is gone: the board right above it in the list, else the one below, else home. */
  function afterLeaving(gone) {
    const everywhere = new Set(open); for (let at = model.items.find(board => board.id === currentId)?.folder ?? ''; at; at = parentOf(at)) everywhere.add(at);
    const order = listRows({ items: model.items, folders: model.folders, open: everywhere, order: model.order }).filter(row => row.kind === 'board').map(row => row.item.id);
    const at = order.indexOf(currentId);
    const above = order.slice(0, Math.max(at, 0)).reverse().find(id => !gone.has(id)), below = order.slice(at + 1).find(id => !gone.has(id));
    const next = above ?? below ?? order.find(id => !gone.has(id));
    return next ? { goto: next } : { home: 'That canvas has no boards left.' };
  }
  async function remove(id) {
    const group = spareOpenBoard(groupOf(id)), label = labelOf(group);
    if (!group.length) return;
    try {
      const snap = await captureDeletion(group);
      const gone = new Set(snap.wholes.map(whole => whole.id)), leaving = gone.has(currentId);
      const next = leaving ? afterLeaving(gone) : null;
      await deleteGroup(group, snap);
      const step = history.record({ type: 'delete', group, label, snap, current: leaving ? currentId : '' });
      if (next) { next.home ? goHome(next.home) : openBoard(next.goto, { note: `Deleted ${label}. Undo brings it back.` }); return; }
      await settle();
      say(`Deleted ${label}.`, () => history.undoById(step));
    } catch (error) { failed(error); await settle(); }
  }

  // ---- Undo and Redo: what each step undoes and does again ----
  const exists = id => listing().boards.some(board => board.id === id);
  async function runOp(op, direction) {
    const undo = direction === 'undo';
    switch (op.type) {
      case 'board.create': {
        if (undo) {
          op.whole = await call('GET', boardPath(op.id));
          await call('DELETE', boardPath(op.id));
          if (op.id !== currentId) return {};
          return exists(op.from) && op.from !== op.id ? { goto: op.from } : afterLeaving(new Set([op.id]));
        }
        await call('POST', `${BASE}/boards/restore`, op.whole);
        return op.go ? { goto: op.id } : {};
      }
      case 'folder.create': {
        const path = joinPath(op.parent, op.name);
        if (undo) {
          // Boards or folders put in it since are not thrown away with it.
          const used = model.items.some(board => within([board.folder ?? ''], path).length) || model.folders.some(other => other.startsWith(`${path}/`));
          if (used) { say(`“${op.name}” has something in it now, so it stays.`); return { failed: true }; }
          await call('DELETE', folderUrl(path)); open.delete(path); saveOpen(open);
        } else { await call('POST', `${BASE}/folders`, { parent: op.parent, name: op.name, exact: true }); if (op.parent) unfold(op.parent); }
        return {};
      }
      case 'rename': {
        const [from, to] = undo ? [op.to, op.from] : [op.from, op.to];
        if (op.kind === 'board') await call('PATCH', boardPath(op.id), { name: to });
        else await renameFolderTo(joinPath(op.parent, from), to);
        return {};
      }
      case 'move': {
        if (undo) {
          for (const move of [...op.moves].reverse()) {
            if (move.kind === 'folder') await call('PATCH', folderUrl(joinPath(move.parent, move.leaf)), { parent: move.oldParent });
            else await call('PATCH', boardPath(move.board), { folder: move.oldFolder });
          }
          // The order lists the move touched go back as they were; one that no longer exists is left alone.
          for (const [where, keys] of Object.entries(op.before)) { try { await call('PUT', `${BASE}/order`, { folder: where, keys }); } catch (error) { if (!(error instanceof ApiError)) throw error; } }
        } else {
          for (const move of op.moves) {
            if (move.kind === 'folder') await call('PATCH', folderUrl(joinPath(move.oldParent, move.leaf)), { parent: move.parent });
            else await call('PATCH', boardPath(move.board), { folder: move.folder });
          }
          await call('PUT', `${BASE}/order`, { folder: op.target, keys: op.keys });
        }
        return {};
      }
      case 'delete': {
        if (undo) {
          await restoreDeletion(op.snap);
          say(`Restored ${op.label}.`);
          return op.current ? { goto: op.current, note: `Brought back ${op.label}.` } : {};
        }
        // The boards may have been edited since they came back: take them whole again.
        op.snap = await captureDeletion(op.group);
        await deleteGroup(op.group, op.snap);
        return op.current ? { ...afterLeaving(new Set(op.snap.wholes.map(whole => whole.id))), note: `Deleted ${op.label}. Undo brings it back.` } : {};
      }
      default: throw new ApiError('That step is not known.', { status: 400 });
    }
  }
  async function applyOp(op, direction) {
    try { return await runOp(op, direction) ?? {}; } catch (error) { failed(error); return { failed: true }; } finally { await settle(); }
  }

  // Chosen boards and folders are let go by a press on anything else: the canvas, an empty part of the panel, another
  // row without Shift or Command (Ctrl). What acts on them keeps them: their menu, a dialog, the Boards heading's buttons,
  // and a press on a chosen row (it may drag them; a plain click on it lets go when it is released, in layers.js).
  document.addEventListener('pointerdown', event => {
    if (!chosen.size) return;
    const target = event.target;
    if (target.closest?.('#board-menu, dialog, [popover]')) return;
    if (target.closest?.('[data-action]') && target.closest('[data-layer-id]')?.dataset.layerId === 'group:boards') return;
    const row = target.closest?.('[data-layer-id]'), id = row?.dataset.layerId;
    if (id && (id.startsWith(BOARD) || isFolder(id))) {
      if (event.shiftKey || event.metaKey || event.ctrlKey || event.button === 2) return;
      if (chosen.has(id) && !target.closest('[data-fold]')) return;
    }
    select([]);
  }, true);
  // ---- The menu: right-click a row (or the Menu key on a focused one) ----
  const menu = document.querySelector('#board-menu');
  let target = null;
  menuKeys(menu);
  function menuAt(id, x, y) {
    const group = groupOf(id);
    target = { id, group };
    const single = group.length === 1;
    menu.querySelector('#board-delete').hidden = !spareOpenBoard(group).length;
    menu.querySelector('#board-rename').hidden = !single;
    for (const item of ['#board-open-tab', '#board-duplicate']) menu.querySelector(item).hidden = !single || isFolder(id);
    menu.querySelector('#board-new-folder').hidden = !single || !isFolder(id);
    menu.setAttribute('aria-label', !single ? 'Actions for the chosen rows' : isFolder(id) ? 'Folder actions' : 'Board actions');
    menu.showPopover();
    // The row the menu is for keeps a highlight while it is open (the pointer has left it for the menu).
    for (const button of document.querySelectorAll('#boards-list [data-menu-for]')) button.removeAttribute('data-menu-for');
    [...document.querySelectorAll('#boards-list [data-layer-id]')].find(button => button.dataset.layerId === id)?.setAttribute('data-menu-for', '');
    const width = menu.offsetWidth, height = menu.offsetHeight, inset = 8;
    menu.style.left = `${Math.max(inset, Math.min(x, innerWidth - width - inset))}px`;
    menu.style.top = `${y + height > innerHeight - inset ? Math.max(inset, y - height) : y}px`;
    menu.focus({ preventScroll: true });
  }
  menu.addEventListener('toggle', event => {
    if (event.newState === 'closed') for (const button of document.querySelectorAll('#boards-list [data-menu-for]')) button.removeAttribute('data-menu-for');
  });
  menu.addEventListener('click', event => {
    const choice = event.target.closest('#board-open-tab,#board-duplicate,#board-rename,#board-delete,#board-new-folder');
    if (!choice || !target) return;
    const { id } = target; menu.hidePopover();
    if (choice.id === 'board-open-tab') openRow(id, { newTab: true });
    else if (choice.id === 'board-duplicate') duplicate(id);
    else if (choice.id === 'board-delete') remove(id);
    else if (choice.id === 'board-new-folder') newFolder(pathOf(id));
    else setTimeout(() => { const label = [...document.querySelectorAll('#boards-list [data-layer-id]')].find(button => button.dataset.layerId === id)?.querySelector('.layer-label'); if (label) rename(id, label); });
  });
  async function duplicate(id) {
    try {
      const made = await call('POST', `${boardPath(boardOf(id))}/duplicate`, {});
      history.record({ type: 'board.create', id: made.id, from: currentId, go: false });
      await settle(); say(`Made “${made.name}”.`);
    } catch (error) { failed(error); }
  }

  warnUnreadable();
  return { items, selected, sync, open: openRow, select, drop, rename, action, menu: menuAt, remove, toggle, history };
}
