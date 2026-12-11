// Folders for pages (per kind, and the states of each page) and for canvases, as commands: what the Page Manager and the Canvas
// app do, and what an agent does with `desos do`.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { openCanvas } from "../../src/document/index.js";
import { main } from "../../src/cli.js";
import { createFolderFile, parseFolderFile, PAGE_FOLDERS_FORMAT, CANVAS_FOLDERS_FORMAT } from "../../src/folder-file.js";
import { createFolder } from "../../client/folder-tree.js";

const dir = await mkdtemp(path.join(tmpdir(), "desos-page-folders-"));
const page = (id, kind) => `{ id: "${id}", kind: "${kind}", title: "${id[0].toUpperCase()}${id.slice(1)}", src: "/${id}", x: 0, y: 0, width: 800, height: 600, preset: "custom" }`;
const recipe = title => `export default { title: ${JSON.stringify(title)}, steps: [] };\n`;
try {
  await mkdir(path.join(dir, "dev/canvas/states/login"), { recursive: true });
  await writeFile(path.join(dir, "dev/canvas/pages.js"), `export const pages = [${["home", "login", "pricing"].map(id => page(id, "production")).join(", ")}, ${["onboard-a", "onboard-b", "onboard-c", "onboard-d"].map(id => page(id, "prototype")).join(", ")}];\n`);
  for (const [name, title] of [["empty", "Empty"], ["wrong-password", "Wrong password"], ["locked", "Locked"], ["expired", "Expired"]]) await writeFile(path.join(dir, `dev/canvas/states/login/${name}.mjs`), recipe(title));
  const doc = await openCanvas({ root: dir, scan: false });
  const run = async commands => (await doc.apply(commands)).results;
  const file = () => readFile(path.join(dir, "dev/canvas/page-folders.json"), "utf8").then(JSON.parse);

  // Nothing is written until a folder is made; every page starts at the top of its kind.
  const [first] = await run([{ command: "pageFolder.list" }]);
  assert.deepEqual(first.production.items.map(item => [item.id, item.folder]), [["home", ""], ["login", ""], ["pricing", ""]]);
  assert.deepEqual(first.prototype.folders, []);
  assert.equal(first.production.items.find(item => item.id === "login").states, 4, "a page says how many states it has");
  assert.deepEqual(first.states.login.items.map(item => item.id), ["empty", "expired", "locked", "wrong-password"]);
  await assert.rejects(readFile(path.join(dir, "dev/canvas/page-folders.json")), "no file yet");

  // "4 prototypes in a new folder, with 2 folders inside holding 2 each" — one batch, no canvas needed.
  const made = await run([
    { command: "pageFolder.create", in: "prototype", path: "Onboarding/Variant A" },
    { command: "pageFolder.create", in: "prototype", path: "Onboarding/Variant B" },
    { command: "pageFolder.put", items: ["onboard-a", "onboard-b"], folder: "Onboarding/Variant A" },
    { command: "pageFolder.put", items: ["onboard-c", "onboard-d"], folder: "Onboarding/Variant B" },
  ]);
  assert.deepEqual(made.map(result => result.path ?? result.folder), ["Onboarding/Variant A", "Onboarding/Variant B", "Onboarding/Variant A", "Onboarding/Variant B"]);
  const saved = await file();
  assert.equal(saved.format, PAGE_FOLDERS_FORMAT); assert.equal(saved.version, 1);
  assert.deepEqual(saved.trees.prototype.folders, ["Onboarding", "Onboarding/Variant A", "Onboarding/Variant B"]);
  assert.deepEqual(saved.trees.prototype.place, { "onboard-a": "Onboarding/Variant A", "onboard-b": "Onboarding/Variant A", "onboard-c": "Onboarding/Variant B", "onboard-d": "Onboarding/Variant B" });
  assert.equal(saved.trees.production, undefined, "an untouched list is not written");
  const envelope = await doc.apply([{ command: "pageFolder.create", in: "production", path: "Kept" }]);
  assert.deepEqual([envelope.changed, envelope.written, "trees" in envelope.results[0]], [true, true, false], "a folder command says it wrote, without dumping every tree");
  assert.deepEqual([(await doc.apply([{ command: "pageFolder.list" }])).written], [false], "a list writes nothing");
  await assert.rejects(doc.apply([{ command: "pageFolder.delete", in: "production", path: "Kept" }], { dryRun: true }), /dry run cannot preview pageFolder\.delete/);
  // A batch is all or nothing: a refusal in command 2 puts back what command 1 wrote.
  const text = await readFile(path.join(dir, "dev/canvas/page-folders.json"), "utf8");
  await assert.rejects(run([{ command: "pageFolder.create", in: "production", path: "Lost" }, { command: "pageFolder.put", items: ["nope"], folder: "" }]), /not a page/);
  assert.equal(await readFile(path.join(dir, "dev/canvas/page-folders.json"), "utf8"), text, "the folder from command 1 is gone again");
  await run([{ command: "pageFolder.delete", in: "production", path: "Kept" }]);

  // A page never moves between production and prototype, and a page of one kind never goes in the other kind's folder.
  await assert.rejects(run([{ command: "pageFolder.put", items: ["home"], folder: "Onboarding", in: "prototype" }]), /production page; folders cannot move it to prototype/);
  await assert.rejects(run([{ command: "pageFolder.put", items: ["home"], folder: "Onboarding" }]), /no folder "Onboarding"/, "production has no such folder");
  await assert.rejects(run([{ command: "pageFolder.put", items: ["home", "onboard-a"], folder: "" }]), /different lists/);
  await assert.rejects(run([{ command: "pageFolder.put", items: ["nope"], folder: "" }]), /not a page in pages\.js/);
  await assert.rejects(run([{ command: "pageFolder.create", in: "everything", path: "x" }]), /"in" is "production", "prototype"/);
  await assert.rejects(run([{ command: "page.delete", id: "home" }]), /"page\.delete" is now "board\.delete"/, "and there is no command that deletes a page");

  // The states of one page: folders of their own. Items are "<page>/<name>" (or state:<page>/<name>).
  await run([{ command: "pageFolder.create", in: "states:login", path: "Error" },
    { command: "pageFolder.put", items: ["login/wrong-password", "state:login/locked", "login/expired"], folder: "Error" }]);
  const states = (await run([{ command: "pageFolder.list" }]))[0].states.login;
  assert.deepEqual(states.folders, ["Error"]);
  assert.deepEqual(states.items.map(item => `${item.folder}:${item.id}`), ["Error:expired", "Error:locked", "Error:wrong-password", ":empty"], "folders first");
  await assert.rejects(run([{ command: "pageFolder.put", items: ["login/empty"], folder: "Error", in: "production" }]), /belongs in "states:login"/);
  await assert.rejects(run([{ command: "pageFolder.create", in: "states:nope", path: "x" }]), /no page "nope"/);
  await run([{ command: "pageFolder.put", in: "states:login", items: ["empty"], folder: "Error" }, { command: "pageFolder.put", in: "states:login", items: ["empty"], folder: "" }]);
  await assert.rejects(run([{ command: "pageFolder.put", items: ["empty"], folder: "" }]), /"empty" is not a page/, "a bare name needs its page's list");

  // Rename, move, order and delete. Deleting a folder deletes no page: they move up.
  await run([{ command: "pageFolder.rename", in: "prototype", path: "Onboarding", name: "First run" }]);
  assert.equal((await file()).trees.prototype.place["onboard-c"], "First run/Variant B", "what a folder holds goes with it");
  await run([{ command: "pageFolder.order", in: "prototype", folder: "First run", keys: ["Variant B/", "Variant A/"] }]);
  const ordered = (await run([{ command: "pageFolder.list" }]))[0].prototype.items.map(item => item.id);
  assert.deepEqual(ordered, ["onboard-c", "onboard-d", "onboard-a", "onboard-b"], "the order is kept and listed");
  const deleted = (await run([{ command: "pageFolder.delete", in: "prototype", path: "First run/Variant A" }]))[0];
  assert.deepEqual(deleted.moved.items.sort(), ["onboard-a", "onboard-b"]);
  assert.equal((await file()).trees.prototype.place["onboard-a"], "First run", "they moved up one folder");
  await run([{ command: "pageFolder.move", in: "prototype", path: "First run/Variant B", parent: "" }]);
  assert.equal((await file()).trees.prototype.place["onboard-d"], "Variant B");

  // A page taken out of pages.js is forgotten on the next change; one put back starts at the top again.
  await writeFile(path.join(dir, "dev/canvas/pages.js"), `export const pages = [${["home", "login", "pricing"].map(id => page(id, "production")).join(", ")}, ${["onboard-a", "onboard-b", "onboard-c"].map(id => page(id, "prototype")).join(", ")}];\n`);
  const fresh = await openCanvas({ root: dir, scan: false });
  await fresh.apply([{ command: "pageFolder.create", in: "prototype", path: "Later" }]);
  assert.equal((await file()).trees.prototype.place["onboard-d"], undefined, "a gone page's place goes");

  // Two writers at once (the browser and an agent) both keep their change.
  const a = createFolderFile({ file: path.join(dir, "dev/canvas/page-folders.json"), format: PAGE_FOLDERS_FORMAT });
  const b = createFolderFile({ file: path.join(dir, "dev/canvas/page-folders.json"), format: PAGE_FOLDERS_FORMAT });
  await Promise.all([
    a.edit(trees => ({ trees: { ...trees, production: createFolder(trees.production, "From A").tree } })),
    b.edit(trees => ({ trees: { ...trees, production: createFolder(trees.production, "From B").tree } })),
  ]);
  assert.deepEqual((await file()).trees.production.folders.sort(), ["From A", "From B"]);

  // Canvases in folders.
  const cli = async (...argv) => { let out = "", err = ""; const code = await main([...argv, "--root", dir, "--no-scan"], { out: text => { out += text; }, err: text => { err += text; } }); return { code, json: out ? JSON.parse(out) : JSON.parse(err) }; };
  assert.equal((await cli("do", "canvasFolder.create", "--path", "Clients/Acme")).code, 0);
  const shop = await cli("do", "canvas.create", "--name", "Shop", "--folder", "Clients/Acme");
  assert.equal(shop.json.results[0].folder, "Clients/Acme", "a canvas can be made in a folder");
  assert.equal((await cli("do", "canvas.create", "--name", "Other", "--folder", "Nope")).code, 1, "not in a folder that does not exist");
  await cli("do", "canvas.create", "--name", "Blog");
  const listed = (await cli("do", "canvas.list")).json.results[0].canvases;
  assert.deepEqual(listed.map(canvas => [canvas.id, canvas.folder]), [["blog", ""], ["shop", "Clients/Acme"]]);
  const copy = (await cli("do", "canvas.duplicate", "--id", "shop")).json.results[0];
  assert.equal(copy.folder, "Clients/Acme", "a copy goes beside the original");
  assert.equal((await cli("do", "canvasFolder.put", "--items", '["blog"]', "--folder", "Clients")).code, 0);
  assert.deepEqual((await cli("do", "canvasFolder.list")).json.results[0].items.map(item => `${item.folder}:${item.id}`), ["Clients/Acme:shop", "Clients/Acme:shop-copy", "Clients:blog"]);
  await cli("do", "canvas.delete", "--id", "blog");
  await cli("do", "canvas.create", "--name", "Blog");
  assert.equal((await cli("do", "canvas.list")).json.results[0].canvases.find(canvas => canvas.id === "blog").folder, "", "a new canvas with an old id does not inherit the old folder");
  assert.equal((await cli("do", "canvasFolder.create", "--path", "Archive")).code, 0);
  assert.equal((await cli("do", "canvasFolder.move", "--path", "Archive", "--parent", "Clients")).code, 0);
  assert.equal((await cli("do", "canvasFolder.rename", "--path", "Clients/Archive", "--name", "Old")).code, 0);
  assert.deepEqual((await cli("do", "canvasFolder.order", "--folder", "Clients", "--keys", '["Old/", "Acme/"]')).json.results[0].order, ["Old/", "Acme/"]);
  assert.deepEqual((await cli("do", "canvasFolder.list")).json.results[0].folders, ["Clients", "Clients/Acme", "Clients/Old"]);
  await cli("do", "canvasFolder.delete", "--path", "Clients");
  assert.equal((await cli("do", "canvas.list")).json.results[0].canvases.find(canvas => canvas.id === "shop").folder, "Acme", "deleting a folder keeps the canvases");
  assert.equal(JSON.parse(await readFile(path.join(dir, "dev/canvas/canvases/.folders.json"), "utf8")).format, "desos-folders");

  // Undo and Redo on the home screen: a whole tree set back, refused when it changed since; a deleted canvas brought back.
  const treeNow = async () => JSON.parse(await readFile(path.join(dir, "dev/canvas/canvases/.folders.json"), "utf8")).trees.canvases;
  const before = await treeNow();
  await cli("do", "canvasFolder.create", "--path", "Undo me");
  const after = await treeNow();
  assert.equal((await cli("do", "canvasFolder.set", "--tree", JSON.stringify(before), "--expect", JSON.stringify(after))).code, 0, "undo sets the tree back");
  assert.deepEqual((await treeNow()).folders, before.folders);
  const refused = await cli("do", "canvasFolder.set", "--tree", JSON.stringify(after), "--expect", JSON.stringify(after));
  assert.equal(refused.code, 1, "a tree that changed since is never written over");
  assert.match(JSON.stringify(refused.json), /changed since then/);
  assert.equal((await cli("do", "canvasFolder.set", "--tree", JSON.stringify(after), "--expect", JSON.stringify({ ...before, order: { ...before.order } }))).code, 0, "the same tree written in another key order is the same tree");
  const pagesBefore = (await file()).trees.production;
  await run([{ command: "pageFolder.create", in: "production", path: "Temp" }]);
  await run([{ command: "pageFolder.set", in: "production", tree: pagesBefore, expect: (await file()).trees.production }]);
  assert.deepEqual((await file()).trees.production.folders, pagesBefore.folders, "pageFolder.set too");
  await assert.rejects(() => run([{ command: "pageFolder.set", in: "production", tree: pagesBefore, expect: { folders: ["Nope"] } }]), /changed since then/);
  const gone = (await cli("do", "canvas.delete", "--id", "shop")).json.results[0];
  assert.equal(gone.folder, "Acme", "a delete says where the canvas was");
  assert.match(gone.restore, /^shop~[a-f0-9]{8}$/);
  assert.equal(await readFile(path.join(dir, "dev/canvas/canvases/.trash/.gitignore"), "utf8"), "*\n", "the trash keeps itself out of git");
  assert.ok(!(await cli("do", "canvas.list")).json.results[0].canvases.some(canvas => canvas.id === "shop"), "a deleted canvas is not listed");
  const back = (await cli("do", "canvas.restore", "--restore", gone.restore, "--folder", gone.folder)).json.results[0];
  assert.deepEqual([back.id, back.name, back.folder], ["shop", "Shop", "Acme"], "it comes back, in its folder");
  assert.equal((await cli("do", "canvas.restore", "--restore", gone.restore)).code, 1, "only once");
  const again = (await cli("do", "canvas.delete", "--id", "shop")).json.results[0];
  await cli("do", "canvas.create", "--name", "Shop");
  assert.match(JSON.stringify((await cli("do", "canvas.restore", "--restore", again.restore)).json), /exists again/, "never over a canvas with the same id");
  // A folder file written before the rename (format tio-canvas-*) is still read; a file of another format is not.
  const tree = { folders: ["A"], place: { home: "A" }, order: {} };
  assert.deepEqual(Object.keys(parseFolderFile(JSON.stringify({ format: "tio-canvas-page-folders", version: 1, trees: { production: tree } }), PAGE_FOLDERS_FORMAT)), ["production"]);
  assert.deepEqual(Object.keys(parseFolderFile(JSON.stringify({ format: "tio-canvas-folders", version: 1, trees: { canvases: tree } }), CANVAS_FOLDERS_FORMAT)), ["canvases"]);
  assert.deepEqual(parseFolderFile(JSON.stringify({ format: "tio-canvas-folders", version: 1, trees: { canvases: tree } }), PAGE_FOLDERS_FORMAT), {});
} finally {
  await rm(dir, { recursive: true, force: true });
}
console.log("PASS page folders: per kind, states of a page, nested batch, no kind change, rename/move/order/delete, forgotten pages, two writers, canvas folders, undo by set, delete and restore");
