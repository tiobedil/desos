// What the commands share: finding an object by name, its place and size, moving things (with what is
// inside a section and the arrows between them), which section holds what, and removing and copying.
// Everything here works on the model (model.js) and is the canvas's own behaviour written without a page.
import { extent } from "../../client/extent.js";
import { boundPoint, arrowGeometry } from "../../client/arrow-geometry.js";
import { moveRoute } from "../../client/arrow-route.js";
import { ancestors, descendants, sectionAt } from "../../client/section-tree.js";
import { bounds } from "../../client/geometry.js";
import { DocumentError } from "./format.js";
import { estimateTextHeight } from "./read.js";

export const HEADER_HEIGHT = 32;
const KINDS = ["screen", "text", "section", "arrow", "decision"];

/** How tall a header strip is in canvas pixels at a zoom: it keeps its size on screen, so zoomed far out it is taller in canvas pixels. */
export const headerHeight = (zoom = 1) => HEADER_HEIGHT / Math.max(zoom, 0.1);

export const keyOf = (kind, id) => `${kind}:${id}`;
export const splitKey = key => { const at = key.indexOf(":"); return [key.slice(0, at), key.slice(at + 1)]; };

export const find = (model, key) => {
  const [kind, id] = splitKey(key);
  const list = kind === "screen" ? model.screens : kind === "text" ? model.texts : kind === "section" ? model.sections : kind === "arrow" ? model.arrows : kind === "decision" ? model.decisions : null;
  return list?.find(item => item.id === id) ?? null;
};

/** What a person calls an object: a screen's or section's title, the start of a text's words. */
export function nameOf(model, key) {
  const object = find(model, key), [kind] = splitKey(key);
  if (!object) return key;
  if (kind === "screen" || kind === "section") return object.title;
  if (kind === "text") return object.html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
  if (kind === "decision") return object.text || "Decision";
  return object.label?.text ?? "";
}

/**
 * Finds an object from what an agent writes: its full key ("screen:abc"), its id, or its name when exactly one has it.
 * `kinds` limits what may be meant. Throws, in words, when nothing or more than one matches.
 */
export function resolveRef(model, ref, { kinds = KINDS, named = {} } = {}) {
  if (typeof ref !== "string" || !ref) throw new DocumentError("An object is named by a string: its key (screen:<id>), its id or its title.");
  if (ref.startsWith("$")) {
    if (!named[ref.slice(1)]) throw new DocumentError(`Nothing was named ${ref} earlier in this batch.`);
    return resolveRef(model, named[ref.slice(1)], { kinds, named });
  }
  const colon = ref.indexOf(":");
  if (colon > 0 && KINDS.includes(ref.slice(0, colon))) {
    if (!kinds.includes(ref.slice(0, colon))) throw new DocumentError(`${ref} is a ${ref.slice(0, colon)}; this needs ${kinds.join(" or ")}.`);
    if (!find(model, ref)) throw new DocumentError(`There is no ${ref}.`);
    return ref;
  }
  const all = kinds.flatMap(kind => allKeys(model, kind));
  const byId = all.filter(key => splitKey(key)[1] === ref);
  if (byId.length === 1) return byId[0];
  const byName = all.filter(key => nameOf(model, key).toLowerCase() === ref.toLowerCase());
  if (byName.length === 1) return byName[0];
  const options = (byId.length > 1 ? byId : byName).map(key => `${key} (${nameOf(model, key) || "no name"})`);
  if (options.length) throw new DocumentError(`"${ref}" could be more than one object: ${options.join(", ")}. Use the key.`);
  throw new DocumentError(`No ${kinds.join(" or ")} is called "${ref}".`);
}

export const keysOfKind = (model, kind) => allKeys(model, kind);
export const allKeys = (model, kind) => (kind === "screen" ? model.screens : kind === "text" ? model.texts : kind === "section" ? model.sections : kind === "arrow" ? model.arrows : model.decisions).map(item => keyOf(kind, item.id));

/** A thing's box. A text that fits its words keeps no height, so it is estimated (the page measures the real one). A decision is kept by its middle; here it is a box. */
export function rectOf(model, key) {
  const object = find(model, key), [kind] = splitKey(key);
  if (!object) return null;
  if (kind === "decision") return { x: object.x - object.width / 2, y: object.y - object.height / 2, width: object.width, height: object.height };
  if (kind === "text") return { x: object.x, y: object.y, width: object.width, height: object.fit ? estimateTextHeight(object) : object.height };
  if (kind === "arrow") return arrowBox(model, object);
  return { x: object.x, y: object.y, width: object.width, height: object.height };
}

/** The same box with the header strip a screen or section carries on its top edge, as snapping and wrapping count it. */
export function headedRect(model, key, zoom) {
  const rect = rectOf(model, key), [kind] = splitKey(key);
  if (!rect || (kind !== "screen" && kind !== "section")) return rect;
  const lift = headerHeight(zoom);
  return { x: rect.x, y: rect.y - lift, width: rect.width, height: rect.height + lift };
}

export function setPosition(model, key, x, y) {
  const object = find(model, key), [kind] = splitKey(key);
  if (kind === "decision") { object.x = x + object.width / 2; object.y = y + object.height / 2; }
  else { object.x = x; object.y = y; }
}

/** What arrows can attach to, as the canvas gives it to them: screens (an arrow to a top side meets the top of the header), texts, sections, decisions. */
export function arrowObjects(model, zoom = 1) {
  const lift = headerHeight(zoom);
  const boxed = d => !!d.text?.trim(), POINT = 10;
  const outgoing = id => new Set(model.arrows.filter(a => a.start.binding?.objectId === id).map(a => a.start.binding.side));
  return [
    ...model.screens.map(s => ({ id: s.id, x: s.x, y: s.y, width: s.width, height: s.height, inset: { top: -lift } })),
    ...model.texts.map(t => ({ id: t.id, ...rectOf(model, keyOf("text", t.id)) })),
    ...model.sections.map(s => ({ id: s.id, x: s.x, y: s.y, width: s.width, height: s.height, inset: { top: -lift } })),
    ...model.decisions.map(d => {
      const box = { id: d.id, x: d.x - d.width / 2, y: d.y - d.height / 2, width: d.width, height: d.height, pointOnly: !boxed(d) };
      if (boxed(d)) { const out = outgoing(d.id); box.inset = Object.fromEntries(["top", "right", "bottom", "left"].map(side => [side, out.has(side) ? 0 : POINT])); }
      return box;
    }),
  ];
}

function arrowBox(model, arrow) {
  const points = arrowGeometry(arrow, arrowObjects(model)).samples;
  const x = Math.min(...points.map(p => p.x)), y = Math.min(...points.map(p => p.y));
  return { x, y, width: Math.max(...points.map(p => p.x)) - x, height: Math.max(...points.map(p => p.y)) - y };
}

/** Bound ends take the place of what they are bound to; an end bound to something that is gone becomes a free end where it was. */
export function refreshArrows(model) {
  const objects = arrowObjects(model);
  for (const arrow of model.arrows) for (const name of ["start", "end"]) {
    const point = arrow[name];
    if (!point.binding) continue;
    const resolved = boundPoint(point.binding, objects);
    if (resolved) { point.x = resolved.x; point.y = resolved.y; } else delete point.binding;
  }
}

/** The keys that move, rest and are inside with these: a section brings everything inside it. */
export function withContents(model, keys) {
  const all = new Set(keys);
  for (const key of keys) if (key.startsWith("section:")) for (const inner of descendants(key.slice(8), model.parents)) all.add(inner);
  return all;
}

/** Keeps only the objects that are not inside another object in the list (what moves, measures and spaces as one). */
export function outermost(model, keys) {
  const set = new Set(keys);
  return keys.filter(key => !ancestors(key, model.parents).some(id => set.has(`section:${id}`)));
}

/** Decisions whose middle is inside a box, and arrows with both ends in it or held by something in it: what a section carries. */
function contentsOf(model, boxes, moved) {
  const inside = p => boxes.some(b => p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height);
  const decisions = model.decisions.filter(d => inside(d)).map(d => d.id);
  const held = new Set([...moved].filter(key => key.startsWith("screen:") || key.startsWith("text:") || key.startsWith("section:")).map(key => splitKey(key)[1]).concat(decisions));
  const arrows = model.arrows.filter(a => [a.start, a.end].every(p => p.binding ? held.has(p.binding.objectId) : inside(p))).map(a => a.id);
  return { decisions, arrows };
}

/**
 * Moves things by (dx, dy), with what is inside any section among them (its screens, texts, sections, the decisions and arrows
 * inside it). A moved arrow keeps its shape between what moved; an arrow held by something that stays only has its free end move.
 * Refuses a move that would carry anything off the canvas. Returns the keys that moved.
 */
export function moveKeys(model, keys, dx, dy) {
  if (!dx && !dy) return [...withContents(model, keys)];
  const moved = withContents(model, keys);
  const boxes = keys.filter(key => key.startsWith("section:")).map(key => rectOf(model, key));
  const carried = boxes.length ? contentsOf(model, boxes, moved) : { decisions: [], arrows: [] };
  const standing = [...moved].map(key => ({ key, rect: rectOf(model, key) }));
  for (const { key, rect } of standing) {
    if (rect.x + dx < 0 || rect.y + dy < 0 || rect.x + dx + rect.width > extent.width || rect.y + dy + rect.height > extent.height)
      throw new DocumentError(`Moving by (${dx}, ${dy}) would take ${key} off the canvas, which is ${extent.width} by ${extent.height}.`);
  }
  for (const { key, rect } of standing) setPosition(model, key, Math.round(rect.x + dx), Math.round(rect.y + dy));
  for (const id of carried.decisions) { const d = model.decisions.find(item => item.id === id); d.x += dx; d.y += dy; }
  const movingIds = new Set([...[...moved].map(key => splitKey(key)[1]), ...carried.decisions]);
  for (const arrow of model.arrows) {
    const whole = carried.arrows.includes(arrow.id) || [arrow.start, arrow.end].every(p => p.binding && movingIds.has(p.binding.objectId));
    if (whole) { for (const name of ["start", "end"]) if (!arrow[name].binding) { arrow[name].x += dx; arrow[name].y += dy; } if (arrow.route) arrow.route = moveRoute(arrow.route, dx, dy); }
  }
  refreshArrows(model);
  return [...moved];
}

/** After a move, each thing belongs to the innermost section holding its middle (a section, to the smallest larger section that covers it). */
export function adopt(model, keys) {
  for (const key of keys) {
    const rect = rectOf(model, key);
    if (!rect) continue;
    const skip = new Set(key.startsWith("section:") ? [key.slice(8), ...descendants(key.slice(8), model.parents).filter(k => k.startsWith("section:")).map(k => k.slice(8))] : []);
    const section = sectionAt(rect, model.sections, skip, key.startsWith("section:"));
    if (section) model.parents[key] = section.id; else delete model.parents[key];
  }
}

/** Puts things inside a section (or, with null, at the top level); the section grows to hold them, and so do the sections around it. */
export function place(model, keys, sectionId) {
  for (const key of keys) {
    if (sectionId && (key === `section:${sectionId}` || (key.startsWith("section:") && ancestors(`section:${sectionId}`, model.parents).includes(key.slice(8))))) continue;
    if (sectionId) model.parents[key] = sectionId; else delete model.parents[key];
  }
  let section = sectionId && model.sections.find(s => s.id === sectionId);
  while (section) {
    const inside = descendants(section.id, model.parents).filter(k => model.parents[k] === section.id).map(k => rectOf(model, k)).filter(Boolean);
    if (inside.length) {
      const box = bounds([section, ...inside.map(r => ({ x: r.x - 40, y: r.y - 40, width: r.width + 80, height: r.height + 80 }))]);
      Object.assign(section, { x: Math.max(0, box.x), y: Math.max(0, box.y), width: Math.min(box.width, extent.width), height: Math.min(box.height, extent.height) });
    }
    section = model.sections.find(s => s.id === model.parents[`section:${section.id}`]);
  }
}

/**
 * Removes things. A section goes with everything inside it: screens, texts, sections, and the decisions and arrows inside.
 * An arrow held by something removed lets go and stays where it was. Returns the keys removed.
 */
export function removeKeys(model, keys) {
  const doomed = withContents(model, keys);
  const boxes = keys.filter(key => key.startsWith("section:")).map(key => rectOf(model, key));
  const carried = boxes.length ? contentsOf(model, boxes, doomed) : { decisions: [], arrows: [] };
  refreshArrows(model);
  for (const id of carried.decisions) doomed.add(`decision:${id}`);
  for (const id of carried.arrows) doomed.add(`arrow:${id}`);
  const ids = new Set([...doomed].map(key => splitKey(key)[1]));
  model.screens = model.screens.filter(s => !doomed.has(`screen:${s.id}`));
  model.texts = model.texts.filter(t => !doomed.has(`text:${t.id}`));
  model.sections = model.sections.filter(s => !doomed.has(`section:${s.id}`));
  model.decisions = model.decisions.filter(d => !doomed.has(`decision:${d.id}`));
  model.arrows = model.arrows.filter(a => !doomed.has(`arrow:${a.id}`));
  for (const arrow of model.arrows) for (const name of ["start", "end"]) if (arrow[name].binding && ids.has(arrow[name].binding.objectId)) delete arrow[name].binding;
  for (const key of Object.keys(model.parents)) if (doomed.has(key)) delete model.parents[key];
  return [...doomed];
}

/**
 * After a section is drawn or resized: it finds its parent (the smallest section covering it), takes in what it now
 * fully covers from its own level or above, and lets go of members whose middle is no longer inside it.
 */
export function settleSection(model, section) {
  const key = `section:${section.id}`, parents = model.parents;
  const own = new Set([section.id, ...descendants(section.id, parents).filter(k => k.startsWith("section:")).map(k => k.slice(8))]);
  const parent = sectionAt(section, model.sections, own, true);
  if (parent) parents[key] = parent.id; else delete parents[key];
  const inside = r => { const x = r.x + r.width / 2, y = r.y + r.height / 2; return x >= section.x && x <= section.x + section.width && y >= section.y && y <= section.y + section.height; };
  for (const [k, p] of Object.entries(parents)) if (p === section.id && rectOf(model, k) && !inside(rectOf(model, k))) { if (parent) parents[k] = parent.id; else delete parents[k]; }
  const covered = r => r.x >= section.x && r.y >= section.y && r.x + r.width <= section.x + section.width && r.y + r.height <= section.y + section.height;
  const levels = new Set([null, ...(parent ? [parent.id, ...ancestors(`section:${parent.id}`, parents)] : [])]);
  const candidates = [...model.screens.map(s => keyOf("screen", s.id)), ...model.texts.map(t => keyOf("text", t.id)), ...model.sections.filter(s => s !== section).map(s => keyOf("section", s.id))];
  for (const k of candidates) {
    const rect = rectOf(model, k);
    if (k.startsWith("section:") && rect.width * rect.height >= section.width * section.height) continue;
    if (levels.has(parents[k] ?? null) && covered(rect)) parents[k] = section.id;
  }
}
