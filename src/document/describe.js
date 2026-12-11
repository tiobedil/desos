// What an agent reads: the canvas as plain data. Every object has a `ref` (its key) that the commands take, its place and size
// in canvas pixels, and where it is (the section holding it). Layers list what is drawn over what, as the Layers panel does.
import { extent } from "../../client/extent.js";
import { arrowGeometry } from "../../client/arrow-geometry.js";
import { layerRows } from "../../client/section-tree.js";
import { htmlToPlain } from "./read.js";
import { arrowObjects, keyOf, nameOf, rectOf, splitKey } from "./objects.js";
import { describeCommand } from "./commands/define.js";
import { documentCommands } from "./commands/index.js";

const round = n => Math.round(n * 100) / 100;
const box = rect => ({ x: round(rect.x), y: round(rect.y), width: round(rect.width), height: round(rect.height) });
const sectionOf = (model, key) => model.parents[key] ? keyOf("section", model.parents[key]) : undefined;

export function describeCanvas(model, { zoom = 1 } = {}) {
  const objects = arrowObjects(model, zoom);
  const refOf = id => { for (const kind of ["frame", "text", "section", "decision"]) if (model[kind === "frame" ? "frames" : `${kind}s`].some(item => item.id === id)) return keyOf(kind, id); return undefined; };
  const end = point => ({ ...(point.binding ? { ref: refOf(point.binding.objectId), side: point.binding.side, t: point.binding.t } : {}), x: round(point.x), y: round(point.y) });
  return {
    size: extent,
    counts: { frames: model.frames.length, texts: model.texts.length, sections: model.sections.length, arrows: model.arrows.length, decisions: model.decisions.length },
    frames: model.frames.map(screen => ({
      ref: keyOf("frame", screen.id), title: screen.title, source: screen.sourceId ?? screen.id, kind: screen.kind, ...box(screen), preset: screen.preset,
      ...(screen.props ? { props: screen.props, dialsMinimized: screen.dialsMinimized === true } : {}), ...(screen.missing ? { missing: true } : {}), section: sectionOf(model, keyOf("frame", screen.id)),
    })),
    texts: model.texts.map(text => ({ ref: keyOf("text", text.id), text: htmlToPlain(text.html), html: text.html, size: text.size, ...box(rectOf(model, keyOf("text", text.id))), section: sectionOf(model, keyOf("text", text.id)) })),
    sections: model.sections.map(section => ({
      ref: keyOf("section", section.id), title: section.title, ...(section.description ? { description: section.description } : {}), ...(section.color ? { color: section.color } : {}), ...box(section),
      parent: sectionOf(model, keyOf("section", section.id)), holds: Object.entries(model.parents).filter(([, parent]) => parent === section.id).map(([key]) => key),
    })),
    arrows: model.arrows.map(arrow => {
      const g = arrowGeometry(arrow, objects);
      return { ref: keyOf("arrow", arrow.id), kind: arrow.kind ?? "straight", from: end(arrow.start), to: end(arrow.end), startStyle: arrow.startStyle, endStyle: arrow.endStyle, width: arrow.width, pattern: arrow.pattern,
        ...(arrow.color ? { color: arrow.color } : {}), ...(arrow.kind !== "elbow" && arrow.bend ? { bend: arrow.bend } : {}), ...(arrow.label ? { label: arrow.label.text } : {}), ...(arrow.kind === "elbow" ? { route: { axis: g.route.axis, coords: g.route.coords.map(round) } } : {}) };
    }),
    decisions: model.decisions.map(decision => ({ ref: keyOf("decision", decision.id), ...(decision.text ? { text: decision.text } : {}), x: round(decision.x), y: round(decision.y), width: decision.width, height: decision.height })),
    layers: layerRows(model.objectOrder.filter(key => !key.startsWith("arrow:")), model.parents).map(({ key, depth }) => ({ ref: key, name: nameOf(model, key), depth })),
  };
}

/** The pages (the project's own web pages), their states and the components the project offers, and how many of each are on the board as frames. */
export function describeSources(model) {
  const onBoard = id => model.frames.filter(screen => (screen.sourceId ?? screen.id) === id).length;
  return [...model.sources.values()].map(source => ({
    id: source.id, title: source.title, type: model.controls.has(source.id) ? "component" : source.kind === "state" ? "state" : "page", group: source.group ?? (source.kind === "state" ? source.parentKind : source.kind), onBoard: onBoard(source.id),
    ...(source.kind === "state" ? { stateOf: source.parent } : {}),
    ...(source.width ? { width: source.width, height: source.height } : {}), ...(source.preset ? { preset: source.preset } : {}),
    ...(model.controls.has(source.id) ? { props: Object.fromEntries(model.controls.get(source.id).map(control => [control.name, { type: control.type, default: control.value, ...(control.options ? { options: control.options.map(option => option.value) } : {}), ...(control.min !== undefined ? { min: control.min } : {}), ...(control.max !== undefined ? { max: control.max } : {}) }])) } : {}),
  }));
}

export const schemaOf = (extra = []) => [...documentCommands, ...extra].map(describeCommand);
export { splitKey };
