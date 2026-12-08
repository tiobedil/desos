// Things any object can do: move, delete, copy, line up, space out, and sit higher or lower in the Layers.
import { extent } from "../../../client/extent.js";
import { bounds, duplicateOffset } from "../../../client/geometry.js";
import { arrangeScreens } from "../../../client/arrange.js";
import { measurements } from "../../../client/measure.js";
import { groupSpacing, spaceGroup, spacingApplies } from "../../../client/spacing.js";
import { smartLayout, reorderSmartLayout } from "../../../client/smart-selection.js";
import { reorderLevels, dropLayers } from "../../../client/layer-order.js";
import { moveRoute } from "../../../client/arrow-route.js";
import { DocumentError } from "../format.js";
import { adopt, keyOf, moveKeys, outermost, place, rectOf, refreshArrows, removeKeys, splitKey, withContents, headedRect, find } from "../objects.js";
import { titleFor } from "../model.js";
import { command } from "./define.js";

const MOVABLE = ["screen", "text", "section", "decision", "arrow"];
const SHAPES = ["screen", "text", "section"];

/** What a group of objects measures as: outermost objects with their boxes (a section's box is its own, header not counted, as the Gap field does). */
function group(ctx, refs, kinds = SHAPES) {
  const keys = outermost(ctx.model, ctx.refs(refs, kinds));
  return { keys, rects: keys.map(key => rectOf(ctx.model, key)) };
}

/** Moves each outermost object to the place `next` gives it, with what is inside it. */
function applyRects(ctx, keys, rects, next) {
  const moves = keys.map((key, i) => ({ key, dx: Math.round(next[i].x) - rects[i].x, dy: Math.round(next[i].y) - rects[i].y })).filter(move => move.dx || move.dy);
  const moved = [];
  for (const move of moves) moved.push(...moveKeys(ctx.model, [move.key], move.dx, move.dy));
  adopt(ctx.model, keys);
  return { moved: moves.length, keys: [...new Set(moved)] };
}

const nextNumber = (model, sourceId) => {
  const same = model.screens.filter(screen => (screen.sourceId ?? screen.id) === sourceId);
  return same.length ? Math.max(...same.map(screen => screen.number ?? 0)) + 1 : 0;
};

/** Copies things, with what is inside a section (its screens, texts, sections, and the decisions and arrows inside it). Returns { from → to } keys. */
export function copyKeys(ctx, keys, dx, dy) {
  const { model } = ctx, copies = new Map(), ids = new Map();
  const all = withContents(model, keys), sectionRoots = keys.filter(key => key.startsWith("section:"));
  const inSection = sectionRoots.length > 0;
  for (const key of all) {
    const [kind, id] = splitKey(key), source = find(model, key);
    if (kind === "screen") {
      if (model.screens.filter(screen => screen.instance).length >= 200) throw new DocumentError("The canvas supports up to 200 added screens.");
      const sourceId = source.sourceId ?? source.id, page = model.sources.get(sourceId);
      const number = source.missing ? source.number : nextNumber(model, sourceId);
      // A copy made with a section keeps a name its screen was given; a plain copy is numbered like a new screen. (The page keeps no
      // title for an unnamed screen: it is the page's title and its number, whenever it is loaded.)
      const keepName = inSection;
      const copy = { ...structuredClone(source), id: crypto.randomUUID(), sourceId, number, instance: true, x: source.x + dx, y: source.y + dy };
      if (keepName && source.name) copy.title = source.name; else { delete copy.name; copy.title = source.missing || !page ? source.title : titleFor(page, number); }
      model.screens.push(copy); copies.set(key, keyOf("screen", copy.id)); ids.set(id, copy.id);
    } else if (kind === "text") {
      const copy = { ...structuredClone(source), id: crypto.randomUUID(), x: source.x + dx, y: source.y + dy };
      model.texts.push(copy); copies.set(key, keyOf("text", copy.id)); ids.set(id, copy.id);
    } else if (kind === "section") {
      const copy = { ...structuredClone(source), id: crypto.randomUUID(), x: source.x + dx, y: source.y + dy };
      model.sections.push(copy); copies.set(key, keyOf("section", copy.id)); ids.set(id, copy.id);
    }
  }
  // Decisions and arrows lying inside the copied sections come along.
  if (sectionRoots.length) {
    const boxes = sectionRoots.map(key => rectOf(model, key));
    const inside = p => boxes.some(b => p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height);
    for (const decision of [...model.decisions]) if (inside(decision)) {
      const copy = { ...structuredClone(decision), id: crypto.randomUUID(), x: decision.x + dx, y: decision.y + dy };
      model.decisions.push(copy); ids.set(decision.id, copy.id); copies.set(keyOf("decision", decision.id), keyOf("decision", copy.id));
    }
    for (const arrow of [...model.arrows]) {
      if (![arrow.start, arrow.end].every(p => p.binding ? ids.has(p.binding.objectId) : inside(p))) continue;
      const copy = { ...structuredClone(arrow), id: crypto.randomUUID() };
      for (const name of ["start", "end"]) {
        if (copy[name].binding) copy[name].binding.objectId = ids.get(copy[name].binding.objectId);
        else { copy[name].x += dx; copy[name].y += dy; }
      }
      if (copy.route) copy.route = moveRoute(copy.route, dx, dy);
      model.arrows.push(copy); copies.set(keyOf("arrow", arrow.id), keyOf("arrow", copy.id));
    }
  }
  for (const [from, to] of copies) {
    const parent = model.parents[from];
    if (parent) model.parents[to] = copies.get(`section:${parent}`)?.slice(8) ?? parent;
  }
  // Copies of what a section holds sit right below the originals in Layers.
  if (inSection) {
    const fresh = new Set(copies.values());
    model.objectOrder = [...model.objectOrder.filter(key => !fresh.has(key))].flatMap(key => copies.has(key) ? [copies.get(key), key] : [key]);
  }
  refreshArrows(model);
  adopt(model, keys.map(key => copies.get(key)).filter(Boolean));
  return copies;
}

export default [
  command({
    name: "object.move",
    summary: "Moves screens, texts, sections, decisions or arrows. A section takes everything inside it along, and the arrows between what moved keep their shape. Give a shift (dx, dy) or the new top left (x, y) of the group.",
    ui: "Drag, or the arrow keys (10 px, 20 px with Shift)",
    args: {
      refs: { type: "refs", required: true },
      dx: { type: "number", description: "shift to the right" }, dy: { type: "number", description: "shift down" },
      x: { type: "number", description: "new left edge of the whole group" }, y: { type: "number", description: "new top edge of the whole group" },
    },
    returns: "{ moved: [keys] }",
    run(ctx, args) {
      const { model } = ctx, keys = outermost(model, ctx.refs(args.refs, MOVABLE));
      const arrows = keys.filter(key => key.startsWith("arrow:"));
      const shapes = keys.filter(key => !key.startsWith("arrow:"));
      let dx = args.dx ?? 0, dy = args.dy ?? 0;
      if (args.x !== undefined || args.y !== undefined) {
        const box = bounds((shapes.length ? shapes : arrows).map(key => rectOf(model, key)));
        if (args.x !== undefined) dx = args.x - box.x;
        if (args.y !== undefined) dy = args.y - box.y;
      }
      dx = Math.round(dx); dy = Math.round(dy);
      const moved = shapes.length ? moveKeys(model, shapes, dx, dy) : [];
      // An arrow moved on its own moves its free ends; an end held by something stays on it.
      for (const key of arrows) {
        const arrow = find(model, key);
        for (const name of ["start", "end"]) if (!arrow[name].binding) { arrow[name].x += dx; arrow[name].y += dy; }
        if (arrow.route && ![arrow.start, arrow.end].some(p => p.binding)) arrow.route = moveRoute(arrow.route, dx, dy);
        moved.push(key);
      }
      adopt(model, shapes);
      return { moved: [...new Set(moved)] };
    },
  }),
  command({
    name: "object.delete",
    summary: "Deletes objects. A section is deleted with everything inside it. An arrow held by something deleted lets go and stays where it was.",
    ui: "Delete or Backspace, or the right-click menu",
    args: { refs: { type: "refs", required: true } },
    returns: "{ removed: [keys] }",
    run(ctx, args) { return { removed: removeKeys(ctx.model, ctx.refs(args.refs, MOVABLE)) }; },
  }),
  command({
    name: "object.duplicate",
    summary: "Copies screens, texts or sections. A section is copied with everything inside it and the arrows and decisions lying inside. Without a shift the copy goes to the first free place beside the original.",
    ui: "Command+D, or Option+drag, or the right-click menu",
    args: { refs: { type: "refs", required: true }, dx: { type: "number" }, dy: { type: "number" } },
    returns: "{ copies: { from: to } }",
    run(ctx, args) {
      const { model } = ctx, keys = outermost(model, ctx.refs(args.refs, SHAPES));
      let dx = args.dx, dy = args.dy;
      if (dx === undefined && dy === undefined) {
        const everything = withContents(model, keys), box = bounds([...everything].map(key => headedRect(model, key, ctx.zoom)));
        const others = ["screen", "text", "section"].flatMap(kind => (kind === "screen" ? model.screens : kind === "text" ? model.texts : model.sections).map(item => keyOf(kind, item.id))).filter(key => !everything.has(key)).map(key => headedRect(model, key, ctx.zoom));
        const offset = duplicateOffset(box, others, extent);
        if (!offset) throw new DocumentError("There is no free place on the canvas for a copy. Give dx and dy.");
        ({ x: dx, y: dy } = offset);
      }
      const copies = copyKeys(ctx, keys, Math.round(dx ?? 0), Math.round(dy ?? 0));
      return { copies: Object.fromEntries(copies) };
    },
  }),
  command({
    name: "object.measure",
    summary: "Reports the distances from screens, texts or sections to what is around them (each side to the nearest thing facing it, or to the inside edge of the section holding them), or to one object. Measured from the top of a header, like the red lines.",
    ui: "Hold Option with something selected; point at another object to measure to that one",
    args: { refs: { type: "refs", required: true }, to: { type: "ref", description: "measure only to this object" } },
    returns: "{ lines: [{ axis, at, from, to, value }] }",
    run(ctx, args) {
      const { model } = ctx, keys = ctx.refs(args.refs, SHAPES), taken = new Set(keys);
      const headed = key => ({ key, ...headedRect(model, key, ctx.zoom) });
      const box = bounds(keys.map(key => headedRect(model, key, ctx.zoom)));
      const all = SHAPES.flatMap(kind => (kind === "screen" ? model.screens : kind === "text" ? model.texts : model.sections).map(item => keyOf(kind, item.id))).filter(key => !taken.has(key));
      const to = args.to ? ctx.ref(args.to, SHAPES) : null;
      if (to && taken.has(to)) throw new DocumentError("`to` must be something that is not in refs.");
      return { lines: measurements(box, all.map(headed), to ? headed(to) : null) };
    },
  }),
  command({
    name: "object.align",
    summary: "Lines up two or more screens, texts or sections inside the box they make together.",
    ui: "Option+A, H, D (left, middle, right) and Option+W, V, S (top, middle, bottom)",
    args: {
      refs: { type: "refs", required: true },
      to: { type: "string", required: true, enum: ["left", "horizontal-center", "right", "top", "vertical-center", "bottom"] },
    },
    returns: "{ moved }",
    run(ctx, args) {
      const { keys, rects } = group(ctx, args.refs);
      const next = arrangeScreens(rects, args.to);
      if (!next) throw new DocumentError("Aligning needs two or more objects that are not inside each other.");
      return applyRects(ctx, keys, rects, next);
    },
  }),
  command({
    name: "object.distribute",
    summary: "Spreads three or more screens, texts or sections so the gaps between them are equal, keeping the first and last where they are.",
    ui: "Control+Option+H (horizontal) or V (vertical)",
    args: { refs: { type: "refs", required: true }, axis: { type: "string", required: true, enum: ["x", "y"] } },
    returns: "{ moved }",
    run(ctx, args) {
      const { keys, rects } = group(ctx, args.refs);
      const next = arrangeScreens(rects, args.axis === "x" ? "distribute-x" : "distribute-y");
      if (!next) throw new DocumentError("Distributing needs three or more objects in a row or column.");
      return applyRects(ctx, keys, rects, next);
    },
  }),
  command({
    name: "object.gap",
    summary: "Sets the space between screens, texts or sections that follow one another (a row, a column, or a grid's rows or columns). A section's gap is counted from the bottom of its header, like a screen's.",
    ui: "The Gap field under a selection of two or more",
    args: {
      refs: { type: "refs", required: true }, value: { type: "integer", required: true, min: 0, description: "the space in canvas pixels" },
      axis: { type: "string", enum: ["x", "y"], description: "x is the space between columns, y between rows; by default the direction the objects are spread most" },
    },
    returns: "{ gap, moved }",
    run(ctx, args) {
      const { keys, rects } = group(ctx, args.refs);
      const spacing = groupSpacing(rects, extent, args.axis ?? null);
      if (!spacing) throw new DocumentError("Setting a gap needs two or more objects that sit one after another.");
      if (!spacingApplies(rects, spacing)) throw new DocumentError(`These objects do not follow each other along ${spacing.axis}, so there is no gap to set there.`);
      const next = spaceGroup(rects, args.value, extent, spacing.axis);
      if (!next) throw new DocumentError(`A gap of ${args.value} does not fit on the canvas (at most ${spacing.max}).`);
      const result = applyRects(ctx, keys, rects, next);
      return { gap: groupSpacing(next, extent, spacing.axis).gap, ...result };
    },
  }),
  command({
    name: "object.center",
    summary: "Centres one screen, text or section across the section that holds it, or across `area` when no section does.",
    ui: "Option+H and Option+V with one object selected",
    args: {
      ref: { type: "ref", required: true }, axis: { type: "string", enum: ["x", "y", "both"], default: "both" },
      area: { type: "object", description: "{ x, y, width, height } to centre in, when no section holds the object" },
    },
    returns: "{ x, y }",
    run(ctx, args) {
      const { model } = ctx, key = ctx.ref(args.ref, SHAPES), rect = rectOf(model, key);
      const parent = model.sections.find(s => s.id === model.parents[key]) ?? null;
      const area = parent ?? args.area;
      if (!area) throw new DocumentError(`${key} is not in a section: give \`area\` ({ x, y, width, height }) to centre it in.`);
      let dx = 0, dy = 0;
      if (args.axis !== "y") dx = Math.round(Math.max(0, Math.min(extent.width - rect.width, area.x + (area.width - rect.width) / 2))) - rect.x;
      if (args.axis !== "x") dy = Math.round(Math.max(0, Math.min(extent.height - rect.height, area.y + (area.height - rect.height) / 2))) - rect.y;
      moveKeys(model, [key], dx, dy);
      if (!parent) adopt(model, [key]);
      const now = rectOf(model, key);
      return { x: now.x, y: now.y };
    },
  }),
  command({
    name: "screens.reorder",
    summary: "Swaps the place of screens that sit in a neat row, column or grid: `move` takes the place of `to`, and the ones in between shift to make room.",
    ui: "Select a row, column or grid, then drag one centre dot onto another screen's place",
    args: {
      refs: { type: "refs", required: true, description: "every screen of the row, column or grid" },
      move: { type: "ref", required: true }, to: { type: "ref", required: true, description: "the screen whose place it takes" },
    },
    returns: "{ moved }",
    run(ctx, args) {
      const keys = ctx.refs(args.refs, ["screen"]), from = ctx.ref(args.move, ["screen"]), to = ctx.ref(args.to, ["screen"]);
      for (const key of [from, to]) if (!keys.includes(key)) throw new DocumentError(`${key} is not among refs.`);
      const rects = keys.map(key => rectOf(ctx.model, key)), layout = smartLayout(rects);
      if (!layout) throw new DocumentError("These screens are not a neat row, column or grid, so there is no order to rearrange.");
      const slotOf = key => layout.order.indexOf(keys.indexOf(key));
      const next = reorderSmartLayout(layout, slotOf(from), slotOf(to), extent);
      if (!next) throw new DocumentError("That order does not fit on the canvas.");
      return applyRects(ctx, keys, rects, next);
    },
  }),
  command({
    name: "layer.order",
    summary: "Moves objects up or down in the Layers (what is drawn over what), among the objects at the same level. Arrows are always above everything.",
    ui: "Command+] and Command+[ (one step), with Shift to the very top or bottom",
    args: { refs: { type: "refs", required: true }, action: { type: "string", required: true, enum: ["forward", "backward", "front", "back"] } },
    returns: "{ order: [keys, bottom to top] }",
    run(ctx, args) {
      const { model } = ctx, action = { forward: "above", backward: "below", front: "top", back: "bottom" }[args.action];
      const keys = ctx.refs(args.refs, ["screen", "text", "section", "arrow"]);
      model.objectOrder = reorderLevels(model.objectOrder, keys, action, key => key.startsWith("arrow:") ? "#arrows" : model.parents[key] ?? null);
      return { order: [...model.objectOrder] };
    },
  }),
  command({
    name: "layer.move",
    summary: "Drops objects in the Layers: beside a row (above or below it, at that row's level) or into a section (on top). Moving into a section grows the section to hold them.",
    ui: "Drag a row in the Layers panel",
    args: {
      refs: { type: "refs", required: true },
      target: { type: "ref", required: true, description: "the row to drop onto" },
      position: { type: "string", required: true, enum: ["above", "below", "into"], description: "above or below the target's row (as the panel lists them), or into a target section" },
    },
    returns: "{ order: [keys, bottom to top] }",
    run(ctx, args) {
      const { model } = ctx, keys = ctx.refs(args.refs, ["screen", "text", "section"]), target = ctx.ref(args.target, ["screen", "text", "section"]);
      if (keys.includes(target)) throw new DocumentError("Objects cannot be dropped onto themselves.");
      const into = args.position === "into";
      if (into && !target.startsWith("section:")) throw new DocumentError("Only a section can hold objects: use position above or below for this target.");
      const section = into ? target.slice(8) : model.parents[target] ?? null;
      const next = into ? [...model.objectOrder.filter(key => !keys.includes(key)), ...keys] : dropLayers(model.objectOrder, keys, target, args.position === "above");
      const moved = keys.some(key => (model.parents[key] ?? null) !== section);
      model.objectOrder = next;
      if (moved) place(model, keys, section);
      return { order: [...model.objectOrder] };
    },
  }),
];
