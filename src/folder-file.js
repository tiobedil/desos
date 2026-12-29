// A small JSON file that holds folder trees (client/folder-tree.js): the page and component folders of a project (dev/canvas/page-folders.json, component-folders.json)
// and the canvas folders (<canvases>/.folders.json). One file, so it is one change in git, written whole and renamed into place.
//
//   { "format": "<format>", "version": 1, "trees": { "<name>": { "folders": [...], "place": {...}, "order": {...} } } }
//
// The component file is version 2: one tree for all components, "trees.components", as client/component-tree.js keeps it.
// Version 1 had a tree per component group; reading it puts each group's folders inside that group's folder.
//
// Two writers (the Page Manager in a browser and an agent's `desos do`) never lose each other's change: an edit holds a
// lock file beside it (made with O_EXCL, so only one process has it) while it reads, changes and writes the file. A lock older
// than a few seconds was left by a process that died, and is taken over.
import path from "node:path";
import { randomBytes, createHash } from "node:crypto";
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { cleanTree } from "../client/folder-tree.js";
import { cleanStored, fromGroupTrees } from "../client/component-tree.js";

export const PAGE_FOLDERS_FORMAT = "desos-page-folders";
export const CANVAS_FOLDERS_FORMAT = "desos-folders";
export const COMPONENT_FOLDERS_FORMAT = "desos-component-folders";
export const COMPONENT_TREE = "components";
// Files written before the package was renamed to desos carry the old names; they are still read, and the next change writes the new one.
const BEFORE_RENAME = { [PAGE_FOLDERS_FORMAT]: "tio-canvas-page-folders", [CANVAS_FOLDERS_FORMAT]: "tio-canvas-folders" };
const hashOf = text => createHash("sha256").update(text).digest("hex").slice(0, 16);
const isEmpty = tree => !tree.folders.length && !Object.keys(tree.place).length && !Object.keys(tree.order).length && !tree.moved?.length;
const versionOf = format => format === COMPONENT_FOLDERS_FORMAT ? 2 : 1;
const cleanerOf = format => format === COMPONENT_FOLDERS_FORMAT ? cleanStored : cleanTree;

/** The trees a file's text holds, cleaned. A missing, damaged or foreign file holds none (and is not overwritten until a change). */
export function parseFolderFile(text, format) {
  let value;
  try { value = JSON.parse(text); } catch { return {}; }
  if (!value || typeof value !== "object" || (value.format !== format && value.format !== BEFORE_RENAME[format]) || !value.trees || typeof value.trees !== "object") return {};
  if (format === COMPONENT_FOLDERS_FORMAT && !(value.version >= 2)) return { [COMPONENT_TREE]: fromGroupTrees(value.trees) };
  const trees = {};
  for (const [name, tree] of Object.entries(value.trees)) if (typeof name === "string" && name) trees[name] = cleanerOf(format)(tree);
  return trees;
}

/** The text of the file: trees by name, each with its keys in a fixed order, empty trees left out. */
export function folderFileText(trees, format) {
  const kept = Object.keys(trees).sort().filter(name => !isEmpty(trees[name])).map(name => {
    const tree = cleanerOf(format)(trees[name]);
    return [name, { folders: tree.folders, place: Object.fromEntries(Object.keys(tree.place).sort().map(id => [id, tree.place[id]])), order: Object.fromEntries(Object.keys(tree.order).sort().map(key => [key, tree.order[key]])), ...(tree.moved?.length ? { moved: tree.moved } : {}) }];
  });
  return `${JSON.stringify({ format, version: versionOf(format), trees: Object.fromEntries(kept) }, null, 2)}\n`;
}

const STALE_LOCK = 5000;
/** Takes the lock file (waiting up to a few seconds for another process to let go of it). Returns the way to let go. */
export async function lock(target) {
  await mkdir(path.dirname(target), { recursive: true });
  const until = Date.now() + 8000;
  for (;;) {
    try { const handle = await open(target, "wx"); await handle.close(); return () => rm(target, { force: true }); }
    catch (error) {
      if (error.code !== "EEXIST") throw error;
      const info = await stat(target).catch(() => null);
      if (info && Date.now() - info.mtimeMs > STALE_LOCK) { await rm(target, { force: true }); continue; }
      if (Date.now() > until) throw new Error(`${path.basename(target)} is held by another program; try again.`);
      await new Promise(resolve => setTimeout(resolve, 10 + Math.random() * 20));
    }
  }
}

export function createFolderFile({ file, format }) {
  let queue = Promise.resolve();
  const readText = () => readFile(file, "utf8").catch(() => "");
  const api = {
    file,
    /** { trees, hash }: every tree in the file, and a hash of its text (to tell whether it changed). */
    async read() {
      const text = await readText();
      return { trees: parseFolderFile(text, format), hash: hashOf(text) };
    },
    /** One tree by name (an empty one when it has none). */
    async tree(name) { return (await api.read()).trees[name] ?? cleanerOf(format)(null); },
    /** The file's text as it is now (null when there is none), to put back with restore() if a batch fails later on. */
    snapshot: () => readFile(file, "utf8").catch(() => null),
    /** Puts back a snapshot: the text, or no file at all. */
    restore(text) {
      const run = async () => {
        const release = await lock(`${file}.lock`);
        try { if (text === null) await rm(file, { force: true }); else await writeFile(file, text); } finally { await release(); }
      };
      const done = queue.then(run, run);
      queue = done.catch(() => {});
      return done;
    },
    /**
     * Changes the trees: `change(trees)` returns { trees, ... } and may throw a refusal. It runs while this process holds the
     * lock file, so another process's edit never lands in between. Returns what `change` returned, and the new hash.
     */
    edit(change) {
      const run = async () => {
        const release = await lock(`${file}.lock`);
        try {
          const text = await readText();
          const result = await change(parseFolderFile(text, format));
          const next = folderFileText(result.trees, format);
          if (next === (text || folderFileText({}, format))) return { ...result, hash: hashOf(text) };
          await mkdir(path.dirname(file), { recursive: true });
          const temporary = `${file}.${randomBytes(4).toString("hex")}.tmp`;
          try { await writeFile(temporary, next); await rename(temporary, file); }
          finally { await rm(temporary, { force: true }); }
          return { ...result, hash: hashOf(next) };
        } finally { await release(); }
      };
      const done = queue.then(run, run);
      queue = done.catch(() => {});
      return done;
    },
  };
  return api;
}
