// The project's components: the home screen's Component Manager folders, and where each component is used, as commands.
// Folders work like the folders of pages (./folders.js), with one list per component group (the groups of the Components tab
// and of the Component Manager) in dev/canvas/component-folders.json. A folder is only a name: nothing here changes a
// component, its id or its group. The group comes from its source (or from pages.js).
import { cleanTree, createFolder, renameFolder, moveFolder, removeFolder, putItems, setOrder } from "../../../client/folder-tree.js";
import { DocumentError } from "../format.js";
import { command } from "./define.js";
import { editTree, setTree, describeTree, answer, treeArgs, pathArg } from "./folders.js";

const componentsOf = ctx => ctx.model.project.components ?? [];
const groupOf = component => component.group ?? "Components";
const itemsOf = ctx => componentsOf(ctx).map(component => ({ id: component.id, title: component.title }));
const store = ctx => { if (!ctx.componentFolders) throw new DocumentError("Component folders are not available here."); return ctx.componentFolders; };

/** A group's name. A host may show groups of its own, so any name is a list; `in` is the group as the Component Manager shows it. */
function groupNamed(value) {
  if (typeof value !== "string" || !value.trim()) throw new DocumentError("\"in\" is the component group, as the Component Manager and component.list show it.");
  return value;
}
const edit = (ctx, args, change) => {
  const name = groupNamed(args.in);
  return editTree(ctx, store(ctx), name, itemsOf(ctx), change).then(result => answer(result, { in: name }));
};

/** The components some ids name, and the one group they are moved in. */
function itemsGroup(ctx, items, wanted, shown) {
  const found = items.map(item => {
    const id = typeof item === "string" ? item.replace(/^component:/, "") : "";
    const component = componentsOf(ctx).find(entry => entry.id === id);
    if (!component) throw new DocumentError(`"${item}" is not a component of this project. component.list lists them.`);
    return component;
  });
  const groups = [...new Set(found.map(groupOf))];
  if (wanted !== undefined) {
    const name = groupNamed(wanted);
    // A group desOS knows takes only its own components; a group only the host knows cannot be checked. A host may also
    // group differently under the same names (in project.js, which only its server makes): then the screen is right.
    const stranger = !shown && componentsOf(ctx).some(component => groupOf(component) === name) && found.find(component => groupOf(component) !== name);
    if (stranger) throw new DocumentError(`Component "${stranger.id}" is in "${groupOf(stranger)}", not "${name}". A component stays in its own group; that comes from its source.`);
    return { name, ids: found.map(component => component.id) };
  }
  if (groups.length > 1) throw new DocumentError(`These components are in different groups (${groups.join(", ")}); move the ones of each group on their own.`);
  return { name: groups[0], ids: found.map(component => component.id) };
}

const inArg = { type: "string", required: true, description: "the component group (the Component Manager's sidebar; component.list shows them)" };

export default [
  command({
    name: "component.list",
    summary: "Lists the project's components by group, as the Component Manager shows them: each group with its folders and its components (with the folder each is in).",
    ui: "Component Manager on the home screen", returns: "{ groups: { <group>: { folders, order, items } } }",
    async run(ctx) {
      const { trees } = await store(ctx).read();
      const groups = {};
      for (const name of new Set([...componentsOf(ctx).map(groupOf), ...Object.keys(trees)])) {
        const tree = cleanTree(trees[name]);
        const items = componentsOf(ctx).filter(component => groupOf(component) === name || tree.place[component.id] !== undefined).map(component => ({ id: component.id, title: component.title }));
        groups[name] = describeTree(tree, items);
      }
      return { groups };
    },
  }),
  command({
    name: "component.usage",
    summary: "Says which components one component uses, and which pages it is on (directly or through other components). Read from the source; pages whose source file cannot be found are listed in `unknownPages` (give them `source` in pages.js).",
    ui: "The Uses and Used in tabs of a component frame",
    args: { id: { type: "string", required: true, description: "the component's id (\"component:<id>\" works too)" } },
    returns: "{ id, uses: [{ id, title }], pages: [{ id, title, src }], unknownPages: [{ id, title }] }",
    async run(ctx, args) {
      const id = args.id.replace(/^component:/, "");
      if (!componentsOf(ctx).some(component => component.id === id)) throw new DocumentError(`"${args.id}" is not a component of this project. component.list lists them.`);
      if (!ctx.usage) throw new DocumentError("Component usage is not available here.");
      const found = await ctx.usage();
      if (found.error === "no-typescript") throw new DocumentError("TypeScript is not installed in this project, so its source cannot be read. Install it (npm i -D typescript) and try again.");
      const screens = ctx.model.project.screens ?? [], title = other => componentsOf(ctx).find(component => component.id === other)?.title ?? other;
      const page = other => screens.find(screen => screen.id === other);
      return {
        id,
        uses: found.uses[id].map(other => ({ id: other, title: title(other) })),
        pages: found.pages[id].map(other => ({ id: other, title: page(other).title, src: page(other).src })),
        unknownPages: found.unmapped.map(other => ({ id: other, title: page(other).title })),
      };
    },
  }),
  command({
    name: "componentFolder.create",
    summary: "Makes a folder of components in one group. The path may name folders that do not exist yet, which are made too; folders go as deep as you like. A name that is taken there gets a number unless `exact`.",
    ui: "New folder in the Component Manager",
    args: { in: inArg, path: pathArg("the folder to make, names joined by \"/\" (\"Forms/Fields\")"), exact: { type: "boolean", description: "refuse a name that is taken instead of numbering it" } },
    returns: "{ in, path }",
    run: (ctx, args) => edit(ctx, args, tree => createFolder(tree, args.path, { exact: args.exact === true })),
  }),
  command({
    name: "componentFolder.rename",
    summary: "Renames a folder of components; what it holds goes with it.",
    ui: "Right-click a folder in the Component Manager, Rename",
    args: { in: inArg, path: pathArg("the folder"), name: { type: "string", required: true } },
    returns: "{ in, path }",
    run: (ctx, args) => edit(ctx, args, tree => renameFolder(tree, args.path, args.name)),
  }),
  command({
    name: "componentFolder.move",
    summary: "Moves a folder of components, with everything in it, into another folder (\"\" is the top) of the same group.",
    ui: "Drag a folder onto a folder in the Component Manager, or Move to",
    args: { in: inArg, path: pathArg("the folder to move"), parent: { type: "string", required: true, description: "the folder it goes into; \"\" is the top" }, before: { type: "string", description: "put it right before this entry (a component id, or a folder name and \"/\"); \"\" puts it last" } },
    returns: "{ in, path }",
    run: (ctx, args) => edit(ctx, args, tree => moveFolder(tree, args.path, args.parent, { before: args.before ?? null })),
  }),
  command({
    name: "componentFolder.delete",
    summary: "Deletes a folder of components. No component is deleted: what the folder holds moves up into the folder it was in.",
    ui: "Right-click a folder in the Component Manager, Delete folder",
    args: { in: inArg, path: pathArg("the folder to delete") },
    returns: "{ in, parent, moved: { items, folders } }",
    run: (ctx, args) => edit(ctx, args, tree => removeFolder(tree, args.path)),
  }),
  command({
    name: "componentFolder.put",
    summary: "Puts components of one group into a folder of it (\"\" is the top). A component never moves to another group.",
    ui: "Drag components onto a folder in the Component Manager, or right-click, Move to",
    args: {
      items: { type: "array", required: true, description: "component ids, all of one group" },
      folder: { type: "string", required: true, description: "the folder; \"\" is the top" },
      in: { type: "string", description: "the group (worked out from the items when left out)" },
      before: { type: "string", description: "put them right before this entry (an id, or a folder name and \"/\"); \"\" puts them last" },
      shown: { type: "boolean", description: "\"in\" is the group as a host shows these components, which may differ from desOS's own (the Component Manager sends this)" },
    },
    returns: "{ in, folder, items }",
    run(ctx, args) {
      const { name, ids } = itemsGroup(ctx, args.items, args.in, args.shown === true);
      const all = itemsOf(ctx);
      return editTree(ctx, store(ctx), name, all, tree => putItems(tree, ids, args.folder, { before: args.before ?? null, known: new Set(all.map(item => item.id)) })).then(result => answer(result, { in: name, folder: args.folder, items: ids }));
    },
  }),
  command({
    name: "componentFolder.order",
    summary: "Sets the order of what is in one folder of a group: component ids and folder names ending in \"/\". An empty list goes back to the default order.",
    ui: "Drag rows in the Component Manager",
    args: { in: inArg, folder: { type: "string", default: "" }, keys: { type: "array", required: true } },
    returns: "{ in, folder, order }",
    run: (ctx, args) => edit(ctx, args, tree => setOrder(tree, args.folder, args.keys)).then(result => ({ ...result, folder: args.folder })),
  }),
  command({
    name: "componentFolder.set",
    summary: "Sets every folder of one group at once: which folders there are, which component is in which, and the order. Undo and Redo in the Component Manager do this; with `expect`, it refuses when the folders changed since.",
    ui: "Command-Z or Command-Shift-Z in the Component Manager",
    args: { in: inArg, ...treeArgs },
    returns: "{ in, folders, items }",
    run: (ctx, args) => { const name = groupNamed(args.in); return setTree(ctx, store(ctx), name, itemsOf(ctx), args).then(result => ({ in: name, ...result })); },
  }),
];
