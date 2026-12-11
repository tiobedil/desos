// Undo and Redo for what happens to boards and folders (a new board, a rename, a move, a delete), in one line with the edits
// inside the open board (history.js). The edits live in the board's memory and are gone when the tab goes to another board, but a
// new board or a delete does exactly that, so these steps are kept in the tab's session storage and survive it.
//
// A step is `{ id, op, after, session }`: `op` says what was done (the panel knows how to undo and redo it), `after` is how many
// edits the open board had made by then, `session` names the board the tab had open. Undo takes a step instead of an edit only
// when the board has no edit made after it; so the newest thing done is always the first thing undone, whichever kind it was.
// `tags` remembers, for Redo, whether each undone thing was an edit or a step.
const LIMIT = 50;
const empty = () => ({ version: 1, undo: [], redo: [], tags: [] });

/**
 * storage   where the steps are kept (sessionStorage; anything with getItem and setItem)
 * key       the name they are kept under (one canvas, one tab)
 * session   a name for this load of the board
 * edits     the edits inside the board: { depth(), canUndo, canRedo, undo(), redo() }
 * apply(op, 'undo' | 'redo')  does it, and answers { goto?, home?, failed? }; it says its own errors
 * go(answer)   takes the tab where the step says (another board, or home), after the steps are kept
 */
export function createBoardHistory({ storage, key, session, edits, apply, go, changed = () => {} }) {
  let state = empty(), running = false, counter = 0;
  try {
    const stored = JSON.parse(storage.getItem(key));
    if (stored?.version === 1 && Array.isArray(stored.undo) && Array.isArray(stored.redo) && Array.isArray(stored.tags)) state = stored;
  } catch { /* nothing kept, or damaged: start again */ }
  const save = () => { try { storage.setItem(key, JSON.stringify(state)); } catch { /* the steps only live in memory then */ } changed(); };
  const newId = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;
  /** Is the step the next thing to undo? True when the board has made no edit since it. */
  const isNext = entry => edits.depth() <= (entry.session === session ? entry.after : 0);

  async function step(entry) {
    if (running) return false;
    running = true; changed();
    try {
      state.undo.pop();
      const answer = await apply(entry.op, 'undo') ?? {};
      if (answer.failed) { save(); return false; }
      state.redo.push({ id: entry.id, op: entry.op }); state.tags.push('op'); save();
      if (answer.goto || answer.home) go(answer);
      return true;
    } finally { running = false; changed(); }
  }

  const history = {
    /** Something was done to boards or folders: keep it, and forget what could have been redone. */
    record(op) {
      const entry = { id: newId(), op, after: edits.depth(), session };
      state.undo.push(entry); if (state.undo.length > LIMIT) state.undo.shift();
      state.redo = []; state.tags = [];
      save();
      return entry.id;
    },
    /** Changes the newest step when `match(op)` says it is the one (a folder is named right after it was made). */
    amend(match, change) {
      const entry = state.undo.at(-1);
      if (!entry || !match(entry.op)) return false;
      change(entry.op); save(); return true;
    },
    /** The board made an edit: whatever was undone before can no longer be redone. */
    clearRedo() { if (!state.redo.length && !state.tags.length) return; state.redo = []; state.tags = []; save(); },
    get canUndo() { return edits.canUndo || state.undo.length > 0; },
    get canRedo() {
      for (const tag of [...state.tags].reverse()) { if (tag === 'op') return state.redo.length > 0; if (edits.canRedo) return true; }
      return false;
    },
    get running() { return running; },
    /** Undoes the newest thing done: an edit in the board, or a step. */
    async undo() {
      if (running) return false;
      const entry = state.undo.at(-1);
      if (!entry || !isNext(entry)) {
        if (!edits.canUndo) return false;
        edits.undo(); state.tags.push('edit'); save(); return true;
      }
      return step(entry);
    },
    /** Undoes one particular step, when it is still the newest (the Undo button of a message). */
    async undoById(id) { const entry = state.undo.at(-1); return entry?.id === id ? step(entry) : false; },
    /** Does again the newest thing undone. */
    async redo() {
      if (running) return false;
      while (state.tags.length) {
        const tag = state.tags.pop();
        if (tag === 'edit') { if (edits.canRedo) { edits.redo(); save(); return true; } continue; }
        const entry = state.redo.pop();
        if (!entry) continue;
        running = true; changed();
        try {
          const answer = await apply(entry.op, 'redo') ?? {};
          if (answer.failed) { save(); return false; }
          state.undo.push({ id: entry.id, op: entry.op, after: edits.depth(), session }); save();
          if (answer.goto || answer.home) go(answer);
          return true;
        } finally { running = false; changed(); }
      }
      save();
      return false;
    },
    /** For tests and messages: the steps kept. */
    get steps() { return { undo: state.undo.map(entry => entry.op), redo: state.redo.map(entry => entry.op), tags: [...state.tags] }; },
  };
  return history;
}
