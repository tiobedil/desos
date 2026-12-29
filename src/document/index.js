// The canvases of a project, for programs: an AI agent, the command line, a script. It reads and writes the board files of the
// project (see src/boards.js and src/canvases.js) and runs commands on them (run.js). It needs no browser and no server.
//
//   const canvas = await openCanvas({ root: process.cwd() });
//   await canvas.apply([{ command: "frame.add", source: "home" }], { canvas: "main", board: "Board 1" });
//   const state = await canvas.describe({ canvas: "main" });
//
// `canvas` and `board` name where a call works, by id or by name. Left out, the only canvas is used, and the first board of it.
import { resolveProject, loadProject } from "../project.js";
import { createCanvasStore } from "../canvases.js";
import { BoardError } from "../boards.js";
import { listRows } from "../../client/boards-tree.js";
import { DocumentError } from "./format.js";
import { refuseOldBoardOption, unknownCommand } from "./words.js";
import { commandByName, PROJECT_GROUPS } from "./commands/index.js";
import { createFolderFile, PAGE_FOLDERS_FORMAT, CANVAS_FOLDERS_FORMAT, COMPONENT_FOLDERS_FORMAT } from "../folder-file.js";
import { createProductChangelog } from "../product-changelog.js";
import { analyzeUsage } from "../component-usage.js";
import path from "node:path";

/** Project commands that only read. */
const READ_ONLY = new Set(["canvas.list", "canvas.export", "canvasFolder.list", "pageFolder.list", "component.list", "component.usage", "productChangelog.list", "productChangelog.get", "productChangelog.search", "productChangelog.commits"]);
import { createModel, toState } from "./model.js";
import { createHistory } from "./history.js";
import { runCommands } from "./run.js";
import { describeCanvas, describeSources, schemaOf } from "./describe.js";

export { DocumentError, schemaOf };
export { documentCommands } from "./commands/index.js";

/**
 * The canvases of a project whose config is already loaded (`loaded` is what loadProject gave): read, describe, run commands.
 * The dev server uses this so it does not scan the project twice.
 */
export function createCanvasDocument(project, loaded) {
  const modelProject = { ...project, screens: loaded.screens, components: loaded.components, states: loaded.states ?? [] };
  const emptyState = () => toState(createModel(null, modelProject));
  const canvases = createCanvasStore({
    dir: project.canvasesDir, root: project.root, emptyState,
    legacy: { documentFile: project.legacyDocumentFile, layoutsDir: project.legacyLayoutsDir },
  });
  // How pages (and the states of each page) are sorted into folders, and canvases too: names only, see folder-file.js.
  const pageFolders = createFolderFile({ file: project.pageFoldersFile, format: PAGE_FOLDERS_FORMAT });
  const canvasFolders = createFolderFile({ file: path.join(project.canvasesDir, ".folders.json"), format: CANVAS_FOLDERS_FORMAT });
  const componentFolders = createFolderFile({ file: project.componentFoldersFile, format: COMPONENT_FOLDERS_FORMAT });
  const usage = () => analyzeUsage(project, loaded);
  const productChangelog = createProductChangelog({ file: project.productChangelogFile });
  const histories = new Map();
  const historyOf = (canvasId, boardId) => { const key = `${canvasId}/${boardId}`; if (!histories.has(key)) histories.set(key, createHistory(project, key)); return histories.get(key); };

  /** The canvas a call means: the one named, or the only one. */
  async function canvasOf(wanted) {
    const all = await canvases.list();
    if (wanted !== undefined && wanted !== null && wanted !== "") {
      try { return await canvases.open((await canvases.find(String(wanted))).id); } catch (error) { if (error instanceof BoardError) throw new DocumentError(error.message); throw error; }
    }
    if (all.length === 1) return canvases.open(all[0].id);
    if (!all.length) throw new DocumentError("This project has no canvas yet. Make one with the canvas.create command, or open /desos/ and choose New canvas.");
    throw new DocumentError(`This project has ${all.length} canvases; say which one (canvas): ${all.map(item => `${item.id} ("${item.name}")`).join(", ")}.`);
  }
  /** The board a call means in a canvas: the one named (by id or by name), or the first one the Boards panel lists. */
  async function boardOf(canvas, wanted) {
    const { boards, folders, order } = await canvas.boards.list();
    if (wanted !== undefined && wanted !== null && wanted !== "") {
      const byId = boards.find(board => board.id === wanted);
      if (byId) return byId;
      const byName = boards.filter(board => board.name.toLowerCase() === String(wanted).trim().toLowerCase());
      if (byName.length === 1) return byName[0];
      throw new DocumentError(byName.length ? `More than one board is called "${wanted}". Use its id.` : `There is no board "${wanted}" in the canvas "${canvas.name}". Its boards: ${boards.map(board => `${board.id} ("${board.name}")`).join(", ") || "none"}.`);
    }
    const first = listRows({ items: boards, folders, order, open: new Set(folders) }).find(row => row.kind === "board");
    if (!first) throw new DocumentError(`The canvas "${canvas.name}" has no boards.`);
    return first.item;
  }
  /** Where a call works: the canvas and the board, with the board's contents. */
  async function target(options = {}) {
    refuseOldBoardOption(options);
    const canvas = await canvasOf(options.canvas), summary = await boardOf(canvas, options.board);
    const board = await canvas.boards.read(summary.id);
    return { canvas, board, history: historyOf(canvas.id, board.id) };
  }
  const where = ({ canvas, board }) => ({ canvas: { id: canvas.id, name: canvas.name }, board: { id: board.id, name: board.name, folder: board.folder } });

  return {
    project, canvases, emptyState, pageFolders, canvasFolders, componentFolders, productChangelog,
    /** Which canvas and board a call with these options works on (ids and names). */
    async locate(options) { const { canvas, board } = await target(options); return where({ canvas, board }); },
    /** What is on the board, as plain data (see describe.js), with the canvas and board it is. */
    async describe(options = {}) {
      const found = await target(options);
      return { ...where(found), ...describeCanvas(createModel(found.board.state, modelProject), { zoom: options.zoom }), boards: (await found.canvas.boards.list()).boards.map(({ id, name, folder }) => ({ id, name, folder })) };
    },
    /** The pages, states and components that can be put on the board as frames. */
    async sources(options = {}) { const { board } = await target(options); return describeSources(createModel(board.state, modelProject)); },
    schema: () => schemaOf(),
    /** { canvas, board, state, hash } of one board. */
    async read(options = {}) { const found = await target(options); return { ...where(found), state: found.board.state, hash: found.board.hash }; },
    /**
     * Runs commands on a board and keeps the result. All or nothing. With `dryRun` nothing is written.
     * Returns { canvas, board, results, changed, written, hash }. A write is refused when the board changed since it was read (another writer), so run again.
     */
    async apply(commands, options = {}) {
      const { dryRun = false, zoom } = options;
      // A name that is not a command (an old one, say) is refused before anything is opened, with its new name when it has one.
      for (const entry of Array.isArray(commands) ? commands : []) if (typeof entry?.command === "string" && !commandByName.has(entry.command)) throw unknownCommand(entry.command, "`schema`");
      // The project commands (canvas.*, canvasFolder.*, pageFolder.*) work on the project, not on a board: they run before any canvas exists.
      if (Array.isArray(commands) && commands.length && commands.every(entry => typeof entry?.command === "string" && PROJECT_GROUPS.has(entry.command.split(".")[0]))) {
        // They write files as they run, so a dry run cannot preview them, and a batch that fails puts the folder files back.
        const writes = commands.filter(entry => !READ_ONLY.has(entry.command));
        if (dryRun && writes.length) throw new DocumentError(`A dry run cannot preview ${writes[0].command}: canvas.* and folder commands write files as they run. Run it without --dry-run, or read the result first with canvas.list, canvasFolder.list, pageFolder.list or component.list.`);
        const before = await Promise.all([pageFolders.snapshot(), canvasFolders.snapshot(), productChangelog.snapshot(), componentFolders.snapshot()]);
        let outcome;
        try { outcome = await runCommands(null, modelProject, commands, { zoom, scope: { canvases, emptyState, pageFolders, canvasFolders, componentFolders, productChangelog, usage } }); }
        catch (error) {
          if (writes.some(entry => !entry.command.startsWith("canvas."))) await Promise.all([pageFolders.restore(before[0]), canvasFolders.restore(before[1]), productChangelog.restore(before[2]), componentFolders.restore(before[3])]);
          throw error;
        }
        return { results: outcome.results, changed: writes.length > 0, written: writes.length > 0 };
      }
      const found = await target(options), { canvas, board, history } = found;
      const outcome = await runCommands(board.state, modelProject, commands, {
        zoom, history: dryRun ? undefined : history,
        scope: { canvases, boards: canvas.boards, canvasId: canvas.id, boardId: board.id, emptyState, pageFolders, canvasFolders, componentFolders, productChangelog, usage },
      });
      const base = { ...where(found), results: outcome.results, changed: outcome.changed };
      if (!outcome.changed || dryRun) return { ...base, written: false, hash: board.hash };
      let hash;
      try { hash = await canvas.boards.writeState(board.id, outcome.state, { base: board.hash }); }
      catch (error) { if (error instanceof BoardError) throw new DocumentError(error.message, error.status === 409 ? { conflict: true, hash: error.details?.hash } : undefined); throw error; }
      if (!outcome.skipHistory) await history.record(board.state, outcome.state);
      return { ...base, written: true, hash };
    },
  };
}

/**
 * Opens the canvases of the project at `root` (its config, by default dev/canvas/pages.js).
 * Options: root, config, canvases (the folder of canvases), scan (look for components; default true).
 */
export async function openCanvas(options = {}) {
  const project = resolveProject(options);
  return createCanvasDocument(project, await loadProject(project, { scan: options.scan !== false }));
}
