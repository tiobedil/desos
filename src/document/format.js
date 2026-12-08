// The canvas document: what is on the canvas, kept in one file in the project so a person, an AI agent
// and the command line all work on the same thing. The file wraps the canvas state (the same state a saved
// layout holds, see client/layout-file.js) so it can be told apart from any other JSON.
//
// Nothing here touches the page or the network: it runs in the dev server and in the command line.
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { portableState, stateProblem } from "../../client/layout-file.js";

export const DOCUMENT_FORMAT = "tio-canvas-document";
/** The version of the file. A file from an older version is upgraded by `migrate` as it is read. */
export const DOCUMENT_VERSION = 1;
export const DEFAULT_DOCUMENT = "canvas.json";

/** Upgrades older documents one version at a time. Add a step here when DOCUMENT_VERSION grows. */
const MIGRATIONS = {};
export function migrate(file) {
  let current = file;
  while (current.version < DOCUMENT_VERSION) {
    const step = MIGRATIONS[current.version];
    if (!step) throw new DocumentError(`This canvas file (version ${current.version}) cannot be upgraded.`);
    current = step(current);
  }
  return current;
}

/** A refusal in words for the person (or agent) who asked. */
export class DocumentError extends Error {
  constructor(message, details) { super(message); this.name = "DocumentError"; if (details !== undefined) this.details = details; }
}

/** The text of the file for a state. Key order is fixed and one object takes a few lines, so the same canvas always gives the same text and a change shows as a small diff. */
export function documentText(state) {
  return JSON.stringify({ format: DOCUMENT_FORMAT, version: DOCUMENT_VERSION, state: portableState(state) }, null, 2) + "\n";
}

/** A short hash of the text, to tell whether the file changed since it was read. */
export const hashOf = text => createHash("sha256").update(text).digest("hex").slice(0, 16);

/** Reads a document's text. Returns { state } or throws a DocumentError in words. */
export function parseDocument(text) {
  let file;
  try { file = JSON.parse(text); } catch { throw new DocumentError("The canvas file is not valid JSON."); }
  if (!file || file.format !== DOCUMENT_FORMAT || !Number.isInteger(file.version)) throw new DocumentError("This file is not a canvas document.");
  if (file.version > DOCUMENT_VERSION) throw new DocumentError(`This canvas file was saved by a newer version of tio-canvas (file version ${file.version}). Update the package.`);
  const { state } = migrate(file);
  const problem = stateProblem(state);
  if (problem) throw new DocumentError(problem);
  return { state };
}

/**
 * The document file of a project: read, and written in one piece (a temporary file, then a rename), so a reader
 * never sees half a file. `hash` is the hash of the text last read or written; a write that names an older
 * `base` is refused, so two writers never silently overwrite each other.
 */
export function createDocumentFile(file) {
  return {
    file,
    /** { state, hash } or null when there is no file yet. */
    async read() {
      let text;
      try { text = await readFile(file, "utf8"); } catch (error) { if (error.code === "ENOENT") return null; throw error; }
      return { ...parseDocument(text), hash: hashOf(text) };
    },
    /** The hash of what is on disk now, or null. Cheap enough to ask every second. */
    async hash() {
      try { return hashOf(await readFile(file, "utf8")); } catch (error) { if (error.code === "ENOENT") return null; throw error; }
    },
    /** Writes the state. With `base` (a hash, or null for "there must be no file"), refuses when the file is not what the writer last saw. Returns the new hash. */
    async write(state, { base } = {}) {
      const problem = stateProblem(state);
      if (problem) throw new DocumentError(problem);
      if (base !== undefined) {
        const now = await this.hash();
        if (now !== base) throw new DocumentError("The canvas changed on disk since it was read.", { conflict: true, hash: now });
      }
      const text = documentText(state);
      await mkdir(path.dirname(file), { recursive: true });
      const temporary = `${file}.${randomBytes(4).toString("hex")}.tmp`;
      try { await writeFile(temporary, text); await rename(temporary, file); }
      catch (error) { await rm(temporary, { force: true }); throw error; }
      return hashOf(text);
    },
  };
}
