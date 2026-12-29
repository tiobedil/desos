// The folders of components: one tree for the whole project (folder-tree.js), shared by the Component Manager, the Components
// tab of Add pages and the componentFolder.* commands. No DOM and no files.
//
// A component's group is only its first folder: a new component lands in the folder named after its group ("Module · Task" or
// "Module/Task" gives Module > Task; a component with no group sits at the top). What is kept is what people changed:
//   { folders, place, order,               as in folder-tree.js; place "" means "moved to the top", not "never moved"
//     moved: [["Global", "Shared"]] }      group folders that were renamed, moved or deleted, oldest first, so they stay so
// The groups are read from what shows the components (a host may group its own way), so nothing about them is written down.
import { cleanTree, cleanFolderName, joinPath, renamedPath } from './folder-tree.js';

/** The group of a component that has none. */
export const UNGROUPED = 'Components';
const MAX_MOVES = 500;

/** The folder a group starts as; "" (the top) for components with no group. */
export function groupFolder(group) {
  const path = String(group ?? '').split(/[/\\·]/).map(cleanFolderName).filter(Boolean).join('/');
  return path === UNGROUPED ? '' : path;
}

const within = (path, folder) => path === folder || path.startsWith(`${folder}/`);
/** Where a group folder is now, after the renames, moves and deletes made since. */
const replay = (moved, path) => moved.reduce((at, [from, to]) => {
  if (!within(at, from)) return at;
  return to ? renamedPath(at, from, to) : at.slice(from.length + 1);
}, path);

/** What is kept, with everything that cannot be right taken out. Never throws. */
export function cleanStored(value) {
  const input = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const folders = Array.isArray(input.folders) ? input.folders : [];
  const order = input.order && typeof input.order === 'object' ? input.order : {};
  // An order may belong to a group folder, which is not in `folders`: name it there so cleaning keeps the order.
  const tree = cleanTree({ folders: [...folders, ...Object.keys(order)], place: input.place, order });
  const real = cleanTree({ folders, place: input.place }).folders;
  const top = Object.entries(input.place && typeof input.place === 'object' ? input.place : {}).filter(([, folder]) => folder === '');
  const moved = (Array.isArray(input.moved) ? input.moved : [])
    .filter(move => Array.isArray(move) && typeof move[0] === 'string' && move[0] && typeof move[1] === 'string').slice(-MAX_MOVES);
  return { folders: real, place: { ...tree.place, ...Object.fromEntries(top) }, order: tree.order, moved };
}

/** The same text for the same kept folders, whatever order the keys were written in. */
export function storedKey(value) {
  const { folders, place, order, moved } = cleanStored(value);
  const sorted = object => Object.fromEntries(Object.keys(object).sort().map(key => [key, object[key]]));
  return JSON.stringify({ folders, place: sorted(place), order: sorted(order), moved });
}

/** The tree as it shows: every component in its folder. `components` is [{ id, group }]. */
export function componentTree(value, components) {
  const stored = cleanStored(value), folders = [...stored.folders], place = {};
  for (const { id, group } of components) {
    const home = replay(stored.moved, groupFolder(group));
    if (home) folders.push(home);
    const at = stored.place[id] ?? home;
    if (at) place[id] = at;
  }
  return cleanTree({ folders, place, order: stored.order });
}

/**
 * Makes one change and says what to keep. `change(tree)` is a folder-tree.js operation on the tree as it shows; `moves(result)`
 * names the folders it renamed, moved or deleted, as [from, to]; `put` the components it placed. Returns { stored, result }.
 */
export function editComponentTree(value, components, change, { moves = () => [], put = [] } = {}) {
  const stored = cleanStored(value), before = componentTree(stored, components);
  const result = change(before), after = result.tree, made = moves(result);
  let homes = components.map(component => replay(stored.moved, groupFolder(component.group))).filter(Boolean);
  const moved = [...stored.moved];
  for (const move of made) {
    if (!homes.some(home => within(home, move[0]))) continue;
    moved.push(move);
    homes = homes.map(home => replay([move], home)).filter(Boolean);
  }
  const chosen = new Set([...Object.keys(stored.place), ...put]);
  const place = Object.fromEntries(components.filter(({ id }) => chosen.has(id)).map(({ id }) => [id, after.place[id] ?? '']));
  const folders = after.folders.filter(path => stored.folders.includes(path) || !before.folders.includes(path));
  // Orders of folders this view does not show (another grouping) stay as they were.
  const unseen = Object.entries(stored.order).filter(([path]) => path && !before.folders.includes(path)).map(([path, keys]) => [replay(made, path), keys]);
  return { stored: cleanStored({ folders, place, order: { ...Object.fromEntries(unseen), ...after.order }, moved }), result };
}

/**
 * The folders of an older file, which kept one tree per group, as one tree: each group's folders move inside the folder the
 * group starts as.
 */
export function fromGroupTrees(trees) {
  const folders = [], place = {}, order = {};
  for (const [group, value] of Object.entries(trees ?? {})) {
    const tree = cleanTree(value), home = groupFolder(group);
    const inHome = path => path ? joinPath(home, path) : home;
    for (const path of tree.folders) folders.push(inHome(path));
    for (const [id, path] of Object.entries(tree.place)) place[id] = inHome(path);
    for (const [path, keys] of Object.entries(tree.order)) order[inHome(path)] = keys;
  }
  return cleanStored({ folders, place, order });
}
