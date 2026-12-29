// The project's components: the home screen's Component Manager folders, and where each component is used, as commands.
// Folders work like the folders of pages (./folders.js), with one tree for all components in dev/canvas/component-folders.json
// (client/component-tree.js). A component starts in the folder named after its group. A folder is only a name: nothing here
// changes a component, its id or its group.
import { createFolder, renameFolder, moveFolder, removeFolder, putItems, setOrder } from "../../../client/folder-tree.js";
import { cleanStored, componentTree, editComponentTree, storedKey, UNGROUPED } from "../../../client/component-tree.js";
import { COMPONENT_TREE } from "../../folder-file.js";
import { DocumentError } from "../format.js";
import { command } from "./define.js";
import { guard, describeTree, pathArg } from "./folders.js";

const componentsOf = ctx => ctx.model.project.components ?? [];
const store = ctx => { if (!ctx.componentFolders) throw new DocumentError("Component folders are not available here."); return ctx.componentFolders; };

/** The components with the group each is shown in. A host may group its own way (in project.js), so the page says which. */
const listed = (ctx, groups) => componentsOf(ctx).map(component => ({
  id: component.id, title: component.title,
  group: typeof groups?.[component.id] === "string" ? groups[component.id] : component.group ?? UNGROUPED,
}));

/** Changes the one tree of components. Answers what the change said, without the trees themselves. */
const edit = (ctx, args, change, options) => guard(() => store(ctx).edit(trees => {
  const { stored, result } = editComponentTree(trees[COMPONENT_TREE], listed(ctx, args.groups), change, options);
  return { ...result, trees: { [COMPONENT_TREE]: stored } };
})).then(({ tree, trees, hash, ...rest }) => rest);

const groupsArg = { type: "object", description: "the group each component is shown in, { id: group }; only the home screen needs it, when the project groups components its own way" };

export default [
  command({
    name: "component.list",
    summary: "Lists the project's components in their folders, as the Component Manager shows them: the folders, and each component with the folder it is in.",
    ui: "Component Manager on the home screen", returns: "{ folders, order, items: [{ id, title, folder }], stored }",
    async run(ctx) {
      const { trees } = await store(ctx).read();
      const stored = cleanStored(trees[COMPONENT_TREE]), components = listed(ctx);
      return { ...describeTree(componentTree(stored, components), components.map(({ id, title }) => ({ id, title }))), stored };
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
    summary: "Makes a folder of components. The path may name folders that do not exist yet, which are made too; folders go as deep as you like. A name that is taken there gets a number unless `exact`.",
    ui: "New folder in the Component Manager",
    args: { path: pathArg("the folder to make, names joined by \"/\" (\"Forms/Fields\")"), exact: { type: "boolean", description: "refuse a name that is taken instead of numbering it" }, groups: groupsArg },
    returns: "{ path }",
    run: (ctx, args) => edit(ctx, args, tree => createFolder(tree, args.path, { exact: args.exact === true })),
  }),
  command({
    name: "componentFolder.rename",
    summary: "Renames a folder of components; what it holds goes with it.",
    ui: "Right-click a folder in the Component Manager, Rename",
    args: { path: pathArg("the folder"), name: { type: "string", required: true }, groups: groupsArg },
    returns: "{ path }",
    run: (ctx, args) => edit(ctx, args, tree => renameFolder(tree, args.path, args.name), { moves: result => [[args.path, result.path]] }),
  }),
  command({
    name: "componentFolder.move",
    summary: "Moves a folder of components, with everything in it, into another folder (\"\" is the top).",
    ui: "Drag a folder onto a folder in the Component Manager, or Move to",
    args: { path: pathArg("the folder to move"), parent: { type: "string", required: true, description: "the folder it goes into; \"\" is the top" }, before: { type: "string", description: "put it right before this entry (a component id, or a folder name and \"/\"); \"\" puts it last" }, groups: groupsArg },
    returns: "{ path }",
    run: (ctx, args) => edit(ctx, args, tree => moveFolder(tree, args.path, args.parent, { before: args.before ?? null }), { moves: result => [[args.path, result.path]] }),
  }),
  command({
    name: "componentFolder.delete",
    summary: "Deletes a folder of components. No component is deleted: what the folder holds moves up into the folder it was in.",
    ui: "Right-click a folder in the Component Manager, Delete folder",
    args: { path: pathArg("the folder to delete"), groups: groupsArg },
    returns: "{ parent, moved: { items, folders } }",
    run: (ctx, args) => edit(ctx, args, tree => removeFolder(tree, args.path), {
      moves: result => [...result.moved.folders.map(folder => [folder.from, folder.to]), [args.path, result.parent]],
    }),
  }),
  command({
    name: "componentFolder.put",
    summary: "Puts components into a folder (\"\" is the top).",
    ui: "Drag components onto a folder in the Component Manager, or right-click, Move to",
    args: {
      items: { type: "array", required: true, description: "component ids" },
      folder: { type: "string", required: true, description: "the folder; \"\" is the top" },
      before: { type: "string", description: "put them right before this entry (an id, or a folder name and \"/\"); \"\" puts them last" },
      groups: groupsArg,
    },
    returns: "{ folder, items }",
    async run(ctx, args) {
      const known = new Set(componentsOf(ctx).map(component => component.id));
      const ids = args.items.map(item => {
        const id = typeof item === "string" ? item.replace(/^component:/, "") : "";
        if (!known.has(id)) throw new DocumentError(`"${item}" is not a component of this project. component.list lists them.`);
        return id;
      });
      await edit(ctx, args, tree => putItems(tree, ids, args.folder, { before: args.before ?? null, known }), { put: ids });
      return { folder: args.folder, items: ids };
    },
  }),
  command({
    name: "componentFolder.order",
    summary: "Sets the order of what is in one folder: component ids and folder names ending in \"/\". An empty list goes back to the default order.",
    ui: "Drag rows in the Component Manager",
    args: { folder: { type: "string", default: "" }, keys: { type: "array", required: true }, groups: groupsArg },
    returns: "{ folder }",
    run: (ctx, args) => edit(ctx, args, tree => setOrder(tree, args.folder, args.keys)).then(() => ({ folder: args.folder })),
  }),
  command({
    name: "componentFolder.set",
    summary: "Sets all component folders at once, as `component.list` gave them in `stored`. Undo and Redo in the Component Manager do this; with `expect`, it refuses when the folders changed since.",
    ui: "Command-Z or Command-Shift-Z in the Component Manager",
    args: {
      tree: { type: "object", required: true, description: "component.list's `stored`: { folders, place: { id: folder }, order: { folder: [keys] }, moved: [[from, to]] }" },
      expect: { type: "object", description: "what `stored` must be now; refused when it is not" },
    },
    returns: "{ folders, items }",
    run: (ctx, args) => guard(() => store(ctx).edit(trees => {
      if (args.expect !== undefined && storedKey(trees[COMPONENT_TREE]) !== storedKey(args.expect)) throw new DocumentError("These folders changed since then (someone or an agent changed them), so this step cannot be undone or redone. Nothing was changed.");
      const stored = cleanStored(args.tree);
      return { stored, trees: { [COMPONENT_TREE]: stored } };
    })).then(({ stored }) => ({ folders: stored.folders.length, items: Object.keys(stored.place).length })),
  }),
];
