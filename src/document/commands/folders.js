// Folders for the project's pages and for its canvases: the home screen's Page Manager and Canvas apps, as commands. Like the
// board and canvas commands, these act on a file at once (dev/canvas/page-folders.json, <canvases>/.folders.json), not with the
// rest of the batch. A folder is only a name: putting a page, a state or a canvas in one never changes it, its id or its file.
//
// Pages are sorted per kind ("production" and "prototype"); the states of a page are sorted in a tree of that page
// ("states:<page id>"). Nothing here deletes a page or moves one between production and prototype: pages.js says that.
import {
  FolderError, cleanTree, treeKey, createFolder, renameFolder, moveFolder, removeFolder, putItems, setOrder, forgetItems, folderOf, kidsOf, keyOfKid,
} from "../../../client/folder-tree.js";
import { parseStateId } from "../../../client/state/names.js";
import { DocumentError } from "../format.js";
import { command } from "./define.js";

const KINDS = ["production", "prototype"];
export const guard = async work => {
  try { return await work(); } catch (error) { if (error instanceof FolderError) throw new DocumentError(error.message); throw error; }
};
const pageStore = ctx => { if (!ctx.pageFolders) throw new DocumentError("Page folders are not available here."); return ctx.pageFolders; };
const canvasStore = ctx => { if (!ctx.canvasFolders || !ctx.canvases) throw new DocumentError("Canvas folders are not available here."); return ctx.canvasFolders; };
const pagesOf = ctx => ctx.model.project.screens ?? [];
const statesOf = ctx => (ctx.model.project.states ?? []).filter(state => !state.error);

/** The items of a tree, in the order the project lists them: [{ id, title }]. */
function itemsOf(ctx, tree) {
  if (KINDS.includes(tree)) return pagesOf(ctx).filter(page => page.kind === tree).map(page => ({ id: page.id, title: page.title }));
  const page = tree.slice("states:".length);
  return statesOf(ctx).filter(state => state.page === page).map(state => ({ id: state.name, title: state.title ?? state.name }));
}

/** Which tree `in` names: "production", "prototype", or "states:<page id>" (the states of one page). */
function treeNamed(ctx, value) {
  if (KINDS.includes(value)) return value;
  if (typeof value === "string" && value.startsWith("states:")) {
    const page = value.slice("states:".length);
    if (!pagesOf(ctx).some(item => item.id === page)) throw new DocumentError(`There is no page "${page}" in pages.js, so it has no states to sort.`);
    return value;
  }
  throw new DocumentError(`"in" is "production", "prototype", or "states:<page id>" for the states of one page; "${value}" is none of them.`);
}

/**
 * The tree some items belong to, and their ids in it. A page id is in the tree of its kind; a state ("<page>/<name>" or
 * "state:<page>/<name>", or just "<name>" when `wanted` is that page's "states:<page>") is in its page's states tree. All of
 * them must be in one tree.
 */
function itemsTree(ctx, items, wanted) {
  const resolved = items.map(item => {
    if (typeof item !== "string" || !item) throw new DocumentError("Each item is a page id, or a state as \"<page>/<name>\".");
    const page = pagesOf(ctx).find(entry => entry.id === item);
    if (page) return { tree: page.kind, id: page.id, label: `page "${page.id}"` };
    // In the states list of one page, a state may be named by its name alone.
    const inPage = typeof wanted === "string" && wanted.startsWith("states:") && !item.includes("/") && !item.startsWith("state:") ? wanted.slice("states:".length) : null;
    const state = parseStateId(item.startsWith("state:") ? item : `state:${inPage ? `${inPage}/${item}` : item}`);
    if (state && statesOf(ctx).some(entry => entry.page === state.page && entry.name === state.name)) return { tree: `states:${state.page}`, id: state.name, label: `state "${state.page}/${state.name}"` };
    throw new DocumentError(`"${item}" is not a page in pages.js or a state of one. page.list and \`desos state list\` list them.`);
  });
  const trees = [...new Set(resolved.map(item => item.tree))];
  if (trees.length > 1) throw new DocumentError(`These items are in different lists (${trees.join(", ")}); move the ones of each list on their own. A page never moves between production and prototype.`);
  if (wanted !== undefined && treeNamed(ctx, wanted) !== trees[0]) {
    const first = resolved[0];
    throw new DocumentError(KINDS.includes(wanted) && KINDS.includes(trees[0])
      ? `${first.label} is a ${trees[0]} page; folders cannot move it to ${wanted}. Only an edit of pages.js changes a page's kind.`
      : `${first.label} belongs in "${trees[0]}", not "${wanted}".`);
  }
  return { tree: trees[0], ids: resolved.map(item => item.id) };
}

/** One tree as plain data: its folders and order, and its items with the folder each is in, in the order the tree shows. */
export function describeTree(tree, items) {
  const listed = [];
  const walk = parent => { for (const kid of kidsOf(tree, items, parent)) { if (kid.kind === "folder") walk(kid.path); else listed.push({ ...kid.item, folder: parent }); } };
  walk("");
  return { folders: tree.folders, order: tree.order, items: listed };
}

/** Edits one tree, after forgetting items the project no longer has. */
export const editTree = (ctx, store, name, items, change) => guard(() => store.edit(trees => {
  const before = cleanTree(trees[name]);
  const result = change(Object.keys(before.place).length ? forgetItems(before, items.map(item => item.id)) : before);
  return { ...result, trees: { ...trees, [name]: result.tree } };
}));
export const answer = ({ tree, trees, hash, ...rest }, extra = {}) => ({ ...rest, ...extra });

/**
 * Sets a whole tree at once, as it was before (what Undo and Redo on the home screen do). With `expect`, refuses unless the
 * tree is exactly that now, so a change someone made since is never written over. Items the list no longer has are left out.
 */
export const setTree = (ctx, store, name, items, args) => guard(() => store.edit(trees => {
  const ids = items.map(item => item.id);
  const now = forgetItems(trees[name], ids);
  if (args.expect !== undefined && treeKey(now) !== treeKey(forgetItems(args.expect, ids))) throw new FolderError("These folders changed since then (someone or an agent changed them), so this step cannot be undone or redone. Nothing was changed.");
  const tree = forgetItems(args.tree, ids);
  return { tree, trees: { ...trees, [name]: tree } };
})).then(({ tree }) => ({ folders: tree.folders.length, items: Object.keys(tree.place).length }));
export const treeArgs = {
  tree: { type: "object", required: true, description: "the whole tree: { folders: [paths], place: { itemId: folder }, order: { folder: [keys] } }, as pageFolder.list / canvasFolder.list give folders and order" },
  expect: { type: "object", description: "the tree as it must be now; refused when it is not" },
};

const inArg = { type: "string", required: true, description: "which list: \"production\", \"prototype\", or \"states:<page id>\" for the states of one page" };
export const pathArg = description => ({ type: "string", required: true, description });

const pageCommands = [
  command({
    name: "pageFolder.list",
    summary: "Lists the project's pages in their folders, as the Page Manager shows them: production and prototype, each with its folders and its pages (with the folder each is in), and for every page with states, its states in their own folders.",
    ui: "Page Manager on the home screen", returns: "{ production, prototype, states: { <page id>: { folders, order, items } } }",
    async run(ctx) {
      const { trees } = await pageStore(ctx).read();
      const out = {};
      for (const kind of KINDS) {
        const items = itemsOf(ctx, kind).map(item => ({ ...item, states: statesOf(ctx).filter(state => state.page === item.id).length }));
        out[kind] = describeTree(cleanTree(trees[kind]), items);
      }
      out.states = {};
      for (const page of pagesOf(ctx)) {
        const items = itemsOf(ctx, `states:${page.id}`);
        if (items.length) out.states[page.id] = describeTree(cleanTree(trees[`states:${page.id}`]), items);
      }
      return out;
    },
  }),
  command({
    name: "pageFolder.create",
    summary: "Makes a folder of pages (or of one page's states). The path may name folders that do not exist yet, which are made too (\"Onboarding/Step A\"); folders go as deep as you like. A name that is taken there gets a number unless `exact`.",
    ui: "New folder in the Page Manager",
    args: { in: inArg, path: pathArg("the folder to make, names joined by \"/\" (\"Auth/Login\")"), exact: { type: "boolean", description: "refuse a name that is taken instead of numbering it" } },
    returns: "{ in, path }",
    run: (ctx, args) => { const name = treeNamed(ctx, args.in); return editTree(ctx, pageStore(ctx), name, itemsOf(ctx, name), tree => createFolder(tree, args.path, { exact: args.exact === true })).then(result => answer(result, { in: name })); },
  }),
  command({
    name: "pageFolder.rename",
    summary: "Renames a folder of pages; what it holds goes with it.",
    ui: "Right-click a folder in the Page Manager, Rename",
    args: { in: inArg, path: pathArg("the folder"), name: { type: "string", required: true } },
    returns: "{ in, path }",
    run: (ctx, args) => { const name = treeNamed(ctx, args.in); return editTree(ctx, pageStore(ctx), name, itemsOf(ctx, name), tree => renameFolder(tree, args.path, args.name)).then(result => answer(result, { in: name })); },
  }),
  command({
    name: "pageFolder.move",
    summary: "Moves a folder of pages, with everything in it, into another folder (\"\" is the top) of the same list.",
    ui: "Drag a folder onto a folder in the Page Manager, or Move to",
    args: { in: inArg, path: pathArg("the folder to move"), parent: { type: "string", required: true, description: "the folder it goes into; \"\" is the top" }, before: { type: "string", description: "put it right before this entry (a page id, or a folder name and \"/\"); \"\" puts it last" } },
    returns: "{ in, path }",
    run: (ctx, args) => { const name = treeNamed(ctx, args.in); return editTree(ctx, pageStore(ctx), name, itemsOf(ctx, name), tree => moveFolder(tree, args.path, args.parent, { before: args.before ?? null })).then(result => answer(result, { in: name })); },
  }),
  command({
    name: "pageFolder.delete",
    summary: "Deletes a folder of pages. No page or state is deleted: what the folder holds moves up into the folder it was in.",
    ui: "Right-click a folder in the Page Manager, Delete folder",
    args: { in: inArg, path: pathArg("the folder to delete") },
    returns: "{ in, parent, moved: { items, folders } }",
    run: (ctx, args) => { const name = treeNamed(ctx, args.in); return editTree(ctx, pageStore(ctx), name, itemsOf(ctx, name), tree => removeFolder(tree, args.path)).then(result => answer(result, { in: name })); },
  }),
  command({
    name: "pageFolder.put",
    summary: "Puts pages, or states of one page, into a folder of their list (\"\" is the top). A page stays in its own kind: a production page goes in a production folder, a prototype in a prototype folder.",
    ui: "Drag pages onto a folder in the Page Manager, or right-click, Move to",
    args: {
      items: { type: "array", required: true, description: "page ids, or states as \"<page>/<name>\" (the name alone with in \"states:<page>\"); all from one list" },
      folder: { type: "string", required: true, description: "the folder; \"\" is the top" },
      in: { type: "string", description: "the list, to check it (worked out from the items when left out)" },
      before: { type: "string", description: "put them right before this entry (an id, or a folder name and \"/\"); \"\" puts them last" },
    },
    returns: "{ in, folder, items }",
    run(ctx, args) {
      const { tree: name, ids } = itemsTree(ctx, args.items, args.in);
      const items = itemsOf(ctx, name);
      return editTree(ctx, pageStore(ctx), name, items, tree => putItems(tree, ids, args.folder, { before: args.before ?? null, known: new Set(items.map(item => item.id)) })).then(result => answer(result, { in: name, folder: args.folder, items: ids }));
    },
  }),
  command({
    name: "pageFolder.order",
    summary: "Sets the order of what is in one folder of a list: page ids (or state names, in a states list) and folder names ending in \"/\". An empty list goes back to the default order.",
    ui: "Drag rows in the Page Manager",
    args: { in: inArg, folder: { type: "string", default: "" }, keys: { type: "array", required: true } },
    returns: "{ in, folder, order }",
    run: (ctx, args) => { const name = treeNamed(ctx, args.in); return editTree(ctx, pageStore(ctx), name, itemsOf(ctx, name), tree => setOrder(tree, args.folder, args.keys)).then(result => answer(result, { in: name, folder: args.folder, order: result.tree.order[args.folder] ?? [] })); },
  }),
  command({
    name: "pageFolder.set",
    summary: "Sets every folder of one list at once: which folders there are, which page or state is in which, and the order. Undo and Redo in the Page Manager do this; with `expect`, it refuses when the folders changed since.",
    ui: "Command-Z or Command-Shift-Z in the Page Manager",
    args: { in: inArg, ...treeArgs },
    returns: "{ in, folders, items }",
    run: (ctx, args) => { const name = treeNamed(ctx, args.in); return setTree(ctx, pageStore(ctx), name, itemsOf(ctx, name), args).then(result => ({ in: name, ...result })); },
  }),
];

// ---- Canvases ----
const CANVASES = "canvases";
const canvasItems = async ctx => (await ctx.canvases.list()).map(canvas => ({ id: canvas.id, title: canvas.name }));
const editCanvases = async (ctx, change) => editTree(ctx, canvasStore(ctx), CANVASES, await canvasItems(ctx), change);

const canvasCommands = [
  command({
    name: "canvasFolder.list",
    summary: "Lists the canvases in their folders, as the Canvas app on the home screen shows them.",
    ui: "Canvas on the home screen", returns: "{ folders, order, items: [{ id, title, folder }] }",
    async run(ctx) { const { trees } = await canvasStore(ctx).read(); return describeTree(cleanTree(trees[CANVASES]), await canvasItems(ctx)); },
  }),
  command({
    name: "canvasFolder.create",
    summary: "Makes a folder of canvases; the path may name folders that do not exist yet. A name that is taken gets a number unless `exact`.",
    ui: "New folder in the Canvas app",
    args: { path: pathArg("the folder to make, names joined by \"/\""), exact: { type: "boolean" } }, returns: "{ path }",
    run: (ctx, args) => editCanvases(ctx, tree => createFolder(tree, args.path, { exact: args.exact === true })).then(answer),
  }),
  command({
    name: "canvasFolder.rename", summary: "Renames a folder of canvases.", ui: "Right-click a folder in the Canvas app, Rename",
    args: { path: pathArg("the folder"), name: { type: "string", required: true } }, returns: "{ path }",
    run: (ctx, args) => editCanvases(ctx, tree => renameFolder(tree, args.path, args.name)).then(answer),
  }),
  command({
    name: "canvasFolder.move", summary: "Moves a folder of canvases, with everything in it, into another folder (\"\" is the top).", ui: "Drag a folder onto a folder in the Canvas app, or Move to",
    args: { path: pathArg("the folder to move"), parent: { type: "string", required: true }, before: { type: "string" } }, returns: "{ path }",
    run: (ctx, args) => editCanvases(ctx, tree => moveFolder(tree, args.path, args.parent, { before: args.before ?? null })).then(answer),
  }),
  command({
    name: "canvasFolder.delete", summary: "Deletes a folder of canvases. No canvas is deleted: what the folder holds moves up into the folder it was in.", ui: "Right-click a folder in the Canvas app, Delete folder",
    args: { path: pathArg("the folder to delete") }, returns: "{ parent, moved: { items, folders } }",
    run: (ctx, args) => editCanvases(ctx, tree => removeFolder(tree, args.path)).then(answer),
  }),
  command({
    name: "canvasFolder.put", summary: "Puts canvases into a folder (\"\" is the top).", ui: "Drag canvases onto a folder in the Canvas app, or right-click, Move to",
    args: { items: { type: "array", required: true, description: "canvas ids" }, folder: { type: "string", required: true }, before: { type: "string" } }, returns: "{ folder, items }",
    async run(ctx, args) {
      const items = await canvasItems(ctx);
      return editTree(ctx, canvasStore(ctx), CANVASES, items, tree => putItems(tree, args.items, args.folder, { before: args.before ?? null, known: new Set(items.map(item => item.id)) })).then(result => answer(result, { folder: args.folder, items: args.items }));
    },
  }),
  command({
    name: "canvasFolder.order", summary: "Sets the order of what is in one folder of canvases: canvas ids and folder names ending in \"/\".", ui: "Drag rows in the Canvas app",
    args: { folder: { type: "string", default: "" }, keys: { type: "array", required: true } }, returns: "{ folder, order }",
    run: (ctx, args) => editCanvases(ctx, tree => setOrder(tree, args.folder, args.keys)).then(result => answer(result, { folder: args.folder, order: result.tree.order[args.folder] ?? [] })),
  }),
  command({
    name: "canvasFolder.set", summary: "Sets every folder of canvases at once: which folders there are, which canvas is in which, and the order. Undo and Redo in the Canvas app do this; with `expect`, it refuses when the folders changed since.", ui: "Command-Z or Command-Shift-Z in the Canvas app",
    args: treeArgs, returns: "{ folders, items }",
    async run(ctx, args) { return setTree(ctx, canvasStore(ctx), CANVASES, await canvasItems(ctx), args); },
  }),
];

export default [...pageCommands, ...canvasCommands];
export { folderOf, KINDS as PAGE_KINDS };
