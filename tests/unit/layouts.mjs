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
  assert.deepEqual(await store.list(), { layouts: [], folders: [], unreadable: [], order: {} }, "no folder yet means nothing saved");
  const made = await store.create({ name: "  First\n layout ", state });
  assert.match(made.id, /^lay-[0-9a-f]{8}$/);
  assert.deepEqual({ ...made, id: undefined, createdAt: undefined }, { id: undefined, name: "First layout", folder: "", createdAt: undefined, createdBy: "Tio", screens: 2, texts: 1, sections: 0 });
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
  assert.deepEqual({ ...back }, { id: made.id, name: before.name, createdAt: before.createdAt, createdBy: before.createdBy, folder: "", screens: 2, texts: 1, sections: 0 });
  assert.equal(await readFile(path.join(dir, `${made.id}.json`), "utf8"), text.replace('"First layout"', '"Renamed"'), "the file is byte for byte what it was");
  await assert.rejects(store.restore(made.id, before), error => error.status === 409, "an id in use is not overwritten");
  await assert.rejects(store.restore("lay-0a0a0a0a", { ...before, createdAt: "never" }), error => error.status === 422);
  await assert.rejects(store.restore("../x", before), error => error.status === 400);

  // ---- Folders: real folders inside the layouts folder ----
  const tree = createLayoutStore({ dir: path.join(root, "tree"), root, author: async () => "Tio" });
  const top = await tree.create({ name: "Top", state });
  assert.deepEqual(await tree.createFolder({ name: "  Launch: 1/2 " }), { path: "Launch-1-2" }, "a name a file system refuses is cleaned, and a space is a dash");
  assert.deepEqual(await tree.createFolder({ name: "Launch-1-2" }), { path: "Launch-1-2-2" }, "a name that is taken gets a number");
  await assert.rejects(tree.createFolder({ name: "Launch-1-2", exact: true }), error => error.status === 409);
  for (const bad of ["", "   ", "..", "...", "/"]) await assert.rejects(tree.createFolder({ name: bad }), error => error.status === 400, `"${bad}" is not a folder name`);
  await assert.rejects(tree.createFolder({ parent: "../x", name: "y" }), error => error.status === 400, "a folder path cannot climb out");
  await assert.rejects(tree.createFolder({ parent: "Nope", name: "y" }), error => error.status === 404);
  const inner = await tree.createFolder({ parent: "Launch-1-2", name: "Inner" });
  assert.equal(inner.path, "Launch-1-2/Inner");
  assert.ok((await readdir(path.join(root, "tree", "Launch-1-2", "Inner"))).includes(".gitkeep"), "an empty folder is kept by git");
  const placed = await tree.create({ name: "Placed", state, folder: inner.path });
  assert.equal(placed.folder, inner.path);
  assert.ok((await readdir(path.join(root, "tree", "Launch-1-2", "Inner"))).includes(`${placed.id}.json`), "the layout is a file in that folder");
  await assert.rejects(tree.create({ name: "x", state, folder: "Missing" }), error => error.status === 404);
  let listed = await tree.list();
  assert.deepEqual(listed.folders, ["Launch-1-2", "Launch-1-2-2", "Launch-1-2/Inner"]);
  assert.deepEqual(listed.layouts.map(item => [item.name, item.folder]).sort(), [["Placed", "Launch-1-2/Inner"], ["Top", ""]]);
  assert.equal((await tree.read(placed.id)).folder, inner.path, "reading says where it is");
  // Moving a layout moves its file; its id stays.
  assert.equal((await tree.move(top.id, "Launch-1-2-2")).folder, "Launch-1-2-2");
  assert.ok((await readdir(path.join(root, "tree", "Launch-1-2-2"))).includes(`${top.id}.json`));
  assert.ok(!(await readdir(path.join(root, "tree"))).includes(`${top.id}.json`));
  assert.equal((await tree.move(top.id, "")).folder, "", "and back out to the top");
  await assert.rejects(tree.move(top.id, "Missing"), error => error.status === 404);
  await assert.rejects(tree.move(top.id, "../.."), error => error.status === 400);
  assert.equal((await tree.rename(placed.id, "Placed again")).folder, inner.path, "renaming keeps the folder");
  // Folders: rename, move (with contents), refuse to go inside themselves, delete.
  assert.deepEqual(await tree.renameFolder("Launch-1-2", "Launch"), { path: "Launch" });
  assert.equal((await tree.read(placed.id)).folder, "Launch/Inner", "layouts follow their renamed folder");
  await assert.rejects(tree.renameFolder("Launch", "Launch-1-2-2"), error => error.status === 409);
  assert.deepEqual(await tree.renameFolder("Launch", "launch"), { path: "launch" }, "only the case changes");
  await assert.rejects(tree.moveFolder("launch", "launch/Inner"), error => error.status === 400, "not into its own child");
  await assert.rejects(tree.moveFolder("launch", "launch"), error => error.status === 400, "not into itself");
  assert.deepEqual(await tree.moveFolder("launch/Inner", "Launch-1-2-2"), { path: "Launch-1-2-2/Inner" });
  assert.equal((await tree.read(placed.id)).folder, "Launch-1-2-2/Inner", "the contents moved with it");
  assert.deepEqual(await tree.moveFolder("Launch-1-2-2/Inner", ""), { path: "Inner" }, "out to the top");
  await tree.createFolder({ name: "Inner" }).then(made => assert.equal(made.path, "Inner-2"));
  assert.deepEqual(await tree.moveFolder("Inner-2", "launch"), { path: "launch/Inner-2" });
  await tree.createFolder({ parent: "launch", name: "Clash" });
  await tree.createFolder({ name: "Clash" });
  await assert.rejects(tree.moveFolder("Clash", "launch"), error => error.status === 409, "a folder of that name is already there");
  await tree.removeFolder("Clash");
  await assert.rejects(tree.renameFolder("", "x"), error => error.status === 400, "the top is not a folder");
  await tree.removeFolder("Inner");
  assert.equal((await tree.list()).layouts.some(item => item.id === placed.id), false, "deleting a folder deletes what is in it");
  await assert.rejects(tree.removeFolder("Inner"), error => error.status === 404);
  await assert.rejects(tree.removeFolder(""), error => error.status === 400);
  // Putting a deleted layout back also needs its folder to exist again.
  await assert.rejects(tree.restore(placed.id, { ...(await tree.read(top.id)), folder: "Inner" }), error => error.status === 404);
  await tree.createFolder({ name: "Inner", exact: true });
  assert.equal((await tree.restore(placed.id, { ...(await tree.read(top.id)), folder: "Inner" })).folder, "Inner");
  // Depth is limited, and files or folders that are not clean names are ignored, not served.
  let deep = "";
  for (let n = 0; n < 6; n++) deep = (await tree.createFolder({ parent: deep, name: `d${n}` })).path;
  await assert.rejects(tree.createFolder({ parent: deep, name: "too deep" }), error => error.status === 400);
  await mkdir(path.join(root, "tree", ".hidden"));
  await writeFile(path.join(root, "tree", ".hidden", "lay-11111111.json"), "{}");
  // A folder somebody made by hand with a space in its name still works; only new names turn spaces into dashes.
  await mkdir(path.join(root, "tree", "Made by hand"));
  assert.ok((await tree.list()).folders.includes("Made by hand"));
  assert.equal((await tree.createFolder({ parent: "Made by hand", name: "Inside it" })).path, "Made by hand/Inside-it");
  assert.equal((await tree.create({ name: "In a spaced folder", state, folder: "Made by hand" })).folder, "Made by hand");
  assert.equal((await tree.list()).folders.includes(".hidden"), false, "a folder that starts with a dot is left alone");

  // ---- Replacing a layout: the same file, name, folder, date and place; new contents ----
  const rep = createLayoutStore({ dir: path.join(root, "rep"), root, author: async () => "Dewi" });
  await rep.createFolder({ name: "Shop" });
  const old = await rep.create({ name: "Checkout", state, folder: "Shop" });
  const other = await rep.create({ name: "Other", state, folder: "Shop" });
  await rep.setOrder("Shop", [other.id, old.id]);
  const fresh = { ...state, order: ["a", "b", "c"], texts: [] };
  const replaced = await rep.replaceState(old.id, fresh);
  assert.deepEqual({ ...replaced, createdAt: undefined }, { id: old.id, name: "Checkout", folder: "Shop", createdAt: undefined, createdBy: "Dewi", screens: 3, texts: 0, sections: 0 }, "same id, name and folder");
  assert.equal(replaced.createdAt, old.createdAt, "the date stays, so the place in a list sorted by date stays");
  assert.equal((await rep.read(old.id)).state.order.length, 3, "the contents are the new ones");
  assert.deepEqual((await rep.list()).order, { Shop: [other.id, old.id] }, "its place in the list is kept");
  assert.deepEqual((await readdir(path.join(root, "rep", "Shop"))).filter(name => name.endsWith(".tmp")), [], "no temporary file is left");
  await assert.rejects(rep.replaceState(old.id, { version: 2 }), error => error.status === 422);
  await assert.rejects(rep.replaceState("lay-00000000", fresh), error => error.status === 404);
  assert.equal((await rep.read(old.id)).state.order.length, 3, "a refused replace changes nothing");

  // ---- The custom order: kept in a file in the layouts folder, and it follows renames, moves and deletes ----
  const ord = createLayoutStore({ dir: path.join(root, "ord"), root, author: async () => "Tio" });
  const o1 = await ord.create({ name: "One", state }), o2 = await ord.create({ name: "Two", state });
  await ord.createFolder({ name: "Alpha" }); await ord.createFolder({ name: "Beta" });
  assert.deepEqual((await ord.list()).order, {}, "no order until someone sets one");
  await assert.rejects(ord.setOrder("", [o2.id, "Beta/", o1.id, "Alpha/", o1.id, "../x/", 5]), error => error.status === 400, "a bad key refuses the whole order");
  assert.deepEqual(await ord.setOrder("", [o2.id, "Beta/", o1.id, "Alpha/", o1.id]), { "": [o2.id, "Beta/", o1.id, "Alpha/"] }, "kept, each entry once");
  const file = JSON.parse(await readFile(path.join(root, "ord", ".order.json"), "utf8"));
  assert.deepEqual(file, { version: 1, order: { "": [o2.id, "Beta/", o1.id, "Alpha/"] } }, "a plain file in the layouts folder");
  assert.deepEqual((await ord.list()).layouts.length, 2, "the order file is not mistaken for a layout");
  await assert.rejects(ord.setOrder("Nope", [o1.id]), error => error.status === 404);
  await ord.createFolder({ parent: "Alpha", name: "Deep" });
  await ord.setOrder("Alpha", ["Deep/"]); await ord.setOrder("Alpha/Deep", [o1.id]);
  await ord.renameFolder("Alpha", "Omega");
  assert.deepEqual((await ord.list()).order, { "": [o2.id, "Beta/", o1.id, "Omega/"], Omega: ["Deep/"], "Omega/Deep": [o1.id] }, "a renamed folder keeps its place and its own order");
  await ord.moveFolder("Omega", "Beta");
  assert.deepEqual((await ord.list()).order, { "": [o2.id, "Beta/", o1.id], "Beta/Omega": ["Deep/"], "Beta/Omega/Deep": [o1.id] }, "a moved folder leaves its old list and takes its own order along");
  await ord.move(o2.id, "Beta");
  assert.deepEqual((await ord.list()).order[""], ["Beta/", o1.id], "a moved layout leaves the old list");
  await ord.removeFolder("Beta/Omega");
  assert.deepEqual((await ord.list()).order, { "": ["Beta/", o1.id] }, "a deleted folder takes its order with it");
  await ord.remove(o1.id);
  assert.deepEqual((await ord.list()).order, { "": ["Beta/"] });
  await ord.setOrder("", []);
  assert.deepEqual((await ord.list()).order, {}); assert.ok(!(await readdir(path.join(root, "ord"))).includes(".order.json"), "an empty order is no file");
  await writeFile(path.join(root, "ord", ".order.json"), "{ not json");
  assert.deepEqual((await ord.list()).order, {}, "a file a merge broke is ignored");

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
  assert.deepEqual((await call("GET", API)).body, { layouts: [], folders: [], unreadable: [], order: {}, folder: path.join("dev", "canvas", "layouts") });
  const created = await call("POST", API, { body: { name: "Over HTTP", state }, headers: own });
  assert.equal(created.status, 201); assert.equal(created.body.name, "Over HTTP");
  assert.equal((await call("GET", `${API}/${created.body.id}`)).body.state.order.length, 2);
  assert.equal((await call("PATCH", `${API}/${created.body.id}`, { body: { state: { ...state, order: ["x"] } }, headers: own })).body.screens, 1, "PATCH with a state replaces the contents");
  assert.equal((await call("PATCH", `${API}/${created.body.id}`, { body: { state: { version: 3 } }, headers: own })).status, 422);
  const putOrder = (body, headers = own) => call("PUT", `${API}/order`, { body, headers });
  assert.equal((await putOrder({ folder: "", keys: [created.body.id] }, {})).status, 403, "the order needs the canvas header too");
  assert.deepEqual((await putOrder({ folder: "", keys: [created.body.id] })).body, { order: { "": [created.body.id] } });
  assert.deepEqual((await call("GET", API)).body.order, { "": [created.body.id] });
  assert.equal((await putOrder({ folder: "", keys: "x" })).status, 400);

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
  // Folders over HTTP.
  const team = await call("POST", `${API}/folders`, { body: { name: "Team" }, headers: own });
  assert.equal(team.status, 201); assert.equal(team.body.path, "Team");
  const kid = await call("POST", `${API}/folders`, { body: { parent: "Team", name: "Kid" }, headers: own });
  assert.equal(kid.body.path, "Team/Kid");
  assert.equal((await call("POST", `${API}/folders`, { body: { name: "No header" } })).status, 403);
  const inFolder = await call("POST", API, { body: { name: "In team", state, folder: "Team/Kid" }, headers: own });
  assert.equal(inFolder.body.folder, "Team/Kid");
  assert.deepEqual((await call("GET", API)).body.folders, ["Team", "Team/Kid"]);
  assert.equal((await call("PATCH", `${API}/${inFolder.body.id}`, { body: { folder: "Team" }, headers: own })).body.folder, "Team", "moves a layout");
  assert.equal((await call("PATCH", `${API}/${inFolder.body.id}`, { body: { name: "Moved", folder: "" }, headers: own })).body.folder, "", "rename and move in one request");
  const encoded = encodeURIComponent("Team/Kid");
  assert.equal((await call("PATCH", `${API}/folders/${encoded}`, { body: { name: "Child" }, headers: own })).body.path, "Team/Child");
  assert.equal((await call("PATCH", `${API}/folders/${encodeURIComponent("Team/Child")}`, { body: { parent: "" }, headers: own })).body.path, "Child");
  assert.equal((await call("PATCH", `${API}/folders/${encodeURIComponent("Child")}`, { body: { parent: "Child" }, headers: own })).status, 400);
  assert.equal((await call("PATCH", `${API}/folders/${encodeURIComponent("../x")}`, { body: { name: "y" }, headers: own })).status, 400);
  assert.equal((await call("DELETE", `${API}/folders/Team`, { headers: { ...own, origin: "http://evil.example" } })).status, 403);
  assert.equal((await call("DELETE", `${API}/folders/Team`, { headers: own })).status, 204);
  assert.equal((await call("DELETE", `${API}/folders/Team`, { headers: own })).status, 404);
  assert.equal((await call("GET", `${API}/folders`)).status, 405);
} finally {
  server?.close();
  await rm(root, { recursive: true, force: true });
}
console.log("layouts: store, project folder, and the local-only HTTP api");
