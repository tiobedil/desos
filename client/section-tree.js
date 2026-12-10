// Sections are containers on the canvas. Anything listed in the Layers drawer (frames,
// texts and other sections) can sit inside one. Membership is a map from a layer key
// ("screen:<id>", "text:<id>", "section:<id>") to the id of the section it is in; a key
// missing from the map is at the top level.
//
// The layer order (`objectOrder`, bottom to top) stays one flat list. The drawn order is
// derived from it: a section is drawn right below everything inside it, and the members
// of a section keep their order from the flat list.

import { keptColor } from './palette.js';

export const SECTION_MAX = 200, SECTION_MIN = 80;
const TEXT_MAX = 500;

const number = n => Number.isFinite(n) && Math.abs(n) <= 160000;
export function readSections(value) {
  if (!Array.isArray(value)) return [];
  const ids = new Set();
  return value.slice(0, SECTION_MAX).filter(s => s && typeof s.id === 'string' && s.id.length <= 100 && !ids.has(s.id) && ids.add(s.id)
    && number(s.x) && number(s.y) && number(s.width) && number(s.height) && s.width >= SECTION_MIN && s.height >= SECTION_MIN)
    .map(s => ({ id: s.id, x: s.x, y: s.y, width: s.width, height: s.height,
      title: typeof s.title === 'string' ? s.title.slice(0, 200) : 'Section',
      description: typeof s.description === 'string' ? s.description.slice(0, TEXT_MAX) : '',
      showTitle: s.showTitle !== false, showDescription: s.showDescription !== false, ...keptColor(s.color) }));
}
/** Keep only memberships whose key and section exist, and that do not loop. */
export function readParents(value, keys, sectionIds) {
  const parents = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return parents;
  for (const [key, id] of Object.entries(value)) if (keys.has(key) && sectionIds.has(id) && key !== `section:${id}`) parents[key] = id;
  for (const key of Object.keys(parents)) if (ancestors(key, parents).includes(key.startsWith('section:') ? key.slice(8) : null)) delete parents[key];
  return parents;
}
/** The ids of the sections a key is inside, innermost first. */
export function ancestors(key, parents) {
  const list = [];let id = parents[key];
  while (id && !list.includes(id)) { list.push(id);id = parents[`section:${id}`]; }
  return list;
}
/** Every key inside a section, at any depth. */
export function descendants(sectionId, parents) {
  return Object.keys(parents).filter(key => ancestors(key, parents).includes(sectionId));
}
// Children of each parent (null for the top level), in the order of the flat list.
function childrenOf(order, parents) {
  const children = new Map([[null, []]]), present = new Set(order);
  for (const key of order) {
    const parent = parents[key] && present.has(`section:${parents[key]}`) ? parents[key] : null;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(key);
  }
  return children;
}
/** The drawn order, bottom to top: each section right below its members. */
export function treeOrder(order, parents) {
  const children = childrenOf(order, parents), result = [];
  const walk = (key, seen) => {
    result.push(key);
    const id = key.startsWith('section:') ? key.slice(8) : null;
    if (id && !seen.has(id)) for (const child of children.get(id) ?? []) walk(child, new Set([...seen, id]));
  };
  for (const key of children.get(null)) walk(key, new Set());
  return result;
}
/** The Layers drawer's rows, top first: each section followed by its members, one level deeper. */
export function layerRows(order, parents) {
  const children = childrenOf(order, parents), rows = [];
  const walk = (key, depth, seen) => {
    rows.push({ key, depth });
    const id = key.startsWith('section:') ? key.slice(8) : null;
    if (id && !seen.has(id)) for (const child of [...(children.get(id) ?? [])].reverse()) walk(child, depth + 1, new Set([...seen, id]));
  };
  for (const key of [...children.get(null)].reverse()) walk(key, 0, new Set());
  return rows;
}
/**
 * The innermost section holding the middle of `rect`, or null. Sections in `skip` (the
 * thing itself and what is inside it) do not count. With `whole` (for a section looking
 * for its parent) only a section that covers all of `rect`, and is larger, counts: a
 * section never sits inside a smaller one.
 */
export function sectionAt(rect, sections, skip = new Set(), whole = false) {
  const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
  const holds = s => whole
    ? s.x <= rect.x && s.y <= rect.y && s.x + s.width >= rect.x + rect.width && s.y + s.height >= rect.y + rect.height && s.width * s.height > rect.width * rect.height
    : x >= s.x && x <= s.x + s.width && y >= s.y && y <= s.y + s.height;
  let best = null;
  for (const s of sections) if (!skip.has(s.id) && s !== rect && holds(s) && (!best || s.width * s.height < best.width * best.height)) best = s;
  return best;
}
