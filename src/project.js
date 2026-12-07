import path from "node:path";
import { pathToFileURL } from "node:url";
import { scanComponents } from "./component-scan.js";
import { validateScreens, validateComponents, presets, screenKinds } from "../client/registry.js";

export const DEFAULT_CONFIG = "dev/canvas/screens.js";
export const DEFAULT_STORAGE_KEY = "tio-canvas:v1";

/**
 * Where a project keeps what is its own: the list of screens and of components
 * (a standalone ES module the browser loads as it stands, so it must import
 * nothing), the thumbnails beside it, and the layouts people saved (`layouts/`, beside it too).
 */
export function resolveProject({ root = process.cwd(), config = DEFAULT_CONFIG, thumbnails, layouts } = {}) {
  const configFile = path.resolve(root, config);
  return {
    root: path.resolve(root),
    configFile,
    projectDir: path.dirname(configFile),
    thumbnailsDir: path.resolve(root, thumbnails ?? path.join(path.dirname(config), "thumbnails")),
    layoutsDir: path.resolve(root, layouts ?? path.join(path.dirname(config), "layouts"))
  };
}

let loadCount = 0;

/**
 * Import the project's config afresh and refuse a screen or component the canvas cannot show.
 * `components` is the listed ones plus the ones found by scanning; `autoComponents` the found ones alone.
 */
export async function loadProject(project, { scan = true } = {}) {
  // A unique query per call defeats the module cache; Date.now() alone can repeat within one millisecond.
  const module = await import(`${pathToFileURL(project.configFile).href}?load=${Date.now()}-${++loadCount}`);
  if (!Array.isArray(module.screens)) throw new Error(`${project.configFile} must export "screens", an array.`);
  validateScreens(module.screens);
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
  return { screens: module.screens, componentWrapper: wrapper ?? null, components: [...listed, ...auto], autoComponents: auto, componentIssues: issues, componentScan, storageKey: module.storageKey ?? DEFAULT_STORAGE_KEY, presets, screenKinds };
}
