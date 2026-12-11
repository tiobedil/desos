import assert from "node:assert/strict";
import { createServer, request as httpRequest } from "node:http";
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createCanvasHost } from "../../src/index.js";
import { createCanvasStore } from "../../src/canvases.js";
import { PageError } from "../../src/pages.js";
import { canvasFile, parseCanvasFile, projectPageFile } from "../../client/page-file.js";

const root = await mkdtemp(path.join(tmpdir(), "tio-canvases-"));
const empty = () => ({ version: 1, removedSources: ["home"], order: [], screens: {} });
const state = { version: 1, order: ["a"], texts: [{ id: "t" }], arrows: [], screens: { a: { x: 0 } } };
let server;
try {
  // ---- The store ----
  const dir = path.join(root, "canvases");
  const store = createCanvasStore({ dir, root, emptyState: empty, author: async () => "Tio" });
  assert.deepEqual(await store.list(), [], "no folder yet means no canvas");
  const one = await store.create({ name: "Checkout flow" });
  assert.equal(one.id, "checkout-flow", "the id is a slug of the name");
  assert.equal(one.pages, 1);
  const meta = JSON.parse(await readFile(path.join(dir, one.id, "canvas.json"), "utf8"));
  assert.equal(meta.name, "Checkout flow");
  const first = (await (await store.open(one.id)).pages.list()).pages;
  assert.deepEqual(first.map(page => page.name), ["Page 1"], "a new canvas has one empty page");
  assert.deepEqual((await (await store.open(one.id)).pages.read(first[0].id)).state.removedSources, ["home"], "empty means every source taken off");
  assert.equal((await store.create({ name: "Checkout flow" })).id, "checkout-flow-2", "a taken slug gets a number");
  assert.equal((await store.create({ name: "!!!" })).id, "canvas", "a name with nothing usable still gets an id");
  await assert.rejects(store.create({ name: "  " }), error => error instanceof PageError && error.status === 400);
  assert.deepEqual((await store.list()).map(item => item.name), ["!!!", "Checkout flow", "Checkout flow"], "listed by name");
  for (const bad of ["../x", "Main", "a/b", ""]) await assert.rejects(store.open(bad), error => error.status === 404, `${bad} is no canvas`);
  assert.equal((await store.find("checkout-flow")).id, "checkout-flow", "found by id");
  await assert.rejects(store.find("Checkout flow"), error => error.status === 404 && /More than one/.test(error.message), "two with one name need the id");
  await assert.rejects(store.find("nope"), error => error.status === 404);
  const renamed = await store.rename("checkout-flow-2", "Settings");
  assert.deepEqual(renamed, { id: "checkout-flow-2", name: "Settings" }, "the id stays when the name changes");
  assert.equal((await store.find("settings")).id, "checkout-flow-2", "found by name, any case");

  // Pages, folders and the minimum of one page.
  const canvas = await store.open("checkout-flow");
  const second = await canvas.pages.create({ name: "Two", state });
  await canvas.pages.createFolder({ name: "Flows" });
  await canvas.pages.create({ name: "In a folder", state, folder: "Flows" });
  await store.removePage("checkout-flow", second.id);
  const inFlows = (await canvas.pages.list()).pages.find(page => page.name === "In a folder");
  await store.removeFolder("checkout-flow", "Flows");
  assert.deepEqual((await canvas.pages.list()).pages.map(page => [page.name, page.folder]), [["Page 1", ""], ["In a folder", ""]], "a deleted folder keeps its pages: they move up");
  assert.equal(inFlows.id, (await canvas.pages.list()).pages[1].id);
  await store.removePage("checkout-flow", first[0].id);
  await assert.rejects(store.removePage("checkout-flow", inFlows.id), error => error.status === 409 && /at least one/.test(error.message), "the last page stays");
  await canvas.pages.createFolder({ name: "Only" });
  await canvas.pages.move(inFlows.id, "Only");
  await store.removeFolder("checkout-flow", "Only");
  assert.deepEqual((await canvas.pages.list()).pages.map(page => page.folder), [""], "a folder that holds the only page can go: the page moves up");

  // Export, then import: the same pages in the same folders, in the same order.
  const src = await store.create({ name: "Source" });
  const s = await store.open(src.id);
  const base = (await s.pages.list()).pages[0];
  await s.pages.rename(base.id, "Home page");
  await s.pages.createFolder({ name: "Flows" }); await s.pages.createFolder({ parent: "Flows", name: "Login" });
  const login = await s.pages.create({ name: "Login", state, folder: "Flows/Login" });
  const extra = await s.pages.create({ name: "Extra", state });
  await s.pages.setOrder("", [extra.id, "Flows/", base.id]);
  const text = await store.exportFile(src.id);
  assert.equal(JSON.parse(text).format, "tio-canvas-file");
  assert.equal(parseCanvasFile(text).pages.length, 3);
  const imported = await store.importFile(text, { name: "Copy of source" });
  assert.equal(imported.pages, 3);
  const i = await store.open(imported.id), list = await i.pages.list();
  assert.deepEqual(list.pages.map(page => [page.name, page.folder]).sort(), [["Extra", ""], ["Home page", ""], ["Login", "Flows/Login"]], "names and folders survive");
  assert.deepEqual(list.folders.sort(), ["Flows", "Flows/Login"]);
  assert.deepEqual(list.order[""], [extra.id, "Flows/", base.id], "the order survives, ids and all");
  assert.equal((await i.pages.read(login.id)).state.texts.length, 1, "the contents survive");
  await assert.rejects(store.importFile("{ nope"), error => error.status === 422);
  await assert.rejects(store.importFile(JSON.stringify({ format: "tio-canvas-file", version: 1, pages: [] })), error => error.status === 422 && /no pages/.test(error.message));
  assert.equal((await readdir(dir)).filter(name => name.startsWith(".")).length, 0, "no staging folder is left");
  // A single page file (or an old layout) imports as a canvas of one page.
  const legacyLayout = JSON.stringify({ format: "tio-canvas-layout", version: 1, id: "lay-0a0b0c0d", name: "Old layout", createdAt: "2026-01-01T00:00:00Z", createdBy: "x", state });
  const fromLayout = await store.importFile(legacyLayout);
  assert.equal(fromLayout.pages, 1); assert.equal(fromLayout.name, "Old layout");
  // A failed import leaves nothing behind.
  const damaged = JSON.parse(text); damaged.pages[1].state = { version: 9 };
  const before = (await readdir(dir)).sort();
  await assert.rejects(store.importFile(JSON.stringify(damaged)), error => error.status === 422);
  assert.deepEqual((await readdir(dir)).sort(), before);

  const dup = await store.duplicate(src.id);
  assert.equal(dup.name, "Source copy");
  assert.equal((await (await store.open(dup.id)).pages.list()).pages.length, 3, "a copy has every page");
  assert.equal((await store.list()).find(item => item.id === dup.id).pages, 3);
  const firstId = await store.firstPage(src.id);
  assert.equal(firstId, extra.id, "the first page is the first row of the Pages panel (custom order)");
  await store.remove(dup.id);
  await assert.rejects(store.open(dup.id), error => error.status === 404);

  // ---- A project from before pages is moved in, once ----
  const old = path.join(root, "old");
  await mkdir(path.join(old, "layouts", "Flows"), { recursive: true });
  const legacyDoc = { format: "tio-canvas-document", version: 1, state };
  await writeFile(path.join(old, "canvas.json"), JSON.stringify(legacyDoc));
  const keep = { id: "lay-11111111", name: "Kept layout", createdAt: "2026-02-02T00:00:00.000Z", createdBy: "Tio", state };
  await writeFile(path.join(old, "layouts", "Flows", "lay-11111111.json"), projectPageFile(keep));
  await writeFile(path.join(old, "layouts", ".order.json"), JSON.stringify({ version: 1, order: { "": ["Flows/"] } }));
  const legacy = { documentFile: path.join(old, "canvas.json"), layoutsDir: path.join(old, "layouts") };
  const migrated = createCanvasStore({ dir: path.join(old, "canvases"), root: old, emptyState: empty, legacy, author: async () => "Tio" });
  const [main, ...rest] = await migrated.list();
  assert.deepEqual([main.id, main.name, main.pages, rest.length], ["main", "Main", 2, 0], "one canvas, Main, with the old canvas and the layout as pages");
  const mp = await (await migrated.open("main")).pages.list();
  assert.deepEqual(mp.pages.map(page => [page.name, page.folder]).sort(), [["Kept layout", "Flows"], ["Page 1", ""]], "the layout keeps its folder");
  assert.equal(mp.pages.find(page => page.name === "Kept layout").id, "lay-11111111", "and its id");
  assert.equal(mp.order[""][0], mp.pages.find(page => page.name === "Page 1").id, "the canvas the project had comes first");
  assert.deepEqual(mp.order[""].slice(1), ["Flows/"], "the layouts keep their order");
  assert.equal((await (await migrated.open("main")).pages.read(mp.pages.find(page => page.name === "Page 1").id)).state.texts.length, 1, "the old canvas is the first page");
  await assert.rejects(stat(path.join(old, "canvas.json")), "the old canvas file is gone");
  await assert.rejects(stat(path.join(old, "layouts")), "so is the layouts folder");
  assert.equal((await readdir(old)).filter(name => name.startsWith(".")).length, 0, "no staging folder is left");
  assert.equal((await migrated.list()).length, 1, "it runs once");
  // Layouts only (no canvas file yet), and nothing at all.
  const only = path.join(root, "only");
  await mkdir(path.join(only, "layouts"), { recursive: true });
  await writeFile(path.join(only, "layouts", "lay-22222222.json"), projectPageFile({ ...keep, id: "lay-22222222" }));
  const m2 = createCanvasStore({ dir: path.join(only, "canvases"), root: only, emptyState: empty, legacy: { documentFile: path.join(only, "canvas.json"), layoutsDir: path.join(only, "layouts") } });
  assert.equal((await m2.list())[0].pages, 1, "layouts alone become pages");
  const none = createCanvasStore({ dir: path.join(root, "none", "canvases"), root, emptyState: empty, legacy: { documentFile: path.join(root, "none", "canvas.json"), layoutsDir: path.join(root, "none", "layouts") } });
  assert.deepEqual(await none.list(), [], "a project with nothing gets nothing made");
  await assert.rejects(stat(path.join(root, "none", "canvases")), "not even the folder");

  // ---- Over HTTP, through the host ----
  await mkdir(path.join(root, "dev/canvas"), { recursive: true });
  await writeFile(path.join(root, "dev/canvas/screens.js"), "export const screens = [{ id: 'home', kind: 'production', title: 'Home', src: '/', x: 0, y: 0, width: 800, height: 600, preset: 'custom' }];\n");
  const host = createCanvasHost({ root });
  assert.equal(host.project.canvasesDir, path.join(root, "dev/canvas/canvases"), "canvases sit beside the config");
  server = createServer(async (request, response) => { if (!(await host.layoutsApi(request, response))) response.writeHead(404).end("other"); });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const call = (method, url, { body, headers = {} } = {}) => new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const outgoing = httpRequest({ host: "127.0.0.1", port, method, path: url, headers: { host: `localhost:${port}`, ...(data ? { "content-type": "application/json" } : {}), ...headers } }, response => {
      let out = ""; response.on("data", chunk => { out += chunk; }); response.on("end", () => resolve({ status: response.statusCode, body: out ? (response.headers["content-type"]?.includes("json") ? JSON.parse(out) : out) : null }));
    });
    outgoing.on("error", reject); outgoing.end(data);
  });
  const own = { "x-tio-canvas": "1" };
  const API = "/canvas/api/canvases";
  assert.equal((await call("GET", "/canvas/canvas.js")).status, 404, "other paths fall through to the host");
  assert.deepEqual((await call("GET", API)).body, { canvases: [], folder: path.join("dev", "canvas", "canvases") });
  assert.equal((await call("POST", API, { body: { name: "Web" } })).status, 403, "a change needs the canvas header");
  assert.equal((await call("POST", API, { body: { name: "Web" }, headers: { ...own, origin: "http://evil.example" } })).status, 403, "another site's origin");
  assert.equal((await call("GET", API, { headers: { host: "evil.example" } })).status, 403, "a name that is not this machine");
  assert.equal((await call("POST", API, { headers: { ...own, "content-type": "text/plain" } })).status, 415);
  assert.equal((await call("POST", API, { body: { name: "" }, headers: own })).status, 400);
  const web = await call("POST", API, { body: { name: "Web" }, headers: own });
  assert.equal(web.status, 201); assert.equal(web.body.id, "web");
  const detail = (await call("GET", `${API}/web`)).body;
  assert.equal(detail.name, "Web"); assert.equal(detail.pages.length, 1); assert.equal(detail.folder, path.join("dev", "canvas", "canvases", "web"));
  const pageA = detail.pages[0].id;
  const pageUrl = id => `${API}/web/pages/${id}`;
  const readA = (await call("GET", pageUrl(pageA))).body;
  assert.ok(readA.hash && readA.state.version === 1);
  // A second page, from the same canvas, in a second "tab": each writes its own page, none disturbs the other.
  const b = await call("POST", `${API}/web/pages`, { body: { name: "Second" }, headers: own });
  assert.equal(b.status, 201); const pageB = b.body.id;
  const readB = (await call("GET", pageUrl(pageB))).body;
  const versions = (await call("GET", `${API}/web/version`)).body;
  assert.deepEqual(Object.keys(versions.pages).sort(), [pageA, pageB].sort());
  const putA = await call("PUT", pageUrl(pageA), { body: { state: { ...readA.state, texts: [{ id: "t" }] }, base: readA.hash }, headers: own });
  assert.equal(putA.status, 200);
  const putB = await call("PUT", pageUrl(pageB), { body: { state: { ...readB.state, texts: [{ id: "u" }] }, base: readB.hash }, headers: own });
  assert.equal(putB.status, 200, "a write on page B is not refused for a change on page A");
  const stale = await call("PUT", pageUrl(pageA), { body: { state: readA.state, base: readA.hash }, headers: own });
  assert.equal(stale.status, 409, "a write on a page that changed since is refused"); assert.equal(stale.body.hash, putA.body.hash);
  assert.equal((await call("PUT", pageUrl(pageA), { body: { state: { version: 3 }, base: putA.body.hash }, headers: own })).status, 422);
  assert.equal((await call("GET", `${API}/web/version`)).body.pages[pageA], putA.body.hash, "the version list tells the new hash");
  // Commands run on one page.
  const run = await call("POST", `${pageUrl(pageB)}/commands`, { body: { commands: [{ command: "frame.add", source: "home" }] }, headers: own });
  assert.equal(run.status, 200); assert.equal(run.body.page.id, pageB); assert.equal(run.body.written, true);
  assert.equal((await call("GET", `${pageUrl(pageB)}/describe`)).body.counts.frames, 1);
  assert.equal((await call("GET", `${pageUrl(pageA)}/describe`)).body.counts.frames, 0, "the other page is untouched");
  assert.equal((await call("GET", `${API}/web/pages/pg-00000000`)).status, 404);
  assert.equal((await call("GET", `${API}/web/pages/..%2Fsecret`)).status, 400);
  // Structure: rename, move, folders, order, duplicate, delete, restore.
  assert.equal((await call("PATCH", pageUrl(pageB), { body: { name: "Renamed" }, headers: own })).body.name, "Renamed");
  assert.equal((await call("POST", `${API}/web/folders`, { body: { name: "Team" }, headers: own })).body.path, "Team");
  assert.equal((await call("PATCH", pageUrl(pageB), { body: { name: "Moved", folder: "Team" }, headers: own })).body.folder, "Team");
  assert.deepEqual((await call("PUT", `${API}/web/order`, { body: { folder: "", keys: [pageA, "Team/"] }, headers: own })).body, { order: { "": [pageA, "Team/"] } });
  const copy = await call("POST", `${pageUrl(pageB)}/duplicate`, { body: {}, headers: own });
  assert.equal(copy.body.name, "Moved copy"); assert.equal(copy.body.folder, "Team");
  const removed = await call("DELETE", `${API}/web/folders/Team`, { headers: own });
  assert.equal(removed.status, 200, "the folder goes"); assert.deepEqual(removed.body.pages.sort(), [pageB, copy.body.id].sort(), "and says which pages moved up");
  assert.equal((await call("GET", pageUrl(pageB))).body.folder, "", "its pages stay");
  assert.equal((await call("DELETE", pageUrl(pageB), { headers: own })).status, 204);
  assert.equal((await call("DELETE", pageUrl(copy.body.id), { headers: own })).status, 204);
  assert.equal((await call("DELETE", pageUrl(pageA), { headers: own })).status, 409, "the last page stays");
  const whole = { ...readA, id: pageA };
  assert.equal((await call("POST", `${API}/web/pages/restore`, { body: { ...whole, id: "pg-0a0a0a0a", folder: "" }, headers: own })).status, 201, "a deleted page is put back as it was");
  assert.equal((await call("DELETE", pageUrl(pageA), { headers: own })).status, 204);
  // Export and import over HTTP; a canvas deleted.
  const exported = await call("GET", `${API}/web/export`);
  assert.equal(exported.body.format, "tio-canvas-file");
  const made = await call("POST", API, { body: { file: JSON.stringify(exported.body), name: "Web 2" }, headers: own });
  assert.equal(made.status, 201); assert.equal(made.body.id, "web-2");
  assert.equal((await call("PATCH", `${API}/web-2`, { body: { name: "Other" }, headers: own })).body.name, "Other");
  assert.equal((await call("POST", `${API}/web-2/duplicate`, { body: {}, headers: own })).status, 201);
  assert.equal((await call("DELETE", `${API}/web-2`, { headers: { ...own, origin: "http://evil.example" } })).status, 403);
  assert.equal((await call("DELETE", `${API}/web-2`, { headers: own })).status, 204);
  assert.equal((await call("GET", `${API}/web-2`)).status, 404);
  assert.equal((await call("PUT", API, { headers: own })).status, 405);
  assert.ok(Array.isArray((await call("GET", "/canvas/api/schema")).body));

  // ---- The events stream: the page is told the moment its pages folder changes ----
  const heard = [];
  const stream = await new Promise((resolve, reject) => {
    const outgoing = httpRequest({ host: "127.0.0.1", port, method: "GET", path: `${API}/web/events`, headers: { host: `localhost:${port}` } }, response => {
      response.setEncoding("utf8"); response.on("data", chunk => heard.push(chunk)); resolve(response);
    });
    outgoing.on("error", reject); outgoing.end();
  });
  assert.equal(stream.statusCode, 200);
  assert.match(stream.headers["content-type"], /text\/event-stream/);
  await new Promise(resolve => setTimeout(resolve, 150));
  const waitFor = async (what, ms = 1500) => { const until = Date.now() + ms; while (!heard.join("").includes(what) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 20)); return heard.join("").includes(what); };
  const startedAt = Date.now();
  const fresh = await call("POST", `${API}/web/pages`, { body: { name: "Made while listening" }, headers: own });
  assert.equal(fresh.status, 201);
  assert.ok(await waitFor("data: changed"), "a change in the pages folder is told at once");
  assert.ok(Date.now() - startedAt < 800, "well before the look every second");
  stream.destroy();
} finally {
  server?.close();
  await rm(root, { recursive: true, force: true });
}
console.log("canvases: store, export and import, migration, and the local-only HTTP api with per-page writes");
