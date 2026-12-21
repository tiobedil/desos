import path from "node:path";
import { access, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolveProject, loadProject, DEFAULT_STORAGE_KEY } from "./project.js";
import { createCapturer } from "./capture.js";
import { componentThumbnailId } from "../client/registry.js";
import { componentWatchDirs, resolveModule } from "./component-scan.js";
import { componentErrorModule } from "./component-bundle.js";
import { BoardError } from "./boards.js";
import { defaultBoardName } from "../client/board-file.js";
import { createCanvasDocument } from "./document/index.js";
import { PROJECT_GROUPS } from "./document/commands/index.js";

const PRODUCT_CHANGELOG_READS = new Set(["productChangelog.list", "productChangelog.get", "productChangelog.search", "productChangelog.all"]);
import { cleanTree } from "../client/folder-tree.js";
import { createFolderFile, PAGE_FOLDERS_FORMAT } from "./folder-file.js";
import { DocumentError } from "./document/format.js";
import { stateRoute, STATE_PATH } from "./states/routes.js";
import { bootUrl, CANVAS_HOST } from "./states/recipe.js";
import { stateSource, stateThumbnailId } from "../client/registry.js";

const CLIENT = fileURLToPath(new URL("../client", import.meta.url));
const DEFAULT_STORAGE_EXPORT = /export\s+(?:const|let|var)\s+storageKey\b|export\s*\{[^}]*\bstorageKey\b/;

const THUMBNAIL_FRAME = 200;
// The canvas is served under /desos. Its old address, /canvas, is still answered: it redirects here (see layoutsApi).
const OLD_BASE_PATH = "/canvas";
const API_PATH = "/desos/api";
const MAX_BODY = 2_000_000;
// canvas.localhost is where the canvas opens when the project has states (each state frame is a host under it).
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", CANVAS_HOST]);
const fromThisComputer = request => ["::1", "127.0.0.1", "::ffff:127.0.0.1"].includes(request.socket.remoteAddress ?? "");

const reply = (response, status, body) => {
  if (body === undefined) { response.writeHead(status).end(); return; }
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }).end(JSON.stringify(body));
};

async function readJson(request) {
  if (!/^application\/json\b/i.test(request.headers["content-type"] ?? "")) throw new BoardError(415, "Send JSON.");
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY) throw new BoardError(413, "This board is too large to save.");
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new BoardError(400, "That is not valid JSON."); }
}

/**
 * Boards are files in the project, so only the person at this computer may touch
 * them: the connection and the Host header must both be this machine (the Host
 * check stops a page on another site from reaching the dev server by rebinding its
 * name), and a change must come from the canvas page itself.
 */
function localProblem(request, write) {
  if (!fromThisComputer(request)) return "The canvas can only be changed from this computer.";
  const host = request.headers.host ?? "";
  if (!LOCAL_HOSTS.has(host.replace(/:\d+$/, ""))) return "The canvas can only be changed when it is opened as localhost.";
  if (write) {
    const origin = request.headers.origin;
    if (origin && origin !== `http://${host}`) return "That request did not come from the canvas.";
    if (request.headers["x-desos"] !== "1") return "That request did not come from the canvas.";
  }
  return null;
}

/** Components as the thumbnail maker sees them: a page to open and a size. */
export function componentFrames(components) {
  return components.map(component => ({
    id: componentThumbnailId(component.id),
    src: `/desos/component.html?component=${encodeURIComponent(component.id)}&thumbnail=1`,
    // A small square, not the frame's own size, and the component scaled up to
    // fill it (component-runtime.js): in a picture of the whole frame a button would be a dot.
    width: THUMBNAIL_FRAME, height: THUMBNAIL_FRAME,
  }));
}

/** States as the thumbnail maker sees them: the state's boot page on a host of its own, done when the state is reached. */
export function stateFrames(screens, states, origin) {
  const { port, protocol } = new URL(origin);
  return states.filter(state => !state.error).map(state => {
    const source = stateSource(state, screens.find(screen => screen.id === state.page));
    return { id: stateThumbnailId(state.id), width: source.width, height: source.height, done: "window.__desosState !== undefined",
      src: bootUrl({ protocol, port, instance: `thumbnail-${state.page}-${state.name}`, state: state.id }) };
  });
}

/**
 * The canvas as seen by a development server.
 *
 * It does not own a server. A host (the project's own `serve.mjs`) asks it four
 * things and keeps everything else, so the canvas never decides how a project is
 * served:
 *
 *   locate(pathname)         which directory, and which path inside it, holds a
 *                            file under /desos
 *   projectModule()          the project's config, as the browser must receive it
 *   pageScripts(url, headers) the scripts to add to a page that is being framed
 *   interfaceKitBundle()     the development-only Interface Kit script
 *   componentModule(id)      the script of one component frame, for
 *                            /desos/components/<id>.js (locate() names the id)
 *   ensureThumbnail(pathname, origin)
 *                            before serving /desos/thumbnails/<id>.webp: makes it
 *                            when the screen has none yet (see below)
 *   layoutsApi(request, response)
 *                            answers /desos/api/..., where the canvases, their boards
 *                            and folders are kept in the project; resolves true when it answered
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
  async function thumbnailSource(id, origin) {
    const find = ({ screens, components, states }) => screens.find(screen => screen.id === id) ?? componentFrames(components).find(frame => frame.id === id) ?? stateFrames(screens, states, origin).find(frame => frame.id === id);
    return find(await recent()) ?? find(await load());
  }

  const canvasDocument = async () => createCanvasDocument(project, await recent());

  /**
   * What the Page Manager shows: every page of the project (read afresh, an agent may have just added one), every state, and
   * the folder trees. The config is imported without scanning for components, so it stays quick.
   */
  async function pagesListing(given = null) {
    const loaded = given ?? await loadProject(project, { scan: false });
    const doc = createCanvasDocument(project, loaded);
    const { trees, hash } = await doc.pageFolders.read();
    const pages = loaded.screens.map(page => ({ id: page.id, title: page.title, kind: page.kind, src: page.src, preset: page.preset, width: page.width, height: page.height, thumbnail: `/desos/thumbnails/${encodeURIComponent(page.id)}.webp` }));
    const states = loaded.states.map(({ id, page, name, title, description, error }) => ({ id, page, name, title: title ?? name, ...(description ? { description } : {}), ...(error ? { error } : {}), thumbnail: `/desos/thumbnails/${encodeURIComponent(stateThumbnailId(id))}.webp` }));
    const kept = Object.fromEntries(Object.entries(trees).map(([name, tree]) => [name, cleanTree(tree)]));
    return { pages, states, trees: kept, hash, warnings: loaded.warnings ?? [], config: path.relative(project.root, project.configFile), file: path.relative(project.root, project.pageFoldersFile) };
  }
  /** A cheap fingerprint of what the Page Manager shows, so an open window can ask every few seconds without reading it all. */
  async function pagesVersion() {
    const parts = [];
    const add = async file => { const info = await stat(file).catch(() => null); parts.push(`${file}:${info ? `${info.size}:${info.mtimeMs}` : "-"}`); };
    await add(project.configFile); await add(project.pageFoldersFile);
    const walk = async folder => { for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) { const full = path.join(folder, entry.name); if (entry.isDirectory()) await walk(full); else await add(full); } };
    await walk(project.statesDir);
    return createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 16);
  }

  /** A fingerprint of what the Product change log app shows: the pages, and the change log's own file. */
  async function changelogVersion() {
    const info = await stat(project.productChangelogFile).catch(() => null);
    return createHash("sha256").update(`${await pagesVersion()}|${info ? `${info.size}:${info.mtimeMs}` : "-"}`).digest("hex").slice(0, 16);
  }

  /** `board` and `canvas` ids come from the address; the store refuses anything that is not one. */
  const part = value => decodeURIComponent(value);

  /**
   * The canvases over HTTP: the list, one canvas, its boards and folders, and each board's contents. The tab keeps the board
   * it shows in step with its file, and a tool can run commands (see src/document).
   *   GET    /desos/api/canvases                       { canvases, folder, tree }  (tree: the folders of canvases)
   *   POST   /desos/api/canvases                       { name } makes one; { file, name? } makes one from an exported file
   *   GET    /desos/api/canvases/<c>                   { id, name, boards, folders, order, unreadable, folder }
   *   PATCH  /desos/api/canvases/<c>                   { name }
   *   DELETE /desos/api/canvases/<c>
   *   POST   /desos/api/canvases/<c>/duplicate         { name? }
   *   GET    /desos/api/canvases/<c>/export            the whole canvas as one file (JSON)
   *   GET    /desos/api/canvases/<c>/version           { boards: { <id>: hash }, structure }  (cheap: the canvas tab asks every second)
   *   GET    /desos/api/canvases/<c>/events            a stream (server-sent events): "changed" the moment a board, folder or the order changes on disk
   *   POST   /desos/api/canvases/<c>/boards             { name, state?, folder? } adds a board (empty unless a state is given)
   *   POST   /desos/api/canvases/<c>/boards/restore     { id, name, folder, createdAt, createdBy, state } puts a deleted board back as it was
   *   GET    /desos/api/canvases/<c>/boards/<b>         the board: name, folder, state, hash
   *   PUT    /desos/api/canvases/<c>/boards/<b>         { state, base } keeps the state; base is the hash the writer last saw. 409 when the board changed since.
   *   PATCH  /desos/api/canvases/<c>/boards/<b>         { name?, folder? } renames it, moves it, or both
   *   DELETE /desos/api/canvases/<c>/boards/<b>
   *   POST   /desos/api/canvases/<c>/boards/<b>/duplicate    { name? }
   *   POST   /desos/api/canvases/<c>/boards/<b>/commands     { commands, dryRun?, zoom? }  runs commands, as `desos do` does
   *   GET    /desos/api/canvases/<c>/boards/<b>/describe | /sources
   *   POST   /desos/api/canvases/<c>/folders           { parent?, name, exact? }
   *   PATCH  /desos/api/canvases/<c>/folders/<path>    { name?, parent? }
   *   DELETE /desos/api/canvases/<c>/folders/<path>    deletes the folder; its boards and folders move up. { path, parent, boards, folders }
   *   PUT    /desos/api/canvases/<c>/order             { folder, keys }
   *   POST   /desos/api/commands                       { commands } runs canvas.*, canvasFolder.* and pageFolder.* commands (the home screen)
   *   GET    /desos/api/pages                          { pages, states, trees, hash, warnings, version }: what the Page Manager shows
   *   GET    /desos/api/product-changelog              the Product change log app: { pages, states, trees, log: { scopes, behind, reviewedThrough }, version }
   *   GET    /desos/api/product-changelog/all          every change of the product, a few days at a time: { days, dates, more, changes }  (?limit, ?before, ?from, ?to, ?query)
   *   GET    /desos/api/product-changelog/<scope>      one scope's days: { scope, title, kind, days }  (scope: global, page:<id>, state:<page>/<name>, percent-encoded)
   *   GET    /desos/api/product-changelog/version      { version }: changes when a page, a state, the page folders or the change log change
   *   GET    /desos/api/pages/version                  { version }: changes when pages.js, a state or the page folders change
   *   GET    /desos/api/schema
   * A folder's path is its names joined by "/", percent-encoded as one piece.
   */
  async function canvasesRoute(request, response, rest) {
    const doc = await canvasDocument(), store = doc.canvases, method = request.method;
    const segments = rest.split("/").filter(Boolean).map(part);
    const [first, canvasId, sub, ...tail] = segments;
    if (first === "schema" && method === "GET") { reply(response, 200, doc.schema()); return; }
    // The home screen's apps change the project through the same commands an agent runs (canvas.*, canvasFolder.*, pageFolder.*).
    if (first === "commands" && method === "POST") {
      const body = await readJson(request) ?? {};
      const commands = Array.isArray(body.commands) ? body.commands : [];
      if (commands.some(entry => typeof entry?.command === "string" && entry.command.startsWith("productChangelog.") && !PRODUCT_CHANGELOG_READS.has(entry.command))) throw new BoardError(403, "Only an agent writes the product change log (desos do), never the canvas.");
      if (!commands.length || !commands.every(entry => typeof entry?.command === "string" && PROJECT_GROUPS.has(entry.command.split(".")[0]))) throw new BoardError(400, "Only canvas.*, canvasFolder.* and pageFolder.* commands run here; a board's commands go to its own address.");
      const fresh = createCanvasDocument(project, await loadProject(project, { scan: false }));
      reply(response, 200, await fresh.apply(commands));
      return;
    }
    if (first === "pages" && method === "GET") {
      if (canvasId === "version") reply(response, 200, { version: await pagesVersion() });
      else if (canvasId === undefined) reply(response, 200, { ...(await pagesListing()), version: await pagesVersion() });
      else throw new BoardError(404, "That is not something the pages can do.");
      return;
    }
    if (first === "product-changelog" && method === "GET") {
      // What the Product change log app shows: the pages as the Page Manager lists them, with how much each has, and one scope's days.
      if (canvasId === "version") { reply(response, 200, { version: await changelogVersion() }); return; }
      const loaded = await loadProject(project, { scan: false }), fresh = createCanvasDocument(project, loaded);
      if (canvasId === "all") {
        // Every change of the product, a few days at a time: ?limit, ?before (the last day received), ?from and ?to (a range), ?query (names).
        const asked = new URL(request.url, "http://x").searchParams, args = { command: "productChangelog.all" };
        for (const name of ["from", "to", "before", "query"]) if (asked.get(name)) args[name] = asked.get(name);
        if (asked.get("limit")) args.limit = Number(asked.get("limit"));
        reply(response, 200, (await fresh.apply([args])).results[0]);
      } else if (canvasId === undefined) {
        const [{ results: [log] }, listing] = await Promise.all([fresh.apply([{ command: "productChangelog.list" }]), pagesListing(loaded)]);
        reply(response, 200, { ...listing, log, file: path.relative(project.root, project.productChangelogFile), version: await changelogVersion() });
      } else {
        const { results: [found] } = await fresh.apply([{ command: "productChangelog.get", scope: canvasId }]);
        reply(response, 200, found);
      }
      return;
    }
    if (first !== "canvases") throw new BoardError(404, "That is not something the canvases can do.");
    if (canvasId === undefined) {
      if (method === "GET") reply(response, 200, { canvases: await store.list(), folder: path.relative(project.root, store.dir), tree: cleanTree((await doc.canvasFolders.read()).trees.canvases) });
      else if (method === "POST") {
        const body = await readJson(request) ?? {};
        reply(response, 201, typeof body.file === "string" ? await store.importFile(body.file, { name: body.name }) : await store.create({ name: body.name }));
      } else throw new BoardError(405, "That is not something the canvases can do.");
      return;
    }
    const canvas = await store.open(canvasId);
    if (sub === undefined) {
      if (method === "GET") reply(response, 200, { id: canvas.id, name: canvas.name, ...(await canvas.boards.list()), folder: path.relative(project.root, path.join(store.dir, canvas.id)) });
      else if (method === "PATCH") reply(response, 200, await store.rename(canvasId, (await readJson(request) ?? {}).name));
      else if (method === "DELETE") { await store.remove(canvasId); reply(response, 204); }
      else throw new BoardError(405, "That is not something the canvases can do.");
      return;
    }
    if (sub === "duplicate" && method === "POST") { reply(response, 201, await store.duplicate(canvasId, { name: (await readJson(request) ?? {}).name })); return; }
    if (sub === "export" && method === "GET") { reply(response, 200, JSON.parse(await store.exportFile(canvasId))); return; }
    if (sub === "version" && method === "GET") { reply(response, 200, await canvas.boards.versions()); return; }
    if (sub === "events" && method === "GET") {
      // The canvas is told the moment something in its boards folder changes; it then asks /version what. A stream that never ends,
      // so the tab need not wait for its next look. Anything that cannot hold it open (a proxy) falls back to those looks.
      response.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store, no-transform", connection: "keep-alive", "x-accel-buffering": "no" });
      response.write("retry: 1000\n\n");
      const stop = canvas.boards.watch(() => response.write("data: changed\n\n"));
      const beat = setInterval(() => response.write(": still here\n\n"), 15000);
      const done = () => { clearInterval(beat); stop(); };
      request.on("close", done); response.on("error", done);
      return;
    }
    if (sub === "order" && method === "PUT") {
      const body = await readJson(request) ?? {};
      reply(response, 200, { order: await canvas.boards.setOrder(typeof body.folder === "string" ? body.folder : "", body.keys) });
      return;
    }
    if (sub === "folders") {
      const folder = tail.length ? tail.join("/") : null;
      if (folder === null && method === "POST") reply(response, 201, await canvas.boards.createFolder(await readJson(request) ?? {}));
      else if (folder !== null && method === "PATCH") {
        const body = await readJson(request) ?? {};
        let result = { path: folder };
        if (body.name !== undefined) result = await canvas.boards.renameFolder(result.path, body.name);
        if (body.parent !== undefined) result = await canvas.boards.moveFolder(result.path, body.parent);
        reply(response, 200, result);
      } else if (folder !== null && method === "DELETE") reply(response, 200, await store.removeFolder(canvasId, folder));
      else throw new BoardError(405, "That is not something boards can do.");
      return;
    }
    if (sub !== "boards") throw new BoardError(404, "That is not something the canvases can do.");
    const [boardId, action] = tail;
    if (boardId === undefined) {
      if (method !== "POST") throw new BoardError(405, "That is not something boards can do.");
      const body = await readJson(request) ?? {};
      let name = body.name;
      if (typeof name !== "string" || !name.trim()) {
        const taken = new Set((await canvas.boards.list()).boards.map(board => board.name));
        for (let n = taken.size + 1; ; n++) if (!taken.has(defaultBoardName(n))) { name = defaultBoardName(n); break; }
      }
      reply(response, 201, await canvas.boards.create({ name, state: body.state ?? doc.emptyState(), folder: body.folder ?? "" }));
      return;
    }
    if (boardId === "restore" && method === "POST") { const body = await readJson(request) ?? {}; reply(response, 201, await canvas.boards.restore(body.id, body)); return; }
    if (action === undefined) {
      if (method === "GET") reply(response, 200, await canvas.boards.read(boardId));
      else if (method === "PUT") {
        const body = await readJson(request) ?? {};
        try { reply(response, 200, { hash: await canvas.boards.writeState(boardId, body.state, { base: body.base ?? undefined }) }); }
        catch (error) { if (error instanceof BoardError && error.status === 409) { reply(response, 409, { error: error.message, hash: error.details?.hash }); return; } throw error; }
      } else if (method === "PATCH") {
        const body = await readJson(request) ?? {};
        let result = null;
        if (body.name !== undefined) result = await canvas.boards.rename(boardId, body.name);
        if (body.folder !== undefined) result = await canvas.boards.move(boardId, body.folder);
        reply(response, 200, result ?? await canvas.boards.read(boardId).then(({ state, ...summary }) => summary));
      } else if (method === "DELETE") { await store.removeBoard(canvasId, boardId); reply(response, 204); }
      else throw new BoardError(405, "That is not something boards can do.");
      return;
    }
    if (action === "duplicate" && method === "POST") { reply(response, 201, await canvas.boards.duplicate(boardId, { name: (await readJson(request) ?? {}).name })); return; }
    const options = { canvas: canvasId, board: boardId };
    if (action === "commands" && method === "POST") {
      const body = await readJson(request) ?? {};
      reply(response, 200, await doc.apply(body.commands, { ...options, dryRun: body.dryRun === true, zoom: body.zoom }));
    } else if (action === "describe" && method === "GET") reply(response, 200, await doc.describe(options));
    else if (action === "sources" && method === "GET") reply(response, 200, await doc.sources(options));
    else throw new BoardError(405, "That is not something boards can do.");
  }

  return {
    project,
    clientDir: CLIENT,

    /** Directories to watch; a change in any reloads the workspace (the components' folders included, so a changed component or prop shows at once). */
    watchTargets: () => [CLIENT, project.projectDir, ...componentWatchDirs(project)],

    locate(pathname) {
      const local = pathname.slice("/desos".length) || "/";
      if (local === "/project.js") return { directory: project.projectDir, localPath: `/${path.basename(project.configFile)}`, project: true };
      const component = /^\/components\/([a-z0-9][a-z0-9-]*)\.js$/.exec(local);
      if (component) return { directory: CLIENT, localPath: local, component: component[1] };
      if (local.startsWith("/thumbnails/")) return { directory: project.thumbnailsDir, localPath: local.slice("/thumbnails".length) };
      return { directory: CLIENT, localPath: local };
    },

    /**
     * The project's config, plus the storage key when the config names none.
     * The key decides where a browser keeps its own view of a page, so two projects
     * opened on one origin must not share one.
     */
    async projectModule() {
      const source = await readFile(project.configFile, "utf8");
      const { autoComponents, componentIssues, componentScan, states } = await load();
      const storage = DEFAULT_STORAGE_EXPORT.test(source) ? "" : `export const storageKey = ${JSON.stringify(DEFAULT_STORAGE_KEY)};\n`;
      // The page folders (the Page Manager's), so the Add pages panel shows the same folders.
      const folders = (await createFolderFile({ file: project.pageFoldersFile, format: PAGE_FOLDERS_FORMAT }).read()).trees;
      return `${source}\n${storage}export const autoComponents = ${JSON.stringify(autoComponents)};\nexport const componentIssues = ${JSON.stringify(componentIssues)};\nexport const componentScan = ${JSON.stringify(componentScan)};\nexport const states = ${JSON.stringify(states.map(({ recipe, file, ...state }) => state))};\nexport const pageFolders = ${JSON.stringify(folders)};\n`;
    },

    /** `bridge` goes into every framed screen; `tools` only into one framed by the canvas itself. */
    pageScripts(url, headers) {
      const bridge = url.searchParams.get("canvasScreen") === "1" ? '<script type="module" src="/desos/bridge.js"></script>' : "";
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
      const match = /^\/desos\/thumbnails\/([^/]+)\.webp$/.exec(pathname);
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
          const source = await thumbnailSource(id, origin);
          if (!source) return had;
          await mkdir(project.thumbnailsDir, { recursive: true });
          await writeFile(file, await shots.capture(source, origin));
          return true;
        })().catch(() => { failed.set(id, Date.now()); return had; }).finally(() => making.delete(id)));
      }
      return making.get(id);
    },

    /**
     * The canvases, their boards and folders, over HTTP (see `canvasesRoute` above for the routes). Pass every request to it before the
     * rest: it answers everything under /desos/api/ and resolves true when it did, false for any other path, so the host goes on to serve the file.
     * It also redirects the old address (/canvas and everything under it) to /desos, so a host needs no change for that.
     * (It keeps the name it had when saved layouts were all it served, so a host needs no change.)
     */
    async layoutsApi(request, response) {
      const { pathname, search } = new URL(request.url, "http://x");
      if (pathname === OLD_BASE_PATH || pathname.startsWith(`${OLD_BASE_PATH}/`)) {
        // 302 for a page; 307 for a write, so its method and body are kept.
        const target = `/desos${pathname.slice(OLD_BASE_PATH.length) || "/"}${search}`;
        response.writeHead(["GET", "HEAD"].includes(request.method) ? 302 : 307, { location: target, "cache-control": "no-store" }).end();
        return true;
      }
      if (!pathname.startsWith(`${API_PATH}/`)) return false;
      // A state frame's own pages: asked for from its own host (s-….canvas.localhost), on this computer only.
      if (pathname.startsWith(STATE_PATH)) {
        const host = String(request.headers.host ?? "").replace(/:\d+$/, "");
        if (!fromThisComputer(request) || !(LOCAL_HOSTS.has(host) || host.endsWith(`.${CANVAS_HOST}`))) { reply(response, 403, { error: "State frames only run on this computer." }); return true; }
        try { return await stateRoute(project, request, response, { screens: async () => (await recent()).screens }); }
        catch (error) { console.error(error); if (!response.headersSent) reply(response, 500, { error: "The state could not start." }); return true; }
      }
      const write = request.method !== "GET";
      try {
        const problem = localProblem(request, write);
        if (problem) throw new BoardError(403, problem);
        await canvasesRoute(request, response, pathname.slice(API_PATH.length));
      } catch (error) {
        if (error instanceof DocumentError) reply(response, 422, { error: error.message, ...(error.index !== undefined ? { index: error.index } : {}) });
        else if (!(error instanceof BoardError)) { console.error(error); reply(response, 500, { error: "The canvas could not be kept. Check the canvas folder." }); }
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
