import assert from "node:assert/strict";
import { createServer, request as httpRequest } from "node:http";
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createCanvasHost } from "../../src/index.js";
import { createLayoutStore, LayoutError } from "../../src/layouts.js";

const root = await mkdtemp(path.join(tmpdir(), "tio-layouts-"));
const state = { version: 1, camera: { x: 1, y: 2, scale: 1 }, layersWidth: 320, order: ["a", "b"], texts: [{ id: "t" }], arrows: [], screens: { a: { x: 0 } } };
let server;
try {
  // ---- The store ----
  const dir = path.join(root, "store");
  const store = createLayoutStore({ dir, root, author: async () => "Tio" });
  assert.deepEqual(await store.list(), { layouts: [], unreadable: [] }, "no folder yet means nothing saved");
  const made = await store.create({ name: "  First\n layout ", state });
  assert.match(made.id, /^lay-[0-9a-f]{8}$/);
  assert.deepEqual({ ...made, id: undefined, createdAt: undefined }, { id: undefined, name: "First layout", createdAt: undefined, createdBy: "Tio", screens: 2, texts: 1, arrows: 0 });
  const text = await readFile(path.join(dir, `${made.id}.json`), "utf8");
  assert.equal(JSON.parse(text).state.camera, undefined, "the personal view is not kept in the project");
  assert.equal(JSON.parse(text).state.layersWidth, undefined);
  assert.deepEqual((await readdir(dir)).filter(name => name.endsWith(".tmp")), [], "no temporary file is left");
  assert.equal((await store.read(made.id)).state.order.length, 2);
  await new Promise(resolve => setTimeout(resolve, 5));
  const second = await store.create({ name: "Second", state });
  assert.deepEqual((await store.list()).layouts.map(item => item.name), ["Second", "First layout"], "newest first");
  const renamed = await store.rename(made.id, "Renamed");
  assert.equal(renamed.name, "Renamed"); assert.equal(renamed.createdAt, made.createdAt, "renaming keeps the date");
  assert.equal(JSON.parse(await readFile(path.join(dir, `${made.id}.json`), "utf8")).name, "Renamed");
  await assert.rejects(store.create({ name: "   ", state }), error => error instanceof LayoutError && error.status === 400);
  await assert.rejects(store.create({ name: "x", state: { version: 2 } }), error => error.status === 422);
  await assert.rejects(store.create({ name: "x", state: { version: 1, texts: ["y".repeat(1_000_000)] } }), error => error.status === 422);
  for (const bad of ["../../etc/passwd", "lay-zzzzzzzz", "lay-0a1b2c3d/../x"]) await assert.rejects(store.read(bad), error => error.status === 400, `${bad} is refused`);
  await assert.rejects(store.read("lay-00000000"), error => error.status === 404);
  await writeFile(path.join(dir, "lay-deadbeef.json"), "<<<<<<< HEAD\n{}");
  await writeFile(path.join(dir, "notes.txt"), "not a layout");
  assert.deepEqual((await store.list()).unreadable, ["lay-deadbeef.json"], "a file a merge broke is named, not hidden; other files are ignored");
  await store.remove(second.id);
  assert.deepEqual((await store.list()).layouts.map(item => item.id), [made.id]);
  await assert.rejects(store.remove(second.id), error => error.status === 404);
  // Undoing a delete puts the same layout back: same id, date and author.
  const before = await store.read(made.id);
  await store.remove(made.id);
  const back = await store.restore(made.id, before);
  assert.deepEqual({ ...back }, { id: made.id, name: before.name, createdAt: before.createdAt, createdBy: before.createdBy, screens: 2, texts: 1, arrows: 0 });
  assert.equal(await readFile(path.join(dir, `${made.id}.json`), "utf8"), text.replace('"First layout"', '"Renamed"'), "the file is byte for byte what it was");
  await assert.rejects(store.restore(made.id, before), error => error.status === 409, "an id in use is not overwritten");
  await assert.rejects(store.restore("lay-0a0a0a0a", { ...before, createdAt: "never" }), error => error.status === 422);
  await assert.rejects(store.restore("../x", before), error => error.status === 400);

  // ---- Over HTTP, through the host ----
  await mkdir(path.join(root, "dev/canvas"), { recursive: true });
  await writeFile(path.join(root, "dev/canvas/screens.js"), "export const screens = [];\n");
  const host = createCanvasHost({ root });
  assert.equal(host.project.layoutsDir, path.join(root, "dev/canvas/layouts"), "layouts sit beside the screens file");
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
  const API = "/canvas/api/layouts";
  assert.equal((await call("GET", "/canvas/canvas.js")).status, 404, "other paths fall through to the host");
  assert.deepEqual((await call("GET", API)).body, { layouts: [], unreadable: [], folder: path.join("dev", "canvas", "layouts") });
  const created = await call("POST", API, { body: { name: "Over HTTP", state }, headers: own });
  assert.equal(created.status, 201); assert.equal(created.body.name, "Over HTTP");
  assert.equal((await call("GET", `${API}/${created.body.id}`)).body.state.order.length, 2);
  assert.equal((await call("PATCH", `${API}/${created.body.id}`, { body: { name: "Better" }, headers: own })).body.name, "Better");
  // Refusals: a change needs the canvas's own header, the same origin, JSON, and this machine's name.
  assert.equal((await call("POST", API, { body: { name: "x", state } })).status, 403, "a change without the canvas header");
  assert.equal((await call("POST", API, { body: { name: "x", state }, headers: { ...own, origin: "http://evil.example" } })).status, 403, "another site's origin");
  assert.equal((await call("DELETE", `${API}/${created.body.id}`, { headers: { ...own, origin: "http://evil.example" } })).status, 403);
  assert.equal((await call("GET", API, { headers: { host: "evil.example" } })).status, 403, "a name that is not this machine");
  assert.equal((await call("POST", API, { headers: { ...own, "content-type": "text/plain" } })).status, 415);
  assert.equal((await call("POST", API, { body: { name: "", state }, headers: own })).status, 400);
  assert.equal((await call("GET", `${API}/..%2Fsecret`)).status, 400);
  assert.equal((await call("PUT", API, { headers: own })).status, 405);
  const whole = (await call("GET", `${API}/${created.body.id}`)).body;
  assert.equal((await call("DELETE", `${API}/${created.body.id}`, { headers: own })).status, 204);
  assert.equal((await call("GET", `${API}/${created.body.id}`)).status, 404);
  assert.equal((await call("PUT", `${API}/${created.body.id}`, { body: whole })).status, 403, "putting back needs the canvas header too");
  assert.equal((await call("PUT", `${API}/${created.body.id}`, { body: whole, headers: own })).status, 201);
  assert.equal((await call("GET", `${API}/${created.body.id}`)).body.name, "Better", "undo of a delete brings it back");
} finally {
  server?.close();
  await rm(root, { recursive: true, force: true });
}
console.log("layouts: store, project folder, and the local-only HTTP api");
