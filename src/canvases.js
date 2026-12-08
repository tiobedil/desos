// The canvases of a project: each one is a folder, `<canvases>/<id>/`, holding `canvas.json` (its name) and `pages/` (one
// file per page, in real folders, see pages.js). Nothing is kept in one shared index, so two people adding canvases never
// touch the same file. A canvas's id is a slug made once, when it is made, and never changes; its name can.
//
// A project from before pages (one `canvas.json`, a `layouts` folder) is moved here by `migrate`, once.
import path from "node:path";
import { randomBytes } from "node:crypto";
import { cp, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { CANVAS_ID, CANVAS_FORMAT_META, cleanName, canvasFile, defaultPageName, parseCanvasFile, parsePageFile, portableState } from "../client/page-file.js";
import { createPageStore, PageError, MAX_FOLDER_DEPTH } from "./pages.js";
import { listRows } from "../client/pages-tree.js";

const META = "canvas.json", PAGES = "pages";
const MAIN = { id: "main", name: "Main" };

const slugOf = name => String(name).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "") || "canvas";

/**
 * The canvases kept in `dir`. `emptyState()` is the state of a page with nothing on it (what the document layer knows how to make).
 * `legacy` names where a project from before pages kept its canvas ({ documentFile, layoutsDir }), so they can be moved in.
 */
export function createCanvasStore({ dir, root, emptyState, legacy, author }) {
  const pagesOf = id => createPageStore({ dir: path.join(dir, id, PAGES), root, ...(author ? { author } : {}) });
  const stores = new Map();
  const storeOf = id => { if (!stores.has(id)) stores.set(id, pagesOf(id)); return stores.get(id); };

  async function readMeta(id) {
    let meta;
    try { meta = JSON.parse(await readFile(path.join(dir, id, META), "utf8")); } catch { return null; }
    if (!meta || meta.format !== CANVAS_FORMAT_META || typeof meta.name !== "string" || !cleanName(meta.name)) return null;
    return { id, name: cleanName(meta.name), createdAt: typeof meta.createdAt === "string" ? meta.createdAt : undefined, createdBy: typeof meta.createdBy === "string" ? meta.createdBy : "" };
  }
  async function writeMeta(id, meta) {
    const file = path.join(dir, id, META), temporary = `${file}.${randomBytes(4).toString("hex")}.tmp`;
    await mkdir(path.dirname(file), { recursive: true });
    try { await writeFile(temporary, `${JSON.stringify({ format: CANVAS_FORMAT_META, version: 1, name: meta.name, createdAt: meta.createdAt, createdBy: meta.createdBy ?? "" }, null, 2)}\n`); await rename(temporary, file); }
    finally { await rm(temporary, { force: true }); }
  }
  const ids = async () => {
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { return []; }
    return entries.filter(entry => entry.isDirectory() && CANVAS_ID.test(entry.name)).map(entry => entry.name).sort();
  };
  const named = value => {
    const name = cleanName(value);
    if (!name) throw new PageError(400, "A canvas needs a name.");
    return name;
  };
  async function freeId(wanted) {
    const taken = new Set(await ids());
    let id = wanted, n = 2;
    while (taken.has(id)) id = `${wanted.slice(0, 55)}-${n++}`;
    return id;
  }

  // ---- A project from before pages ----
  let migrating = null;
  /**
   * The canvas the project had (`canvas.json`) becomes the first page of a canvas named Main, and each saved layout becomes
   * a page in it, with the same folders and order. Nothing is deleted before the new files are in place. Runs once: when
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
        const pagesDir = path.join(staging, MAIN.id, PAGES);
        if (hasLayouts) await cp(legacy.layoutsDir, pagesDir, { recursive: true });
        else await mkdir(pagesDir, { recursive: true });
        const store = createPageStore({ dir: pagesDir, root });
        const created = new Date().toISOString();
        await writeFile(path.join(staging, MAIN.id, META), `${JSON.stringify({ format: CANVAS_FORMAT_META, version: 1, name: MAIN.name, createdAt: created, createdBy: "" }, null, 2)}\n`);
        let first = null;
        if (document !== null) {
          let state = null;
          try { state = JSON.parse(document).state; } catch { /* a damaged file is left where it is */ }
          if (state) first = await store.create({ name: defaultPageName(), state: portableState(state), folder: "" }).catch(() => null);
        }
        if (!first && !(await store.list()).pages.length) first = await store.create({ name: defaultPageName(), state: emptyState(), folder: "" });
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
    /** Every canvas: { id, name, createdAt, pages, changed }, by name. */
    async list() {
      await migrate();
      const out = [];
      for (const id of await ids()) {
        const meta = await readMeta(id);
        if (!meta) continue;
        const { pages } = await storeOf(id).list();
        out.push({ ...meta, pages: pages.length, changed: pages.reduce((latest, page) => Math.max(latest, page.changed ?? 0), 0) || undefined });
      }
      return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) || a.id.localeCompare(b.id));
    },
    /** One canvas: { id, name, createdAt, createdBy, pages } where `pages` is its page store. Refuses with a 404 when there is none. */
    async open(id) {
      await migrate();
      if (typeof id !== "string" || !CANVAS_ID.test(id)) throw new PageError(404, "That canvas does not exist.");
      const meta = await readMeta(id);
      if (!meta) throw new PageError(404, "That canvas does not exist.");
      return { ...meta, pages: storeOf(id) };
    },
    /** Finds a canvas by id, or by its name when that names exactly one. */
    async find(wanted) {
      const all = await api.list();
      const byId = all.find(canvas => canvas.id === wanted);
      if (byId) return byId;
      const byName = all.filter(canvas => canvas.name.toLowerCase() === String(wanted).trim().toLowerCase());
      if (byName.length === 1) return byName[0];
      throw new PageError(404, byName.length ? `More than one canvas is called "${wanted}". Use its id.` : `There is no canvas "${wanted}".`);
    },
    async create({ name, id, createdAt = new Date().toISOString(), firstPage = true } = {}) {
      await migrate();
      name = named(name);
      const slug = await freeId(id && CANVAS_ID.test(id) ? id : slugOf(name));
      const meta = { name, createdAt, createdBy: author ? await author() : "" };
      await writeMeta(slug, meta);
      if (firstPage) await storeOf(slug).create({ name: defaultPageName(), state: emptyState(), folder: "" });
      return { id: slug, name, createdAt, pages: firstPage ? 1 : 0 };
    },
    async rename(id, name) {
      const canvas = await api.open(id);
      await writeMeta(id, { name: named(name), createdAt: canvas.createdAt, createdBy: canvas.createdBy });
      return { id, name: named(name) };
    },
    async remove(id) {
      await api.open(id);
      await rm(path.join(dir, id), { recursive: true });
      stores.delete(id);
    },
    /** A copy of a canvas with all its pages and folders, named "<name> copy" unless a name is given. */
    async duplicate(id, { name } = {}) {
      const canvas = await api.open(id);
      const copyName = named(name ?? `${canvas.name} copy`), slug = await freeId(slugOf(copyName));
      await cp(path.join(dir, id), path.join(dir, slug), { recursive: true });
      await writeMeta(slug, { name: copyName, createdAt: new Date().toISOString(), createdBy: author ? await author() : "" });
      return { id: slug, name: copyName };
    },
    /** The text of the file Export gives: the whole canvas, every page with its folder, and the order. */
    async exportFile(id) {
      const canvas = await api.open(id), { pages, folders, order } = await canvas.pages.list();
      const full = [];
      for (const page of pages) full.push(await canvas.pages.read(page.id));
      return canvasFile({ name: canvas.name, pages: full, folders, order });
    },
    /** Makes a canvas from the text of an exported file (or of a single page file). Returns { id, name, pages }. */
    async importFile(text, { name } = {}) {
      const read = parseCanvasFile(text);
      if (read.error) throw new PageError(422, read.error);
      const made = await api.create({ name: name ?? read.name, firstPage: false });
      const store = storeOf(made.id);
      try {
        for (const folder of [...new Set([...read.folders, ...read.pages.map(page => page.folder)])].filter(Boolean)) {
          const names = folder.split("/");
          if (names.length > MAX_FOLDER_DEPTH) continue;
          let parent = "";
          for (const part of names) {
            const target = parent ? `${parent}/${part}` : part;
            try { await store.createFolder({ parent, name: part, exact: true }); } catch (error) { if (!(error instanceof PageError) || error.status !== 409) throw error; }
            parent = target;
          }
        }
        for (const page of read.pages) {
          let folder = page.folder;
          try { await store.create({ ...page, folder }); } catch (error) { if (!(error instanceof PageError) || error.status !== 404) throw error; await store.create({ ...page, folder: "" }); }
        }
        for (const [folder, keys] of Object.entries(read.order)) { try { await store.setOrder(folder, keys); } catch { /* an order that does not fit is dropped */ } }
      } catch (error) {
        await rm(path.join(dir, made.id), { recursive: true, force: true });
        stores.delete(made.id);
        throw error;
      }
      return { id: made.id, name: made.name, pages: read.pages.length };
    },
    /** Deletes a page. A canvas keeps at least one. */
    async removePage(id, pageId) {
      const { pages } = await (await api.open(id)).pages.list();
      if (pages.some(page => page.id === pageId) && pages.length <= 1) throw new PageError(409, "A canvas needs at least one page.");
      await storeOf(id).remove(pageId);
    },
    /** Deletes a folder of pages with everything in it. A canvas keeps at least one page. */
    async removeFolder(id, folder) {
      const { pages } = await (await api.open(id)).pages.list();
      if (!pages.some(page => page.folder !== folder && !page.folder.startsWith(`${folder}/`))) throw new PageError(409, "A canvas needs at least one page.");
      await storeOf(id).removeFolder(folder);
    },
    /** The id of the page to show when none is named: the first one in the order the list shows. */
    async firstPage(id) {
      const { pages, folders, order } = await (await api.open(id)).pages.list();
      const rows = listRows({ items: pages, folders, order, open: new Set(folders) });
      return rows.find(row => row.kind === "page")?.item.id ?? null;
    },
  };
  return api;
}

export { PageError, parsePageFile };
