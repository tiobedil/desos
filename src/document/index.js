// The canvases of a project, for programs: an AI agent, the command line, a script. It reads and writes the page files of the
// project (see src/pages.js and src/canvases.js) and runs commands on them (run.js). It needs no browser and no server.
//
//   const canvas = await openCanvas({ root: process.cwd() });
//   await canvas.apply([{ command: "frame.add", source: "home" }], { canvas: "main", page: "Page 1" });
//   const state = await canvas.describe({ canvas: "main" });
//
// `canvas` and `page` name where a call works, by id or by name. Left out, the only canvas is used, and the first page of it.
import { resolveProject, loadProject } from "../project.js";
import { createCanvasStore } from "../canvases.js";
import { PageError } from "../pages.js";
import { listRows } from "../../client/pages-tree.js";
import { DocumentError } from "./format.js";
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
  const histories = new Map();
  const historyOf = (canvasId, pageId) => { const key = `${canvasId}/${pageId}`; if (!histories.has(key)) histories.set(key, createHistory(project, key)); return histories.get(key); };

  /** The canvas a call means: the one named, or the only one. */
  async function canvasOf(wanted) {
    const all = await canvases.list();
    if (wanted !== undefined && wanted !== null && wanted !== "") {
      try { return await canvases.open((await canvases.find(String(wanted))).id); } catch (error) { if (error instanceof PageError) throw new DocumentError(error.message); throw error; }
    }
    if (all.length === 1) return canvases.open(all[0].id);
    if (!all.length) throw new DocumentError("This project has no canvas yet. Make one with the canvas.create command, or open /canvas/ and choose New canvas.");
    throw new DocumentError(`This project has ${all.length} canvases; say which one (canvas): ${all.map(item => `${item.id} ("${item.name}")`).join(", ")}.`);
  }
  /** The page a call means in a canvas: the one named (by id or by name), or the first one the Pages panel lists. */
  async function pageOf(canvas, wanted) {
    const { pages, folders, order } = await canvas.pages.list();
    if (wanted !== undefined && wanted !== null && wanted !== "") {
      const byId = pages.find(page => page.id === wanted);
      if (byId) return byId;
      const byName = pages.filter(page => page.name.toLowerCase() === String(wanted).trim().toLowerCase());
      if (byName.length === 1) return byName[0];
      throw new DocumentError(byName.length ? `More than one page is called "${wanted}". Use its id.` : `There is no page "${wanted}" in the canvas "${canvas.name}". Its pages: ${pages.map(page => `${page.id} ("${page.name}")`).join(", ") || "none"}.`);
    }
    const first = listRows({ items: pages, folders, order, open: new Set(folders) }).find(row => row.kind === "page");
    if (!first) throw new DocumentError(`The canvas "${canvas.name}" has no pages.`);
    return first.item;
  }
  /** Where a call works: the canvas and the page, with the page's contents. */
  async function target(options = {}) {
    const canvas = await canvasOf(options.canvas), summary = await pageOf(canvas, options.page);
    const page = await canvas.pages.read(summary.id);
    return { canvas, page, history: historyOf(canvas.id, page.id) };
  }
  const where = ({ canvas, page }) => ({ canvas: { id: canvas.id, name: canvas.name }, page: { id: page.id, name: page.name, folder: page.folder } });

  return {
    project, canvases, emptyState,
    /** Which canvas and page a call with these options works on (ids and names). */
    async locate(options) { const { canvas, page } = await target(options); return where({ canvas, page }); },
    /** What is on the page, as plain data (see describe.js), with the canvas and page it is. */
    async describe(options = {}) {
      const found = await target(options);
      return { ...where(found), ...describeCanvas(createModel(found.page.state, modelProject), { zoom: options.zoom }), pages: (await found.canvas.pages.list()).pages.map(({ id, name, folder }) => ({ id, name, folder })) };
    },
    /** The frames and components that can be put on the page. */
    async sources(options = {}) { const { page } = await target(options); return describeSources(createModel(page.state, modelProject)); },
    schema: () => schemaOf(),
    /** { canvas, page, state, hash } of one page. */
    async read(options = {}) { const found = await target(options); return { ...where(found), state: found.page.state, hash: found.page.hash }; },
    /**
     * Runs commands on a page and keeps the result. All or nothing. With `dryRun` nothing is written.
     * Returns { canvas, page, results, changed, written, hash }. A write is refused when the page changed since it was read (another writer), so run again.
     */
    async apply(commands, options = {}) {
      const { dryRun = false, zoom } = options;
      // The canvas commands (canvas.list, canvas.create ...) work on the project, not on a page: they run before any canvas exists.
      if (Array.isArray(commands) && commands.length && commands.every(entry => typeof entry?.command === "string" && entry.command.startsWith("canvas."))) {
        const outcome = await runCommands(null, modelProject, commands, { zoom, scope: { canvases, emptyState } });
        return { results: outcome.results, changed: false, written: false };
      }
      const found = await target(options), { canvas, page, history } = found;
      const outcome = await runCommands(page.state, modelProject, commands, {
        zoom, history: dryRun ? undefined : history,
        scope: { canvases, pages: canvas.pages, canvasId: canvas.id, pageId: page.id, emptyState },
      });
      const base = { ...where(found), results: outcome.results, changed: outcome.changed };
      if (!outcome.changed || dryRun) return { ...base, written: false, hash: page.hash };
      let hash;
      try { hash = await canvas.pages.writeState(page.id, outcome.state, { base: page.hash }); }
      catch (error) { if (error instanceof PageError) throw new DocumentError(error.message, error.status === 409 ? { conflict: true, hash: error.details?.hash } : undefined); throw error; }
      if (!outcome.skipHistory) await history.record(page.state, outcome.state);
      return { ...base, written: true, hash };
    },
  };
}

/**
 * Opens the canvases of the project at `root` (its config, by default dev/canvas/frames.js).
 * Options: root, config, canvases (the folder of canvases), thumbnails, scan (look for components; default true).
 */
export async function openCanvas(options = {}) {
  const project = resolveProject(options);
  return createCanvasDocument(project, await loadProject(project, { scan: options.scan !== false }));
}
