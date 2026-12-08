import assert from "node:assert/strict";
import { listRows, customKids, orderKey, nextSort, cleanSort, isDefaultSort, allFolders, dropProblem, within, renamedPath, parentOf, nameOf } from "../../client/layouts-tree.js";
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
// Sorting: by column, either way; folders stay first; a layout with no value goes last.
const dated = [
  { id: "a", name: "Beta", folder: "", createdBy: "Dewi", createdAt: "2026-12-01T10:00:00Z", screens: 3, sections: 1 },
  { id: "b", name: "alpha", folder: "", createdBy: "", createdAt: "", screens: 9, sections: 0 },
  { id: "c", name: "Gamma", folder: "", createdBy: "Tio", createdAt: "2026-12-05T10:00:00Z", screens: 3, sections: 2 },
];
const names = sort => listRows({ items: dated, folders: ["Z"], sort }).map(row => row.kind === "folder" ? "Z/" : row.item.name);
assert.deepEqual(names({ key: "name", dir: "asc" }), ["Z/", "alpha", "Beta", "Gamma"]);
assert.deepEqual(names({ key: "name", dir: "desc" }), ["Z/", "Gamma", "Beta", "alpha"]);
assert.deepEqual(names({ key: "created", dir: "asc" }), ["Z/", "Beta", "Gamma", "alpha"], "no date goes last");
assert.deepEqual(names({ key: "created", dir: "desc" }), ["Z/", "Gamma", "Beta", "alpha"], "and last again the other way");
assert.deepEqual(names({ key: "author", dir: "asc" }), ["Z/", "Beta", "Gamma", "alpha"]);
assert.deepEqual(names({ key: "screens", dir: "desc" }), ["Z/", "alpha", "Beta", "Gamma"], "ties go by name");
assert.deepEqual(names({ key: "sections", dir: "asc" }), ["Z/", "alpha", "Beta", "Gamma"]);
assert.deepEqual(nextSort({ key: "name", dir: "asc" }, "name"), { key: "name", dir: "desc" });
assert.deepEqual(nextSort({ key: "name", dir: "desc" }, "name"), { key: "custom", dir: "asc" }, "a third press is custom again");
assert.deepEqual(nextSort({ key: "created", dir: "desc" }, "created"), { key: "custom", dir: "asc" });
assert.deepEqual(nextSort({ key: "custom", dir: "asc" }, "name"), { key: "name", dir: "asc" });
assert.deepEqual(nextSort({ key: "created", dir: "asc" }, "created"), { key: "created", dir: "desc" });
assert.deepEqual(nextSort({ key: "name", dir: "desc" }, "created"), { key: "created", dir: "asc" });
assert.deepEqual(cleanSort({ key: "bogus", dir: "asc" }), { key: "custom", dir: "asc" });
assert.equal(isDefaultSort({ key: "custom", dir: "asc" }), true); assert.equal(isDefaultSort({ key: "name", dir: "asc" }), false);
// Custom order: what the order lists first, as listed, files and folders mixed; the rest after, folders then newest layouts.
const mixed = [
  { id: "lay-00000001", name: "Old", folder: "", createdAt: "2026-01-01T00:00:00Z" },
  { id: "lay-00000002", name: "New", folder: "", createdAt: "2026-12-01T00:00:00Z" },
  { id: "lay-00000003", name: "Inner", folder: "B", createdAt: "2026-12-01T00:00:00Z" },
];
const flat = order => listRows({ items: mixed, folders: ["A", "B"], order }).map(row => row.kind === "folder" ? row.name + "/" : row.item.name);
assert.deepEqual(flat({}), ["A/", "B/", "New", "Old"], "no order: folders by name, then newest layouts");
assert.deepEqual(flat({ "": ["lay-00000001", "B/", "lay-00000002", "A/"] }), ["Old", "B/", "New", "A/"], "files and folders mixed, as listed");
assert.deepEqual(flat({ "": ["lay-00000002", "gone/", "lay-99999999"] }), ["New", "A/", "B/", "Old"], "gone entries are ignored; the rest follow");
assert.deepEqual(flat({ "": ["B/"] }), ["B/", "A/", "New", "Old"], "a partial order puts the rest after");
assert.deepEqual(customKids({ items: mixed, folders: ["A", "B"], order: { B: ["lay-00000003"] } }, "B").map(kid => orderKey(kid)), ["lay-00000003"]);
assert.deepEqual(listRows({ items: mixed, folders: ["A", "B"], order: { "": ["lay-00000001"] }, sort: { key: "name", dir: "asc" } }).map(row => row.kind === "folder" ? row.name + "/" : row.item.name), ["A/", "B/", "New", "Old"], "a column sort ignores the custom order");
console.log("layouts-tree: rows, search, drops, middle ellipsis");
