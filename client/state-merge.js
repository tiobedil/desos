// A three-way merge of a board's state, for when the file changed on disk (an agent, `tio-canvas do`, git, another tab) while this
// tab had changes of its own that were not saved yet. `base` is the state both started from, `mine` what this tab has and `theirs`
// what the file has now. What only one side changed is kept; what both changed is merged piece by piece, and where both changed the
// very same value, this tab's wins (the person is at the keyboard). Nothing here touches the DOM: pure, shared by the browser and the tests.
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const canonical = value => JSON.stringify(value, (_key, inner) => isObject(inner) ? Object.fromEntries(Object.keys(inner).sort().map(name => [name, inner[name]])) : inner);
const same = (a, b) => canonical(a) === canonical(b);
const hasId = list => list.every(item => isObject(item) && typeof item.id === 'string');

/** A list of things with an `id` (texts, arrows, sections): added things are kept, a thing both sides changed is merged, and a thing one side deleted is gone unless the other changed it. */
function mergeById(base, mine, theirs) {
  const find = (list, id) => list.find(item => item.id === id);
  const out = [];
  for (const item of mine) {
    const other = find(theirs, item.id), before = find(base, item.id);
    if (other) out.push(merge(before, item, other));
    else if (!before || !same(before, item)) out.push(item);
  }
  for (const item of theirs) {
    if (find(mine, item.id)) continue;
    const before = find(base, item.id);
    if (!before || !same(before, item)) out.push(item);
  }
  return out;
}

/** A list of plain values in an order (frame order, layer order): this tab's order, minus what the file removed, plus what the file added. */
function mergeValues(base, mine, theirs) {
  const had = new Set(base.map(canonical)), kept = new Set(theirs.map(canonical)), shown = new Set(mine.map(canonical));
  const out = mine.filter(item => !had.has(canonical(item)) || kept.has(canonical(item)));
  for (const item of theirs) if (!had.has(canonical(item)) && !shown.has(canonical(item))) out.push(item);
  return out;
}

export function merge(base, mine, theirs) {
  if (same(mine, theirs)) return mine;
  if (same(mine, base)) return theirs;
  if (same(theirs, base)) return mine;
  if (isObject(mine) && isObject(theirs)) {
    const before = isObject(base) ? base : {}, out = {};
    for (const key of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
      const value = merge(before[key], mine[key], theirs[key]);
      if (value !== undefined) out[key] = value;
    }
    return out;
  }
  if (Array.isArray(mine) && Array.isArray(theirs)) {
    const before = Array.isArray(base) ? base : [];
    if (hasId(mine) && hasId(theirs) && hasId(before)) return mergeById(before, mine, theirs);
    if ([...mine, ...theirs, ...before].every(item => item === null || typeof item !== 'object')) return mergeValues(before, mine, theirs);
  }
  return mine;
}

export const mergeStates = merge;
