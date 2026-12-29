import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { scanComponents } from "./component-scan.js";
import { validateScreens, validateComponents, presets, screenKinds } from "../client/registry.js";
import { DEFAULT_DOCUMENT } from "./document/format.js";
import { listStates } from "./states/store.js";

// The list of the project's pages (its own web pages, production and prototype) and of its components.
export const DEFAULT_CONFIG = "dev/canvas/pages.js";
/**
 * What the config was called before: frames.js (pages were called frames before 2.0), and screens.js before that. Used when
 * the project has one of them and no pages.js, with a warning to rename it. The file is never renamed for the project.
 */
const LEGACY_CONFIGS = ["dev/canvas/frames.js", "dev/canvas/screens.js"];
export const DEFAULT_STORAGE_KEY = "desos:v1";

/**
 * Where a project keeps what is its own: the list of pages and of components
 * (a standalone ES module the browser loads as it stands, so it must import
 * nothing), and the canvases people work in (`canvases/`, beside it too).
 */
export function resolveProject({ root = process.cwd(), config: given, canvases, states, pageFolders, componentFolders, productChangelog, layouts, document } = {}) {
  let config = given ?? DEFAULT_CONFIG;
  if (given === undefined && !existsSync(path.resolve(root, DEFAULT_CONFIG))) config = LEGACY_CONFIGS.find(file => existsSync(path.resolve(root, file))) ?? DEFAULT_CONFIG;
  const configFile = path.resolve(root, config);
  return {
    root: path.resolve(root),
    configFile,
    projectDir: path.dirname(configFile),
    // The canvases of the project, a folder each (see canvases.js): what a person, an AI agent and the command line all work on.
    canvasesDir: path.resolve(root, canvases ?? path.join(path.dirname(config), "canvases")),
    // How the pages are sorted into folders, for the Page Manager on the home screen (see page-folders.js). Beside the config.
    pageFoldersFile: path.resolve(root, pageFolders ?? path.join(path.dirname(config), "page-folders.json")),
    // The same for its components, for the Component Manager: one list per component group.
    componentFoldersFile: path.resolve(root, componentFolders ?? path.join(path.dirname(config), "component-folders.json")),
    // What changed in the product, by day, with the pages each change touched (see product-changelog.js). Beside the config; only agents write it.
    productChangelogFile: path.resolve(root, productChangelog ?? path.join(path.dirname(config), "product-changelog.json")),
    // The states of its pages: one recipe file each, in a folder per page (see states/store.js). Only agents write them.
    statesDir: path.resolve(root, states ?? path.join(path.dirname(config), "states")),
    // Where a project from before boards kept its canvas and its saved layouts; they are moved into the canvases folder, once.
    legacyLayoutsDir: path.resolve(root, layouts ?? path.join(path.dirname(config), "layouts")),
    legacyDocumentFile: path.resolve(root, document ?? path.join(path.dirname(config), DEFAULT_DOCUMENT))
  };
}

/**
 * How a program can start the project's own dev server to look at the canvas (`desos screenshot`):
 *   export const devServer = { command: "pnpm dev --port {port}", ready: "/desos/" };
 * `{port}` is replaced with a free port (and PORT is set), `ready` is a path that answers once the server is up.
 */
function readDevServer(value, file) {
  if (value === undefined) return null;
  if (!value || typeof value.command !== "string" || !value.command.trim() || (value.ready !== undefined && typeof value.ready !== "string")) throw new Error(`${file}: devServer must be { command: "...", ready?: "/path" }.`);
  return { command: value.command, ready: value.ready ?? "/desos/" };
}

let loadCount = 0;
const warned = new Set();
/** Says each warning once per process (the dev server reads the config on every request), on stderr. */
function warnOnce(warnings) {
  for (const warning of warnings) if (!warned.has(warning)) { warned.add(warning); console.warn(`desos: ${warning}`); }
}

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
  // The list of pages is exported as `pages`; `frames` (before 2.0) and `screens` (before that) still work, with a warning.
  const pages = module.pages ?? module.frames ?? module.screens;
  if (!Array.isArray(pages)) throw new Error(`${project.configFile} must export "pages", an array.`);
  validateScreens(pages);
  const warnings = [];
  const file = path.relative(project.root, project.configFile) || project.configFile;
  if (path.basename(project.configFile) !== path.basename(DEFAULT_CONFIG) && LEGACY_CONFIGS.some(legacy => path.resolve(project.root, legacy) === project.configFile)) warnings.push(`${file} is the old name of the list of pages: rename it to ${DEFAULT_CONFIG} (pages were called frames before 2.0).`);
  if (module.pages === undefined) warnings.push(`${file} exports "${module.frames !== undefined ? "frames" : "screens"}": rename it to "pages" (pages were called frames before 2.0).`);
  warnOnce(warnings);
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
      console.warn(`desos: scanning for components failed: ${error?.message ?? error}`);
      componentScan = { error: String(error?.message ?? error) };
    }
  }
  const wrapper = module.componentPreview?.wrapper;
  if (wrapper !== undefined && (typeof wrapper !== 'string' || !wrapper)) throw new Error(`${project.configFile}: componentPreview.wrapper must be the path of a file that exports the wrapper.`);
  // A state belongs to a page of the project; one whose page is gone is left out (its frames on a board show as removed).
  const states = (await listStates(project)).filter(state => pages.some(page => page.id === state.page));
  // `screens` is the list of pages under the name the canvas code uses for it (a page's frame was a "screen" once).
  return { screens: pages, warnings, states, componentWrapper: wrapper ?? null, components: [...listed, ...auto], autoComponents: auto, componentIssues: issues, componentScan, storageKey: module.storageKey ?? DEFAULT_STORAGE_KEY, devServer: readDevServer(module.devServer, project.configFile), presets, screenKinds };
}
