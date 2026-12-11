import path from "node:path";
import { existsSync } from "node:fs";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createFolderFile, PAGE_FOLDERS_FORMAT } from "./folder-file.js";
import { resolveProject, loadProject } from "./project.js";
import { componentFrames } from "./server.js";
import { createCanvasStore } from "./canvases.js";
import { bundleComponents } from "./component-bundle.js";

const CLIENT = fileURLToPath(new URL("../client", import.meta.url));

/**
 * Copy the canvas into `<target>`, ready to be served at /canvas: the package's
 * files, the project's screens and components written as `project.js`, one
 * script per component, and only the thumbnails of screens and components that
 * exist, and the committed canvases (a first visit starts from them). Returns the screens, so the project can add its own
 * checks (for example, that no production screen points at a prototype).
 */
export async function copyCanvas({ target, ...options }) {
  const project = resolveProject(options);
  const { screens, components, storageKey, componentWrapper } = await loadProject(project);
  const keep = new Set([...screens, ...componentFrames(components)].map((screen) => `${screen.id}.webp`));
  await cp(CLIENT, target, { recursive: true });
  // The canvas page needs what a component is called and which dials it has; its
  // render function travels inside the component's own script instead.
  const { trees: pageFolders } = await createFolderFile({ file: project.pageFoldersFile, format: PAGE_FOLDERS_FORMAT }).read();
  await writeFile(path.join(target, "project.js"), `export const pages = ${JSON.stringify(screens)};\nexport const components = ${JSON.stringify(components)};\nexport const storageKey = ${JSON.stringify(storageKey)};\nexport const pageFolders = ${JSON.stringify(pageFolders)};\n`);
  // One pass for all of them: what they share (React above all) ships once, in components/chunks/.
  for (const file of await bundleComponents(project, { components, wrapper: componentWrapper })) {
    await mkdir(path.dirname(path.join(target, "components", file.path)), { recursive: true });
    await writeFile(path.join(target, "components", file.path), file.text);
  }
  // The canvases as committed, for a first visit to start from (a copy without a dev server cannot save changes; they stay in the visitor's browser):
  // canvases/index.json lists them, canvases/<id>/index.json lists the boards of one, and canvases/<id>/<board>.json holds a board.
  const store = createCanvasStore({ dir: project.canvasesDir, root: project.root, emptyState: () => ({ version: 1 }) });
  const listed = await store.list().catch(() => []);
  if (listed.length) {
    await mkdir(path.join(target, "canvases"), { recursive: true });
    await writeFile(path.join(target, "canvases", "index.json"), JSON.stringify({ canvases: listed }));
    for (const item of listed) {
      const canvas = await store.open(item.id), { boards, folders, order } = await canvas.boards.list();
      await mkdir(path.join(target, "canvases", item.id), { recursive: true });
      await writeFile(path.join(target, "canvases", item.id, "index.json"), JSON.stringify({ id: item.id, name: item.name, boards, folders, order }));
      for (const board of boards) await writeFile(path.join(target, "canvases", item.id, `${board.id}.json`), JSON.stringify({ state: (await canvas.boards.read(board.id)).state }));
    }
  }
  await mkdir(path.join(target, "thumbnails"), { recursive: true });
  if (existsSync(project.thumbnailsDir)) {
    await cp(project.thumbnailsDir, path.join(target, "thumbnails"), {
      recursive: true,
      filter: (source) => path.extname(source) !== ".webp" || keep.has(path.basename(source))
    });
  }
  const page = path.join(target, "index.html");
  const html = await readFile(page, "utf8");
  if (!html.includes("<head>")) throw new Error("canvas/index.html needs a <head> for the noindex tag.");
  await writeFile(page, html.replace("<head>", '<head>\n  <meta name="robots" content="noindex, nofollow">'));
  return screens;
}
