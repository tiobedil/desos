// The canvases of a project, as commands: the Canvas app of the home screen. Like the board commands, these act on the files at
// once, not with the rest of the batch. Which folder a canvas is in is kept apart (see folders.js, canvasFolder.*).
import { BoardError } from "../../boards.js";
import { DocumentError } from "../format.js";
import { command } from "./define.js";
import { FolderError, cleanTree, folderOf, putItems, forgetItems } from "../../../client/folder-tree.js";

const CANVASES = "canvases";
/** Puts a canvas in a folder of canvases (nothing to do for the top). */
async function place(ctx, id, folder) {
  if (!folder || !ctx.canvasFolders) return;
  try { await ctx.canvasFolders.edit(trees => ({ trees: { ...trees, [CANVASES]: putItems(trees[CANVASES], [id], folder).tree } })); }
  catch (error) { if (error instanceof FolderError) throw new DocumentError(error.message); throw error; }
}
const folderNamed = async (ctx, folder) => {
  if (!folder) return "";
  const tree = cleanTree((await ctx.canvasFolders?.read())?.trees?.[CANVASES]);
  if (!tree.folders.includes(folder)) throw new DocumentError(`There is no folder of canvases "${folder}". canvasFolder.create makes one.`);
  return folder;
};

const guard = async work => {
  try { return await work(); } catch (error) { if (error instanceof BoardError) throw new DocumentError(error.message); throw error; }
};
const need = ctx => { if (!ctx.canvases) throw new DocumentError("Canvases are not available here."); return ctx.canvases; };
const other = (ctx, id, verb) => { if (id === ctx.canvasId) throw new DocumentError(`This batch is running on that canvas, so it cannot be ${verb} by it. Run the command on another canvas.`); };

export default [
  command({
    name: "canvas.list", summary: "Lists the canvases of the project: id, name, number of boards, when the last one changed, and the folder it is in (\"\" is the top).", ui: "Canvas on the home screen", returns: "{ canvases }",
    run: ctx => guard(async () => {
      const tree = cleanTree((await ctx.canvasFolders?.read())?.trees?.[CANVASES]);
      return { canvases: (await need(ctx).list()).map(canvas => ({ ...canvas, folder: folderOf(tree, canvas.id) })) };
    }),
  }),
  command({
    name: "canvas.create", summary: "Makes a canvas with one empty board. Its id is made from its name and never changes.", ui: "New canvas in the Canvas app",
    args: { name: { type: "string", required: true }, folder: { type: "string", description: "a folder of canvases to put it in; the top when left out" } }, returns: "{ id, name, folder }",
    async run(ctx, args) { const folder = await folderNamed(ctx, args.folder); const made = await guard(() => need(ctx).create({ name: args.name })); await place(ctx, made.id, folder); return { ...made, folder }; },
  }),
  command({
    name: "canvas.rename", summary: "Renames a canvas (its id stays).", ui: "Right-click a canvas in the Canvas app, Rename",
    args: { id: { type: "string", required: true }, name: { type: "string", required: true } }, returns: "{ id, name }",
    run: (ctx, args) => guard(() => need(ctx).rename(args.id, args.name)),
  }),
  command({
    name: "canvas.duplicate", summary: "Makes a copy of a canvas with all its boards and folders, named \"<name> copy\" unless a name is given. The copy goes in the same folder.", ui: "Right-click a canvas in the Canvas app, Duplicate",
    args: { id: { type: "string", required: true }, name: { type: "string" } }, returns: "{ id, name, folder }",
    async run(ctx, args) {
      const folder = folderOf(cleanTree((await ctx.canvasFolders?.read())?.trees?.[CANVASES]), args.id);
      const made = await guard(() => need(ctx).duplicate(args.id, { name: args.name }));
      await place(ctx, made.id, folder);
      return { ...made, folder };
    },
  }),
  command({
    name: "canvas.delete", summary: "Deletes a canvas folder with every board in it (only git can bring it back).", ui: "Right-click a canvas in the Canvas app, Delete",
    args: { id: { type: "string", required: true } }, returns: "{ id }",
    async run(ctx, args) {
      other(ctx, args.id, "deleted");
      await guard(() => need(ctx).remove(args.id));
      // A canvas made later with the same id must not land in the folder this one was in.
      if (ctx.canvasFolders) await ctx.canvasFolders.edit(async trees => ({ trees: { ...trees, [CANVASES]: forgetItems(trees[CANVASES], (await need(ctx).list()).map(canvas => canvas.id)) } }));
      return { id: args.id };
    },
  }),
  command({
    name: "canvas.export", summary: "Gives the whole canvas as one file: every board with its folder, and the order. The text comes back in `file`.", ui: "Right-click a canvas in the Canvas app, Export",
    args: { id: { type: "string", required: true } }, returns: "{ file }",
    run: (ctx, args) => guard(async () => ({ file: await need(ctx).exportFile(args.id) })),
  }),
  command({
    name: "canvas.import", summary: "Makes a canvas from the text of an exported canvas file (or of a single board file).", ui: "Import in the Canvas app",
    args: { text: { type: "string", required: true, description: "the text of the file" }, name: { type: "string", description: "a name; by default the file's own" }, folder: { type: "string", description: "a folder of canvases to put it in" } }, returns: "{ id, name, boards, folder }",
    async run(ctx, args) { const folder = await folderNamed(ctx, args.folder); const made = await guard(() => need(ctx).importFile(args.text, { name: args.name })); await place(ctx, made.id, folder); return { ...made, folder }; },
  }),
];
