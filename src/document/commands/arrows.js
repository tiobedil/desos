// Arrows and decisions: the lines that show how frames connect, and the diamonds where a flow splits.
import { SIDES, LABEL_MAX, DECISION_TEXT_MAX, ARROW_GAP, boundPoint, arrowGeometry } from "../../../client/arrow-geometry.js";
import { freeSegment, pruneRoute, removeCorner, splitSegment, readRoute } from "../../../client/arrow-route.js";
import { extent } from "../../../client/extent.js";
import { DocumentError } from "../format.js";
import { arrowObjects, find, keyOf, splitKey } from "../objects.js";
import { DECISION_SIZE, DECISION_MAX } from "../read.js";
import { warningsFor } from "../placement.js";
import { TONE_IDS, keptColor } from "../../../client/palette.js";
import { command } from "./define.js";

// The box a decision's words take, estimated as the canvas draws it: up to 300 px wide, and as tall as its lines,
// three at most (the canvas shows three lines of a decision that is not selected). The page measures the real box.
function decisionBox(text) {
  if (!text.trim()) return { width: DECISION_SIZE, height: DECISION_SIZE };
  const lines = text.split("\n"), longest = Math.max(...lines.map(line => line.length));
  const width = Math.min(300, Math.max(DECISION_SIZE, Math.ceil(longest * 9 + 28)));
  const rows = Math.min(3, lines.reduce((sum, line) => sum + Math.max(1, Math.ceil((line.length * 9) / 264)), 0));
  return { width, height: Math.max(width > 100 || rows > 1 ? 50 : DECISION_SIZE, Math.ceil(rows * 21.6 + 8 + 20)) };
}
const ENDS = ["frame", "text", "section", "decision"];
const WIDTHS = [2, 4, 6, 8, 10];
const GLUE = { description: "where the arrow ends: { ref, side?, t? } to attach to an object's side (side top, right, bottom or left, by default the one facing the other end; t 0 to 1 along it, by default the middle), or { x, y } for a free end" };

/** An end of an arrow as the file keeps it: a point, and what it is attached to. */
function endpoint(ctx, spec, other, label) {
  if (!spec || typeof spec !== "object") throw new DocumentError(`${label} must be { ref, side?, t? } or { x, y }.`);
  if (spec.ref !== undefined) {
    const key = ctx.ref(spec.ref, ENDS), [, id] = splitKey(key), objects = arrowObjects(ctx.model, ctx.zoom), target = objects.find(item => item.id === id);
    let side = spec.side;
    if (side !== undefined && !SIDES.includes(side)) throw new DocumentError(`${label}: side must be one of ${SIDES.join(", ")}.`);
    if (!side) {
      const to = other?.ref !== undefined ? objects.find(item => item.id === splitKey(ctx.ref(other.ref, ENDS))[1]) : other;
      const cx = target.x + target.width / 2, cy = target.y + target.height / 2, tx = to ? to.x + (to.width ?? 0) / 2 : cx + 1, ty = to ? to.y + (to.height ?? 0) / 2 : cy;
      const dx = tx - cx, dy = ty - cy;
      side = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? "right" : "left") : (dy >= 0 ? "bottom" : "top");
    }
    const t = spec.t ?? 0.5;
    if (!(t >= 0 && t <= 1)) throw new DocumentError(`${label}: t must be between 0 and 1.`);
    const binding = { objectId: id, side, t }, point = boundPoint(binding, objects);
    return { x: point.x, y: point.y, binding };
  }
  if (!Number.isFinite(spec.x) || !Number.isFinite(spec.y)) throw new DocumentError(`${label} must be { ref, side?, t? } or { x, y }.`);
  if (spec.x < 0 || spec.y < 0 || spec.x > extent.width || spec.y > extent.height) throw new DocumentError(`${label} is off the canvas.`);
  return { x: spec.x, y: spec.y };
}

const styleArgs = {
  kind: { type: "string", enum: ["straight", "elbow"], description: "an elbow arrow has horizontal and vertical segments only" },
  startStyle: { type: "string", enum: ["line", "arrow"] }, endStyle: { type: "string", enum: ["line", "arrow"] },
  width: { type: "integer", enum: WIDTHS, description: "line thickness" },
  pattern: { type: "string", enum: ["solid", "dashed", "dotted"] },
  color: { type: "string", enum: TONE_IDS, description: "the arrow's colour (and its text's); neutral is the default. A decision is always neutral" },
  bend: { type: "number", description: "how far a straight arrow curves, in canvas pixels (0 is straight)" },
};

function label(ctx, arrow, spec) {
  if (spec === null || spec === "") { delete arrow.label; return; }
  const text = typeof spec === "string" ? spec : spec?.text;
  if (typeof text !== "string") throw new DocumentError("A label is a string, or { text, t? }.");
  if (!text.trim()) { delete arrow.label; return; }
  const t = typeof spec === "object" && spec.t !== undefined ? spec.t : arrow.label?.t ?? 0.5;
  if (!(t >= 0 && t <= 1)) throw new DocumentError("A label's t is between 0 and 1.");
  arrow.label = { text: text.slice(0, LABEL_MAX), t };
}

export default [
  command({
    name: "arrow.create",
    summary: "Draws an arrow between two objects (frames, texts, sections, decisions) or points. An end attached to an object follows it when it moves.",
    ui: "The arrow tool (A) or elbow arrow tool (E): drag; a dot in the middle of a side takes the end",
    args: { from: { type: "object", required: true, ...GLUE }, to: { type: "object", required: true, ...GLUE }, ...styleArgs, label: { type: "string", description: "text on the arrow" } },
    returns: "{ ref }",
    run(ctx, args) {
      const { model } = ctx;
      if (model.arrows.length >= 1000) throw new DocumentError("The canvas supports up to 1,000 arrows.");
      const start = endpoint(ctx, args.from, args.to, "from"), end = endpoint(ctx, args.to, args.from, "to");
      const arrow = { id: crypto.randomUUID(), ...(args.kind === "elbow" ? { kind: "elbow" } : {}), start, end, bend: args.kind === "elbow" ? 0 : args.bend ?? 0,
        startStyle: args.startStyle ?? "line", endStyle: args.endStyle ?? "arrow", width: args.width ?? 4, pattern: args.pattern ?? "solid", ...keptColor(args.color) };
      if (args.label) label(ctx, arrow, args.label);
      model.arrows.push(arrow);
      return { ref: keyOf("arrow", arrow.id) };
    },
  }),
  command({
    name: "arrow.set",
    summary: "Changes an arrow: where its ends are attached, straight or elbow, the line, arrowheads and colour, how far it curves, and its text. `straighten` puts a curved arrow back to straight.",
    ui: "Drag an end; the arrow toolbar (kind, style, width, colour); drag the middle dot; Add text",
    args: { ref: { type: "ref", required: true }, from: { type: "object", ...GLUE }, to: { type: "object", ...GLUE }, ...styleArgs, straighten: { type: "boolean" },
      label: { type: "string", description: "text on the arrow; an empty string takes it off" } },
    returns: "{ ref }",
    run(ctx, args) {
      const key = ctx.ref(args.ref, ["arrow"]), arrow = find(ctx.model, key);
      if (args.from) arrow.start = endpoint(ctx, args.from, args.to ?? arrow.end, "from");
      if (args.to) arrow.end = endpoint(ctx, args.to, args.from ?? arrow.start, "to");
      if (args.kind === "elbow") { arrow.kind = "elbow"; arrow.bend = 0; delete arrow.route; }
      else if (args.kind === "straight") { delete arrow.kind; delete arrow.route; }
      for (const name of ["startStyle", "endStyle", "width", "pattern"]) if (args[name] !== undefined) arrow[name] = args[name];
      if (args.color !== undefined) { delete arrow.color; Object.assign(arrow, keptColor(args.color)); }
      if (args.bend !== undefined && arrow.kind !== "elbow") arrow.bend = args.bend;
      if (args.straighten) arrow.bend = 0;
      if (args.label !== undefined) label(ctx, arrow, args.label);
      return { ref: key };
    },
  }),
  command({
    name: "arrow.route",
    summary: "Shapes an elbow arrow: reset it to the automatic route, move one of its segments, add a bend to a segment, or take a bend away. Segments and bends count from the start, from 0.",
    ui: "Drag a segment; double-click a segment to add a bend; double-click a bend to remove it; Reset in the toolbar",
    args: {
      ref: { type: "ref", required: true }, action: { type: "string", required: true, enum: ["reset", "set", "move-segment", "add-bend", "remove-bend"] },
      route: { type: "object", description: "for set: { axis: \"h\"|\"v\", coords: [numbers] }, as `describe` shows it" },
      segment: { type: "integer", min: 0, description: "which segment, for move-segment and add-bend" },
      at: { type: "number", description: "for move-segment: the coordinate the segment keeps (y for a horizontal one, x for a vertical one)" },
      bend: { type: "integer", min: 0, description: "which bend, for remove-bend" },
    },
    returns: "{ ref, route }",
    run(ctx, args) {
      const key = ctx.ref(args.ref, ["arrow"]), arrow = find(ctx.model, key);
      if (arrow.kind !== "elbow") throw new DocumentError(`${key} is a straight arrow: use arrow.set with kind "elbow" first, or bend to curve it.`);
      const objects = arrowObjects(ctx.model, ctx.zoom), g = arrowGeometry(arrow, objects), startSide = arrow.start.binding?.side, endSide = arrow.end.binding?.side;
      if (args.action === "reset") delete arrow.route;
      else if (args.action === "set") { const route = readRoute(args.route); if (!route) throw new DocumentError("route must be { axis: \"h\" or \"v\", coords: [numbers] }."); arrow.route = route; }
      else if (args.action === "move-segment") {
        if (args.segment === undefined || args.at === undefined) throw new DocumentError("move-segment needs segment and at.");
        if (args.segment >= g.route.coords.length) throw new DocumentError(`${key} has ${g.route.coords.length} segments (0 to ${g.route.coords.length - 1}).`);
        const free = freeSegment(g.route, args.segment, g.start, g.end, startSide, endSide), coords = [...free.route.coords];
        coords[free.index] = args.at;
        arrow.route = pruneRoute({ axis: free.route.axis, coords }, 1, [free.index - 1, free.index, free.index + 1]);
      } else if (args.action === "add-bend") {
        if (args.segment === undefined || args.segment >= g.route.coords.length) throw new DocumentError("add-bend needs a segment of this arrow.");
        arrow.route = splitSegment(g.route, args.segment, g.start, g.end);
      } else {
        if (args.bend === undefined || args.bend >= g.route.coords.length - 1) throw new DocumentError(`${key} has ${g.route.coords.length - 1} bends (0 to ${g.route.coords.length - 2}).`);
        const next = removeCorner(g.route, args.bend);
        if (!next) throw new DocumentError("That bend cannot be taken away.");
        arrow.route = next;
      }
      return { ref: key, route: arrow.route ?? "automatic" };
    },
  }),
  command({
    name: "decision.create",
    summary: "Puts a decision (a diamond where a flow splits) on the canvas, or at the free end of an arrow (`atArrow` with `end`). With text it becomes a box. Arrows join it at its four corners.",
    ui: "Double-click the free end of an arrow",
    args: {
      x: { type: "number", description: "the middle of the decision" }, y: { type: "number" },
      atArrow: { type: "ref", description: "an arrow with a free end to put the decision on" }, end: { type: "string", enum: ["start", "end"], default: "end" },
      text: { type: "string" },
    },
    returns: "{ ref }",
    run(ctx, args) {
      const { model } = ctx;
      if (model.decisions.length >= DECISION_MAX) throw new DocumentError(`The canvas supports up to ${DECISION_MAX} decisions.`);
      let decision, warnings = [];
      if (args.atArrow) {
        const key = ctx.ref(args.atArrow, ["arrow"]), arrow = find(model, key);
        if (arrow[args.end].binding) throw new DocumentError("That end is attached to something: detach it with arrow.set (from or to as { x, y }) first.");
        const samples = arrowGeometry(arrow, arrowObjects(model, ctx.zoom)).samples, tip = args.end === "end" ? samples.at(-1) : samples[0], from = args.end === "end" ? samples.at(-2) : samples[1];
        const ux = tip.x - from.x, uy = tip.y - from.y, side = Math.abs(ux) >= Math.abs(uy) ? (ux >= 0 ? "left" : "right") : (uy >= 0 ? "top" : "bottom"), half = DECISION_SIZE / 2 + ARROW_GAP;
        decision = { id: crypto.randomUUID(), x: tip.x + (side === "left" ? half : side === "right" ? -half : 0), y: tip.y + (side === "top" ? half : side === "bottom" ? -half : 0), width: DECISION_SIZE, height: DECISION_SIZE, text: "" };
        model.decisions.push(decision);
        arrow[args.end] = { x: tip.x, y: tip.y, binding: { objectId: decision.id, side, t: 0.5 } };
      } else {
        if (args.x === undefined || args.y === undefined) throw new DocumentError("decision.create needs x and y, or atArrow.");
        warnings = warningsFor(model, { x: args.x - DECISION_SIZE / 2, y: args.y - DECISION_SIZE / 2, width: DECISION_SIZE, height: DECISION_SIZE }, { overlap: false });
        decision = { id: crypto.randomUUID(), x: args.x, y: args.y, width: DECISION_SIZE, height: DECISION_SIZE, text: "" };
        model.decisions.push(decision);
      }
      if (args.text) {
        decision.text = args.text.slice(0, DECISION_TEXT_MAX);
        // An estimate from the length of the words, as in decision.set; the page measures the real box.
        Object.assign(decision, decisionBox(decision.text));
      }
      return { ref: keyOf("decision", decision.id), x: decision.x, y: decision.y, ...(warnings.length ? { warnings } : {}) };
    },
  }),
  command({
    name: "decision.set",
    summary: "Changes a decision's text (\\n starts a new line, any number of them; the canvas shows three lines until it is selected). With words it is drawn as a box as wide as the text needs (up to 300 px); empty, it is a diamond again. To move it use object.move.",
    ui: "Double-click a decision to write on it",
    args: { ref: { type: "ref", required: true }, text: { type: "string", required: true } },
    returns: "{ ref, width, height }",
    run(ctx, args) {
      const key = ctx.ref(args.ref, ["decision"]), decision = find(ctx.model, key);
      decision.text = args.text.slice(0, DECISION_TEXT_MAX);
      Object.assign(decision, decisionBox(decision.text));
      return { ref: key, width: decision.width, height: decision.height };
    },
  }),
];
