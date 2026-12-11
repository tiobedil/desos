// The canvases of a project, as commands: the home page. Like the board commands, these act on the files at once, not with
// the rest of the batch.
import { BoardError } from "../../boards.js";
import { DocumentError } from "../format.js";
import { command } from "./define.js";

const guard = async work => {
  try { return await work(); } catch (error) { if (error instanceof BoardError) throw new DocumentError(error.message); throw error; }
};
const need = ctx => { if (!ctx.canvases) throw new DocumentError("Canvases are not available here."); return ctx.canvases; };
const other = (ctx, id, verb) => { if (id === ctx.canvasId) throw new DocumentError(`This batch is running on that canvas, so it cannot be ${verb} by it. Run the command on another canvas.`); };

export default [
  command({
    name: "canvas.list", summary: "Lists the canvases of the project: id, name, number of boards and when the last one changed.", ui: "The home page", returns: "{ canvases }",
    run: ctx => guard(async () => ({ canvases: await need(ctx).list() })),
  }),
  command({
    name: "canvas.create", summary: "Makes a canvas with one empty board. Its id is made from its name and never changes.", ui: "New canvas on the home page",
    args: { name: { type: "string", required: true } }, returns: "{ id, name }",
    run: (ctx, args) => guard(() => need(ctx).create({ name: args.name })),
  }),
  command({
    name: "canvas.rename", summary: "Renames a canvas (its id stays).", ui: "Menu on a canvas, Rename",
    args: { id: { type: "string", required: true }, name: { type: "string", required: true } }, returns: "{ id, name }",
    run: (ctx, args) => guard(() => need(ctx).rename(args.id, args.name)),
  }),
  command({
    name: "canvas.duplicate", summary: "Makes a copy of a canvas with all its boards and folders, named \"<name> copy\" unless a name is given.", ui: "Menu on a canvas, Duplicate",
    args: { id: { type: "string", required: true }, name: { type: "string" } }, returns: "{ id, name }",
    run: (ctx, args) => guard(() => need(ctx).duplicate(args.id, { name: args.name })),
  }),
  command({
    name: "canvas.delete", summary: "Deletes a canvas folder with every board in it (only git can bring it back).", ui: "Menu on a canvas, Delete",
    args: { id: { type: "string", required: true } }, returns: "{ id }",
    async run(ctx, args) { other(ctx, args.id, "deleted"); await guard(() => need(ctx).remove(args.id)); return { id: args.id }; },
  }),
  command({
    name: "canvas.export", summary: "Gives the whole canvas as one file: every board with its folder, and the order. The text comes back in `file`.", ui: "Menu on a canvas, Export",
    args: { id: { type: "string", required: true } }, returns: "{ file }",
    run: (ctx, args) => guard(async () => ({ file: await need(ctx).exportFile(args.id) })),
  }),
  command({
    name: "canvas.import", summary: "Makes a canvas from the text of an exported canvas file (or of a single board file).", ui: "Import canvas file on the home page",
    args: { text: { type: "string", required: true, description: "the text of the file" }, name: { type: "string", description: "a name; by default the file's own" } }, returns: "{ id, name, boards }",
    run: (ctx, args) => guard(() => need(ctx).importFile(args.text, { name: args.name })),
  }),
];
