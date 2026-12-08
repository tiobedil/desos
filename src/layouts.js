import path from "node:path";
import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { lstat, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { LAYOUT_ID, MAX_STATE_LENGTH, cleanName, parseLayoutFile, projectLayoutFile, stateProblem } from "../client/layout-file.js";

/** A refusal with the HTTP status it deserves and words for the person. */
export class LayoutError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const FILE = /^(lay-[0-9a-f]{8})\.json$/;
// The custom order of what is in each folder, kept in the layouts folder so it is in the repository too.
const ORDER_FILE = ".order.json";
const MAX_ORDER_KEYS = 2000;
// How many folders deep layouts may sit. Past it the tree is left alone, so a runaway tree cannot stall the list.
export const MAX_FOLDER_DEPTH = 6;
const MAX_FOLDER_NAME = 60;

/**
 * A folder name a file system accepts: one line, none of the characters it refuses, no leading or trailing dot or
 * space. Empty when nothing usable is left. A folder that is already there may keep spaces in its name.
 */
const tidyFolderName = value => typeof value === "string"
  ? value.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, " ").replace(/\s+/g, " ").trim().replace(/^\.+/, "").replace(/[. ]+$/, "").trim().slice(0, MAX_FOLDER_NAME).trim()
  : "";

/** The name a new or renamed folder is kept under: as above, with each space a dash ("New folder" is "New-folder"). */
export const cleanFolderName = value => tidyFolderName(value).replace(/ /g, "-");

/** The names of a folder path: "a/b" is ["a", "b"], "" is []. Refuses anything that is not made of clean names. */
function segmentsOf(folder) {
  if (typeof folder !== "string") throw new LayoutError(400, "That is not a folder.");
  if (folder === "") return [];
  const names = folder.split("/");
  if (names.length > MAX_FOLDER_DEPTH || names.some(name => name !== tidyFolderName(name))) throw new LayoutError(400, "That is not a folder.");
  return names;
}

/** The name git has for whoever is saving, or "" when it has none. */
const gitUser = root => new Promise(resolve =>
  execFile("git", ["config", "user.name"], { cwd: root, timeout: 3000 }, (error, out) => resolve(error ? "" : cleanName(String(out)))));

/**
 * The layouts a project keeps in one folder, a file each: `<folder>/<id>.json`, and in folders
 * inside it as deep as people make them: `<folder>/<name>/<id>.json`. The folders are real folders,
 * so they are in the repository the way they are here. A layout's id never changes when it moves.
 * Files are never edited in place by two people, so git has nothing to merge: a layout is made once,
 * can be renamed or moved, and can be deleted.
 */
export function createLayoutStore({ dir, root, author = () => gitUser(root) }) {
  const folderPath = folder => path.join(dir, ...segmentsOf(folder));
  /** The folder as a real folder inside the layouts folder, or a refusal in words. */
  const existingFolder = async folder => {
    const target = folderPath(folder);
    if (folder === "") return target;
    // A link is not followed: the folder tree is made of real folders only.
    const info = await lstat(target).catch(() => null);
    if (!info?.isDirectory()) throw new LayoutError(404, "That folder does not exist.");
    return target;
  };

  /** Every layout file and every folder under the layouts folder, and the files that are in the way. */
  async function scan() {
    const files = [], folders = [], unreadable = [], seen = new Set();
    async function walk(folder, depth) {
      let entries;
      try { entries = await readdir(folderPath(folder), { withFileTypes: true }); } catch { return; }
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        const relative = folder ? `${folder}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          if (entry.name !== tidyFolderName(entry.name) || depth >= MAX_FOLDER_DEPTH) continue;
          folders.push(relative); await walk(relative, depth + 1);
        } else if (entry.isFile() && FILE.test(entry.name)) {
          const id = FILE.exec(entry.name)[1];
          if (seen.has(id)) unreadable.push(relative); else { seen.add(id); files.push({ id, folder, relative }); }
        }
      }
    }
    await walk("", 0);
    return { files, folders, unreadable };
  }
  const locate = async id => {
    if (!LAYOUT_ID.test(id)) throw new LayoutError(400, "That is not a layout id.");
    const found = (await scan()).files.find(file => file.id === id);
    if (!found) throw new LayoutError(404, "That layout does not exist.");
    return found;
  };
  const summary = (layout, folder) => {
    const { id, name, createdAt, createdBy, state } = layout;
    return { id, name, folder, createdAt, createdBy, screens: state.order?.length ?? 0, texts: state.texts?.length ?? 0, sections: state.sections?.length ?? 0 };
  };
  const readAt = async (id, relative) => {
    let text;
    try { text = await readFile(path.join(dir, ...relative.split("/")), "utf8"); } catch { throw new LayoutError(404, "That layout does not exist."); }
    const layout = parseLayoutFile(text);
    if (layout.error || layout.id !== id || !layout.name) throw new LayoutError(422, "That layout file is damaged.");
    return layout;
  };
  // Written beside its target, then renamed over it, so a reader never sees half a file.
  const write = async (id, layout, folder) => {
    const target = await existingFolder(folder);
    await mkdir(target, { recursive: true });
    const temporary = path.join(target, `.${id}.${randomBytes(4).toString("hex")}.tmp`);
    try { await writeFile(temporary, projectLayoutFile(layout)); await rename(temporary, path.join(target, `${id}.json`)); }
    finally { await rm(temporary, { force: true }); }
  };
  const named = value => {
    const name = cleanName(value);
    if (!name) throw new LayoutError(400, "A layout needs a name.");
    return name;
  };
  const folderNamed = value => {
    const name = cleanFolderName(value);
    if (!name) throw new LayoutError(400, "A folder needs a name.");
    return name;
  };
  const joined = (parent, name) => parent ? `${parent}/${name}` : name;
  const parentOf = folder => folder.includes("/") ? folder.slice(0, folder.lastIndexOf("/")) : "";
  const exists = async target => Boolean(await lstat(target).catch(() => null));

  // ---- The custom order ----
  // { "<folder path>": ["<id>", "<folder name>/", ...] }: the layouts (by id) and folders (by name, with a "/") of each
  // folder in the order people put them in. Anything not listed comes after, in the default order, and an entry for
  // something that is gone is ignored, so a merge or a hand edit cannot break the list.
  const orderKey = key => typeof key === "string" && (LAYOUT_ID.test(key) || (key.endsWith("/") && key.length > 1 && tidyFolderName(key.slice(0, -1)) === key.slice(0, -1)));
  function cleanOrder(value) {
    const out = {};
    if (!value || typeof value !== "object" || Array.isArray(value)) return out;
    for (const [folder, keys] of Object.entries(value)) {
      try { segmentsOf(folder); } catch { continue; }
      if (!Array.isArray(keys)) continue;
      const kept = [...new Set(keys.filter(orderKey))].slice(0, MAX_ORDER_KEYS);
      if (kept.length) out[folder] = kept;
    }
    return out;
  }
  async function readOrder() {
    try { return cleanOrder(JSON.parse(await readFile(path.join(dir, ORDER_FILE), "utf8")).order); } catch { return {}; }
  }
  async function writeOrder(order) {
    const file = path.join(dir, ORDER_FILE);
    const keys = Object.keys(order).sort();
    if (!keys.length) { await rm(file, { force: true }); return; }
    await mkdir(dir, { recursive: true });
    const temporary = path.join(dir, `.order.${randomBytes(4).toString("hex")}.tmp`);
    const sorted = Object.fromEntries(keys.map(key => [key, order[key]]));
    try { await writeFile(temporary, `${JSON.stringify({ version: 1, order: sorted }, null, 2)}\n`); await rename(temporary, file); }
    finally { await rm(temporary, { force: true }); }
  }
  /** Change the order with `change(order)` (which edits it in place) and keep it, when it changed. */
  async function editOrder(change) {
    const order = await readOrder(), before = JSON.stringify(order);
    change(order);
    for (const key of Object.keys(order)) if (!order[key].length) delete order[key];
    if (JSON.stringify(order) !== before) await writeOrder(order);
  }
  const without = (order, wanted) => { for (const key of Object.keys(order)) order[key] = order[key].filter(entry => !wanted(entry)); };
  /** A folder path after `from` became `to`, for the order's keys: the folder itself and what is in it. */
  const renamedKey = (key, from, to) => key === from ? to : key.startsWith(`${from}/`) ? to + key.slice(from.length) : key;
  const retarget = (order, from, to) => {
    for (const key of Object.keys(order)) {
      const next = renamedKey(key, from, to);
      if (next !== key) { order[next] = order[key]; delete order[key]; }
    }
  };
  const dropFolderOrder = (order, folder) => { for (const key of Object.keys(order)) if (key === folder || key.startsWith(`${folder}/`)) delete order[key]; };

  return {
    /** Every readable layout, newest first, every folder, and the files in the tree that could not be read. */
    async list() {
      const { files, folders, unreadable } = await scan();
      const layouts = [], broken = [...unreadable];
      for (const file of files) {
        try { layouts.push(summary(await readAt(file.id, file.relative), file.folder)); } catch { broken.push(file.relative); }
      }
      layouts.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)) || a.id.localeCompare(b.id));
      return { layouts, folders: folders.sort((a, b) => a.localeCompare(b)), unreadable: broken.sort(), order: await readOrder() };
    },
    /** Put the things of one folder in this order: ids for layouts, names with a "/" for folders. An empty list goes back to the default. */
    async setOrder(folder, keys) {
      await existingFolder(folder);
      if (!Array.isArray(keys) || keys.length > MAX_ORDER_KEYS || !keys.every(orderKey)) throw new LayoutError(400, "That is not an order.");
      await editOrder(order => { order[folder] = [...new Set(keys)]; });
      return readOrder();
    },
    async read(id) {
      const file = await locate(id);
      const { state, ...rest } = await readAt(id, file.relative);
      return { ...summary({ ...rest, state }, file.folder), state };
    },
    async create({ name, state, folder = "" }) {
      name = named(name);
      const problem = stateProblem(state);
      if (problem) throw new LayoutError(422, problem);
      if (JSON.stringify(state).length >= MAX_STATE_LENGTH) throw new LayoutError(413, "This layout is too large to save.");
      await existingFolder(folder);
      const taken = new Set((await scan()).files.map(file => file.id));
      let id;
      do id = `lay-${randomBytes(4).toString("hex")}`; while (taken.has(id));
      const layout = { id, name, createdAt: new Date().toISOString(), createdBy: await author(), state };
      await write(id, layout, folder);
      return summary(layout, folder);
    },
    /**
     * Put a layout back exactly as it was (its id, date, author and folder kept), for an undone delete.
     * Refuses when that id is in use, or the folder is gone.
     */
    async restore(id, layout) {
      if (!LAYOUT_ID.test(id)) throw new LayoutError(400, "That is not a layout id.");
      const name = named(layout?.name);
      const problem = stateProblem(layout?.state);
      if (problem) throw new LayoutError(422, problem);
      if (typeof layout.createdAt !== "string" || Number.isNaN(Date.parse(layout.createdAt))) throw new LayoutError(422, "That layout has no valid date.");
      const folder = layout.folder ?? "";
      await existingFolder(folder);
      if ((await scan()).files.some(file => file.id === id)) throw new LayoutError(409, "A layout with that id exists already.");
      const restored = { id, name, createdAt: layout.createdAt, createdBy: cleanName(layout.createdBy), state: layout.state };
      await write(id, restored, folder);
      return summary(restored, folder);
    },
    /**
     * Put new contents in a saved layout. Its file, id, name, folder, date and author stay, so it keeps its place in the
     * list whichever way the list is ordered. The old contents are gone (git has them).
     */
    async replaceState(id, state) {
      const file = await locate(id);
      const problem = stateProblem(state);
      if (problem) throw new LayoutError(422, problem);
      if (JSON.stringify(state).length >= MAX_STATE_LENGTH) throw new LayoutError(413, "This layout is too large to save.");
      const layout = await readAt(id, file.relative);
      layout.state = state;
      await write(id, layout, file.folder);
      return summary(layout, file.folder);
    },
    async rename(id, name) {
      const file = await locate(id);
      const layout = await readAt(id, file.relative);
      layout.name = named(name);
      await write(id, layout, file.folder);
      return summary(layout, file.folder);
    },
    /** Move a layout into a folder ("" is the top), or out of one. Its file is moved, so git sees a move. */
    async move(id, folder) {
      const file = await locate(id);
      const target = await existingFolder(folder);
      const layout = await readAt(id, file.relative);
      if (folder !== file.folder) {
        await rename(path.join(dir, ...file.relative.split("/")), path.join(target, `${id}.json`));
        await editOrder(order => without(order, entry => entry === id));
      }
      return summary(layout, folder);
    },
    async remove(id) {
      const file = await locate(id);
      await rm(path.join(dir, ...file.relative.split("/")));
      await editOrder(order => without(order, entry => entry === id));
    },

    /**
     * A new folder inside `parent`. Without `exact` a name that is taken becomes "name-2", "name-3" and so on, so the
     * New folder button never fails; with it (putting a deleted folder back) a taken name is refused. An empty folder
     * holds a `.gitkeep`, because git does not keep an empty folder.
     */
    async createFolder({ parent = "", name, exact = false }) {
      const base = folderNamed(name);
      const where = await existingFolder(parent);
      if (segmentsOf(parent).length >= MAX_FOLDER_DEPTH) throw new LayoutError(400, `Folders can go ${MAX_FOLDER_DEPTH} deep.`);
      let chosen = base;
      for (let n = 2; await exists(path.join(where, chosen)); n++) {
        if (exact) throw new LayoutError(409, "A folder with that name is already there.");
        const suffix = `-${n}`;
        chosen = base.slice(0, MAX_FOLDER_NAME - suffix.length) + suffix;
      }
      await mkdir(where, { recursive: true });
      await mkdir(path.join(where, chosen));
      await writeFile(path.join(where, chosen, ".gitkeep"), "");
      return { path: joined(parent, chosen) };
    },
    async renameFolder(folder, name) {
      if (folder === "") throw new LayoutError(400, "That is not a folder.");
      const from = await existingFolder(folder);
      const next = folderNamed(name), parent = parentOf(folder);
      const to = path.join(path.dirname(from), next);
      // "a" to "A" is the same folder on a file system that ignores case: only a different folder in the way refuses.
      if (next !== folder.split("/").pop() && next.toLowerCase() !== folder.split("/").pop().toLowerCase() && await exists(to)) throw new LayoutError(409, "A folder with that name is already there.");
      if (next !== folder.split("/").pop()) {
        await rename(from, to);
        const leaf = folder.split("/").pop();
        await editOrder(order => { if (order[parent]) order[parent] = order[parent].map(entry => entry === `${leaf}/` ? `${next}/` : entry); retarget(order, folder, joined(parent, next)); });
      }
      return { path: joined(parent, next) };
    },
    /** Move a folder, with all it holds, into another folder ("" is the top). */
    async moveFolder(folder, parent) {
      if (folder === "") throw new LayoutError(400, "That is not a folder.");
      const from = await existingFolder(folder);
      const into = await existingFolder(parent);
      if (parent === folder || parent.startsWith(`${folder}/`)) throw new LayoutError(400, "A folder cannot go inside itself.");
      const leaf = folder.split("/").pop();
      if (parentOf(folder) === parent) return { path: folder };
      const { folders } = await scan();
      const height = Math.max(0, ...folders.filter(item => item === folder || item.startsWith(`${folder}/`)).map(item => segmentsOf(item).length - segmentsOf(folder).length));
      if (segmentsOf(parent).length + 1 + height > MAX_FOLDER_DEPTH) throw new LayoutError(400, `Folders can go ${MAX_FOLDER_DEPTH} deep.`);
      const to = path.join(into, leaf);
      if (await exists(to)) throw new LayoutError(409, "A folder with that name is already there.");
      await rename(from, to);
      await editOrder(order => { if (order[parentOf(folder)]) order[parentOf(folder)] = order[parentOf(folder)].filter(entry => entry !== `${leaf}/`); retarget(order, folder, joined(parent, leaf)); });
      return { path: joined(parent, leaf) };
    },
    /** Delete a folder and every layout and folder in it. */
    async removeFolder(folder) {
      if (folder === "") throw new LayoutError(400, "That is not a folder.");
      await rm(await existingFolder(folder), { recursive: true });
      await editOrder(order => { const leaf = folder.split("/").pop(), parent = parentOf(folder); if (order[parent]) order[parent] = order[parent].filter(entry => entry !== `${leaf}/`); dropFolderOrder(order, folder); });
    },
  };
}
