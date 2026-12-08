import path from "node:path";
import { access, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolveProject, loadProject, DEFAULT_STORAGE_KEY } from "./project.js";
import { createCapturer } from "./capture.js";
import { componentThumbnailId } from "../client/registry.js";
import { componentWatchDirs, resolveModule } from "./component-scan.js";
import { componentErrorModule } from "./component-bundle.js";
import { createLayoutStore, LayoutError } from "./layouts.js";

const CLIENT = fileURLToPath(new URL("../client", import.meta.url));
const DEFAULT_STORAGE_EXPORT = /export\s+(?:const|let|var)\s+storageKey\b|export\s*\{[^}]*\bstorageKey\b/;

const THUMBNAIL_FRAME = 200;
const LAYOUTS_PATH = "/canvas/api/layouts";
const MAX_BODY = 2_000_000;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

const reply = (response, status, body) => {
  if (body === undefined) { response.writeHead(status).end(); return; }
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }).end(JSON.stringify(body));
};

async function readJson(request) {
  if (!/^application\/json\b/i.test(request.headers["content-type"] ?? "")) throw new LayoutError(415, "Send JSON.");
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY) throw new LayoutError(413, "This layout is too large to save.");
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new LayoutError(400, "That is not valid JSON."); }
}

/**
 * Layouts are files in the project, so only the person at this computer may touch
 * them: the connection and the Host header must both be this machine (the Host
 * check stops a page on another site from reaching the dev server by rebinding its
 * name), and a change must come from the canvas page itself.
 */
function localProblem(request, write) {
  const address = request.socket.remoteAddress ?? "";
  if (!(address === "::1" || address === "127.0.0.1" || address === "::ffff:127.0.0.1")) return "Layouts can only be saved from this computer.";
  const host = request.headers.host ?? "";
  if (!LOCAL_HOSTS.has(host.replace(/:\d+$/, ""))) return "Layouts can only be saved when the canvas is opened as localhost.";
  if (write) {
    const origin = request.headers.origin;
    if (origin && origin !== `http://${host}`) return "That request did not come from the canvas.";
    if (request.headers["x-tio-canvas"] !== "1") return "That request did not come from the canvas.";
  }
  return null;
}

/** Components as the thumbnail maker sees them: a page to open and a size. */
export function componentFrames(components) {
  return components.map(component => ({
    id: componentThumbnailId(component.id),
    src: `/canvas/component.html?component=${encodeURIComponent(component.id)}&thumbnail=1`,
    // A small square, not the frame's own size, and the component scaled up to
    // fill it (component-runtime.js): in a picture of the whole frame a button would be a dot.
    width: THUMBNAIL_FRAME, height: THUMBNAIL_FRAME,
  }));
}

/**
 * The canvas as seen by a development server.
 *
 * It does not own a server. A host (the project's own `serve.mjs`) asks it four
 * things and keeps everything else, so the canvas never decides how a project is
 * served:
 *
 *   locate(pathname)         which directory, and which path inside it, holds a
 *                            file under /canvas
 *   projectModule()          the project's config, as the browser must receive it
 *   pageScripts(url, headers) the scripts to add to a page that is being framed
 *   interfaceKitBundle()     the development-only Interface Kit script
 *   componentModule(id)      the script of one component frame, for
 *                            /canvas/components/<id>.js (locate() names the id)
 *   ensureThumbnail(pathname, origin)
 *                            before serving /canvas/thumbnails/<id>.webp: makes it
 *                            when the screen has none yet (see below)
 *   layoutsApi(request, response)
 *                            answers /canvas/api/layouts, where people keep saved
 *                            layouts in the project; resolves true when it answered
 *
 * Nothing here ships: a production build is `copyCanvas` in ./build.js.
 */
export function createCanvasHost(options = {}) {
  const project = resolveProject(options);
  let kit;
  // Thumbnails are made on demand, one browser at a time, and a failure is not retried for a while.
  const shots = createCapturer();
  const making = new Map(), failed = new Map();
  // The canvas page asks for project.js, then for every frame on it at once. The frames
  // reuse that scan instead of each scanning again; one it does not name scans afresh.
  let lastLoad = null;
  const load = () => (lastLoad = loadProject(project).catch(error => { lastLoad = null; throw error; }));
  const recent = () => lastLoad ?? load();

  /** A component thumbnail is stale once the component's file changed after it was made. */
  async function stale(id, file) {
    const component = (await recent()).components.find(item => componentThumbnailId(item.id) === id);
    if (!component || component.render) return false;
    const target = await resolveModule(project.projectDir, component.module);
    if (!target.file) return false;
    const [picture, source] = await Promise.all([stat(file), stat(target.file)]);
    return source.mtimeMs > picture.mtimeMs;
  }

  /** What a thumbnail id pictures: a screen, or a component in its frame. */
  async function thumbnailSource(id) {
    const find = ({ screens, components }) => screens.find(screen => screen.id === id) ?? componentFrames(components).find(frame => frame.id === id);
    return find(await recent()) ?? find(await load());
  }

  const layouts = createLayoutStore({ dir: project.layoutsDir, root: project.root });

  return {
    project,
    clientDir: CLIENT,

    /** Directories to watch; a change in any reloads the workspace (the components' folders included, so a changed component or prop shows at once). */
    watchTargets: () => [CLIENT, project.projectDir, ...componentWatchDirs(project)],

    locate(pathname) {
      const local = pathname.slice("/canvas".length) || "/";
      if (local === "/project.js") return { directory: project.projectDir, localPath: `/${path.basename(project.configFile)}`, project: true };
      const component = /^\/components\/([a-z0-9][a-z0-9-]*)\.js$/.exec(local);
      if (component) return { directory: CLIENT, localPath: local, component: component[1] };
      if (local.startsWith("/thumbnails/")) return { directory: project.thumbnailsDir, localPath: local.slice("/thumbnails".length) };
      return { directory: CLIENT, localPath: local };
    },

    /**
     * The project's config, plus the storage key when the config names none.
     * The key decides where a browser keeps the saved layout, so two projects
     * opened on one origin must not share one.
     */
    async projectModule() {
      const source = await readFile(project.configFile, "utf8");
      const { autoComponents, componentIssues, componentScan } = await load();
      const storage = DEFAULT_STORAGE_EXPORT.test(source) ? "" : `export const storageKey = ${JSON.stringify(DEFAULT_STORAGE_KEY)};\n`;
      return `${source}\n${storage}export const autoComponents = ${JSON.stringify(autoComponents)};\nexport const componentIssues = ${JSON.stringify(componentIssues)};\nexport const componentScan = ${JSON.stringify(componentScan)};\n`;
    },

    /** `bridge` goes into every framed screen; `tools` only into one framed by the canvas itself. */
    pageScripts(url, headers) {
      const bridge = url.searchParams.get("canvasScreen") === "1" ? '<script type="module" src="/canvas/bridge.js"></script>' : "";
      const framed = bridge && headers["sec-fetch-dest"] === "iframe";
      const tools = framed ? '<script type="module" src="/__dev/interface-kit.js"></script>' : "";
      return { bridge, tools };
    },

    /**
     * Make the thumbnail a request asks for, when it is missing and the screen exists.
     * Returns true when the file is there afterwards. Without a Chromium on this
     * computer it returns false and the canvas simply shows no picture.
     *   origin  where the dev server is, for example "http://localhost:4400"
     */
    async ensureThumbnail(pathname, origin) {
      const match = /^\/canvas\/thumbnails\/([^/]+)\.webp$/.exec(pathname);
      if (!match) return false;
      const id = match[1];
      const file = path.join(project.thumbnailsDir, `${id}.webp`);
      let had = false;
      try {
        await access(file); had = true;
        // A screen's picture stays until refreshed by hand; a component's is redrawn once its source changed.
        if (!id.startsWith("component-") || !(await stale(id, file).catch(() => false))) return true;
      } catch { /* missing: make it */ }
      // The old picture is better than none while a new one cannot be made.
      if (Date.now() - (failed.get(id) ?? 0) < 30000) return had;
      if (!making.has(id)) {
        making.set(id, (async () => {
          const source = await thumbnailSource(id);
          if (!source) return had;
          await mkdir(project.thumbnailsDir, { recursive: true });
          await writeFile(file, await shots.capture(source, origin));
          return true;
        })().catch(() => { failed.set(id, Date.now()); return had; }).finally(() => making.delete(id)));
      }
      return making.get(id);
    },

    /**
     * The saved layouts, over HTTP. Pass every request to it before the rest:
     *   GET /canvas/api/layouts          { layouts, folders, unreadable, order, folder }
     *   GET /canvas/api/layouts/<id>     one layout with its state
     *   POST /canvas/api/layouts         { name, state, folder? }  keeps a new layout (in a folder)
     *   PATCH /canvas/api/layouts/<id>   { name?, folder?, state? } renames it, moves it, replaces its contents, or any of them
     *   PUT /canvas/api/layouts/<id>     a layout as GET gave it; puts a deleted one back as it was
     *   DELETE /canvas/api/layouts/<id>
     *   POST /canvas/api/layouts/folders              { parent?, name, exact? }  makes a folder
     *   PATCH /canvas/api/layouts/folders/<path>      { name?, parent? }         renames or moves it, with all it holds
     *   DELETE /canvas/api/layouts/folders/<path>     deletes it and all it holds
     *   PUT /canvas/api/layouts/order                 { folder, keys }           keeps the custom order of one folder
     * The order lives in `.order.json` in the layouts folder (ids for layouts, "name/" for folders), in git with the layouts.
     * A folder's path is its names joined by "/", percent-encoded as one piece.
     * Resolves false for any other path, so the host goes on to serve the file.
     */
    async layoutsApi(request, response) {
      const pathname = new URL(request.url, "http://x").pathname;
      if (pathname !== LAYOUTS_PATH && !pathname.startsWith(`${LAYOUTS_PATH}/`)) return false;
      const write = request.method !== "GET";
      try {
        const rest = pathname === LAYOUTS_PATH ? null : pathname.slice(LAYOUTS_PATH.length + 1);
        const problem = localProblem(request, write);
        if (problem) throw new LayoutError(403, problem);
        if (rest === "folders" || rest?.startsWith("folders/")) {
          const folder = rest === "folders" ? null : decodeURIComponent(rest.slice("folders/".length));
          if (folder === null && request.method === "POST") reply(response, 201, await layouts.createFolder(await readJson(request) ?? {}));
          else if (folder !== null && request.method === "PATCH") {
            const body = await readJson(request) ?? {};
            let result = { path: folder };
            if (body.name !== undefined) result = await layouts.renameFolder(result.path, body.name);
            if (body.parent !== undefined) result = await layouts.moveFolder(result.path, body.parent);
            reply(response, 200, result);
          } else if (folder !== null && request.method === "DELETE") { await layouts.removeFolder(folder); reply(response, 204); }
          else throw new LayoutError(405, "That is not something layouts can do.");
          return true;
        }
        if (rest === "order" && request.method === "PUT") {
          const body = await readJson(request) ?? {};
          reply(response, 200, { order: await layouts.setOrder(typeof body.folder === "string" ? body.folder : "", body.keys) });
          return true;
        }
        const id = rest === null ? null : decodeURIComponent(rest);
        if (id === null && request.method === "GET") reply(response, 200, { ...(await layouts.list()), folder: path.relative(project.root, project.layoutsDir) });
        else if (id === null && request.method === "POST") reply(response, 201, await layouts.create(await readJson(request)));
        else if (id !== null && request.method === "GET") reply(response, 200, await layouts.read(id));
        else if (id !== null && request.method === "PUT") reply(response, 201, await layouts.restore(id, await readJson(request)));
        else if (id !== null && request.method === "PATCH") {
          const body = await readJson(request) ?? {};
          let result = null;
          if (body.state !== undefined) result = await layouts.replaceState(id, body.state);
          if (body.name !== undefined) result = await layouts.rename(id, body.name);
          if (body.folder !== undefined) result = await layouts.move(id, body.folder);
          reply(response, 200, result ?? await layouts.read(id).then(({ state, ...rest }) => rest));
        }
        else if (id !== null && request.method === "DELETE") { await layouts.remove(id); reply(response, 204); }
        else throw new LayoutError(405, "That is not something layouts can do.");
      } catch (error) {
        if (!(error instanceof LayoutError)) { console.error(error); reply(response, 500, { error: "The layout could not be kept. Check the layouts folder." }); }
        else reply(response, error.status, { error: error.message });
      }
      return true;
    },

    /**
     * The script of one component frame. A component that cannot be built still
     * answers with a script: one that shows the error in the frame, where the
     * person looking at the canvas will see it.
     */
    async componentModule(id) {
      try {
        const { bundleComponent } = await import("./component-bundle.js");
        const known = lastLoad && (await lastLoad.catch(() => null))?.components;
        const loaded = known?.some(item => item.id === id) ? await lastLoad : await load();
        return await bundleComponent(project, id, { components: loaded.components, wrapper: loaded.componentWrapper });
      } catch (error) {
        return componentErrorModule(`Component "${id}" could not be built.`, error?.message ?? String(error));
      }
    },

    async interfaceKitBundle() {
      try {
        kit ??= (await import("./interface-kit-bundle.js")).bundleInterfaceKit();
        return await kit;
      } catch (error) {
        kit = undefined;
        throw error;
      }
    }
  };
}
