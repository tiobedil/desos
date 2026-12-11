// Undo and redo for what commands do to a board. The browser has its own undo for what a person does in it; this one
// is for what runs through `tio-canvas` (an agent, a script), and every board has its own. It keeps the states before each write in a cache folder
// (not in the project), and refuses to go back over a change it does not know about: if the board changed since the last
// command (somebody dragged something), undo would lose that, so it says so instead.
import path from "node:path";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { documentText, hashOf, DocumentError } from "./format.js";

const LIMIT = 50;
/** `key` names the board: "<canvas id>/<board id>". */
const where = (project, key) => {
  const id = createHash("sha256").update(`${project.canvasesDir}\0${key}`).digest("hex").slice(0, 12);
  return path.join(project.root, "node_modules", ".cache", "tio-canvas", `history-${id}.json`);
};
const hashOfState = state => hashOf(documentText(state));

export function createHistory(project, key) {
  const file = where(project, key);
  const read = async () => { try { return JSON.parse(await readFile(file, "utf8")); } catch { return { undo: [], redo: [] }; } };
  const write = async value => {
    try {
      await mkdir(path.dirname(file), { recursive: true });
      const temporary = `${file}.${process.pid}.tmp`;
      await writeFile(temporary, JSON.stringify(value)); await rename(temporary, file).catch(async () => { await rm(temporary, { force: true }); throw new Error("history"); });
    } catch {
      // The project's node_modules may be read-only: keep the history in the temporary folder instead of failing a command over it.
      const fallback = path.join(tmpdir(), "tio-canvas", path.basename(file));
      await mkdir(path.dirname(fallback), { recursive: true }); await writeFile(fallback, JSON.stringify(value));
    }
  };
  return {
    /** A write happened: `before` is the state it replaced, `after` the one it made. A new change ends the redo line. */
    async record(before, after) {
      const history = await read();
      history.undo.push({ state: before, hash: hashOfState(after) });
      history.undo = history.undo.slice(-LIMIT); history.redo = [];
      await write(history);
    },
    /** The state to go back to, given the current one; throws when the file is not what the last command left. */
    async undo(current) {
      const history = await read(), top = history.undo.at(-1);
      if (!top) throw new DocumentError("There is nothing to undo.");
      if (top.hash !== hashOfState(current)) throw new DocumentError("The canvas changed since the last command (somebody edited it), so undoing would lose that. Use a saved layout or git to go back.");
      history.undo.pop(); history.redo.push({ state: current, hash: hashOfState(top.state) });
      await write(history);
      return top.state;
    },
    async redo(current) {
      const history = await read(), top = history.redo.at(-1);
      if (!top) throw new DocumentError("There is nothing to redo.");
      if (top.hash !== hashOfState(current)) throw new DocumentError("The canvas changed since the last undo, so redoing would lose that.");
      history.redo.pop(); history.undo.push({ state: current, hash: hashOfState(top.state) });
      await write(history);
      return top.state;
    },
  };
}
