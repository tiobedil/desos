// The logic of a Spotlight, with no DOM: what a query finds, and how the
// highlight and the selection move. ui/spotlight.js draws it.

const fold = text => String(text).toLowerCase();

/** What every search says when it finds nothing. Never repeat the query in it: the same words fit every search. */
export const NO_RESULTS = { title: 'No results', text: 'Try a different search.' };

/**
 * Where `query` sits in `text`, as [start, end], or null. Case does not matter.
 * Every letter of the query must appear in the text, in the same order, but letters
 * may be skipped: "updte" finds "update", "rn" finds "run"; "rum", "ra" and "rnu" do not.
 * The range runs from the first matched letter to the last.
 */
export function matchRange(text, query) {
  const needle = fold(query.trim());
  if (!needle) return null;
  const hay = fold(text);
  const whole = hay.indexOf(needle);
  if (whole >= 0) return [whole, whole + needle.length];
  const start = hay.indexOf(needle[0]);
  if (start < 0) return null;
  let at = start;
  for (let i = 1; i < needle.length; i++) {
    at = hay.indexOf(needle[i], at + 1);
    if (at < 0) return null;
  }
  return [start, at + 1];
}

/**
 * What a query finds. A query matches an item by its title, or a whole group by
 * its label (then every item of the group shows). Even one letter matches.
 *   groups  [{ id, label }] in display order      items  [{ id, group, title, parent?, key? }]
 * An item with a `parent` (the id of another item of its group) is nested under it: it shows, one level in, only while
 * its parent is in `unfolded`, or when the query finds it (then its parent shows too, unfolded, to say whose it is).
 *
 * Folders: `trees` (optional) maps a group id, or "states:<parent id>" for the items nested under one item, to a folder tree
 * (client/folder-tree.js; an item sits in it by its `key`, its id by default). Folders unfold in place: without a query a
 * folder is open while `folder:<tree>:<path>` is in `unfolded`. A query that matches a folder's name brings everything in it
 * (unfolded), and an item the query finds shows with the folders around it, unfolded, so the path to it is plain. With a
 * query, `folded` (folder keys and item ids) folds what the query unfolded.
 *
 * Returns [{ group, range, items: [entry] }], empty groups left out. An entry is either an item,
 *   { item, range, depth, path, children?, open? }   (path: the folders it sits in, "" at the top)
 * or a folder,
 *   { folder: { key, tree, path, name }, range, depth, open, count }   (count: the items it holds, at any depth, that show)
 * A parent's entry says how many `children` it has (with a query: the ones it finds, or all of them when the parent's own
 * title or a folder around it matches) and whether it is `open`. A blank query returns everything, folded.
 */
export function searchGroups(groups, items, query, unfolded = new Set(), { trees = {}, folded = new Set() } = {}) {
  const results = [], blank = !query.trim();
  const keyOf = item => item.key ?? item.id;
  for (const group of groups) {
    const members = items.filter(item => item.group === group.id);
    const ids = new Set(members.map(item => item.id));
    const kids = new Map();
    for (const item of members) if (item.parent && ids.has(item.parent)) kids.set(item.parent, [...(kids.get(item.parent) ?? []), item]);
    const range = matchRange(group.label, query);
    // The rows of one tree. `covered`: a group, folder or parent around it matched, so everything shows. Returns the rows to
    // draw (folded folders leave theirs out), how many items show at all, and whether anything in it matched by itself.
    const rowsOf = (treeName, list, depth, covered) => {
      const tree = treeOf(trees[treeName]);
      // `revealed`: a folder around it matched by name, so its folders open too (a group name only lists them).
      const walk = (parent, level, shown, revealed) => {
        const rows = []; let count = 0, hit = false;
        for (const kid of kidsIn(tree, list, keyOf, parent)) {
          if (kid.folder) {
            const name = kid.folder.slice(kid.folder.lastIndexOf('/') + 1), folderRange = blank ? null : matchRange(name, query);
            const inner = walk(kid.folder, level + 1, shown || Boolean(folderRange), revealed || Boolean(folderRange));
            if (!blank && !shown && !folderRange && !inner.hit) continue;
            const key = `folder:${treeName}:${kid.folder}`;
            const open = blank ? unfolded.has(key) : !folded.has(key) && (Boolean(folderRange) || revealed || inner.hit || unfolded.has(key));
            rows.push({ folder: { key, tree: treeName, path: kid.folder, name }, range: folderRange, depth: level, open, count: inner.count });
            if (open) rows.push(...inner.rows);
            count += inner.count; hit ||= Boolean(folderRange) || inner.hit;
          } else {
            const item = kid.item, itemRange = blank ? null : matchRange(item.title, query);
            const children = kids.get(item.id) ?? [];
            const nested = children.length ? rowsOf(`states:${item.id}`, children, level + 1, shown || Boolean(itemRange)) : null;
            const childFound = Boolean(nested?.hit);
            if (!(blank || shown || itemRange || childFound)) continue;
            const open = Boolean(nested?.count) && !(!blank && folded.has(item.id)) && (unfolded.has(item.id) || childFound);
            rows.push({ item, range: itemRange, depth: level, path: parent, ...(nested?.count ? { children: nested.count, open } : {}) });
            if (open) rows.push(...nested.rows);
            count += 1; hit ||= Boolean(itemRange) || childFound;
          }
        }
        return { rows, count, hit };
      };
      return walk('', depth, covered, false);
    };
    const top = members.filter(item => !(item.parent && ids.has(item.parent)));
    const found = rowsOf(group.id, top, 0, blank || Boolean(range)).rows;
    if (found.length) results.push({ group, range, items: found });
  }
  return results;
}

const EMPTY_TREE = { folders: [], place: {}, order: {} };
const treeOf = tree => tree && Array.isArray(tree.folders) ? { folders: tree.folders, place: tree.place ?? {}, order: tree.order ?? {} } : EMPTY_TREE;
const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
const parentPath = path => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
/** What sits directly in `parent` of a tree, in its order (the same rule as kidsOf in client/folder-tree.js). An item whose
 * folder is not in the tree any more sits at the top. */
function kidsIn(tree, list, keyOf, parent) {
  const known = new Set(tree.folders);
  const where = item => { const at = tree.place[keyOf(item)] ?? ''; return known.has(at) ? at : ''; };
  const kids = [
    ...tree.folders.filter(path => parentPath(path) === parent).sort((a, b) => byName(a.slice(a.lastIndexOf('/') + 1), b.slice(b.lastIndexOf('/') + 1))).map(folder => ({ folder, key: `${folder.slice(folder.lastIndexOf('/') + 1)}/` })),
    ...list.filter(item => where(item) === parent).map(item => ({ item, key: keyOf(item) })),
  ];
  const rank = new Map((tree.order[parent] ?? []).map((key, index) => [key, index]));
  return [...kids.filter(kid => rank.has(kid.key)).sort((a, b) => rank.get(a.key) - rank.get(b.key)), ...kids.filter(kid => !rank.has(kid.key))];
}

/** The id of an entry of searchGroups: the item's id, or the folder's key. */
export const entryId = entry => entry.folder ? entry.folder.key : entry.item.id;

/** The ids from `a` to `b` in `ids`, both ends included, in list order. */
export function between(ids, a, b) {
  const first = ids.indexOf(a), last = ids.indexOf(b);
  if (first < 0 || last < 0) return [];
  return ids.slice(Math.min(first, last), Math.max(first, last) + 1);
}

/**
 * The highlight (the row Enter would add) and the selection (the rows ticked).
 * Every method takes `ids`: the rows that can be reached now, in frame order.
 * A selected row that a query hides stays selected; `hidden(ids)` lists those.
 */
export function createSpotlightState() {
  let active = null, anchor = null, base = null;
  let selected = new Set();
  const state = {
    get active() { return active; },
    get selected() { return selected; },
    get size() { return selected.size; },
    /** A query or the list changed: the highlight goes to the first row. */
    reset(ids) { active = ids[0] ?? null; anchor = null; base = null; },
    /** The list changed but the highlight may stay where it is, if its row survived. */
    keep(ids) { if (!ids.includes(active)) state.reset(ids); },
    highlight(id) { active = id; },
    /** Arrow keys. `extend` (Shift) grows or shrinks a range from where it started, like Finder. */
    move(ids, to, extend = false) {
      if (!ids.length) return;
      const at = ids.indexOf(active);
      const index = to === 'home' ? 0 : to === 'end' ? ids.length - 1 : Math.max(0, Math.min(ids.length - 1, (at < 0 ? (to > 0 ? -1 : ids.length) : at) + to));
      if (extend) {
        if (!base) { base = new Set(selected); anchor = active ?? ids[index]; }
        active = ids[index];
        selected = new Set([...base, ...between(ids, anchor, active)]);
      } else {
        active = ids[index];
        for (const id of ids) selected.delete(id);
        anchor = null; base = null;
      }
    },
    remove(id) { selected.delete(id); base = null; },
    toggle(id) {
      if (!selected.delete(id)) selected.add(id);
      active = id; anchor = id; base = null;
    },
    /** Shift-click: everything from the last clicked row to this one. */
    rangeTo(ids, id) {
      const from = anchor && ids.includes(anchor) ? anchor : active ?? id;
      for (const value of between(ids, from, id)) selected.add(value);
      active = id; anchor = from; base = null;
    },
    selectAll(ids) { selected = new Set([...selected, ...ids]); base = null; },
    /** Keeps only the selected rows that pass `test` (a folder row is never selected). */
    only(test) { selected = new Set([...selected].filter(test)); },
    clear() { selected = new Set(); anchor = null; base = null; },
    hidden(ids) { return [...selected].filter(id => !ids.includes(id)); },
    unselectHidden(ids) { selected = new Set([...selected].filter(id => ids.includes(id))); base = null; },
  };
  return state;
}
