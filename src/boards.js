import path from "node:path";
import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { watch as watchFolder } from "node:fs";
import { lstat, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { BOARD_ID, MAX_STATE_LENGTH, cleanName, parseBoardFile, projectBoardFile, stateProblem } from "../client/board-file.js";

/** A refusal with the HTTP status it deserves and words for the person. */
export class BoardError extends Error {
  constructor(status, message, details) { super(message); this.status = status; if (details !== undefined) this.details = details; }
}

const FILE = /^((?:bd|pg|lay)-[0-9a-f]{8})\.json$/;
/** A short hash of a board's text, to tell whether the file changed since it was read. */
export const hashOf = text => createHash("sha256").update(text).digest("hex").slice(0, 16);
// The custom order of what is in each folder, kept in the boards folder so it is in the repository too.
const ORDER_FILE = ".order.json";
const MAX_ORDER_KEYS = 2000;
// How many folders deep boards may sit. Past it the tree is left alone, so a runaway tree cannot stall the list.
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
  if (typeof folder !== "string") throw new BoardError(400, "That is not a folder.");
  if (folder === "") return [];
  const names = folder.split("/");
  if (names.length > MAX_FOLDER_DEPTH || names.some(name => name !== tidyFolderName(name))) throw new BoardError(400, "That is not a folder.");
  return names;
}

/** The name git has for whoever is saving, or "" when it has none. */
const gitUser = root => new Promise(resolve =>
  execFile("git", ["config", "user.name"], { cwd: root, timeout: 3000 }, (error, out) => resolve(error ? "" : cleanName(String(out)))));

/**
 * The boards a project keeps in one folder, a file each: `<folder>/<id>.json`, and in folders
 * inside it as deep as people make them: `<folder>/<name>/<id>.json`. The folders are real folders,
 * so they are in the repository the way they are here. A board's id never changes when it moves.
 * Files are never edited in place by two people, so git has nothing to merge: a board is made once,
 * can be renamed or moved, and can be deleted.
 */
export function createBoardStore({ dir, root, author = () => gitUser(root) }) {
  // What a board file is called, hashed, and read as, kept for as long as the file is not replaced. A write always renames a new
  // file into place, so (inode, size, time) tells that it changed without reading it: the canvas tab asks every second.
  const known = new Map();
  const cached = async (file, make) => {
    const info = await stat(file);
    const key = `${info.ino}:${info.size}:${info.mtimeMs}`, hit = known.get(file);
    if (hit?.key === key && hit.value) return { ...hit.value, changed: info.mtimeMs };
    const text = await readFile(file, "utf8");
    const value = make(text);
    known.set(file, { key, value });
    return { ...value, changed: info.mtimeMs };
  };
  const folderPath = folder => path.join(dir, ...segmentsOf(folder));
  /** The folder as a real folder inside the boards folder, or a refusal in words. */
  const existingFolder = async folder => {
    const target = folderPath(folder);
    if (folder === "") return target;
    // A link is not followed: the folder tree is made of real folders only.
    const info = await lstat(target).catch(() => null);
    if (!info?.isDirectory()) throw new BoardError(404, "That folder does not exist.");
    return target;
  };

  /** Every board file and every folder under the boards folder, and the files that are in the way. */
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
    if (!BOARD_ID.test(id)) throw new BoardError(400, "That is not a board id.");
    const found = (await scan()).files.find(file => file.id === id);
    if (!found) throw new BoardError(404, "That board does not exist.");
    return found;
  };
  const summary = (board, folder) => {
    const { id, name, createdAt, createdBy, state, hash, changed } = board;
    return { id, name, folder, createdAt, createdBy, frames: state.order?.length ?? 0, texts: state.texts?.length ?? 0, sections: state.sections?.length ?? 0, ...(hash ? { hash } : {}), ...(changed ? { changed } : {}) };
  };
  const readAt = async (id, relative) => {
    let board;
    try {
      board = await cached(path.join(dir, ...relative.split("/")), text => {
        const read = parseBoardFile(text);
        return { ...read, hash: hashOf(text) };
      });
    } catch { throw new BoardError(404, "That board does not exist."); }
    if (board.error || board.id !== id || !board.name) throw new BoardError(422, "That board file is damaged.");
    return board;
  };
  // Written beside its target, then renamed over it, so a reader never sees half a file.
  const write = async (id, board, folder) => {
    const target = await existingFolder(folder);
    await mkdir(target, { recursive: true });
    const temporary = path.join(target, `.${id}.${randomBytes(4).toString("hex")}.tmp`);
    try { await writeFile(temporary, projectBoardFile(board)); await rename(temporary, path.join(target, `${id}.json`)); }
    finally { await rm(temporary, { force: true }); }
  };
  const named = value => {
    const name = cleanName(value);
    if (!name) throw new BoardError(400, "A board needs a name.");
    return name;
  };
  const folderNamed = value => {
    const name = cleanFolderName(value);
    if (!name) throw new BoardError(400, "A folder needs a name.");
    return name;
  };
  const joined = (parent, name) => parent ? `${parent}/${name}` : name;
  const parentOf = folder => folder.includes("/") ? folder.slice(0, folder.lastIndexOf("/")) : "";
  const exists = async target => Boolean(await lstat(target).catch(() => null));

  // ---- The custom order ----
  // { "<folder path>": ["<id>", "<folder name>/", ...] }: the boards (by id) and folders (by name, with a "/") of each
  // folder in the order people put them in. Anything not listed comes after, in the default order, and an entry for
  // something that is gone is ignored, so a merge or a hand edit cannot break the list.
  const orderKey = key => typeof key === "string" && (BOARD_ID.test(key) || (key.endsWith("/") && key.length > 1 && tidyFolderName(key.slice(0, -1)) === key.slice(0, -1)));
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
  /**
   * The order with every folder spelled the way it is on disk. A name that differs only in letter case ("Folder-1" for
   * "folder-1") still reaches the folder on a file system that ignores case, but the canvas tab matches names exactly, so the
   * order would be skipped and the list would fall back to the default. An exact name always wins; a name with no exact
   * match takes the folder that matches it ignoring case.
   */
  function spelledAsOnDisk(order, folders) {
    const exact = new Set(folders), byLower = new Map();
    for (const folder of folders) if (!byLower.has(folder.toLowerCase())) byLower.set(folder.toLowerCase(), folder);
    const real = folder => exact.has(folder) || folder === "" ? folder : byLower.get(folder.toLowerCase()) ?? folder;
    const out = {};
    for (const [folder, keys] of Object.entries(order)) {
      const where = real(folder);
      const fixed = keys.map(key => {
        if (!key.endsWith("/")) return key;
        const inside = real(joined(where, key.slice(0, -1)));
        return `${inside.slice(inside.lastIndexOf("/") + 1)}/`;
      });
      out[where] = [...new Set([...(out[where] ?? []), ...fixed])];
    }
    return out;
  }
  async function readStoredOrder() {
    try { return cleanOrder(JSON.parse(await readFile(path.join(dir, ORDER_FILE), "utf8")).order); } catch { return {}; }
  }
  async function readOrder(folders) {
    return spelledAsOnDisk(await readStoredOrder(), folders ?? (await scan()).folders);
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
    const folders = (await scan()).folders;
    // What the file holds, as it holds it: a file spelled other than the folders are is rewritten by the next change.
    const stored = await readStoredOrder(), before = JSON.stringify(stored);
    const current = spelledAsOnDisk(stored, folders);
    change(current);
    const order = spelledAsOnDisk(current, folders);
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

  const api = {
    /**
     * Calls `listener()` a moment after anything in the boards folder changes (a board, a folder, the order; by this app, an agent,
     * git or a hand edit), so the canvas need not wait for its next look. Answers with the way to stop. A folder that cannot be
     * watched (it is not there yet, or the file system has no way) is not an error: the canvas still looks every second.
     */
    watch(listener) {
      let watcher, timer = 0;
      try {
        watcher = watchFolder(dir, { recursive: true }, (_event, name) => {
          if (name && /\.tmp$/.test(String(name))) return;
          clearTimeout(timer); timer = setTimeout(listener, 30);
        });
        watcher.on("error", () => {});
      } catch { return () => {}; }
      return () => { clearTimeout(timer); watcher.close(); };
    },
    /** Every readable board, oldest first, every folder, and the files in the tree that could not be read. */
    async list() {
      const { files, folders, unreadable } = await scan();
      const boards = [], broken = [...unreadable];
      for (const file of files) {
        try { boards.push(summary(await readAt(file.id, file.relative), file.folder)); } catch { broken.push(file.relative); }
      }
      boards.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || a.id.localeCompare(b.id));
      return { boards, folders: folders.sort((a, b) => a.localeCompare(b)), unreadable: broken.sort(), order: await readOrder(folders) };
    },
    /**
     * What the canvas tab asks every second, cheap: the hash of every board file, and one hash for what the list shows (which boards,
     * their names, their folders and the order). A board whose contents change moves only its own hash.
     */
    async versions() {
      const { files, folders } = await scan();
      const boards = {}, shown = [];
      for (const file of files) {
        try { const board = await readAt(file.id, file.relative); boards[file.id] = board.hash; shown.push([file.id, file.folder, board.name]); } catch { /* a damaged file is not listed */ }
      }
      shown.sort((a, b) => a[0].localeCompare(b[0]));
      const present = new Set(files.map(file => path.join(dir, ...file.relative.split("/"))));
      for (const file of known.keys()) if (!present.has(file)) known.delete(file);
      return { boards, structure: hashOf(JSON.stringify({ shown, folders: folders.sort(), order: await readOrder(folders) })) };
    },
    /**
     * Keeps new contents for a board, but only when the file is still what the writer last saw (`base` is the hash it read):
     * a board changed by somebody else in between refuses with a 409 and its newer hash, so two writers never overwrite each other.
     */
    async writeState(id, state, { base } = {}) {
      const file = await locate(id);
      const problem = stateProblem(state);
      if (problem) throw new BoardError(422, problem);
      if (JSON.stringify(state).length >= MAX_STATE_LENGTH) throw new BoardError(413, "This board is too large to save.");
      const board = await readAt(id, file.relative);
      if (base !== undefined && board.hash !== base) throw new BoardError(409, "The board changed on disk since it was read.", { hash: board.hash });
      board.state = state;
      await write(id, board, file.folder);
      return (await readAt(id, file.relative)).hash;
    },
    /** Put the things of one folder in this order: ids for boards, names with a "/" for folders. An empty list goes back to the default. */
    async setOrder(folder, keys) {
      await existingFolder(folder);
      if (!Array.isArray(keys) || keys.length > MAX_ORDER_KEYS || !keys.every(orderKey)) throw new BoardError(400, "That is not an order.");
      await editOrder(order => { order[folder] = [...new Set(keys)]; });
      return readOrder();
    },
    async read(id) {
      const file = await locate(id);
      const { state, ...rest } = await readAt(id, file.relative);
      return { ...summary({ ...rest, state }, file.folder), state };
    },
    /** Makes a board. `id`, `createdAt` and `createdBy` are for an import, which keeps them; without them they are made here. */
    async create({ name, state, folder = "", id: wanted, createdAt, createdBy }) {
      name = named(name);
      const problem = stateProblem(state);
      if (problem) throw new BoardError(422, problem);
      if (JSON.stringify(state).length >= MAX_STATE_LENGTH) throw new BoardError(413, "This board is too large to save.");
      await existingFolder(folder);
      const taken = new Set((await scan()).files.map(file => file.id));
      let id = typeof wanted === "string" && BOARD_ID.test(wanted) && !taken.has(wanted) ? wanted : null;
      while (!id || taken.has(id)) id = `bd-${randomBytes(4).toString("hex")}`;
      const board = { id, name, createdAt: typeof createdAt === "string" && !Number.isNaN(Date.parse(createdAt)) ? createdAt : new Date().toISOString(), createdBy: typeof createdBy === "string" ? cleanName(createdBy) : await author(), state };
      await write(id, board, folder);
      return summary(board, folder);
    },
    /** A copy of a board, beside the original, named "<name> copy" unless a name is given. */
    async duplicate(id, { name } = {}) {
      const file = await locate(id);
      const source = await readAt(id, file.relative);
      return api.create({ name: name ?? `${source.name} copy`, state: source.state, folder: file.folder });
    },
    /**
     * Put a board back exactly as it was (its id, date, author and folder kept), for an undone delete.
     * Refuses when that id is in use, or the folder is gone.
     */
    async restore(id, board) {
      if (!BOARD_ID.test(id)) throw new BoardError(400, "That is not a board id.");
      const name = named(board?.name);
      const problem = stateProblem(board?.state);
      if (problem) throw new BoardError(422, problem);
      if (typeof board.createdAt !== "string" || Number.isNaN(Date.parse(board.createdAt))) throw new BoardError(422, "That board has no valid date.");
      const folder = board.folder ?? "";
      await existingFolder(folder);
      if ((await scan()).files.some(file => file.id === id)) throw new BoardError(409, "A board with that id exists already.");
      const restored = { id, name, createdAt: board.createdAt, createdBy: cleanName(board.createdBy), state: board.state };
      await write(id, restored, folder);
      return summary(restored, folder);
    },
    /**
     * Put new contents in a saved board. Its file, id, name, folder, date and author stay, so it keeps its place in the
     * list whichever way the list is ordered. The old contents are gone (git has them).
     */
    async replaceState(id, state) {
      const file = await locate(id);
      const problem = stateProblem(state);
      if (problem) throw new BoardError(422, problem);
      if (JSON.stringify(state).length >= MAX_STATE_LENGTH) throw new BoardError(413, "This board is too large to save.");
      const board = await readAt(id, file.relative);
      board.state = state;
      await write(id, board, file.folder);
      return summary(board, file.folder);
    },
    async rename(id, name) {
      const file = await locate(id);
      const board = await readAt(id, file.relative);
      board.name = named(name);
      await write(id, board, file.folder);
      return summary(board, file.folder);
    },
    /** Move a board into a folder ("" is the top), or out of one. Its file is moved, so git sees a move. */
    async move(id, folder) {
      const file = await locate(id);
      const target = await existingFolder(folder);
      const board = await readAt(id, file.relative);
      if (folder !== file.folder) {
        await rename(path.join(dir, ...file.relative.split("/")), path.join(target, `${id}.json`));
        await editOrder(order => without(order, entry => entry === id));
      }
      return summary(board, folder);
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
      if (segmentsOf(parent).length >= MAX_FOLDER_DEPTH) throw new BoardError(400, `Folders can go ${MAX_FOLDER_DEPTH} deep.`);
      let chosen = base;
      for (let n = 2; await exists(path.join(where, chosen)); n++) {
        if (exact) throw new BoardError(409, "A folder with that name is already there.");
        const suffix = `-${n}`;
        chosen = base.slice(0, MAX_FOLDER_NAME - suffix.length) + suffix;
      }
      await mkdir(where, { recursive: true });
      await mkdir(path.join(where, chosen));
      await writeFile(path.join(where, chosen, ".gitkeep"), "");
      return { path: joined(parent, chosen) };
    },
    async renameFolder(folder, name) {
      if (folder === "") throw new BoardError(400, "That is not a folder.");
      const from = await existingFolder(folder);
      const next = folderNamed(name), parent = parentOf(folder);
      const to = path.join(path.dirname(from), next);
      // "a" to "A" is the same folder on a file system that ignores case: only a different folder in the way refuses.
      if (next !== folder.split("/").pop() && next.toLowerCase() !== folder.split("/").pop().toLowerCase() && await exists(to)) throw new BoardError(409, "A folder with that name is already there.");
      if (next !== folder.split("/").pop()) {
        await rename(from, to);
        const leaf = folder.split("/").pop();
        await editOrder(order => { if (order[parent]) order[parent] = order[parent].map(entry => entry === `${leaf}/` ? `${next}/` : entry); retarget(order, folder, joined(parent, next)); });
      }
      return { path: joined(parent, next) };
    },
    /** Move a folder, with all it holds, into another folder ("" is the top). */
    async moveFolder(folder, parent) {
      if (folder === "") throw new BoardError(400, "That is not a folder.");
      const from = await existingFolder(folder);
      const into = await existingFolder(parent);
      if (parent === folder || parent.startsWith(`${folder}/`)) throw new BoardError(400, "A folder cannot go inside itself.");
      const leaf = folder.split("/").pop();
      if (parentOf(folder) === parent) return { path: folder };
      const { folders } = await scan();
      const height = Math.max(0, ...folders.filter(item => item === folder || item.startsWith(`${folder}/`)).map(item => segmentsOf(item).length - segmentsOf(folder).length));
      if (segmentsOf(parent).length + 1 + height > MAX_FOLDER_DEPTH) throw new BoardError(400, `Folders can go ${MAX_FOLDER_DEPTH} deep.`);
      const to = path.join(into, leaf);
      if (await exists(to)) throw new BoardError(409, "A folder with that name is already there.");
      await rename(from, to);
      await editOrder(order => { if (order[parentOf(folder)]) order[parentOf(folder)] = order[parentOf(folder)].filter(entry => entry !== `${leaf}/`); retarget(order, folder, joined(parent, leaf)); });
      return { path: joined(parent, leaf) };
    },
    /**
     * Delete a folder. What it holds is not deleted: its boards and folders move up into the folder it was in (a folder whose
     * name is taken there becomes "name-2", and so on), in the place the folder had in that folder's order. Answers with
     * what moved, so a person's Undo can put it back: { path, parent, boards: [id], folders: [{ from, to }] }.
     */
    async removeFolder(folder) {
      if (folder === "") throw new BoardError(400, "That is not a folder.");
      const from = await existingFolder(folder);
      const parent = parentOf(folder), leaf = folder.split("/").pop(), up = await existingFolder(parent);
      const entries = await readdir(from, { withFileTypes: true });
      const files = entries.filter(entry => entry.isFile() && FILE.test(entry.name));
      for (const file of files) if (await exists(path.join(up, file.name))) throw new BoardError(409, "A board with the same id is already in the folder above.");
      const folders = [];
      for (const entry of entries.filter(item => item.isDirectory() && item.name === tidyFolderName(item.name)).sort((a, b) => a.name.localeCompare(b.name))) {
        let name = entry.name;
        for (let n = 2; name === leaf || await exists(path.join(up, name)); n++) { const suffix = `-${n}`; name = entry.name.slice(0, MAX_FOLDER_NAME - suffix.length) + suffix; }
        await rename(path.join(from, entry.name), path.join(up, name));
        folders.push({ from: entry.name, to: name });
      }
      const boards = [];
      for (const file of files) { await rename(path.join(from, file.name), path.join(up, file.name)); boards.push(FILE.exec(file.name)[1]); }
      await rm(from, { recursive: true });
      await editOrder(order => {
        const renamedTo = new Map(folders.map(item => [`${item.from}/`, `${item.to}/`]));
        const moved = new Set([...boards, ...folders.map(item => `${item.to}/`)]);
        const own = (order[folder] ?? []).map(entry => renamedTo.get(entry) ?? entry).filter(entry => moved.has(entry));
        for (const item of folders) retarget(order, joined(folder, item.from), joined(parent, item.to));
        dropFolderOrder(order, folder);
        if (order[parent]) { const at = order[parent].indexOf(`${leaf}/`); if (at >= 0) order[parent].splice(at, 1, ...own.filter(entry => !order[parent].includes(entry))); }
      });
      return { path: folder, parent, boards, folders };
    },
  };
  return api;
}
