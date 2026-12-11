// The folders and boards of the Boards section as a list of rows. No DOM: boards-panel.js turns it into the panel's rows.
// Folders are real folders in the project (see src/boards.js); a folder is named by its path,
// the names of the folders above it and its own joined by "/" ("" is the top).
import { matchRange } from './ui/spotlight-model.js';

export const parentOf = path => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
export const nameOf = path => path.slice(path.lastIndexOf('/') + 1);
export const joinPath = (parent, name) => parent ? `${parent}/${name}` : name;
const text = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
const folderCompare = (a, b) => text(nameOf(a), nameOf(b));

/**
 * How the list is ordered: `custom` (where it starts) is the order people set by dragging, kept in the project; or a
 * column, and which way. Pressing a column title again reverses it, and a third time is custom again.
 */
export const CUSTOM = 'custom';
export const SORT_KEYS = ['name', 'author', 'created', 'frames', 'sections'];
export const DEFAULT_SORT = { key: CUSTOM, dir: 'asc' };
export const isDefaultSort = sort => sort.key === CUSTOM;
export const cleanSort = sort => SORT_KEYS.includes(sort?.key) && ['asc', 'desc'].includes(sort?.dir) ? { key: sort.key, dir: sort.dir } : { ...DEFAULT_SORT };
/** What clicking a column title does: a new column starts ascending, then descending, then the list is back to custom. */
export const nextSort = (sort, key) => key !== sort.key ? { key, dir: 'asc' } : sort.dir === 'asc' ? { key, dir: 'desc' } : { ...DEFAULT_SORT };
const VALUE = {
  name: item => item.name, author: item => item.createdBy || '', created: item => Date.parse(item.createdAt) || 0,
  frames: item => item.frames ?? 0, sections: item => item.sections ?? 0,
};
/** A comparer for boards. A board with nothing in the column goes last whichever way it runs; equal ones go by name. */
function boardCompare({ key, dir }) {
  const value = VALUE[key], sign = dir === 'desc' ? -1 : 1;
  const missing = item => (key === 'author' || key === 'created') && !value(item);
  return (a, b) => {
    if (missing(a) !== missing(b)) return missing(a) ? 1 : -1;
    const x = value(a), y = value(b);
    return sign * (typeof x === 'number' ? x - y : text(x, y)) || text(a.name, b.name);
  };
}

/** Every folder, including the ones only a board points to, each one's parents too. */
export function allFolders(items, folders) {
  const all = new Set();
  for (const path of [...folders, ...items.map(item => item.folder ?? '')]) {
    for (let at = path; at; at = parentOf(at)) all.add(at);
  }
  return [...all];
}

/** What a folder or a board is called in the custom order: a board by its id, a folder by its name and a "/". */
export const orderKey = row => row.kind === 'folder' ? `${nameOf(row.path)}/` : row.item.id;

/**
 * The folders and boards that sit directly in `parent`, in the custom order: the ones the order lists, as it lists them,
 * then the rest in the default order (folders by name, then boards, oldest first). Entries for what is gone are ignored.
 * Returns [{ kind: 'folder', path } | { kind: 'board', item }].
 */
export function customKids({ items, folders, order = {} }, parent) {
  const every = allFolders(items, folders);
  const kids = [
    ...every.filter(path => parentOf(path) === parent).sort(folderCompare).map(path => ({ kind: 'folder', path })),
    ...items.filter(item => (item.folder ?? '') === parent).sort(boardCompare({ key: 'created', dir: 'asc' })).map(item => ({ kind: 'board', item })),
  ];
  const rank = new Map((order[parent] ?? []).map((key, index) => [key, index]));
  const listed = kids.filter(kid => rank.has(orderKey(kid))).sort((a, b) => rank.get(orderKey(a)) - rank.get(orderKey(b)));
  return [...listed, ...kids.filter(kid => !rank.has(orderKey(kid)))];
}

/**
 * The rows to draw, top to bottom.
 *   items    [{ id, name, folder, createdBy, … }]
 *   folders  every folder path
 *   open     a Set of the folder paths that are unfolded
 *   query    what was typed: letters in order, skipped letters allowed (see matchRange)
 *   order    the custom order, { "<folder path>": [keys] } (see customKids)
 *   sort     { key, dir }: `custom` follows `order`; a column puts the folders first, by name, and the boards by that column
 * A query finds a folder or a board by its name (a board by its author too, as typed); a folder that matches shows
 * everything in it, and a board that matches shows the folders around it, unfolded whatever `open` says. A blank query
 * shows the tree as it is folded.
 * Rows: { kind: 'folder', key, path, name, depth, range, open, empty } | { kind: 'board', key, item, depth, range }
 */
export function listRows({ items, folders, open = new Set(), query = '', order = {}, sort = DEFAULT_SORT }) {
  const needle = query.trim().toLowerCase();
  const every = allFolders(items, folders);
  const custom = sort.key === CUSTOM;
  const folderSign = sort.key === 'name' && sort.dir === 'desc' ? -1 : 1, compare = custom ? null : boardCompare(sort);
  const kidsOf = parent => custom ? customKids({ items, folders, order }, parent) : [
    ...every.filter(path => parentOf(path) === parent).sort((a, b) => folderSign * folderCompare(a, b)).map(path => ({ kind: 'folder', path })),
    ...items.filter(item => (item.folder ?? '') === parent).sort(compare).map(item => ({ kind: 'board', item })),
  ];
  function rowsIn(parent, depth, covered) {
    const out = [];
    for (const kid of kidsOf(parent)) {
      if (kid.kind === 'folder') {
        const path = kid.path, range = needle ? matchRange(nameOf(path), query) : null;
        const inner = rowsIn(path, depth + 1, covered || Boolean(range));
        if (needle && !covered && !range && !inner.length) continue;
        const unfolded = needle ? true : open.has(path);
        out.push({ kind: 'folder', key: `folder:${path}`, path, name: nameOf(path), depth, range, open: unfolded, empty: !every.some(other => parentOf(other) === path) && !items.some(item => (item.folder ?? '') === path) });
        if (unfolded) out.push(...inner);
      } else {
        const item = kid.item, range = needle ? matchRange(item.name, query) : null;
        if (needle && !covered && !range && !String(item.createdBy ?? '').toLowerCase().includes(needle)) continue;
        out.push({ kind: 'board', key: item.id, item, depth, range });
      }
    }
    return out;
  }
  return rowsIn('', 0, false);
}

/** The folders that hold `path` or sit in it, deepest last: what a folder's removal takes with it. */
export const within = (folders, path) => folders.filter(other => other === path || other.startsWith(`${path}/`)).sort((a, b) => a.split('/').length - b.split('/').length);

/** Where a dragged thing may go: null when it may, else why not. A folder cannot go into itself or what it holds. */
export function dropProblem(dragged, target) {
  if (dragged.kind === 'folder' && (target === dragged.path || target.startsWith(`${dragged.path}/`))) return 'inside';
  const here = dragged.kind === 'folder' ? parentOf(dragged.path) : dragged.folder ?? '';
  return here === target ? 'same' : null;
}

/** A folder path after `from` became `to`: the path of something that was in or at `from`. */
export const renamedPath = (path, from, to) => path === from ? to : path.startsWith(`${from}/`) ? to + path.slice(from.length) : path;
