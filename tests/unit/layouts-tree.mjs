import assert from "node:assert/strict";
import { listRows, allFolders, dropProblem, within, renamedPath, parentOf, nameOf } from "../../client/layouts-tree.js";
import { middleParts } from "../../client/middle-ellipsis.js";

const item = (id, name, folder = "", createdBy = "Tio") => ({ id, name, folder, createdBy });
const items = [item("1", "Home refresh", ""), item("2", "Checkout", "Shop"), item("3", "Cart flow", "Shop/Cart"), item("4", "Pricing", "Marketing", "Dewi")];
const folders = ["Shop", "Shop/Cart", "Marketing", "Empty"];
const keys = rows => rows.map(row => `${"  ".repeat(row.depth)}${row.kind === "folder" ? row.name + "/" : row.item.name}`);

assert.deepEqual(parentOf("a/b"), "a"); assert.equal(parentOf("a"), ""); assert.equal(nameOf("a/b"), "b");
assert.deepEqual(keys(listRows({ items, folders })), ["Empty/", "Marketing/", "Shop/", "Home refresh"], "folded: folders first, then layouts");
assert.deepEqual(keys(listRows({ items, folders, open: new Set(["Shop"]) })), ["Empty/", "Marketing/", "Shop/", "  Cart/", "  Checkout", "Home refresh"]);
assert.deepEqual(keys(listRows({ items, folders, open: new Set(["Shop", "Shop/Cart"]) })), ["Empty/", "Marketing/", "Shop/", "  Cart/", "    Cart flow", "  Checkout", "Home refresh"]);
assert.equal(listRows({ items, folders }).find(row => row.path === "Empty").empty, true, "an empty folder says so");
assert.deepEqual(allFolders([item("9", "x", "A/B/C")], []).sort(), ["A", "A/B", "A/B/C"], "a layout's folders exist even when the server did not list them");

// Search: like the Add panel, letters in order. A layout shows the folders around it, open; a folder shows all it holds.
assert.deepEqual(keys(listRows({ items, folders, query: "cart" })), ["Shop/", "  Cart/", "    Cart flow"], "a folder match shows its content, and the way to it");
assert.deepEqual(keys(listRows({ items, folders, query: "chkt" })), ["Shop/", "  Checkout"], "skipped letters still match");
assert.deepEqual(keys(listRows({ items, folders, query: "shop" })), ["Shop/", "  Cart/", "    Cart flow", "  Checkout"], "a matching folder shows everything in it");
assert.deepEqual(keys(listRows({ items, folders, query: "dewi" })), ["Marketing/", "  Pricing"], "an author, as typed");
assert.deepEqual(keys(listRows({ items, folders, query: "zzz" })), []);
const hit = listRows({ items, folders, query: "chkt" }).find(row => row.kind === "layout");
assert.deepEqual(hit.range, [0, 8], "the matched span is given for marking");
assert.equal(listRows({ items, folders, query: "empty" })[0].range[1], 5);

assert.equal(dropProblem({ kind: "folder", path: "Shop" }, "Shop/Cart"), "inside");
assert.equal(dropProblem({ kind: "folder", path: "Shop" }, "Shop"), "inside");
assert.equal(dropProblem({ kind: "folder", path: "Shop/Cart" }, "Shop"), "same", "already there");
assert.equal(dropProblem({ kind: "folder", path: "Shop/Cart" }, ""), null);
assert.equal(dropProblem({ kind: "layout", folder: "Shop" }, "Shop"), "same");
assert.equal(dropProblem({ kind: "layout", folder: "Shop" }, ""), null);
assert.equal(dropProblem({ kind: "folder", path: "Shop" }, "Shopping"), null, "a name that only starts the same is another folder");
assert.deepEqual(within(["A/B", "A", "AB", "A/B/C"], "A"), ["A", "A/B", "A/B/C"]);
assert.equal(renamedPath("A/B/C", "A", "X"), "X/B/C"); assert.equal(renamedPath("AB", "A", "X"), "AB");

// Middle ellipsis: the start and the end stay.
const width = text => [...text].length * 10;
assert.deepEqual(middleParts("short", width, 100), { head: "short", tail: "" });
const cut = middleParts("Quarterly planning review", width, 120);
assert.ok(width(`${cut.head}…${cut.tail}`) <= 120 && width(`${cut.head}…${cut.tail}`) >= 100, "as much as fits");
assert.ok(cut.head.startsWith("Quar") && cut.tail.endsWith("view"), `kept both ends: ${cut.head}…${cut.tail}`);
assert.deepEqual(middleParts("abcdefgh", width, 10), { head: "", tail: "", ellipsis: true }, "nothing fits but the ellipsis");
assert.deepEqual(middleParts("", width, 0), { head: "", tail: "" });
console.log("layouts-tree: rows, search, drops, middle ellipsis");
