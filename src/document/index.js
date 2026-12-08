// The canvas document, for programs: an AI agent, the command line, a script. It reads and writes the canvas file of
// a project (see format.js) and runs commands on it (run.js). It needs no browser and no server.
//
//   const canvas = await openCanvas({ root: process.cwd() });
//   await canvas.apply([{ command: "screen.add", source: "home" }]);
//   const state = await canvas.describe();
import { resolveProject, loadProject } from "../project.js";
import { createLayoutStore } from "../layouts.js";
import { createDocumentFile, DocumentError } from "./format.js";
import { createModel, toState } from "./model.js";
import { createHistory } from "./history.js";
import { runCommands } from "./run.js";
import { describeCanvas, describeSources, schemaOf } from "./describe.js";

export { DocumentError, schemaOf };
export { documentCommands } from "./commands/index.js";

/**
 * The canvas of a project whose config is already loaded (`loaded` is what loadProject gave): read it, describe it, run commands on it.
 * The dev server uses this so it does not scan the project twice.
 */
export function createCanvasDocument(project, loaded) {
  const file = createDocumentFile(project.documentFile);
  const layouts = createLayoutStore({ dir: project.layoutsDir, root: project.root });
  const history = createHistory(project);
  const modelProject = { ...project, screens: loaded.screens, components: loaded.components };

  async function read() {
    const document = await file.read();
    return { state: document?.state ?? null, hash: document?.hash ?? null, exists: Boolean(document) };
  }
  return {
    project, file, layouts,
    /** What is on the canvas, as plain data (see describe.js). */
    async describe(settings = {}) { const { state } = await read(); return describeCanvas(createModel(state, modelProject), settings); },
    /** The pages and components that can be put on the canvas. */
    async sources() { const { state } = await read(); return describeSources(createModel(state, modelProject)); },
    schema: () => schemaOf(),
    read,
    history,
    /**
     * Runs commands and keeps the result. All or nothing. With `dryRun` nothing is written. Returns { results, changed, hash }.
     * A write is refused when the file changed since it was read (another writer), so run again.
     */
    async apply(commands, { dryRun = false, zoom } = {}) {
      const { state, hash } = await read();
      const outcome = await runCommands(state, modelProject, commands, { zoom, layouts, history: dryRun ? undefined : history });
      if (!outcome.changed || dryRun) return { results: outcome.results, changed: outcome.changed, written: false, hash };
      const next = await file.write(outcome.state, { base: hash });
      if (!outcome.skipHistory) await history.record(state ?? toState(createModel(null, modelProject)), outcome.state);
      return { results: outcome.results, changed: true, written: true, hash: next };
    },
  };
}

/**
 * Opens the canvas of the project at `root` (its config, by default dev/canvas/screens.js).
 * Options: root, config, document (the file), layouts (the layouts folder), thumbnails, scan (look for components; default true).
 */
export async function openCanvas(options = {}) {
  const project = resolveProject(options);
  return createCanvasDocument(project, await loadProject(project, { scan: options.scan !== false }));
}
