// The folders and layouts of the Layouts drawer as a list of rows. No DOM: layouts.js draws it.
// Folders are real folders in the project (see src/layouts.js); a folder is named by its path,
// the names of the folders above it and its own joined by "/" ("" is the top).
import { matchRange } from './ui/spotlight-model.js';

export const parentOf = path => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
export const nameOf = path => path.slice(path.lastIndexOf('/') + 1);
export const joinPath = (parent, name) => parent ? `${parent}/${name}` : name;
const folderCompare = (a, b) => nameOf(a).localeCompare(nameOf(b), undefined, { numeric: true, sensitivity: 'base' });

/** Every folder, including the ones only a layout points to, each one's parents too. */
export function allFolders(items, folders) {
  const all = new Set();
  for (const path of [...folders, ...items.map(item => item.folder ?? '')]) {
    for (let at = path; at; at = parentOf(at)) all.add(at);
  }
  return [...all];
}

/**
 * The rows to draw, top to bottom.
 *   items    [{ id, name, folder, createdBy, … }] in the order they should show
 *   folders  every folder path
 *   open     a Set of the folder paths that are unfolded
 *   query    what was typed: letters in order, skipped letters allowed (see matchRange)
 * Folders come first, by name, then layouts. A query finds a folder or a layout by its name (a layout by its
 * author too, as typed); a folder that matches shows everything in it, and a layout that matches shows the
 * folders around it, unfolded whatever `open` says. A blank query shows the tree as it is folded.
 * Rows: { kind: 'folder', key, path, name, depth, range, open, empty } | { kind: 'layout', key, item, depth, range }
 */
export function listRows({ items, folders, open = new Set(), query = '' }) {
  const needle = query.trim().toLowerCase();
  const every = allFolders(items, folders);
  const childrenOf = parent => every.filter(path => parentOf(path) === parent).sort(folderCompare);
  const layoutsIn = parent => items.filter(item => (item.folder ?? '') === parent);
  function rowsIn(parent, depth, covered) {
    const out = [];
    for (const path of childrenOf(parent)) {
      const range = needle ? matchRange(nameOf(path), query) : null;
      const inner = rowsIn(path, depth + 1, covered || Boolean(range));
      if (needle && !covered && !range && !inner.length) continue;
      const unfolded = needle ? true : open.has(path);
      out.push({ kind: 'folder', key: `folder:${path}`, path, name: nameOf(path), depth, range, open: unfolded, empty: !childrenOf(path).length && !layoutsIn(path).length });
      if (unfolded) out.push(...inner);
    }
    for (const item of layoutsIn(parent)) {
      const range = needle ? matchRange(item.name, query) : null;
      if (needle && !covered && !range && !String(item.createdBy ?? '').toLowerCase().includes(needle)) continue;
      out.push({ kind: 'layout', key: item.id, item, depth, range });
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
