// What the document layer shares: the refusal that carries words for the person (or agent) who asked, and the hash that
// tells whether a state changed. A board's file is written by the board store (src/boards.js).
//
// Nothing here touches the DOM or the network: it runs in the dev server and in the command line.
import { createHash } from "node:crypto";
import { portableState } from "../../client/board-file.js";

/** Where a project from before boards kept its canvas: one file beside the config. It is moved into the canvases folder, once. */
export const DEFAULT_DOCUMENT = "canvas.json";

/** A refusal in words for the person (or agent) who asked. */
export class DocumentError extends Error {
  constructor(message, details) { super(message); this.name = "DocumentError"; if (details !== undefined) this.details = details; }
}

/** The text of a state, with a fixed key order, so the same canvas always gives the same text. */
export function documentText(state) {
  return JSON.stringify({ state: portableState(state) }, null, 2) + "\n";
}

/** A short hash of a text, to tell whether something changed since it was read. */
export const hashOf = text => createHash("sha256").update(text).digest("hex").slice(0, 16);
