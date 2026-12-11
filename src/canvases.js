// The canvases of a project: each one is a folder, `<canvases>/<id>/`, holding `canvas.json` (its name) and `boards/` (one
// file per board, in real folders, see boards.js). Nothing is kept in one shared index, so two people adding canvases never
// touch the same file. A canvas's id is a slug made once, when it is made, and never changes; its name can.
//
// A project from before boards (one `canvas.json`, a `layouts` folder) is moved here by `migrate`, once.
import path from "node:path";
import { randomBytes } from "node:crypto";
import { cp, mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { CANVAS_ID, CANVAS_FORMAT_META, CANVAS_FORMATS_META, cleanName, canvasFile, defaultBoardName, parseCanvasFile, parseBoardFile, portableState } from "../client/board-file.js";
import { createBoardStore, BoardError, MAX_FOLDER_DEPTH } from "./boards.js";
import { listRows } from "../client/boards-tree.js";

const META = "canvas.json", BOARDS = "boards";
// A deleted canvas is moved aside here first, so it can be brought back (canvas.restore, Undo on the home screen). The folder
// ignores itself in git, and what is in it for more than a week goes for good.
const TRASH = ".trash", TRASH_DAYS = 7, TRASH_ID = /^[a-z0-9][a-z0-9-]{0,59}~[a-f0-9]{8}$/;
// Where a canvas kept its boards while boards were called pages (before 2.0). Moved to `boards/` the first time it is read.
const OLD_BOARDS = "pages";
const MAIN = { id: "main", name: "Main" };

const slugOf = name => String(name).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "") || "canvas";

/**
 * The canvases kept in `dir`. `emptyState()` is the state of a board with nothing on it (what the document layer knows how to make).
 * `legacy` names where a project from before boards kept its canvas ({ documentFile, layoutsDir }), so they can be moved in.
 */
export function createCanvasStore({ dir, root, emptyState, legacy, author }) {
  const boardsOf = id => createBoardStore({ dir: path.join(dir, id, BOARDS), root, ...(author ? { author } : {}) });
  const stores = new Map();
  const storeOf = id => { if (!stores.has(id)) stores.set(id, boardsOf(id)); return stores.get(id); };

  async function readMeta(id) {
    let meta;
    try { meta = JSON.parse(await readFile(path.join(dir, id, META), "utf8")); } catch { return null; }
    if (!meta || !CANVAS_FORMATS_META.includes(meta.format) || typeof meta.name !== "string" || !cleanName(meta.name)) return null;
    return { id, name: cleanName(meta.name), createdAt: typeof meta.createdAt === "string" ? meta.createdAt : undefined, createdBy: typeof meta.createdBy === "string" ? meta.createdBy : "" };
  }
  async function writeMeta(id, meta) {
    const file = path.join(dir, id, META), temporary = `${file}.${randomBytes(4).toString("hex")}.tmp`;
    await mkdir(path.dirname(file), { recursive: true });
    try { await writeFile(temporary, `${JSON.stringify({ format: CANVAS_FORMAT_META, version: 1, name: meta.name, createdAt: meta.createdAt, createdBy: meta.createdBy ?? "" }, null, 2)}\n`); await rename(temporary, file); }
    finally { await rm(temporary, { force: true }); }
  }
  /**
   * A canvas whose boards are still in `pages/` (made before 2.0, or by somebody still on it) gets them moved into `boards/`.
   * Nothing is overwritten: a file or folder already in `boards/` stays, and the same one in `pages/` is left where it is.
   */
  async function upgrade(id) {
    const from = path.join(dir, id, OLD_BOARDS), to = path.join(dir, id, BOARDS);
    let entries;
    try { entries = await readdir(from, { withFileTypes: true }); } catch { return; }
    const merge = async (source, target) => {
      if (!(await readdir(target).then(() => true, () => false))) { await rename(source, target); return; }
      for (const entry of await readdir(source, { withFileTypes: true })) {
        const inner = path.join(source, entry.name), outer = path.join(target, entry.name);
        if (entry.isDirectory()) await merge(inner, outer);
        else if (!(await readFile(outer).then(() => true, () => false))) await rename(inner, outer);
      }
      if (!(await readdir(source)).length) await rm(source, { recursive: true, force: true });
    };
    if (!entries.length) { await rm(from, { recursive: true, force: true }); return; }
    await merge(from, to).catch(() => {});
  }
  const ids = async () => {
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { return []; }
    return entries.filter(entry => entry.isDirectory() && CANVAS_ID.test(entry.name)).map(entry => entry.name).sort();
  };
  const named = value => {
    const name = cleanName(value);
    if (!name) throw new BoardError(400, "A canvas needs a name.");
    return name;
  };
  async function freeId(wanted) {
    const taken = new Set(await ids());
    let id = wanted, n = 2;
    while (taken.has(id)) id = `${wanted.slice(0, 55)}-${n++}`;
    return id;
  }

  // ---- A project from before boards ----
  let migrating = null;
  /**
   * The canvas the project had (`canvas.json`) becomes the first board of a canvas named Main, and each saved layout becomes
   * a board in it, with the same folders and order. Nothing is deleted before the new files are in place. Runs once: when
   * the canvases folder is there, there is nothing to do.
   */
  function migrate() {
    migrating ??= (async () => {
      if (!legacy) return;
      const exists = async target => readdir(target).then(() => true, () => false);
      if (await exists(dir)) return;
      const hasLayouts = await exists(legacy.layoutsDir), document = await readFile(legacy.documentFile, "utf8").catch(() => null);
      if (!hasLayouts && document === null) return;
      const staging = path.join(path.dirname(dir), `.canvases-${randomBytes(4).toString("hex")}`);
      try {
        await mkdir(path.join(staging, MAIN.id), { recursive: true });
        const boardsDir = path.join(staging, MAIN.id, BOARDS);
        if (hasLayouts) await cp(legacy.layoutsDir, boardsDir, { recursive: true });
        else await mkdir(boardsDir, { recursive: true });
        const store = createBoardStore({ dir: boardsDir, root });
        const created = new Date().toISOString();
        await writeFile(path.join(staging, MAIN.id, META), `${JSON.stringify({ format: CANVAS_FORMAT_META, version: 1, name: MAIN.name, createdAt: created, createdBy: "" }, null, 2)}\n`);
        let first = null;
        if (document !== null) {
          let state = null;
          try { state = JSON.parse(document).state; } catch { /* a damaged file is left where it is */ }
          if (state) first = await store.create({ name: defaultBoardName(), state: portableState(state), folder: "" }).catch(() => null);
        }
        if (!first && !(await store.list()).boards.length) first = await store.create({ name: defaultBoardName(), state: emptyState(), folder: "" });
        // The canvas the project had comes first, then the layouts in the order they had.
        if (first) await store.setOrder("", [first.id, ...((await store.list()).order[""] ?? [])]);
        await rename(staging, dir);
      } catch (error) {
        await rm(staging, { recursive: true, force: true });
        if (await exists(dir)) return;
        throw error;
      }
      // Moved in: the old files go, git keeps their history.
      await rm(legacy.documentFile, { force: true });
      if (hasLayouts) await rm(legacy.layoutsDir, { recursive: true, force: true });
    })().catch(error => { migrating = null; throw error; });
    return migrating;
  }

  const api = {
    dir,
    /** Every canvas: { id, name, createdAt, boards, changed }, by name. */
    async list() {
      await migrate();
      for (const id of await ids()) await upgrade(id);
      const out = [];
      for (const id of await ids()) {
        const meta = await readMeta(id);
        if (!meta) continue;
        const { boards } = await storeOf(id).list();
        out.push({ ...meta, boards: boards.length, changed: boards.reduce((latest, board) => Math.max(latest, board.changed ?? 0), 0) || undefined });
      }
      return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) || a.id.localeCompare(b.id));
    },
    /** One canvas: { id, name, createdAt, createdBy, boards } where `boards` is its board store. Refuses with a 404 when there is none. */
    async open(id) {
      await migrate();
      if (typeof id !== "string" || !CANVAS_ID.test(id)) throw new BoardError(404, "That canvas does not exist.");
      await upgrade(id);
      const meta = await readMeta(id);
      if (!meta) throw new BoardError(404, "That canvas does not exist.");
      return { ...meta, boards: storeOf(id) };
    },
    /** Finds a canvas by id, or by its name when that names exactly one. */
    async find(wanted) {
      const all = await api.list();
      const byId = all.find(canvas => canvas.id === wanted);
      if (byId) return byId;
      const byName = all.filter(canvas => canvas.name.toLowerCase() === String(wanted).trim().toLowerCase());
      if (byName.length === 1) return byName[0];
      throw new BoardError(404, byName.length ? `More than one canvas is called "${wanted}". Use its id.` : `There is no canvas "${wanted}".`);
    },
    async create({ name, id, createdAt = new Date().toISOString(), firstBoard = true } = {}) {
      await migrate();
      name = named(name);
      const slug = await freeId(id && CANVAS_ID.test(id) ? id : slugOf(name));
      const meta = { name, createdAt, createdBy: author ? await author() : "" };
      await writeMeta(slug, meta);
      if (firstBoard) await storeOf(slug).create({ name: defaultBoardName(), state: emptyState(), folder: "" });
      return { id: slug, name, createdAt, boards: firstBoard ? 1 : 0 };
    },
    async rename(id, name) {
      const canvas = await api.open(id);
      await writeMeta(id, { name: named(name), createdAt: canvas.createdAt, createdBy: canvas.createdBy });
      return { id, name: named(name) };
    },
    /** Moves a canvas into the trash. Returns the name to bring it back with (`restore`). */
    async remove(id) {
      await api.open(id);
      const trash = path.join(dir, TRASH);
      await mkdir(trash, { recursive: true });
      await writeFile(path.join(trash, ".gitignore"), "*\n");
      // What was deleted long ago goes for good.
      for (const entry of await readdir(trash, { withFileTypes: true })) {
        if (!entry.isDirectory() || !TRASH_ID.test(entry.name)) continue;
        const since = await stat(path.join(trash, entry.name)).then(info => Date.now() - info.mtimeMs, () => 0);
        if (since > TRASH_DAYS * 864e5) await rm(path.join(trash, entry.name), { recursive: true, force: true });
      }
      const token = `${id}~${randomBytes(4).toString("hex")}`;
      await rename(path.join(dir, id), path.join(trash, token));
      await utimes(path.join(trash, token), new Date(), new Date()).catch(() => {});
      stores.delete(id);
      return { restore: token };
    },
    /** Brings back a canvas from the trash, under its own id. Refuses when that id is taken again or the trash no longer has it. */
    async restore(token) {
      await migrate();
      if (typeof token !== "string" || !TRASH_ID.test(token)) throw new BoardError(400, "That is not a deleted canvas: give the `restore` that canvas.delete returned.");
      const id = token.slice(0, token.indexOf("~")), from = path.join(dir, TRASH, token);
      if (!(await stat(from).then(info => info.isDirectory(), () => false))) throw new BoardError(404, "That deleted canvas is not kept any more (the trash keeps them for a week).");
      if ((await ids()).includes(id)) throw new BoardError(409, `A canvas "${id}" exists again, so the deleted one cannot come back under that id.`);
      await rename(from, path.join(dir, id));
      const meta = await readMeta(id);
      return { id, name: meta?.name ?? id };
    },
    /** A copy of a canvas with all its boards and folders, named "<name> copy" unless a name is given. */
    async duplicate(id, { name } = {}) {
      const canvas = await api.open(id);
      const copyName = named(name ?? `${canvas.name} copy`), slug = await freeId(slugOf(copyName));
      await cp(path.join(dir, id), path.join(dir, slug), { recursive: true });
      await writeMeta(slug, { name: copyName, createdAt: new Date().toISOString(), createdBy: author ? await author() : "" });
      return { id: slug, name: copyName };
    },
    /** The text of the file Export gives: the whole canvas, every board with its folder, and the order. */
    async exportFile(id) {
      const canvas = await api.open(id), { boards, folders, order } = await canvas.boards.list();
      const full = [];
      for (const board of boards) full.push(await canvas.boards.read(board.id));
      return canvasFile({ name: canvas.name, boards: full, folders, order });
    },
    /** Makes a canvas from the text of an exported file (or of a single board file). Returns { id, name, boards }. */
    async importFile(text, { name } = {}) {
      const read = parseCanvasFile(text);
      if (read.error) throw new BoardError(422, read.error);
      const made = await api.create({ name: name ?? read.name, firstBoard: false });
      const store = storeOf(made.id);
      try {
        for (const folder of [...new Set([...read.folders, ...read.boards.map(board => board.folder)])].filter(Boolean)) {
          const names = folder.split("/");
          if (names.length > MAX_FOLDER_DEPTH) continue;
          let parent = "";
          for (const part of names) {
            const target = parent ? `${parent}/${part}` : part;
            try { await store.createFolder({ parent, name: part, exact: true }); } catch (error) { if (!(error instanceof BoardError) || error.status !== 409) throw error; }
            parent = target;
          }
        }
        for (const board of read.boards) {
          let folder = board.folder;
          try { await store.create({ ...board, folder }); } catch (error) { if (!(error instanceof BoardError) || error.status !== 404) throw error; await store.create({ ...board, folder: "" }); }
        }
        for (const [folder, keys] of Object.entries(read.order)) { try { await store.setOrder(folder, keys); } catch { /* an order that does not fit is dropped */ } }
      } catch (error) {
        await rm(path.join(dir, made.id), { recursive: true, force: true });
        stores.delete(made.id);
        throw error;
      }
      return { id: made.id, name: made.name, boards: read.boards.length };
    },
    /** Deletes a board. A canvas keeps at least one. */
    async removeBoard(id, boardId) {
      const { boards } = await (await api.open(id)).boards.list();
      if (boards.some(board => board.id === boardId) && boards.length <= 1) throw new BoardError(409, "A canvas needs at least one board.");
      await storeOf(id).remove(boardId);
    },
    /** Deletes a folder of boards. Its boards and folders move up into the folder it was in (see the board store's `removeFolder`). */
    async removeFolder(id, folder) {
      return storeOf(id).removeFolder(folder);
    },
    /** The id of the board to show when none is named: the first one in the order the list shows. */
    async firstBoard(id) {
      const { boards, folders, order } = await (await api.open(id)).boards.list();
      const rows = listRows({ items: boards, folders, order, open: new Set(folders) });
      return rows.find(row => row.kind === "board")?.item.id ?? null;
    },
  };
  return api;
}

export { BoardError, parseBoardFile };
