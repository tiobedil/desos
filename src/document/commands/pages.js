// The pages of a canvas and their folders: the Pages panel, as commands. Unlike the commands on the canvas, these act on the
// page files at once (a file each, in git), not with the rest of the batch. The commands that change what is on the page
// (undo, redo, clear) are here too.
import { PageError } from "../../pages.js";
import { DocumentError } from "../format.js";
import { createModel } from "../model.js";
import { command } from "./define.js";

const guard = async work => {
  try { return await work(); } catch (error) { if (error instanceof PageError) throw new DocumentError(error.message); throw error; }
};
const need = ctx => { if (!ctx.pages) throw new DocumentError("Pages are not available here."); return ctx.pages; };
const noCurrent = (ctx, id, verb) => { if (id === ctx.pageId) throw new DocumentError(`This batch is running on that page, so it cannot be ${verb} by it. Run the command on another page.`); };

export default [
  command({
    name: "page.list", summary: "Lists the pages of the canvas and their folders, with their order. A page is a sheet of the canvas, like a page in Figma.", ui: "The Pages panel", returns: "{ pages, folders, order }",
    run: ctx => guard(() => need(ctx).list()),
  }),
  command({
    name: "page.create", summary: "Adds an empty page to the canvas.", ui: "New page in the Pages panel",
    args: { name: { type: "string", required: true }, folder: { type: "string", description: "a folder path such as \"flows/login\"; it must exist" } },
    returns: "{ id, name, folder }",
    run: (ctx, args) => guard(() => need(ctx).create({ name: args.name, state: ctx.emptyState(), folder: args.folder ?? "" })),
  }),
  command({
    name: "page.duplicate", summary: "Makes a copy of a page with everything on it, named \"<name> copy\" unless a name is given.", ui: "Right-click a page, Duplicate",
    args: { id: { type: "string", required: true }, name: { type: "string" } }, returns: "{ id, name, folder }",
    run: (ctx, args) => guard(() => need(ctx).duplicate(args.id, { name: args.name })),
  }),
  command({
    name: "page.rename", summary: "Renames a page (its file keeps its id).", ui: "Right-click a page, Rename",
    args: { id: { type: "string", required: true }, name: { type: "string", required: true } }, returns: "{ id, name }",
    run: (ctx, args) => guard(() => need(ctx).rename(args.id, args.name)),
  }),
  command({
    name: "page.move", summary: "Moves a page into a folder (\"\" is the top level).", ui: "Drag a page onto a folder",
    args: { id: { type: "string", required: true }, folder: { type: "string", required: true } }, returns: "{ id, folder }",
    run: (ctx, args) => guard(() => need(ctx).move(args.id, args.folder)),
  }),
  command({
    name: "page.delete", summary: "Deletes a page file. A canvas keeps at least one page.", ui: "Right-click a page, Delete",
    args: { id: { type: "string", required: true } }, returns: "{ id }",
    async run(ctx, args) { noCurrent(ctx, args.id, "deleted"); await guard(() => ctx.canvases.removePage(ctx.canvasId, args.id)); return { id: args.id }; },
  }),
  command({
    name: "page.order", summary: "Sets the order of what is in one folder (page ids, and folder names ending in \"/\").", ui: "Drag rows in the Pages panel",
    args: { folder: { type: "string", default: "" }, keys: { type: "array", required: true } }, returns: "{ order }",
    run: (ctx, args) => guard(() => need(ctx).setOrder(args.folder, args.keys)),
  }),
  command({
    name: "folder.create", summary: "Makes a folder for pages. Spaces in the name become dashes.", ui: "New folder in the Pages panel",
    args: { name: { type: "string", required: true }, parent: { type: "string", default: "" } }, returns: "{ path }",
    run: (ctx, args) => guard(() => need(ctx).createFolder({ parent: args.parent, name: args.name })),
  }),
  command({
    name: "folder.rename", summary: "Renames a folder of pages.", ui: "Right-click a folder, Rename",
    args: { path: { type: "string", required: true }, name: { type: "string", required: true } }, returns: "{ path }",
    run: (ctx, args) => guard(() => need(ctx).renameFolder(args.path, args.name)),
  }),
  command({
    name: "folder.move", summary: "Moves a folder of pages, with everything in it, into another folder.", ui: "Drag a folder onto a folder",
    args: { path: { type: "string", required: true }, parent: { type: "string", required: true } }, returns: "{ path }",
    run: (ctx, args) => guard(() => need(ctx).moveFolder(args.path, args.parent)),
  }),
  command({
    name: "folder.delete", summary: "Deletes a folder of pages and every page in it. A canvas keeps at least one page.", ui: "Right-click a folder, Delete",
    args: { path: { type: "string", required: true } }, returns: "{ path }",
    async run(ctx, args) {
      if (ctx.pageId && ctx.pageFolder !== undefined && (ctx.pageFolder === args.path || ctx.pageFolder.startsWith(`${args.path}/`))) throw new DocumentError("This batch is running on a page in that folder, so it cannot delete it. Run the command on another page.");
      await guard(() => ctx.canvases.removeFolder(ctx.canvasId, args.path)); return { path: args.path };
    },
  }),
  command({
    name: "page.undo", summary: "Goes back over the last batch of commands that changed the page (what a person did in the browser has its own undo). Refused when the page was edited since.", ui: "Command+Z",
    async run(ctx) {
      if (!ctx.history) throw new DocumentError("Undo is not available here.");
      ctx.replaceModel(createModel(await ctx.history.undo(ctx.currentState()), ctx.model.project)); ctx.skipHistory = true; return {};
    },
  }),
  command({
    name: "page.redo", summary: "Does again what page.undo took back.", ui: "Shift+Command+Z",
    async run(ctx) {
      if (!ctx.history) throw new DocumentError("Redo is not available here.");
      ctx.replaceModel(createModel(await ctx.history.redo(ctx.currentState()), ctx.model.project)); ctx.skipHistory = true; return {};
    },
  }),
  command({
    name: "page.clear", summary: "Empties the page: every frame, text, section, arrow and decision goes.", ui: "Select all, then Delete",
    run(ctx) { ctx.replaceModel(createModel(null, ctx.model.project)); return {}; },
  }),
];
