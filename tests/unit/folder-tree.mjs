import assert from "node:assert/strict";
import {
  emptyTree, cleanTree, createFolder, renameFolder, moveFolder, removeFolder, putItems, setOrder, forgetItems,
  kidsOf, keyOfKid, searchTree, outlineRows, folderOf, cleanFolderName, FolderError, pathLabel,
} from "../../client/folder-tree.js";

const items = [{ id: "home", title: "Home" }, { id: "login", title: "Sign in" }, { id: "signup", title: "Sign up" }, { id: "cart", title: "Cart" }];
const lines = (tree, list = items) => outlineRows(tree, list, { open: new Set(tree.folders) }).map(row => `${"  ".repeat(row.depth)}${row.kind === "folder" ? `${row.name}/` : row.item.id}`);

// Names
assert.equal(cleanFolderName("  Auth / flows \n"), "Auth flows", "a slash and line breaks cannot be in a name");
assert.equal(cleanFolderName("Error states"), "Error states", "spaces are kept (these folders are not on disk)");
assert.throws(() => createFolder(emptyTree(), "   "), FolderError);

// Making folders: nested, as deep as wanted, parents made on the way, a taken name gets a number.
let tree = createFolder(emptyTree(), "Auth").tree;
tree = createFolder(tree, "Auth/Login/Errors").tree;
assert.deepEqual(tree.folders, ["Auth", "Auth/Login", "Auth/Login/Errors"]);
const again = createFolder(tree, "auth");
assert.equal(again.path, "auth 2", "a name taken (whatever its letter case) gets a number");
assert.throws(() => createFolder(tree, "Auth", { exact: true }), /already there/);
const deep = Array.from({ length: 40 }, (_, index) => `L${index}`).join("/");
assert.equal(createFolder(tree, deep).tree.folders.length, 43, "no depth limit");

// Putting items in folders, and the order.
tree = putItems(tree, ["login", "signup"], "Auth/Login").tree;
assert.equal(folderOf(tree, "login"), "Auth/Login");
assert.equal(folderOf(tree, "home"), "", "an item not placed is at the top");
assert.deepEqual(lines(tree), ["Auth/", "  Login/", "    Errors/", "    login", "    signup", "home", "cart"], "folders first, then items in list order");
tree = putItems(tree, ["signup"], "Auth/Login", { before: "login" }).tree;
assert.deepEqual(kidsOf(tree, items, "Auth/Login").map(keyOfKid), ["signup", "Errors/", "login"], "before puts it in front of that key");
tree = setOrder(tree, "", ["cart", "Auth/", "home"]).tree;
assert.deepEqual(kidsOf(tree, items, "").map(keyOfKid), ["cart", "Auth/", "home"]);
assert.throws(() => putItems(tree, ["nope"], "Auth", { known: new Set(items.map(item => item.id)) }), /not here/);
assert.throws(() => putItems(tree, ["home"], "Nowhere"), /no folder/);
assert.equal(folderOf(putItems(tree, ["login"], "").tree, "login"), "", "back to the top");

// Renaming and moving
assert.throws(() => renameFolder(createFolder(tree, "Shop").tree, "Shop", "auth"), /already there/, "a clash (any letter case) is refused");
const renamed = renameFolder(tree, "Auth", "Account");
assert.equal(renamed.path, "Account");
assert.equal(folderOf(renamed.tree, "login"), "Account/Login", "what it holds goes with it");
assert.deepEqual(kidsOf(renamed.tree, items, "").map(keyOfKid), ["cart", "Account/", "home"], "its place in the order is kept");
assert.throws(() => moveFolder(tree, "Auth", "Auth/Login"), /inside itself/);
const moved = moveFolder(tree, "Auth/Login", "");
assert.equal(folderOf(moved.tree, "signup"), "Login");
assert.ok(!moved.tree.folders.includes("Auth/Login") && moved.tree.folders.includes("Login/Errors"));

// Deleting a folder keeps what it holds: it moves up, where the folder was, and a clashing name gets a number.
let clash = createFolder(tree, "Errors").tree;
clash = setOrder(clash, "Auth", ["Login/"]).tree;
clash = setOrder(clash, "Auth/Login", ["login", "Errors/", "signup"]).tree;
const removed = removeFolder(clash, "Auth/Login");
assert.equal(folderOf(removed.tree, "login"), "Auth");
assert.ok(removed.tree.folders.includes("Auth/Errors"), "a folder inside moves up");
assert.deepEqual(kidsOf(removed.tree, items, "Auth").map(keyOfKid), ["login", "Errors/", "signup"], "in the order it had inside, where the folder was");
const top = removeFolder(clash, "Auth");
assert.ok(top.tree.folders.includes("Login") && top.tree.folders.includes("Errors"), "folders keep their names at the top when they can");
const twice = removeFolder(createFolder(createFolder(emptyTree(), "A/Errors").tree, "Errors").tree, "A");
assert.ok(twice.tree.folders.includes("Errors 2"), "Errors was taken at the top, so it is Errors 2");
assert.throws(() => removeFolder(tree, ""), /top/);

// Forgetting items that are gone (a page removed from pages.js)
const forgot = forgetItems(tree, ["home", "login"]);
assert.equal(forgot.place.signup, undefined, "a gone item's place goes");
assert.ok(forgot.folders.includes("Auth/Login"), "folders stay");

// Search: a folder that matches brings everything in it (at any depth) whether or not that matches; items by title.
const found = searchTree(tree, items, "auth").map(hit => hit.kind === "folder" ? `${hit.path}/` : `${hit.item.id}@${hit.folder}`);
assert.deepEqual(found, ["Auth/", "Auth/Login/", "signup@Auth/Login", "Auth/Login/Errors/", "login@Auth/Login"], "in tree order");
assert.deepEqual(searchTree(tree, items, "sgn").map(hit => hit.item?.id), ["signup", "login"], "skipped letters still match");
assert.deepEqual(searchTree(tree, items, "  "), []);
// The outline: a match shows the folders around it, open; a folder match shows all of it.
const outline = query => outlineRows(tree, items, { query }).map(row => `${"  ".repeat(row.depth)}${row.kind === "folder" ? `${row.name}/` : row.item.id}`);
assert.deepEqual(outline("cart"), ["cart"]);
assert.deepEqual(outline("sign up"), ["Auth/", "  Login/", "    signup"], "the way to a match is shown, unfolded");
assert.deepEqual(outline("login"), ["Auth/", "  Login/", "    signup", "    Errors/", "    login"], "a matching folder shows everything in it");
assert.deepEqual(outlineRows(tree, items).map(row => row.kind === "folder" ? row.path : row.item.id), ["cart", "Auth", "home"], "folded without a query");
assert.equal(outlineRows(tree, items).find(row => row.path === "Auth").count, 1, "a folder says how much it holds");
assert.equal(pathLabel("Auth/Login"), "Auth / Login");

// A damaged or hand-edited tree never breaks the list.
assert.deepEqual(cleanTree({ folders: ["a//b", "", 3, "ok"], place: { x: "ghost/deeper", "y/": "ok", z: "" }, order: { ok: ["x", "x", 4], nowhere: ["x"] } }),
  { folders: ["ghost", "ghost/deeper", "ok"], place: { x: "ghost/deeper" }, order: { ok: ["x"] } });
assert.deepEqual(cleanTree(null), emptyTree());
console.log("PASS folder tree: names, nested folders with no depth limit, put, order, rename, move, delete keeps contents, forget, search, outline, damaged trees");
