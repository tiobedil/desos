import assert from 'node:assert/strict';
import { createHistory } from '../../client/history.js';
import { createBoardHistory } from '../../client/board-history.js';

// One tab: a board with edits (history.js) and steps done to boards (board-history.js), undone in one line.
const storage = new Map();
const fake = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
let doc = 0;
const edits = createHistory(() => ({ models: doc, arrows: 0, decisions: 0, texts: 0, sections: 0, objectOrder: 0 }), snapshot => { doc = snapshot.models; });
const edit = value => { const before = edits.checkpoint(); doc = value; edits.commit(before); };
const log = [], went = [];
const make = session => createBoardHistory({
  storage: fake, key: 'k', session,
  edits: { depth: () => edits.undoDepth, get canUndo() { return edits.canUndo; }, get canRedo() { return edits.canRedo; }, undo: () => edits.undo(), redo: () => edits.redo() },
  apply: async (op, direction) => { log.push(`${direction}:${op.name}`); return op.fail ? { failed: true } : op.goto ? { goto: op.goto } : {}; },
  go: answer => went.push(answer),
});
let boards = make('one');

// Edits and steps interleave: the newest thing done is the first thing undone.
edit(1);
boards.record({ name: 'rename' });
edit(2);
assert.equal(boards.canUndo, true);
await boards.undo(); assert.equal(doc, 1, 'the edit after the step goes first'); assert.deepEqual(log, []);
await boards.undo(); assert.deepEqual(log, ['undo:rename'], 'then the step');
await boards.undo(); assert.equal(doc, 0, 'then the edit before it');
assert.equal(await boards.undo(), false, 'nothing is left');
assert.equal(boards.canRedo, true);
await boards.redo(); assert.equal(doc, 1);
await boards.redo(); assert.deepEqual(log, ['undo:rename', 'redo:rename']);
await boards.redo(); assert.equal(doc, 2);
assert.equal(await boards.redo(), false);
assert.equal(boards.canRedo, false);

// A new step, or a new edit, ends what could be redone.
await boards.undo(); await boards.undo();
assert.equal(boards.canRedo, true);
boards.record({ name: 'create' });
assert.equal(boards.canRedo, false, 'a new step clears redo');
await boards.undo(); // undo create
await boards.undo(); // undo rename
assert.equal(boards.canRedo, true);
edit(5); boards.clearRedo();
assert.equal(boards.canRedo, false, 'a new edit clears redo');

// The steps survive the board being left, and the edits do not: the step is next in the new board.
const kept = boards.steps.undo.length;
boards.record({ name: 'delete', goto: 'pg-other' });
// The tab went to another board: a new session and no edits yet.
const fresh = createHistory(() => ({ models: doc, arrows: 0, decisions: 0, texts: 0, sections: 0, objectOrder: 0 }), snapshot => { doc = snapshot.models; });
const second = createBoardHistory({ storage: fake, key: 'k', session: 'two', edits: { depth: () => fresh.undoDepth, get canUndo() { return fresh.canUndo; }, get canRedo() { return fresh.canRedo; }, undo: () => fresh.undo(), redo: () => fresh.redo() },
  apply: async (op, direction) => { log.push(`${direction}:${op.name}`); return op.fail ? { failed: true } : op.goto ? { goto: op.goto } : {}; }, go: answer => went.push(answer) });
assert.equal(second.steps.undo.length, kept + 1, 'the steps were kept');
const before = fresh.checkpoint(); doc = 9; fresh.commit(before);
await second.undo(); assert.equal(doc, 5, 'an edit made on the new board is undone first');
log.length = 0;
await second.undo(); assert.deepEqual(log, ['undo:delete'], 'then the step of the board before');
assert.deepEqual(went, [{ goto: 'pg-other' }], 'and the tab goes where the step says, after it is kept');
assert.equal(second.steps.redo.length, 1);

// A step that fails is dropped, so Undo does not get stuck on it.
second.record({ name: 'broken', fail: true });
const length = second.steps.undo.length;
assert.equal(await second.undo(), false);
assert.equal(second.steps.undo.length, length - 1);

// amend: a folder is named right after it was made, and that is still one step.
second.record({ name: 'folder', title: 'New folder' });
assert.equal(second.amend(op => op.name === 'folder', op => { op.title = 'Archive'; }), true);
assert.equal(second.steps.undo.at(-1).title, 'Archive');
assert.equal(second.amend(op => op.name === 'other', () => {}), false);

// Undo by id only takes the newest step.
const id = second.record({ name: 'last' });
assert.equal(await second.undoById('nope'), false);
assert.equal(await second.undoById(id), true);
console.log('PASS board history: steps and edits undo and redo in one line, steps survive leaving the board, failures are dropped');
