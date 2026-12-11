// The logic of the home screen's two file windows (the Canvas app and the Page Manager), with no DOM: what a folder shows,
// what a search finds, where Back and Forward go, what is chosen, and which commands a drag or a Move to sends.
// home/files.js draws it. The folders themselves are client/folder-tree.js; the commands are src/document/commands/folders.js.
import { kidsOf, keyOfKid, countIn, searchTree, nameOf, parentOf } from '../folder-tree.js';

/**
 * What sits directly in `folder`, in its order. Entries: { kind: 'folder', key: 'Name/', path, name, count } or
 * { kind: 'item', key: <id in the tree>, item }. An item's key is its `key` (a state's name), or its id.
 */
export function entriesAt(tree, items, folder) {
  const keyed = items.map(item => ({ ...item, id: item.key ?? item.id, original: item }));
  return kidsOf(tree, keyed, folder).map(kid => kid.kind === 'folder'
    ? { kind: 'folder', key: keyOfKid(kid), path: kid.path, name: nameOf(kid.path), count: countIn(tree, keyed, kid.path) }
    : { kind: 'item', key: kid.item.id, item: kid.item.original });
}

/**
 * The rows of a list in which folders unfold: what sits in `folder`, and under each folder in `open` (a Set of paths) what
 * sits in it, one level deeper. Rows are as entriesAt, plus `depth` (0 at the top) and `in` (the folder a row sits in).
 */
export function rowsAt(tree, items, folder, open) {
  const rows = [];
  const walk = (at, depth) => {
    for (const entry of entriesAt(tree, items, at)) {
      rows.push({ ...entry, depth, in: at });
      if (entry.kind === 'folder' && open.has(entry.path)) walk(entry.path, depth + 1);
    }
  };
  walk(folder, 0);
  return rows;
}

/** The open folders after `from` was renamed or moved to `to`: it and everything under it keep their state under the new path. */
export function reopenAs(open, from, to) {
  return new Set([...open].map(path => path === from ? to : path.startsWith(`${from}/`) ? to + path.slice(from.length) : path));
}

/**
 * What a search finds in every folder: the same rules as the Add pages panel (letters in order; a folder whose name matches
 * brings everything in it). Entries as entriesAt, plus `in` (the folder it sits in, "" at the top) and `range` to mark.
 */
export function searchEntries(tree, items, query) {
  const keyed = items.map(item => ({ ...item, id: item.key ?? item.id, original: item }));
  return searchTree(tree, keyed, query).map(hit => hit.kind === 'folder'
    ? { kind: 'folder', key: `${nameOf(hit.path)}/`, path: hit.path, name: nameOf(hit.path), count: countIn(tree, keyed, hit.path), in: parentOf(hit.path), range: hit.range }
    : { kind: 'item', key: hit.item.id, item: hit.item.original, in: hit.folder, range: hit.range });
}

/** A stable id for an entry on screen: folders by path (two folders can share a name in different places). */
export const entryId = entry => entry.kind === 'folder' ? `folder:${entry.path}` : `item:${entry.key}`;

/**
 * The order of a folder after moving `moving` (keys) to sit right before `before` (a key, or null for the end). Keys that
 * are not in the folder are left out; the rest keep their order.
 */
export function reorderKeys(keys, moving, before) {
  const set = new Set(moving);
  // Dropped before one of the carried keys: before the first key after it that stays.
  if (set.has(before)) before = keys.slice(keys.indexOf(before)).find(key => !set.has(key)) ?? null;
  const rest = keys.filter(key => !set.has(key));
  const at = before === null || before === undefined ? rest.length : rest.indexOf(before);
  const moved = keys.filter(key => set.has(key));
  if (at < 0) return [...rest, ...moved];
  return [...rest.slice(0, at), ...moved, ...rest.slice(at)];
}

/**
 * The commands a drop sends. `scope` is the command group and what each command of it needs ({ group: 'pageFolder', args:
 * { in: 'production' } } or { group: 'canvasFolder', args: {} }). `moving`: the entries carried. `target`:
 *   { into: <folder path> }                  dropped onto a folder (or a crumb, or the list in the sidebar)
 *   { reorder: { folder, keys, before } }    dropped between two entries of the folder in view (keys: that folder's order)
 * A folder is never put into itself or into a folder inside it; such a drop sends nothing for it. Returns [] when nothing moves.
 */
export function dropCommands(scope, moving, target) {
  const command = (name, args) => ({ command: `${scope.group}.${name}`, ...scope.args, ...args });
  if (target.reorder) {
    const { folder, keys, before } = target.reorder;
    const next = reorderKeys(keys, moving.map(entry => entry.key), before);
    return next.join('\n') === keys.join('\n') ? [] : [command('order', { folder, keys: next })];
  }
  const into = target.into;
  const items = moving.filter(entry => entry.kind === 'item' && (entry.in ?? entry.from) !== into).map(entry => entry.key);
  const folders = moving.filter(entry => entry.kind === 'folder' && parentOf(entry.path) !== into && into !== entry.path && !into.startsWith(`${entry.path}/`));
  return [
    ...(items.length ? [command('put', { items, folder: into })] : []),
    ...folders.map(entry => command('move', { path: entry.path, parent: into })),
  ];
}

/** True when `entries` can be dropped into `folder`: no folder would go into itself or a folder inside it. */
export const canDropInto = (entries, folder) => entries.every(entry => entry.kind !== 'folder' || (folder !== entry.path && !folder.startsWith(`${entry.path}/`)));

/** Back and Forward, like a file manager: going somewhere new drops what was ahead. Places are compared by `same`. */
export function createHistory(start, same = (a, b) => JSON.stringify(a) === JSON.stringify(b)) {
  let past = [], ahead = [], now = start;
  return {
    get current() { return now; },
    get canBack() { return past.length > 0; },
    get canForward() { return ahead.length > 0; },
    go(place) { if (same(place, now)) return false; past.push(now); ahead = []; now = place; return true; },
    /** Stays where it is but says so differently (a folder renamed under it, say): no new step. */
    replace(place) { now = place; },
    back() { if (!past.length) return null; ahead.unshift(now); now = past.pop(); return now; },
    forward() { if (!ahead.length) return null; past.push(now); now = ahead.shift(); return now; },
  };
}

/**
 * Undo and Redo of one window: steps of { label, undo(), redo() }, newest last. A new step clears what could be redone.
 * `take('undo')` hands out the step to undo (or null), `done(step, 'undo')` files it where Redo finds it.
 */
export function createUndo(limit = 100) {
  let past = [], ahead = [];
  return {
    get canUndo() { return past.length > 0; },
    get canRedo() { return ahead.length > 0; },
    push(step) { past.push(step); if (past.length > limit) past.shift(); ahead = []; },
    take: direction => (direction === 'undo' ? past : ahead).pop() ?? null,
    done(step, direction) { (direction === 'undo' ? ahead : past).push(step); },
    clear() { past = []; ahead = []; },
  };
}

/**
 * Which entries are chosen, like Finder: a click chooses one, Command (Ctrl) + click adds or removes one, Shift + click
 * chooses everything from the last one clicked. `ids` is the order on screen.
 */
export function createChoice() {
  let chosen = new Set(), anchor = null;
  return {
    get ids() { return chosen; },
    get anchor() { return anchor; },
    has: id => chosen.has(id),
    click(ids, id, { add = false, range = false } = {}) {
      if (range && anchor && ids.includes(anchor)) {
        const a = ids.indexOf(anchor), b = ids.indexOf(id);
        const span = ids.slice(Math.min(a, b), Math.max(a, b) + 1);
        chosen = add ? new Set([...chosen, ...span]) : new Set(span);
        return;
      }
      if (add) { if (!chosen.delete(id)) chosen.add(id); anchor = id; return; }
      chosen = new Set([id]); anchor = id;
    },
    /** A press on an entry that is already chosen keeps the rest chosen (it may be the start of a drag of all of them). */
    press(ids, id, modifiers) { if (!chosen.has(id) || modifiers.add || modifiers.range) this.click(ids, id, modifiers); },
    set(list) { chosen = new Set(list); anchor = list.at(-1) ?? null; },
    all(ids) { chosen = new Set(ids); },
    clear() { chosen = new Set(); anchor = null; },
    /** Drops what is not on screen any more. */
    keep(ids) { chosen = new Set([...chosen].filter(id => ids.includes(id))); if (!ids.includes(anchor)) anchor = null; },
  };
}

/**
 * Drag select: the ids of the `items` ({ id, left, top, right, bottom }) a box touches. `from` and `to` are the two corners
 * of the box, in any order, in the same space as the items.
 */
export function marqueeHits(from, to, items) {
  const left = Math.min(from.x, to.x), right = Math.max(from.x, to.x), top = Math.min(from.y, to.y), bottom = Math.max(from.y, to.y);
  return items.filter(item => item.left < right && item.right > left && item.top < bottom && item.bottom > top).map(item => item.id);
}

/**
 * Where the arrow keys go in a grid of `columns` (1 for a list). Returns the index to move to, kept inside the list.
 */
export function stepIndex(index, key, count, columns) {
  if (!count) return -1;
  if (index < 0) return key === 'End' ? count - 1 : 0;
  const to = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[key];
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  if (to === undefined) return index;
  if (columns === 1 && (key === 'ArrowRight' || key === 'ArrowLeft')) return index;
  return Math.max(0, Math.min(count - 1, index + to));
}

/** Every folder of a tree with its depth, for Move to: [{ path: '', name: top, depth: 0 }, { path: 'Auth', name, depth: 1 }, ...]. */
export function folderChoices(tree, topName) {
  const out = [{ path: '', name: topName, depth: 0 }];
  const walk = (parent, depth) => {
    for (const path of tree.folders.filter(other => parentOf(other) === parent).sort((a, b) => nameOf(a).localeCompare(nameOf(b), undefined, { numeric: true, sensitivity: 'base' }))) {
      out.push({ path, name: nameOf(path), depth });
      walk(path, depth + 1);
    }
  };
  walk('', 1);
  return out;
}
