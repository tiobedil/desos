// A tree of folders laid over a flat list of things that live elsewhere: the project's pages (by kind), the states of one page,
// or the canvases. Unlike the folders of boards (real folders on disk, see boards-tree.js), these folders are only names: moving a
// page into one never changes the page, its id or its file. No DOM and no files: the Page Manager, the Canvas app, the Add pages
// panel and the commands (src/document/commands/folders.js) all use these same functions.
//
// A tree is plain data, kept as JSON:
//   { folders: ["Auth", "Auth/Login"],                 every folder, by path ("/" joins the names; "" is the top)
//     place:   { "<item id>": "Auth/Login" },          where an item is; an item not listed is at the top
//     order:   { "<folder path>": ["<item id>", "<folder name>/", ...] } }   the order people set, per folder
// Anything the order does not list comes after, in the list's own order (folders first, by name; then the items as listed).
// Entries for what is gone are ignored, so a merge or a hand edit cannot break the tree.
import { matchRange } from './ui/spotlight-model.js';

export const parentOf = path => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
export const nameOf = path => path.slice(path.lastIndexOf('/') + 1);
export const joinPath = (parent, name) => parent ? `${parent}/${name}` : name;
export const MAX_FOLDER_NAME = 80;
const MAX_FOLDERS = 5000, MAX_ORDER = 5000;
const text = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

/** A refusal in words, for the person or the agent who asked. */
export class FolderError extends Error {
  constructor(message) { super(message); this.name = 'FolderError'; }
}

/** A folder's name as it is kept: one line, no "/" (it joins the names of a path), trimmed. Empty when nothing usable is left. */
export const cleanFolderName = value => typeof value === 'string'
  ? value.replace(/[\u0000-\u001f\u007f/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_FOLDER_NAME).trim()
  : '';
const isPath = path => typeof path === 'string' && path !== '' && path.split('/').every(name => name && name === cleanFolderName(name));
const isItemId = id => typeof id === 'string' && id !== '' && !id.endsWith('/') && id.length <= 300;

export const emptyTree = () => ({ folders: [], place: {}, order: {} });

/**
 * The tree with everything that cannot be right taken out: folders sorted and unique (each one's parents too), places that
 * point at a folder kept (the folder is made), order lists without repeats. Never throws.
 */
export function cleanTree(value) {
  const tree = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const all = new Set();
  const add = path => { for (let at = path; at; at = parentOf(at)) all.add(at); };
  for (const path of Array.isArray(tree.folders) ? tree.folders.slice(0, MAX_FOLDERS) : []) if (isPath(path)) add(path);
  const place = {};
  for (const [id, folder] of Object.entries(tree.place && typeof tree.place === 'object' ? tree.place : {})) {
    if (!isItemId(id) || !isPath(folder)) continue;
    place[id] = folder; add(folder);
  }
  const order = {};
  for (const [folder, keys] of Object.entries(tree.order && typeof tree.order === 'object' && !Array.isArray(tree.order) ? tree.order : {})) {
    if (folder !== '' && !all.has(folder)) continue;
    if (!Array.isArray(keys)) continue;
    const kept = [...new Set(keys.filter(key => typeof key === 'string' && (isItemId(key) || (key.endsWith('/') && isPath(key.slice(0, -1)) && !key.slice(0, -1).includes('/')))))].slice(0, MAX_ORDER);
    if (kept.length) order[folder] = kept;
  }
  return { folders: [...all].sort(text), place, order };
}

/** Where an item is ("" for the top). */
export const folderOf = (tree, id) => tree.place[id] ?? '';
const exists = (tree, path) => path === '' || tree.folders.includes(path);
const needFolder = (tree, path) => { if (!exists(tree, path)) throw new FolderError(`There is no folder "${path}".`); };
const kidsNames = (tree, parent) => tree.folders.filter(path => parentOf(path) === parent).map(nameOf);
/** A folder path after `from` became `to`: the path of something that was in or at `from`. */
export const renamedPath = (path, from, to) => path === from ? to : path.startsWith(`${from}/`) ? to + path.slice(from.length) : path;
const within = (path, folder) => path === folder || path.startsWith(`${folder}/`);
/** A name not taken in `parent` (ignoring letter case): the name itself, or "name 2", "name 3" and so on. */
function freeName(tree, parent, wanted, except = null) {
  const taken = kidsNames(tree, parent).filter(name => name !== except);
  if (!taken.some(name => same(name, wanted))) return wanted;
  for (let n = 2; ; n++) {
    const suffix = ` ${n}`, name = wanted.slice(0, MAX_FOLDER_NAME - suffix.length) + suffix;
    if (!taken.some(other => same(other, name))) return name;
  }
}
const named = value => {
  const name = cleanFolderName(value);
  if (!name) throw new FolderError('A folder needs a name.');
  return name;
};
/** Moves every path at or in `from` to `to`, in folders, places and order. */
function retarget(tree, from, to) {
  tree.folders = tree.folders.map(path => renamedPath(path, from, to));
  for (const id of Object.keys(tree.place)) tree.place[id] = renamedPath(tree.place[id], from, to);
  for (const key of Object.keys(tree.order)) {
    const next = renamedPath(key, from, to);
    if (next !== key) { tree.order[next] = tree.order[key]; delete tree.order[key]; }
  }
}
const dropKey = (tree, folder, key) => { if (tree.order[folder]) { tree.order[folder] = tree.order[folder].filter(entry => entry !== key); if (!tree.order[folder].length) delete tree.order[folder]; } };
const copy = tree => ({ folders: [...tree.folders], place: { ...tree.place }, order: Object.fromEntries(Object.entries(tree.order).map(([key, keys]) => [key, [...keys]])) });

/**
 * A new folder. `path` may name folders that do not exist yet ("Onboarding/Step A" makes both). Without `exact` a name that is
 * taken becomes "name 2" (so New folder never fails); with it, a taken name is refused. Returns { tree, path }.
 */
export function createFolder(input, path, { exact = false } = {}) {
  const tree = copy(cleanTree(input));
  if (typeof path !== 'string' || !path.split('/').every(name => cleanFolderName(name))) throw new FolderError('A folder needs a name.');
  const names = path.split('/').map(named);
  let parent = '';
  for (const [index, name] of names.entries()) {
    const last = index === names.length - 1;
    const existing = tree.folders.find(other => parentOf(other) === parent && same(nameOf(other), name));
    if (existing && !last) { parent = existing; continue; }
    if (existing && exact) throw new FolderError(`A folder called "${nameOf(existing)}" is already there.`);
    const chosen = last ? freeName(tree, parent, name) : name;
    const made = joinPath(parent, chosen);
    tree.folders.push(made);
    parent = made;
  }
  return { tree: cleanTree(tree), path: parent };
}

/** Renames a folder (what it holds goes with it). A name another folder there already has is refused. Returns { tree, path }. */
export function renameFolder(input, path, name) {
  const tree = copy(cleanTree(input));
  if (path === '') throw new FolderError('The top cannot be renamed.');
  needFolder(tree, path);
  const next = named(name), parent = parentOf(path), old = nameOf(path);
  if (next === old) return { tree, path };
  if (kidsNames(tree, parent).some(other => other !== old && same(other, next))) throw new FolderError(`A folder called "${next}" is already there.`);
  const to = joinPath(parent, next);
  retarget(tree, path, to);
  if (tree.order[parent]) tree.order[parent] = tree.order[parent].map(key => key === `${old}/` ? `${next}/` : key);
  return { tree: cleanTree(tree), path: to };
}

/** Moves a folder, with all it holds, into another folder ("" is the top). Returns { tree, path }. */
export function moveFolder(input, path, parent, { before = null } = {}) {
  const tree = copy(cleanTree(input));
  if (path === '') throw new FolderError('The top cannot be moved.');
  needFolder(tree, path); needFolder(tree, parent);
  if (within(parent, path)) throw new FolderError('A folder cannot go inside itself.');
  const name = nameOf(path), from = parentOf(path);
  let to = path;
  if (from !== parent) {
    if (kidsNames(tree, parent).some(other => same(other, name))) throw new FolderError(`A folder called "${name}" is already in "${parent || 'the top'}".`);
    to = joinPath(parent, name);
    dropKey(tree, from, `${name}/`);
    retarget(tree, path, to);
  }
  if (before !== null) placeKey(tree, parent, `${name}/`, before);
  return { tree: cleanTree(tree), path: to };
}

/**
 * Deletes a folder. Nothing it holds is deleted: its items and folders move up into the folder it was in, where the folder was
 * in that folder's order (a folder whose name is taken there becomes "name 2"). Returns { tree, parent, moved: { items, folders } }.
 */
export function removeFolder(input, path) {
  const tree = copy(cleanTree(input));
  if (path === '') throw new FolderError('The top cannot be deleted.');
  needFolder(tree, path);
  const parent = parentOf(path), leaf = nameOf(path);
  const items = Object.keys(tree.place).filter(id => tree.place[id] === path);
  const folders = tree.folders.filter(other => parentOf(other) === path);
  const own = tree.order[path] ?? [];
  delete tree.order[path];
  tree.folders = tree.folders.filter(other => other !== path);
  const renamed = new Map();
  for (const folder of folders) {
    const name = nameOf(folder), chosen = freeName(tree, parent, name);
    renamed.set(`${name}/`, `${chosen}/`);
    retarget(tree, folder, joinPath(parent, chosen));
  }
  for (const id of items) { if (parent) tree.place[id] = parent; else delete tree.place[id]; }
  // What it held takes its place in the folder above, in the order it had inside.
  const inside = own.flatMap(key => key.endsWith('/') ? (renamed.has(key) ? [renamed.get(key)] : []) : items.includes(key) ? [key] : []);
  const list = tree.order[parent] ?? [];
  const at = list.indexOf(`${leaf}/`);
  if (at >= 0) { list.splice(at, 1, ...inside.filter(key => !list.includes(key))); tree.order[parent] = list; }
  else if (list.length) tree.order[parent] = list;
  return { tree: cleanTree(tree), parent, moved: { items, folders: [...renamed.entries()].map(([from, to]) => ({ from: joinPath(path, from.slice(0, -1)), to: joinPath(parent, to.slice(0, -1)) })) } };
}

/** Puts `key` in `folder`'s order right before `before` (a key), or at the end when `before` is "" or not there. */
function placeKey(tree, folder, key, before) {
  const list = (tree.order[folder] ?? []).filter(entry => entry !== key);
  const at = before ? list.indexOf(before) : -1;
  if (at >= 0) list.splice(at, 0, key); else list.push(key);
  tree.order[folder] = list;
}

/**
 * Puts items into a folder ("" is the top). With `before` (a key: an item id, or a folder name and "/") they go right before
 * it in that folder's order; with `before: ""` at its end; without it they keep no set place (after what the order lists).
 * `known` (a Set) refuses ids that are not items of this tree. Returns { tree }.
 */
export function putItems(input, ids, folder, { before = null, known = null } = {}) {
  const tree = copy(cleanTree(input));
  needFolder(tree, folder);
  if (!Array.isArray(ids) || !ids.length || !ids.every(isItemId)) throw new FolderError('Say which items to move.');
  for (const id of ids) if (known && !known.has(id)) throw new FolderError(`"${id}" is not here.`);
  for (const id of ids) {
    const from = folderOf(tree, id);
    if (from !== folder) dropKey(tree, from, id);
    if (folder) tree.place[id] = folder; else delete tree.place[id];
  }
  if (before !== null) for (const id of ids) placeKey(tree, folder, id, before === '' ? null : before);
  return { tree: cleanTree(tree) };
}

/** Sets the order of one folder: item ids, and folder names ending in "/". An empty list goes back to the default order. */
export function setOrder(input, folder, keys) {
  const tree = copy(cleanTree(input));
  needFolder(tree, folder);
  if (!Array.isArray(keys) || keys.length > MAX_ORDER || !keys.every(key => typeof key === 'string')) throw new FolderError('That is not an order.');
  if (keys.length) tree.order[folder] = [...new Set(keys)]; else delete tree.order[folder];
  return { tree: cleanTree(tree) };
}

/** The same text for the same tree, whatever order its keys were written in: two trees are equal when their keys are. */
export function treeKey(input) {
  const tree = cleanTree(input);
  const sorted = object => Object.fromEntries(Object.keys(object).sort(text).map(key => [key, object[key]]));
  return JSON.stringify({ folders: tree.folders, place: sorted(tree.place), order: sorted(tree.order) });
}

/** Takes out the places of items that are not in `ids` any more (a page removed from the project), and their order entries. */
export function forgetItems(input, ids) {
  const tree = copy(cleanTree(input)), keep = new Set(ids);
  for (const id of Object.keys(tree.place)) if (!keep.has(id)) delete tree.place[id];
  for (const folder of Object.keys(tree.order)) {
    tree.order[folder] = tree.order[folder].filter(key => key.endsWith('/') || keep.has(key));
    if (!tree.order[folder].length) delete tree.order[folder];
  }
  return cleanTree(tree);
}

/**
 * What sits directly in `parent`, in order: the keys the order lists, as it lists them, then the rest (folders by name, then
 * the items in the order of `items`). Returns [{ kind: 'folder', path } | { kind: 'item', item }].
 */
export function kidsOf(tree, items, parent) {
  const kids = [
    ...tree.folders.filter(path => parentOf(path) === parent).sort((a, b) => text(nameOf(a), nameOf(b))).map(path => ({ kind: 'folder', path })),
    ...items.filter(item => folderOf(tree, item.id) === parent).map(item => ({ kind: 'item', item })),
  ];
  const keyOf = kid => kid.kind === 'folder' ? `${nameOf(kid.path)}/` : kid.item.id;
  const rank = new Map((tree.order[parent] ?? []).map((key, index) => [key, index]));
  const listed = kids.filter(kid => rank.has(keyOf(kid))).sort((a, b) => rank.get(keyOf(a)) - rank.get(keyOf(b)));
  return [...listed, ...kids.filter(kid => !rank.has(keyOf(kid)))];
}
export const keyOfKid = kid => kid.kind === 'folder' ? `${nameOf(kid.path)}/` : kid.item.id;

/** How many things sit directly in a folder. */
export const countIn = (tree, items, path) => tree.folders.filter(other => parentOf(other) === path).length + items.filter(item => folderOf(tree, item.id) === path).length;

/**
 * What a search finds, as one flat list with the path of each hit. Letters in order, skipped letters allowed (matchRange).
 * A folder whose name matches brings everything in it, at any depth, whether or not that matches; an item matches by `title`.
 * `also(item)` keeps an item that does not match by itself (the page of a state that matches); its range is then null.
 * Returns [{ kind: 'folder', path, range } | { kind: 'item', item, folder, range, via? }] in tree order; `via` is the matching
 * folder an item came with.
 */
export function searchTree(tree, items, query, also = null) {
  if (!String(query ?? '').trim()) return [];
  const out = [];
  function walk(parent, via) {
    for (const kid of kidsOf(tree, items, parent)) {
      if (kid.kind === 'folder') {
        const range = matchRange(nameOf(kid.path), query);
        if (via || range) out.push({ kind: 'folder', path: kid.path, range, ...(via ? { via } : {}) });
        walk(kid.path, via ?? (range ? kid.path : null));
      } else {
        const range = matchRange(kid.item.title ?? kid.item.id, query);
        if (via || range || also?.(kid.item)) out.push({ kind: 'item', item: kid.item, folder: parent, range, ...(via ? { via } : {}) });
      }
    }
  }
  walk('', null);
  return out;
}

/**
 * The rows of a tree drawn as an outline (the Add pages panel): folders unfold in place. With a query, a folder whose name
 * matches shows all it holds, unfolded; an item that matches shows with the folders around it, unfolded; nothing else shows.
 * Without one, `open` (a Set of paths) says which folders are unfolded. `match(item, query)` says whether an item matches (its
 * title, by default): a range to mark, `true` to show it unmarked, or null.
 * Rows: { kind: 'folder', path, name, depth, range, open, count } | { kind: 'item', item, folder, depth, range }.
 */
export function outlineRows(tree, items, { open = new Set(), query = '', match = (item, words) => matchRange(item.title ?? item.id, words) } = {}) {
  const needle = String(query ?? '').trim();
  function rowsIn(parent, depth, covered) {
    const out = [];
    for (const kid of kidsOf(tree, items, parent)) {
      if (kid.kind === 'folder') {
        const range = needle ? matchRange(nameOf(kid.path), query) : null;
        const inner = rowsIn(kid.path, depth + 1, covered || Boolean(range));
        if (needle && !covered && !range && !inner.length) continue;
        const unfolded = needle ? true : open.has(kid.path);
        out.push({ kind: 'folder', path: kid.path, name: nameOf(kid.path), depth, range, open: unfolded, count: countIn(tree, items, kid.path) });
        if (unfolded) out.push(...inner);
      } else {
        const found = needle ? match(kid.item, query) : null;
        if (needle && !covered && !found) continue;
        out.push({ kind: 'item', item: kid.item, folder: parent, depth, range: Array.isArray(found) ? found : null });
      }
    }
    return out;
  }
  return rowsIn('', 0, false);
}

/** "Auth / Login": a folder path as people read it. */
export const pathLabel = path => path.split('/').join(' / ');
