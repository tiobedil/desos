// Text on the canvas: loose words, set in one of four sizes, with bold and italic.
import { extent } from "../../../client/extent.js";
import { DocumentError } from "../format.js";
import { adopt, keyOf, find } from "../objects.js";
import { TEXT_SIZES, TEXT_DEFAULT_WIDTH, sanitizeHtml, plainToHtml, htmlToPlain, estimateTextHeight } from "../read.js";
import { freeSpot, warningsFor } from "../placement.js";
import { command } from "./define.js";

const widest = text => {
  const size = TEXT_SIZES[text.size] ?? TEXT_SIZES.md;
  return Math.max(8, Math.min(8000, Math.ceil(Math.max(1, ...htmlToPlain(text.html).split("\n").map(line => line.length)) * size * 0.52)));
};

/** Wraps the whole text in bold or italic, or takes that away. */
function format(html, { bold, italic }) {
  let result = html;
  for (const [flag, tag] of [[bold, "b"], [italic, "i"]]) {
    if (flag === undefined) continue;
    result = result.replace(new RegExp(`</?${tag}>`, "g"), "");
    if (flag) result = `<${tag}>${result}</${tag}>`;
  }
  return result;
}
const words = (args, label) => {
  if (args.text !== undefined && args.html !== undefined) throw new DocumentError(`${label}: give text or html, not both.`);
  return args.text !== undefined ? plainToHtml(args.text) : args.html !== undefined ? sanitizeHtml(args.html) : undefined;
};

export default [
  command({
    name: "text.create",
    summary: "Puts text on the canvas. Without x and y it goes beside what is already there (to the right of `near` when given), or in the middle of an empty canvas; with them it goes there, and the result carries `warnings` when that overlaps something or is far from everything. `text` is plain words (a new line is a line break); `html` may hold <b>, <i> and <br>. Without `width` the text is as wide as its words (an estimate until the page measures it).",
    ui: "The text tool (T): click, or drag to set the width, then type",
    args: {
      x: { type: "integer", min: 0 }, y: { type: "integer", min: 0 }, near: { type: "ref", description: "without x and y: put it to the right of this object" },
      text: { type: "string" }, html: { type: "string" },
      size: { type: "string", enum: Object.keys(TEXT_SIZES), default: "md", description: "sm 16, md 24, lg 40, xl 64 pixels" },
      width: { type: "integer", min: 8, max: 8000 },
      bold: { type: "boolean" }, italic: { type: "boolean" },
    },
    returns: "{ ref, x, y, width, height, warnings? }",
    run(ctx, args) {
      const { model } = ctx;
      if ((args.x === undefined) !== (args.y === undefined)) throw new DocumentError("text.create needs both x and y, or neither.");
      if (model.texts.length >= 500) throw new DocumentError("The canvas supports up to 500 texts.");
      const html = format(words(args, "text.create") ?? "", args);
      if (!htmlToPlain(html).trim()) throw new DocumentError("text.create needs some words (text or html).");
      const text = { id: crypto.randomUUID(), x: args.x ?? 0, y: args.y ?? 0, width: TEXT_DEFAULT_WIDTH, height: 0, fit: true, fitWidth: args.width === undefined, size: args.size, html };
      text.width = args.width ?? widest(text);
      const explicit = args.x !== undefined, height = estimateTextHeight(text);
      if (!explicit) ({ x: text.x, y: text.y } = freeSpot(model, { width: text.width, height, near: args.near ? ctx.ref(args.near, ["screen", "text", "section"]) : null, gap: 60 }));
      const warnings = explicit ? warningsFor(model, { x: text.x, y: text.y, width: text.width, height }) : [];
      if (text.x + text.width > extent.width || text.y > extent.height) throw new DocumentError("That text would leave the canvas.");
      model.texts.push(text);
      adopt(model, [keyOf("text", text.id)]);
      return { ref: keyOf("text", text.id), x: text.x, y: text.y, width: text.width, height, ...(warnings.length ? { warnings } : {}) };
    },
  }),
  command({
    name: "text.set",
    summary: "Changes a text: its words, size, width, and bold or italic for the whole text. To move it use object.move.",
    ui: "Double-click a text or press Enter to edit it; Command+B and Command+I; the size menu; drag a side handle",
    args: {
      ref: { type: "ref", required: true }, text: { type: "string" }, html: { type: "string" },
      size: { type: "string", enum: Object.keys(TEXT_SIZES) }, width: { type: "integer", min: 8, max: 8000 },
      bold: { type: "boolean" }, italic: { type: "boolean" },
    },
    returns: "{ ref, width, height }",
    run(ctx, args) {
      const key = ctx.ref(args.ref, ["text"]), text = find(ctx.model, key);
      const html = words(args, "text.set");
      if (html !== undefined) text.html = html;
      if (args.bold !== undefined || args.italic !== undefined) text.html = format(text.html, args);
      if (!htmlToPlain(text.html).trim()) throw new DocumentError("A text cannot be empty: delete it with object.delete.");
      if (args.size) text.size = args.size;
      if (args.width !== undefined) { text.width = args.width; text.fitWidth = false; } else if (text.fitWidth) text.width = widest(text);
      return { ref: key, width: text.width, height: estimateTextHeight(text) };
    },
  }),
];
