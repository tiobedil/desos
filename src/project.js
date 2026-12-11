import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { scanComponents } from "./component-scan.js";
import { validateScreens, validateComponents, presets, screenKinds } from "../client/registry.js";
import { DEFAULT_DOCUMENT } from "./document/format.js";
import { listStates } from "./states/store.js";

export const DEFAULT_CONFIG = "dev/canvas/frames.js";
/** What the config was called before frames were called frames; used when the project has that and no frames.js. */
const LEGACY_CONFIG = "dev/canvas/screens.js";
export const DEFAULT_STORAGE_KEY = "tio-canvas:v1";

/**
 * Where a project keeps what is its own: the list of frames and of components
 * (a standalone ES module the browser loads as it stands, so it must import
 * nothing), the thumbnails beside it, and the canvases people work in (`canvases/`, beside it too).
 */
export function resolveProject({ root = process.cwd(), config: given, thumbnails, canvases, states, layouts, document } = {}) {
  let config = given ?? DEFAULT_CONFIG;
  if (given === undefined && !existsSync(path.resolve(root, DEFAULT_CONFIG)) && existsSync(path.resolve(root, LEGACY_CONFIG))) config = LEGACY_CONFIG;
  const configFile = path.resolve(root, config);
  return {
    root: path.resolve(root),
    configFile,
    projectDir: path.dirname(configFile),
    thumbnailsDir: path.resolve(root, thumbnails ?? path.join(path.dirname(config), "thumbnails")),
    // The canvases of the project, a folder each (see canvases.js): what a person, an AI agent and the command line all work on.
    canvasesDir: path.resolve(root, canvases ?? path.join(path.dirname(config), "canvases")),
    // The states of its frames: one recipe file each, in a folder per frame (see states/store.js). Only agents write them.
    statesDir: path.resolve(root, states ?? path.join(path.dirname(config), "states")),
    // Where a project from before boards kept its canvas and its saved layouts; they are moved into the canvases folder, once.
    legacyLayoutsDir: path.resolve(root, layouts ?? path.join(path.dirname(config), "layouts")),
    legacyDocumentFile: path.resolve(root, document ?? path.join(path.dirname(config), DEFAULT_DOCUMENT))
  };
}

/**
 * How a program can start the project's own dev server to look at the canvas (`tio-canvas screenshot`):
 *   export const devServer = { command: "pnpm dev --port {port}", ready: "/canvas/" };
 * `{port}` is replaced with a free port (and PORT is set), `ready` is a path that answers once the server is up.
 */
function readDevServer(value, file) {
  if (value === undefined) return null;
  if (!value || typeof value.command !== "string" || !value.command.trim() || (value.ready !== undefined && typeof value.ready !== "string")) throw new Error(`${file}: devServer must be { command: "...", ready?: "/path" }.`);
  return { command: value.command, ready: value.ready ?? "/canvas/" };
}

let loadCount = 0;

/**
 * The config is a plain ES module that the browser also loads, and it imports nothing. A project whose package.json is not
 * "type": "module" would make Node read a `.js` file as CommonJS; then the text is imported as a module of its own instead.
 */
async function importConfig(file) {
  try { return await import(`${pathToFileURL(file).href}?load=${Date.now()}-${++loadCount}`); }
  catch (error) {
    if (!(error instanceof SyntaxError) || !/export|import/.test(error.message)) throw error;
    return import(`data:text/javascript;base64,${Buffer.from(await readFile(file, "utf8")).toString("base64")}`);
  }
}

/**
 * Import the project's config afresh and refuse a screen or component the canvas cannot show.
 * `components` is the listed ones plus the ones found by scanning; `autoComponents` the found ones alone.
 */
export async function loadProject(project, { scan = true } = {}) {
  // A unique query per call defeats the module cache; Date.now() alone can repeat within one millisecond.
  const module = await importConfig(project.configFile);
  // The list of frames is exported as `frames`; `screens` is what it was called before, and still works.
  const frames = module.frames ?? module.screens;
  if (!Array.isArray(frames)) throw new Error(`${project.configFile} must export "frames", an array.`);
  validateScreens(frames);
  const listed = module.components ?? [];
  validateComponents(listed);
  for (const name of ["componentDirs", "componentExclude"]) {
    if (module[name] !== undefined && !(Array.isArray(module[name]) && module[name].every(item => typeof item === "string"))) throw new Error(`${project.configFile} must export "${name}" as an array of folder names.`);
  }
  // The components the scan finds join the ones the config lists. A scan that fails never takes the canvas down.
  // `componentScan` says where the scan looked, or why it failed, for the empty Components tab.
  let auto = [], issues = [], componentScan = null;
  if (scan) {
    try { ({ auto, issues, scan: componentScan } = await scanComponents(project, { dirs: module.componentDirs, exclude: module.componentExclude, manual: listed })); }
    catch (error) {
      console.warn(`tio-canvas: scanning for components failed: ${error?.message ?? error}`);
      componentScan = { error: String(error?.message ?? error) };
    }
  }
  const wrapper = module.componentPreview?.wrapper;
  if (wrapper !== undefined && (typeof wrapper !== 'string' || !wrapper)) throw new Error(`${project.configFile}: componentPreview.wrapper must be the path of a file that exports the wrapper.`);
  // A state belongs to a frame of the project; one whose frame is gone is left out (its frames on a board show as removed).
  const states = (await listStates(project)).filter(state => frames.some(frame => frame.id === state.frame));
  return { screens: frames, states, componentWrapper: wrapper ?? null, components: [...listed, ...auto], autoComponents: auto, componentIssues: issues, componentScan, storageKey: module.storageKey ?? DEFAULT_STORAGE_KEY, devServer: readDevServer(module.devServer, project.configFile), presets, screenKinds };
}
