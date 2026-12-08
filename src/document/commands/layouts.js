// Saved layouts and their folders: the Layouts drawer, as commands. Unlike the commands on the canvas, these act on the
// layouts folder at once (a file each, in git), not with the rest of the batch.
import { LayoutError } from "../../layouts.js";
import { DocumentError } from "../format.js";
import { createModel, toState } from "../model.js";
import { command } from "./define.js";

const guard = async work => {
  try { return await work(); } catch (error) { if (error instanceof LayoutError) throw new DocumentError(error.message); throw error; }
};
const need = ctx => { if (!ctx.layouts) throw new DocumentError("Layouts are not available here."); return ctx.layouts; };

export default [
  command({
    name: "layout.list", summary: "Lists the saved layouts and folders, with their order.", ui: "The Layouts drawer", returns: "{ layouts, folders, order }",
    run: ctx => guard(() => need(ctx).list()),
  }),
  command({
    name: "layout.save", summary: "Saves what is on the canvas now as a new layout in the project.", ui: "Save layout (Command+S), New layout",
    args: { name: { type: "string", required: true }, folder: { type: "string", description: "a folder path such as \"flows/login\"; it must exist" } },
    returns: "{ id, name, folder }",
    run: (ctx, args) => guard(() => need(ctx).create({ name: args.name, state: toState(ctx.model), folder: args.folder ?? "" })),
  }),
  command({
    name: "layout.load", summary: "Replaces what is on the canvas with a saved layout.", ui: "Open a layout in the Layouts drawer",
    args: { id: { type: "string", required: true } }, returns: "{ id, name }",
    async run(ctx, args) {
      const layout = await guard(() => need(ctx).read(args.id));
      ctx.replaceModel(createModel(layout.state, ctx.model.project));
      return { id: layout.id, name: layout.name };
    },
  }),
  command({
    name: "layout.replace", summary: "Puts what is on the canvas now into an existing layout, keeping its file, name, folder and place in the list. Its old contents are lost (git has them).", ui: "Save layout, Replace a layout",
    args: { id: { type: "string", required: true } }, returns: "{ id, name }",
    run: (ctx, args) => guard(() => need(ctx).replaceState(args.id, toState(ctx.model))),
  }),
  command({
    name: "layout.rename", summary: "Renames a saved layout.", ui: "Right-click a layout, Rename",
    args: { id: { type: "string", required: true }, name: { type: "string", required: true } }, returns: "{ id, name }",
    run: (ctx, args) => guard(() => need(ctx).rename(args.id, args.name)),
  }),
  command({
    name: "layout.move", summary: "Moves a saved layout into a folder (\"\" is the top level).", ui: "Drag a layout onto a folder",
    args: { id: { type: "string", required: true }, folder: { type: "string", required: true } }, returns: "{ id, folder }",
    run: (ctx, args) => guard(() => need(ctx).move(args.id, args.folder)),
  }),
  command({
    name: "layout.delete", summary: "Deletes a saved layout file.", ui: "Right-click a layout, Delete",
    args: { id: { type: "string", required: true } }, returns: "{ id }",
    async run(ctx, args) { await guard(() => need(ctx).remove(args.id)); return { id: args.id }; },
  }),
  command({
    name: "layout.order", summary: "Sets the order of what is in one folder (layout ids, and folder names ending in \"/\").", ui: "Drag rows in the Layouts drawer",
    args: { folder: { type: "string", default: "" }, keys: { type: "array", required: true } }, returns: "{ order }",
    run: (ctx, args) => guard(() => need(ctx).setOrder(args.folder, args.keys)),
  }),
  command({
    name: "folder.create", summary: "Makes a folder for layouts. Spaces in the name become dashes.", ui: "New folder in the Layouts drawer",
    args: { name: { type: "string", required: true }, parent: { type: "string", default: "" } }, returns: "{ path }",
    run: (ctx, args) => guard(() => need(ctx).createFolder({ parent: args.parent, name: args.name })),
  }),
  command({
    name: "folder.rename", summary: "Renames a layouts folder.", ui: "Right-click a folder, Rename",
    args: { path: { type: "string", required: true }, name: { type: "string", required: true } }, returns: "{ path }",
    run: (ctx, args) => guard(() => need(ctx).renameFolder(args.path, args.name)),
  }),
  command({
    name: "folder.move", summary: "Moves a layouts folder, with everything in it, into another folder.", ui: "Drag a folder onto a folder",
    args: { path: { type: "string", required: true }, parent: { type: "string", required: true } }, returns: "{ path }",
    run: (ctx, args) => guard(() => need(ctx).moveFolder(args.path, args.parent)),
  }),
  command({
    name: "folder.delete", summary: "Deletes a layouts folder and every layout in it.", ui: "Right-click a folder, Delete",
    args: { path: { type: "string", required: true } }, returns: "{ path }",
    async run(ctx, args) { await guard(() => need(ctx).removeFolder(args.path)); return { path: args.path }; },
  }),
  command({
    name: "document.undo", summary: "Goes back over the last batch of commands that changed the canvas (what a person did in the page has its own undo). Refused when the canvas was edited since.", ui: "Command+Z",
    async run(ctx) {
      if (!ctx.history) throw new DocumentError("Undo is not available here.");
      ctx.replaceModel(createModel(await ctx.history.undo(ctx.currentState()), ctx.model.project)); ctx.skipHistory = true; return {};
    },
  }),
  command({
    name: "document.redo", summary: "Does again what document.undo took back.", ui: "Shift+Command+Z",
    async run(ctx) {
      if (!ctx.history) throw new DocumentError("Redo is not available here.");
      ctx.replaceModel(createModel(await ctx.history.redo(ctx.currentState()), ctx.model.project)); ctx.skipHistory = true; return {};
    },
  }),
  command({
    name: "document.clear", summary: "Empties the canvas: every screen, text, section, arrow and decision goes.", ui: "Select all, then Delete",
    run(ctx) { ctx.replaceModel(createModel(null, ctx.model.project)); return {}; },
  }),
];
