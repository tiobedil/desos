import path from "node:path";
import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { LAYOUT_ID, MAX_STATE_LENGTH, cleanName, parseLayoutFile, projectLayoutFile, stateProblem } from "../client/layout-file.js";

/** A refusal with the HTTP status it deserves and words for the person. */
export class LayoutError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const FILE = /^(lay-[0-9a-f]{8})\.json$/;

/** The name git has for whoever is saving, or "" when it has none. */
const gitUser = root => new Promise(resolve =>
  execFile("git", ["config", "user.name"], { cwd: root, timeout: 3000 }, (error, out) => resolve(error ? "" : cleanName(String(out)))));

/**
 * The layouts a project keeps in one folder, a file each: `<folder>/<id>.json`.
 * Files are never edited in place by two people, so git has nothing to merge: a
 * layout is made once, can be renamed, and can be deleted.
 */
export function createLayoutStore({ dir, root, author = () => gitUser(root) }) {
  const fileOf = id => {
    if (!LAYOUT_ID.test(id)) throw new LayoutError(400, "That is not a layout id.");
    return path.join(dir, `${id}.json`);
  };
  const summary = layout => {
    const { id, name, createdAt, createdBy, state } = layout;
    return { id, name, createdAt, createdBy, screens: state.order?.length ?? 0, texts: state.texts?.length ?? 0, arrows: state.arrows?.length ?? 0 };
  };
  const readFileOf = async id => {
    const file = fileOf(id);
    let text;
    try { text = await readFile(file, "utf8"); } catch { throw new LayoutError(404, "That layout does not exist."); }
    const layout = parseLayoutFile(text);
    if (layout.error || layout.id !== id || !layout.name) throw new LayoutError(422, "That layout file is damaged.");
    return layout;
  };
  // Written beside its target, then renamed over it, so a reader never sees half a file.
  const write = async (id, layout) => {
    await mkdir(dir, { recursive: true });
    const temporary = path.join(dir, `.${id}.${randomBytes(4).toString("hex")}.tmp`);
    try { await writeFile(temporary, projectLayoutFile(layout)); await rename(temporary, fileOf(id)); }
    finally { await rm(temporary, { force: true }); }
  };
  const named = value => {
    const name = cleanName(value);
    if (!name) throw new LayoutError(400, "A layout needs a name.");
    return name;
  };

  return {
    /** Every readable layout, newest first, and the files in the folder that could not be read. */
    async list() {
      let files = [];
      try { files = await readdir(dir); } catch { /* no folder yet: nothing saved */ }
      const layouts = [], unreadable = [];
      for (const file of files.filter(name => FILE.test(name)).sort()) {
        try { layouts.push(summary(await readFileOf(FILE.exec(file)[1]))); } catch { unreadable.push(file); }
      }
      layouts.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)) || a.id.localeCompare(b.id));
      return { layouts, unreadable };
    },
    async read(id) {
      const { state, ...rest } = await readFileOf(id);
      return { ...summary({ ...rest, state }), state };
    },
    async create({ name, state }) {
      name = named(name);
      const problem = stateProblem(state);
      if (problem) throw new LayoutError(422, problem);
      if (JSON.stringify(state).length >= MAX_STATE_LENGTH) throw new LayoutError(413, "This layout is too large to save.");
      let id;
      do id = `lay-${randomBytes(4).toString("hex")}`; while ((await readdir(dir).catch(() => [])).includes(`${id}.json`));
      const layout = { id, name, createdAt: new Date().toISOString(), createdBy: await author(), state };
      await write(id, layout);
      return summary(layout);
    },
    /**
     * Put a layout back exactly as it was (its id, date and author kept), for an undone delete.
     * Refuses when that id is in use.
     */
    async restore(id, layout) {
      fileOf(id);
      const name = named(layout?.name);
      const problem = stateProblem(layout?.state);
      if (problem) throw new LayoutError(422, problem);
      if (typeof layout.createdAt !== "string" || Number.isNaN(Date.parse(layout.createdAt))) throw new LayoutError(422, "That layout has no valid date.");
      if ((await readdir(dir).catch(() => [])).includes(`${id}.json`)) throw new LayoutError(409, "A layout with that id exists already.");
      const restored = { id, name, createdAt: layout.createdAt, createdBy: cleanName(layout.createdBy), state: layout.state };
      await write(id, restored);
      return summary(restored);
    },
    async rename(id, name) {
      const layout = await readFileOf(id);
      layout.name = named(name);
      await write(id, layout);
      return summary(layout);
    },
    async remove(id) {
      await readFileOf(id);
      await rm(fileOf(id));
    },
  };
}
