import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createBoardStore, BoardError } from "../../src/boards.js";

const root = await mkdtemp(path.join(tmpdir(), "desos-boards-"));
const state = { version: 1, camera: { x: 1, y: 2, scale: 1 }, layersWidth: 320, order: ["a", "b"], texts: [{ id: "t" }], arrows: [], screens: { a: { x: 0 } } };
try {
  // ---- The store ----
  const dir = path.join(root, "store");
  const store = createBoardStore({ dir, root, author: async () => "Tio" });
  assert.deepEqual(await store.list(), { boards: [], folders: [], unreadable: [], order: {} }, "no folder yet means nothing saved");
  const made = await store.create({ name: "  First\n board ", state });
  assert.match(made.id, /^bd-[0-9a-f]{8}$/);
  assert.deepEqual({ ...made, id: undefined, createdAt: undefined }, { id: undefined, name: "First board", folder: "", createdAt: undefined, createdBy: "Tio", frames: 2, texts: 1, sections: 0 });
  const text = await readFile(path.join(dir, `${made.id}.json`), "utf8");
  assert.equal(JSON.parse(text).state.camera, undefined, "the personal view is not kept in the project");
  assert.equal(JSON.parse(text).state.layersWidth, undefined);
  assert.deepEqual((await readdir(dir)).filter(name => name.endsWith(".tmp")), [], "no temporary file is left");
  assert.equal((await store.read(made.id)).state.order.length, 2);
  await new Promise(resolve => setTimeout(resolve, 5));
  const second = await store.create({ name: "Second", state });
  assert.deepEqual((await store.list()).boards.map(item => item.name), ["First board", "Second"], "oldest first");
  const renamed = await store.rename(made.id, "Renamed");
  assert.equal(renamed.name, "Renamed"); assert.equal(renamed.createdAt, made.createdAt, "renaming keeps the date");
  assert.equal(JSON.parse(await readFile(path.join(dir, `${made.id}.json`), "utf8")).name, "Renamed");
  await assert.rejects(store.create({ name: "   ", state }), error => error instanceof BoardError && error.status === 400);
  await assert.rejects(store.create({ name: "x", state: { version: 2 } }), error => error.status === 422);
  await assert.rejects(store.create({ name: "x", state: { version: 1, texts: ["y".repeat(1_000_000)] } }), error => error.status === 422);
  for (const bad of ["../../etc/passwd", "pg-zzzzzzzz", "pg-0a1b2c3d/../x"]) await assert.rejects(store.read(bad), error => error.status === 400, `${bad} is refused`);
  await assert.rejects(store.read("pg-00000000"), error => error.status === 404);
  await writeFile(path.join(dir, "pg-deadbeef.json"), "<<<<<<< HEAD\n{}");
  await writeFile(path.join(dir, "notes.txt"), "not a board");
  assert.deepEqual((await store.list()).unreadable, ["pg-deadbeef.json"], "a file a merge broke is named, not hidden; other files are ignored");
  await store.remove(second.id);
  assert.deepEqual((await store.list()).boards.map(item => item.id), [made.id]);
  await assert.rejects(store.remove(second.id), error => error.status === 404);
  // Undoing a delete puts the same board back: same id, date and author.
  const before = await store.read(made.id);
  await store.remove(made.id);
  const back = await store.restore(made.id, before);
  assert.deepEqual({ ...back }, { id: made.id, name: before.name, createdAt: before.createdAt, createdBy: before.createdBy, folder: "", frames: 2, texts: 1, sections: 0 });
  assert.equal(await readFile(path.join(dir, `${made.id}.json`), "utf8"), text.replace('"First board"', '"Renamed"'), "the file is byte for byte what it was");
  await assert.rejects(store.restore(made.id, before), error => error.status === 409, "an id in use is not overwritten");
  await assert.rejects(store.restore("pg-0a0a0a0a", { ...before, createdAt: "never" }), error => error.status === 422);
  await assert.rejects(store.restore("../x", before), error => error.status === 400);

  // ---- Folders: real folders inside the boards folder ----
  const tree = createBoardStore({ dir: path.join(root, "tree"), root, author: async () => "Tio" });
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
  assert.ok((await readdir(path.join(root, "tree", "Launch-1-2", "Inner"))).includes(`${placed.id}.json`), "the board is a file in that folder");
  await assert.rejects(tree.create({ name: "x", state, folder: "Missing" }), error => error.status === 404);
  let listed = await tree.list();
  assert.deepEqual(listed.folders, ["Launch-1-2", "Launch-1-2-2", "Launch-1-2/Inner"]);
  assert.deepEqual(listed.boards.map(item => [item.name, item.folder]).sort(), [["Placed", "Launch-1-2/Inner"], ["Top", ""]]);
  assert.equal((await tree.read(placed.id)).folder, inner.path, "reading says where it is");
  // Moving a board moves its file; its id stays.
  assert.equal((await tree.move(top.id, "Launch-1-2-2")).folder, "Launch-1-2-2");
  assert.ok((await readdir(path.join(root, "tree", "Launch-1-2-2"))).includes(`${top.id}.json`));
  assert.ok(!(await readdir(path.join(root, "tree"))).includes(`${top.id}.json`));
  assert.equal((await tree.move(top.id, "")).folder, "", "and back out to the top");
  await assert.rejects(tree.move(top.id, "Missing"), error => error.status === 404);
  await assert.rejects(tree.move(top.id, "../.."), error => error.status === 400);
  assert.equal((await tree.rename(placed.id, "Placed again")).folder, inner.path, "renaming keeps the folder");
  // Folders: rename, move (with contents), refuse to go inside themselves, delete.
  assert.deepEqual(await tree.renameFolder("Launch-1-2", "Launch"), { path: "Launch" });
  assert.equal((await tree.read(placed.id)).folder, "Launch/Inner", "boards follow their renamed folder");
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
  const hoisted = await tree.removeFolder("Inner");
  assert.deepEqual(hoisted, { path: "Inner", parent: "", boards: [placed.id], folders: [] }, "deleting a folder says what moved up");
  assert.equal((await tree.read(placed.id)).folder, "", "deleting a folder keeps its boards: they move up a level");
  assert.ok(!(await tree.list()).folders.includes("Inner"), "the folder itself is gone");
  await tree.remove(placed.id);
  await assert.rejects(tree.removeFolder("Inner"), error => error.status === 404);
  await assert.rejects(tree.removeFolder(""), error => error.status === 400);
  // Putting a deleted board back also needs its folder to exist again.
  await assert.rejects(tree.restore(placed.id, { ...(await tree.read(top.id)), folder: "Inner" }), error => error.status === 404);
  await tree.createFolder({ name: "Inner", exact: true });
  assert.equal((await tree.restore(placed.id, { ...(await tree.read(top.id)), folder: "Inner" })).folder, "Inner");
  // Depth is limited, and files or folders that are not clean names are ignored, not served.
  let deep = "";
  for (let n = 0; n < 6; n++) deep = (await tree.createFolder({ parent: deep, name: `d${n}` })).path;
  await assert.rejects(tree.createFolder({ parent: deep, name: "too deep" }), error => error.status === 400);
  await mkdir(path.join(root, "tree", ".hidden"));
  await writeFile(path.join(root, "tree", ".hidden", "pg-11111111.json"), "{}");
  // A folder somebody made by hand with a space in its name still works; only new names turn spaces into dashes.
  await mkdir(path.join(root, "tree", "Made by hand"));
  assert.ok((await tree.list()).folders.includes("Made by hand"));
  assert.equal((await tree.createFolder({ parent: "Made by hand", name: "Inside it" })).path, "Made by hand/Inside-it");
  assert.equal((await tree.create({ name: "In a spaced folder", state, folder: "Made by hand" })).folder, "Made by hand");
  assert.equal((await tree.list()).folders.includes(".hidden"), false, "a folder that starts with a dot is left alone");

  // ---- Replacing a board: the same file, name, folder, date and place; new contents ----
  const rep = createBoardStore({ dir: path.join(root, "rep"), root, author: async () => "Dewi" });
  await rep.createFolder({ name: "Shop" });
  const old = await rep.create({ name: "Checkout", state, folder: "Shop" });
  const other = await rep.create({ name: "Other", state, folder: "Shop" });
  await rep.setOrder("Shop", [other.id, old.id]);
  const fresh = { ...state, order: ["a", "b", "c"], texts: [] };
  const replaced = await rep.replaceState(old.id, fresh);
  const { hash: _h, changed: _c, ...bare } = replaced;
  assert.deepEqual({ ...bare, createdAt: undefined }, { id: old.id, name: "Checkout", folder: "Shop", createdAt: undefined, createdBy: "Dewi", frames: 3, texts: 0, sections: 0 }, "same id, name and folder");
  assert.equal(replaced.createdAt, old.createdAt, "the date stays, so the place in a list sorted by date stays");
  assert.equal((await rep.read(old.id)).state.order.length, 3, "the contents are the new ones");
  assert.deepEqual((await rep.list()).order, { Shop: [other.id, old.id] }, "its place in the list is kept");
  assert.deepEqual((await readdir(path.join(root, "rep", "Shop"))).filter(name => name.endsWith(".tmp")), [], "no temporary file is left");
  await assert.rejects(rep.replaceState(old.id, { version: 2 }), error => error.status === 422);
  await assert.rejects(rep.replaceState("pg-00000000", fresh), error => error.status === 404);
  assert.equal((await rep.read(old.id)).state.order.length, 3, "a refused replace changes nothing");

  // ---- The custom order: kept in a file in the boards folder, and it follows renames, moves and deletes ----
  const ord = createBoardStore({ dir: path.join(root, "ord"), root, author: async () => "Tio" });
  const o1 = await ord.create({ name: "One", state }), o2 = await ord.create({ name: "Two", state });
  await ord.createFolder({ name: "Alpha" }); await ord.createFolder({ name: "Beta" });
  assert.deepEqual((await ord.list()).order, {}, "no order until someone sets one");
  await assert.rejects(ord.setOrder("", [o2.id, "Beta/", o1.id, "Alpha/", o1.id, "../x/", 5]), error => error.status === 400, "a bad key refuses the whole order");
  assert.deepEqual(await ord.setOrder("", [o2.id, "Beta/", o1.id, "Alpha/", o1.id]), { "": [o2.id, "Beta/", o1.id, "Alpha/"] }, "kept, each entry once");
  const file = JSON.parse(await readFile(path.join(root, "ord", ".order.json"), "utf8"));
  assert.deepEqual(file, { version: 1, order: { "": [o2.id, "Beta/", o1.id, "Alpha/"] } }, "a plain file in the boards folder");
  assert.deepEqual((await ord.list()).boards.length, 2, "the order file is not mistaken for a board");
  await assert.rejects(ord.setOrder("Nope", [o1.id]), error => error.status === 404);
  await ord.createFolder({ parent: "Alpha", name: "Deep" });
  await ord.setOrder("Alpha", ["Deep/"]); await ord.setOrder("Alpha/Deep", [o1.id]);
  await ord.renameFolder("Alpha", "Omega");
  assert.deepEqual((await ord.list()).order, { "": [o2.id, "Beta/", o1.id, "Omega/"], Omega: ["Deep/"], "Omega/Deep": [o1.id] }, "a renamed folder keeps its place and its own order");
  await ord.moveFolder("Omega", "Beta");
  assert.deepEqual((await ord.list()).order, { "": [o2.id, "Beta/", o1.id], "Beta/Omega": ["Deep/"], "Beta/Omega/Deep": [o1.id] }, "a moved folder leaves its old list and takes its own order along");
  await ord.move(o2.id, "Beta");
  assert.deepEqual((await ord.list()).order[""], ["Beta/", o1.id], "a moved board leaves the old list");
  assert.deepEqual(await ord.removeFolder("Beta/Omega"), { path: "Beta/Omega", parent: "Beta", boards: [], folders: [{ from: "Deep", to: "Deep" }] }, "what a folder held moves up");
  assert.deepEqual((await ord.list()).order, { "": ["Beta/", o1.id], "Beta/Deep": [o1.id] }, "a deleted folder's own list goes, a folder that moved up keeps its order");
  // An order written with other letter case than the folder has on disk (a file system that ignores case reaches the folder either way)
  // still applies, and the next change spells it the way the folder is called.
  const cs = createBoardStore({ dir: path.join(root, "case"), root, author: async () => "Tio" });
  const c1 = await cs.create({ name: "Top", state }), c2 = await cs.create({ name: "Deep board", state });
  await cs.createFolder({ name: "folder-1" }); await cs.createFolder({ parent: "folder-1", name: "folder-2" });
  await cs.move(c2.id, "folder-1/folder-2");
  await writeFile(path.join(root, "case", ".order.json"), JSON.stringify({ version: 1, order: { "": ["Folder-1/", c1.id], "Folder-1": ["Folder-2/"], "Folder-1/Folder-2": [c2.id] } }));
  assert.deepEqual((await cs.list()).order, { "": ["folder-1/", c1.id], "folder-1": ["folder-2/"], "folder-1/folder-2": [c2.id] }, "an order spelled in other letter case still finds its folders");
  await cs.setOrder("Folder-1", ["folder-2/"]);
  assert.deepEqual(JSON.parse(await readFile(path.join(root, "case", ".order.json"), "utf8")).order, { "": ["folder-1/", c1.id], "folder-1": ["folder-2/"], "folder-1/folder-2": [c2.id] }, "kept as the folders are called");
  // What a deleted folder held takes the folder's place in the order; a folder name taken above is made new.
  await ord.createFolder({ name: "Hold" });
  await ord.createFolder({ parent: "Hold", name: "Beta" });
  const h1 = await ord.create({ name: "H1", state, folder: "Hold" }), h2 = await ord.create({ name: "H2", state, folder: "Hold" });
  await ord.setOrder("Hold", [h2.id, h1.id, "Beta/"]); await ord.setOrder("", ["Beta/", "Hold/", o1.id]);
  const gone = await ord.removeFolder("Hold");
  assert.deepEqual(gone.folders, [{ from: "Beta", to: "Beta-2" }], "a folder name that is taken above becomes name-2");
  assert.deepEqual(gone.boards.sort(), [h1.id, h2.id].sort());
  assert.deepEqual((await ord.list()).order[""], ["Beta/", h2.id, h1.id, "Beta-2/", o1.id], "what the folder held goes where the folder was, in its own order");
  assert.equal((await ord.read(h1.id)).folder, "");
  await ord.remove(h1.id); await ord.remove(h2.id); await ord.removeFolder("Beta-2");
  await ord.remove(o1.id);
  assert.deepEqual((await ord.list()).order, { "": ["Beta/"] });
  await ord.setOrder("", []);
  assert.deepEqual((await ord.list()).order, {}); assert.ok(!(await readdir(path.join(root, "ord"))).includes(".order.json"), "an empty order is no file");
  await writeFile(path.join(root, "ord", ".order.json"), "{ not json");
  assert.deepEqual((await ord.list()).order, {}, "a file a merge broke is ignored");


  // ---- Versions and conflict-checked writes: two writers on different boards never meet; on one board the second is refused ----
  const ver = createBoardStore({ dir: path.join(root, "ver"), root, author: async () => "Tio" });
  const v1 = await ver.create({ name: "One", state }), v2 = await ver.create({ name: "Two", state });
  const seen = await ver.versions();
  assert.deepEqual(Object.keys(seen.boards).sort(), [v1.id, v2.id].sort());
  const read1 = await ver.read(v1.id);
  assert.equal(read1.hash, seen.boards[v1.id], "the hash a board is read with is the one the version list gives");
  const next = await ver.writeState(v1.id, { ...state, order: ["x"] }, { base: read1.hash });
  const after = await ver.versions();
  assert.notEqual(after.boards[v1.id], seen.boards[v1.id], "a written board moves its own hash");
  assert.equal(after.boards[v2.id], seen.boards[v2.id], "and no other board's");
  assert.equal(after.structure, seen.structure, "a change of contents is not a change of structure");
  assert.equal(next, after.boards[v1.id]);
  await assert.rejects(ver.writeState(v1.id, { ...state, order: ["y"] }, { base: read1.hash }), error => error.status === 409 && error.details.hash === next, "a stale base is refused, with the newer hash");
  assert.equal((await ver.writeState(v2.id, { ...state, order: ["y"] }, { base: seen.boards[v2.id] })), (await ver.versions()).boards[v2.id], "another board takes its own write");
  await ver.writeState(v1.id, { ...state, order: ["z"] });
  assert.equal((await ver.read(v1.id)).state.order[0], "z", "without a base the write is unconditional");
  await ver.rename(v1.id, "Uno");
  assert.notEqual((await ver.versions()).structure, after.structure, "a rename changes the structure hash (the list shows names)");
  await ver.createFolder({ name: "F" });
  const withFolder = (await ver.versions()).structure;
  await ver.move(v2.id, "F");
  assert.notEqual((await ver.versions()).structure, withFolder, "a move changes it too");
  await assert.rejects(ver.writeState("pg-00000000", state), error => error.status === 404);
  await assert.rejects(ver.writeState(v1.id, { version: 2 }), error => error.status === 422);
  const copy = await ver.duplicate(v1.id);
  assert.equal(copy.name, "Uno copy"); assert.equal(copy.folder, "");
  assert.equal((await ver.read(copy.id)).state.order[0], "z", "a copy has the same contents");
  assert.notEqual(copy.id, v1.id);
  // An import keeps the id and the date it is given, unless that id is taken.
  const kept = await ver.create({ name: "Imported", state, id: "pg-0a0b0c0d", createdAt: "2026-01-02T03:04:05.000Z", createdBy: "Dewi" });
  assert.deepEqual({ id: kept.id, createdAt: kept.createdAt, createdBy: kept.createdBy }, { id: "pg-0a0b0c0d", createdAt: "2026-01-02T03:04:05.000Z", createdBy: "Dewi" });
  assert.notEqual((await ver.create({ name: "Again", state, id: "pg-0a0b0c0d" })).id, "pg-0a0b0c0d", "a taken id gets a new one");
} finally {
  await rm(root, { recursive: true, force: true });
}
console.log("boards: store, folders, order, versions and conflicts");
