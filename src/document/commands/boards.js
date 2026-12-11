// The boards of a canvas and their folders: the Boards panel, as commands. Unlike the commands on the canvas, these act on the
// board files at once (a file each, in git), not with the rest of the batch. The commands that change what is on the board
// (undo, redo, clear) are here too.
import { BoardError } from "../../boards.js";
import { DocumentError } from "../format.js";
import { createModel } from "../model.js";
import { command } from "./define.js";

const guard = async work => {
  try { return await work(); } catch (error) { if (error instanceof BoardError) throw new DocumentError(error.message); throw error; }
};
const need = ctx => { if (!ctx.boards) throw new DocumentError("Boards are not available here."); return ctx.boards; };
const noCurrent = (ctx, id, verb) => { if (id === ctx.boardId) throw new DocumentError(`This batch is running on that board, so it cannot be ${verb} by it. Run the command on another board.`); };

export default [
  command({
    name: "board.list", summary: "Lists the boards of the canvas and their folders, with their order. A board is a sheet of the canvas, like a page in Figma. Boards were called pages before 2.0; a page is now one of the project's own web pages.", ui: "The Boards panel", returns: "{ boards, folders, order }",
    run: ctx => guard(() => need(ctx).list()),
  }),
  command({
    name: "board.create", summary: "Adds an empty board to the canvas.", ui: "New board in the Boards panel",
    args: { name: { type: "string", required: true }, folder: { type: "string", description: "a folder path such as \"flows/login\"; it must exist" } },
    returns: "{ id, name, folder }",
    run: (ctx, args) => guard(() => need(ctx).create({ name: args.name, state: ctx.emptyState(), folder: args.folder ?? "" })),
  }),
  command({
    name: "board.duplicate", summary: "Makes a copy of a board with everything on it, named \"<name> copy\" unless a name is given.", ui: "Right-click a board, Duplicate",
    args: { id: { type: "string", required: true }, name: { type: "string" } }, returns: "{ id, name, folder }",
    run: (ctx, args) => guard(() => need(ctx).duplicate(args.id, { name: args.name })),
  }),
  command({
    name: "board.rename", summary: "Renames a board (its file keeps its id).", ui: "Right-click a board, Rename",
    args: { id: { type: "string", required: true }, name: { type: "string", required: true } }, returns: "{ id, name }",
    run: (ctx, args) => guard(() => need(ctx).rename(args.id, args.name)),
  }),
  command({
    name: "board.move", summary: "Moves a board into a folder (\"\" is the top level).", ui: "Drag a board onto a folder",
    args: { id: { type: "string", required: true }, folder: { type: "string", required: true } }, returns: "{ id, folder }",
    run: (ctx, args) => guard(() => need(ctx).move(args.id, args.folder)),
  }),
  command({
    name: "board.delete", summary: "Deletes a board file. A canvas keeps at least one board.", ui: "Right-click a board, Delete",
    args: { id: { type: "string", required: true } }, returns: "{ id }",
    async run(ctx, args) { noCurrent(ctx, args.id, "deleted"); await guard(() => ctx.canvases.removeBoard(ctx.canvasId, args.id)); return { id: args.id }; },
  }),
  command({
    name: "board.order", summary: "Sets the order of what is in one folder (board ids, and folder names ending in \"/\").", ui: "Drag rows in the Boards panel",
    args: { folder: { type: "string", default: "" }, keys: { type: "array", required: true } }, returns: "{ order }",
    run: (ctx, args) => guard(() => need(ctx).setOrder(args.folder, args.keys)),
  }),
  command({
    name: "boardFolder.create", summary: "Makes a folder for boards. Spaces in the name become dashes.", ui: "New folder in the Boards panel",
    args: { name: { type: "string", required: true }, parent: { type: "string", default: "" } }, returns: "{ path }",
    run: (ctx, args) => guard(() => need(ctx).createFolder({ parent: args.parent, name: args.name })),
  }),
  command({
    name: "boardFolder.rename", summary: "Renames a folder of boards.", ui: "Right-click a folder, Rename",
    args: { path: { type: "string", required: true }, name: { type: "string", required: true } }, returns: "{ path }",
    run: (ctx, args) => guard(() => need(ctx).renameFolder(args.path, args.name)),
  }),
  command({
    name: "boardFolder.move", summary: "Moves a folder of boards, with everything in it, into another folder.", ui: "Drag a folder onto a folder",
    args: { path: { type: "string", required: true }, parent: { type: "string", required: true } }, returns: "{ path }",
    run: (ctx, args) => guard(() => need(ctx).moveFolder(args.path, args.parent)),
  }),
  command({
    name: "boardFolder.delete", summary: "Deletes a folder of boards. The boards and folders in it are kept: they move up into the folder it was in.", ui: "Right-click a folder, Delete",
    args: { path: { type: "string", required: true } }, returns: "{ path, parent, boards, folders }",
    run: (ctx, args) => guard(() => ctx.canvases.removeFolder(ctx.canvasId, args.path)),
  }),
  command({
    name: "board.undo", summary: "Goes back over the last batch of commands that changed the board (what a person did in the browser has its own undo). Refused when the board was edited since.", ui: "Command+Z",
    async run(ctx) {
      if (!ctx.history) throw new DocumentError("Undo is not available here.");
      ctx.replaceModel(createModel(await ctx.history.undo(ctx.currentState()), ctx.model.project)); ctx.skipHistory = true; return {};
    },
  }),
  command({
    name: "board.redo", summary: "Does again what board.undo took back.", ui: "Shift+Command+Z",
    async run(ctx) {
      if (!ctx.history) throw new DocumentError("Redo is not available here.");
      ctx.replaceModel(createModel(await ctx.history.redo(ctx.currentState()), ctx.model.project)); ctx.skipHistory = true; return {};
    },
  }),
  command({
    name: "board.clear", summary: "Empties the board: every frame, text, section, arrow and decision goes.", ui: "Select all, then Delete",
    run(ctx) { ctx.replaceModel(createModel(null, ctx.model.project)); return {}; },
  }),
];
