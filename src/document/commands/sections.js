// Sections: boxes that hold frames, texts, arrows and other sections, and move them together.
import { extent } from "../../../client/extent.js";
import { bounds } from "../../../client/geometry.js";
import { descendants, SECTION_MAX, SECTION_MIN } from "../../../client/section-tree.js";
import { DocumentError } from "../format.js";
import { adopt, keyOf, moveKeys, outermost, settleSection, find, withContents, rectOf } from "../objects.js";
import { warningsFor, HEADER_ROOM } from "../placement.js";
import { TONE_IDS, keptColor } from "../../../client/palette.js";
import { command } from "./define.js";

/** The room left around what a section is fitted to hold, in canvas pixels (the hug double click and Shift+S). */
export const FIT_PADDING = 200;
/** The room above is larger than on the other sides, for the section's header and room to breathe (the hug double click and Shift+S). */
export const FIT_PADDING_TOP = 400;
const DEFAULT_SIZE = { width: 800, height: 500 };
const TEXT_MAX = 500;
const COLOR = { type: "string", enum: TONE_IDS, description: "the colour of the section's header and area; neutral is the default" };
const inside = (model, box) => {
  if (box.x < 0 || box.y < 0 || box.x + box.width > extent.width || box.y + box.height > extent.height) throw new DocumentError(`A section at (${box.x}, ${box.y}) of ${box.width} by ${box.height} would leave the canvas, which is ${extent.width} by ${extent.height}.`);
};

export default [
  command({
    name: "section.create",
    summary: "Draws a section. Whatever it fully covers (frames, texts, smaller sections) joins it.",
    ui: "The section tool (S): drag a box, or click once for a default one",
    args: {
      x: { type: "integer", required: true }, y: { type: "integer", required: true },
      width: { type: "integer", min: SECTION_MIN, default: DEFAULT_SIZE.width }, height: { type: "integer", min: SECTION_MIN, default: DEFAULT_SIZE.height },
      title: { type: "string", default: "Section" }, description: { type: "string" },
      showTitle: { type: "boolean" }, showDescription: { type: "boolean" }, color: COLOR,
    },
    returns: "{ ref, x, y, width, height, warnings? }",
    run(ctx, args) {
      const { model } = ctx;
      if (model.sections.length >= SECTION_MAX) throw new DocumentError(`The canvas supports up to ${SECTION_MAX} sections.`);
      inside(model, args);
      const warnings = warningsFor(model, { x: args.x, y: args.y, width: args.width, height: args.height }, { overlap: false });
      const section = { id: crypto.randomUUID(), x: args.x, y: args.y, width: args.width, height: args.height, title: args.title.slice(0, 200), description: (args.description ?? "").slice(0, TEXT_MAX),
        showTitle: args.showTitle ?? true, showDescription: args.showDescription ?? Boolean(args.description), ...keptColor(args.color) };
      model.sections.push(section);
      settleSection(model, section);
      return { ref: keyOf("section", section.id), x: section.x, y: section.y, width: section.width, height: section.height, ...(warnings.length ? { warnings } : {}) };
    },
  }),
  command({
    name: "section.wrap",
    summary: "Wraps frames, texts and sections in a new section, `padding` away on the sides (200 px; 400 px at the top), counted from their outer edges, not counting header strips (the padding starts at the bottom of a header).",
    ui: "Shift+S with something selected",
    args: { refs: { type: "refs", required: true }, padding: { type: "integer", min: 0, max: 2000, default: FIT_PADDING }, paddingTop: { type: "integer", min: 0, max: 2000, default: FIT_PADDING_TOP, description: "the room above" }, title: { type: "string", default: "Section" }, color: COLOR },
    returns: "{ ref, x, y, width, height, warnings? }",
    run(ctx, args) {
      const { model } = ctx;
      if (model.sections.length >= SECTION_MAX) throw new DocumentError(`The canvas supports up to ${SECTION_MAX} sections.`);
      const keys = outermost(model, ctx.refs(args.refs, ["frame", "text", "section"])), box = bounds(keys.map(key => rectOf(model, key)));
      const left = Math.max(0, box.x - args.padding), top = Math.max(0, box.y - args.paddingTop);
      const right = Math.min(extent.width, box.x + box.width + args.padding), bottom = Math.min(extent.height, box.y + box.height + args.padding);
      const section = { id: crypto.randomUUID(), x: Math.round(left), y: Math.round(top), width: Math.round(right - left), height: Math.round(bottom - top), title: args.title.slice(0, 200), description: "", showTitle: true, showDescription: false, ...keptColor(args.color) };
      const inside = withContents(model, keys);
      const crowded = warningsFor(model, { x: section.x, y: section.y - HEADER_ROOM, width: section.width, height: section.height + HEADER_ROOM }, { ignore: inside }).filter(text => text.startsWith("It overlaps"));
      const warnings = crowded.map(text => text.replace("It overlaps", "The section now overlaps").replace(/ Leave .*$/, " which it does not hold. Move them apart first, or wrap them too."));
      model.sections.push(section);
      settleSection(model, section);
      for (const key of keys) model.parents[key] = section.id;
      return { ref: keyOf("section", section.id), x: section.x, y: section.y, width: section.width, height: section.height, ...(warnings.length ? { warnings } : {}) };
    },
  }),
  command({
    name: "section.set",
    summary: "Changes a section: its title and description, whether each is shown, its colour, and its place and size. Resizing does not move what is inside it; what it then covers or no longer covers changes hands.",
    ui: "Double-click the title or description, the ... button on the header (colours and what is shown), the resize handles",
    args: {
      ref: { type: "ref", required: true }, title: { type: "string" }, description: { type: "string" },
      showTitle: { type: "boolean" }, showDescription: { type: "boolean" }, color: COLOR,
      x: { type: "integer" }, y: { type: "integer" }, width: { type: "integer", min: SECTION_MIN }, height: { type: "integer", min: SECTION_MIN },
    },
    returns: "{ ref, x, y, width, height }",
    run(ctx, args) {
      const { model } = ctx, key = ctx.ref(args.ref, ["section"]), section = find(model, key);
      if (args.title !== undefined) section.title = args.title.slice(0, 200);
      if (args.description !== undefined) { section.description = args.description.slice(0, TEXT_MAX); if (args.showDescription === undefined && args.description) section.showDescription = true; }
      if (args.showTitle !== undefined) section.showTitle = args.showTitle;
      if (args.showDescription !== undefined) section.showDescription = args.showDescription;
      if (args.color !== undefined) { delete section.color; Object.assign(section, keptColor(args.color)); }
      const next = { x: args.x ?? section.x, y: args.y ?? section.y, width: args.width ?? section.width, height: args.height ?? section.height };
      const resized = args.width !== undefined || args.height !== undefined, placed = args.x !== undefined || args.y !== undefined;
      if (placed || resized) {
        inside(model, next);
        // Giving only x and y moves the section, with what is inside it; giving a size resizes it and leaves what is inside where it is.
        if (placed && !resized) { moveKeys(model, [key], next.x - section.x, next.y - section.y); adopt(model, [key]); }
        else { Object.assign(section, next); settleSection(model, section); }
      }
      return { ref: key, x: section.x, y: section.y, width: section.width, height: section.height };
    },
  }),
  command({
    name: "section.fit",
    summary: "Pulls a section's sides in to what it holds, with padding (200 px; 400 px at the top). `sides` is any of n, e, s, w joined, or all.",
    ui: "Double-click a side or corner of a selected section; with Option on every side",
    args: { ref: { type: "ref", required: true }, sides: { type: "string", default: "all", description: "for example \"s\", \"ne\" or \"all\"" }, padding: { type: "integer", min: 0, max: 2000, default: FIT_PADDING }, paddingTop: { type: "integer", min: 0, max: 2000, default: FIT_PADDING_TOP, description: "the room above, for the n side" } },
    returns: "{ ref, x, y, width, height }",
    run(ctx, args) {
      const { model } = ctx, key = ctx.ref(args.ref, ["section"]), section = find(model, key);
      const parts = args.sides === "all" ? "nesw" : args.sides;
      if (!/^[nesw]+$/.test(parts)) throw new DocumentError('"sides" is made of n, e, s, w, or is "all".');
      const inner = descendants(section.id, model.parents).map(k => rectOf(model, k)).filter(Boolean);
      if (!inner.length) throw new DocumentError(`${key} holds nothing to fit to.`);
      const box = bounds(inner);
      let left = section.x, top = section.y, right = section.x + section.width, bottom = section.y + section.height;
      if (parts.includes("w")) left = Math.max(0, box.x - args.padding);
      if (parts.includes("e")) right = Math.min(extent.width, box.x + box.width + args.padding);
      if (parts.includes("n")) top = Math.max(0, box.y - args.paddingTop);
      if (parts.includes("s")) bottom = Math.min(extent.height, box.y + box.height + args.padding);
      Object.assign(section, { x: Math.round(left), y: Math.round(top), width: Math.round(Math.max(SECTION_MIN, right - left)), height: Math.round(Math.max(SECTION_MIN, bottom - top)) });
      return { ref: key, x: section.x, y: section.y, width: section.width, height: section.height };
    },
  }),
];
