// The home screen's logic without a browser: the windows (client/home/windows-model.js) and the file lists of the Canvas app
// and the Page Manager (client/home/files-model.js).
import assert from 'node:assert/strict';
import { defaultFrame, clampFrame, moveFrame, resizeFrame, createStack, readFrames, snapFrame, snapSide, unsnapFrame, dockGroups, dockCloseLabel, MIN_WIDTH, MIN_HEIGHT, KEEP_VISIBLE } from '../../client/home/windows-model.js';
import { entriesAt, searchEntries, entryId, reorderKeys, dropCommands, canDropInto, createHistory, createChoice, createUndo, stepIndex, folderChoices, marqueeHits, rowsAt, reopenAs } from '../../client/home/files-model.js';

// ---- Windows ----
const grouped = dockGroups(['canvas', 'log:page:home', 'changelog', 'log:state:login/empty'], id => id.startsWith('log:') ? 'changelog' : id);
assert.deepEqual([...grouped], [['canvas', ['canvas']], ['changelog', ['log:page:home', 'changelog', 'log:state:login/empty']]], 'windows group under their dock icon, in the order they opened');
assert.deepEqual([dockCloseLabel(1), dockCloseLabel(3), dockCloseLabel(0)], ['Close', 'Close all', 'Close'], 'several windows: Close all');
const view = { width: 1440, height: 900, margin: 24, bottom: 96 };
const first = defaultFrame(view, 0), second = defaultFrame(view, 1);
assert.deepEqual(first, { x: 270, y: 114, width: 900, height: 600 }, '900 × 600, centred above the dock');
assert.deepEqual([second.x - first.x, second.y - first.y], [32, 32], 'the second app opens a step down and right');
const small = defaultFrame({ width: 700, height: 500, margin: 24, bottom: 96 });
assert.ok(small.width <= 652 && small.width >= Math.min(MIN_WIDTH, 652), 'a small screen gets a window that fits');
assert.deepEqual(clampFrame({ x: -5000, y: -40, width: 100, height: 50 }, view), { x: KEEP_VISIBLE - MIN_WIDTH, y: 0, width: MIN_WIDTH, height: MIN_HEIGHT }, 'never smaller than the minimum, never lost off the left or the top');
assert.equal(clampFrame({ x: 5000, y: 5000, width: 800, height: 500 }, view).x, 1440 - KEEP_VISIBLE, 'part of it stays on screen on the right');
assert.equal(clampFrame({ x: 0, y: 5000, width: 800, height: 500 }, view).y, 900 - 96 - 44, 'its title bar stays above the dock');
assert.deepEqual(moveFrame(first, 10, 20, view), { ...first, x: 280, y: 134 }, 'a drag moves it');
const resized = resizeFrame(first, 'se', 40, 30, view);
assert.deepEqual(resized, { ...first, width: 940, height: 630 }, 'the bottom right corner grows it');
const fromLeft = resizeFrame(first, 'nw', 2000, 2000, view);
assert.deepEqual([fromLeft.width, fromLeft.height, fromLeft.x + fromLeft.width, fromLeft.y + fromLeft.height], [MIN_WIDTH, MIN_HEIGHT, first.x + first.width, first.y + first.height], 'the minimum stops a resize and the far edges stay put');
assert.equal(resizeFrame(first, 'e', 5000, 0, view).width, 1440 - first.x, 'a resize stops at the edge of the screen');
const stack = createStack();
stack.raise('canvas'); stack.raise('pages'); stack.raise('canvas');
assert.deepEqual([stack.order, stack.front], [['pages', 'canvas'], 'canvas'], 'the last raised is in front');
stack.remove('canvas');
assert.equal(stack.front, 'pages', 'closing the front one brings the next forward');
assert.deepEqual(readFrames('{"canvas":{"x":1,"y":2,"width":600,"height":400},"bad":{"x":"1"},"pages":null}'), { canvas: { x: 1, y: 2, width: 600, height: 400 } }, 'only well-formed places are read back');
assert.deepEqual(readFrames('not json'), {}, 'a broken saved value is ignored');
assert.deepEqual(snapFrame('left', view), { x: 8, y: 8, width: 708, height: 796 }, 'the left half, above the dock');
assert.deepEqual(snapFrame('right', view), { x: 724, y: 8, width: 708, height: 796 }, 'the right half, with a gap between the two');
assert.deepEqual(snapFrame('full', view), { x: 0, y: 0, width: 1440, height: 804 }, 'full: the whole screen above the dock, no margin');
assert.deepEqual([snapSide(0, view), snapSide(4, view), snapSide(5, view), snapSide(1439, view), snapSide(700, view)], ['left', 'left', null, 'right', null], 'only an edge the pointer touches snaps');
assert.deepEqual(unsnapFrame({ x: 0, y: 0, width: 900, height: 600 }, snapFrame('left', view), 362, view), { x: 362 - 450, y: 8, width: 900, height: 600 }, 'pulled away it takes its old size, the pointer at the same place across it');
assert.deepEqual(readFrames(JSON.stringify({ pages: { ...snapFrame('right', view), mode: 'right', restore: first }, odd: { ...first, mode: 'up', restore: first } })),
  { pages: { ...snapFrame('right', view), mode: 'right', restore: first }, odd: first }, 'a snapped window is read back snapped; an unknown mode is dropped');
assert.deepEqual(readFrames(JSON.stringify({ pages: { ...snapFrame('full', view), mode: 'full', restore: first, beforeFull: { mode: 'left', restore: first } } })).pages.beforeFull, { mode: 'left', restore: first }, 'full screen remembers the half it came from');

// ---- What a folder shows ----
const items = [{ id: 'home', title: 'Home' }, { id: 'login', title: 'Login' }, { id: 'signup', title: 'Sign up' }, { id: 'reset', title: 'Reset password' }];
const tree = { folders: ['Auth', 'Auth/Recovery', 'Archive'], place: { login: 'Auth', signup: 'Auth', reset: 'Auth/Recovery' }, order: { '': ['home', 'Auth/'] } };
const shape = entries => entries.map(entry => entry.kind === 'folder' ? `${entry.path}/(${entry.count})` : entry.key);
assert.deepEqual(shape(entriesAt(tree, items, '')), ['home', 'Auth/(3)', 'Archive/(0)'], 'the order kept, then the rest');
assert.deepEqual(shape(entriesAt(tree, items, 'Auth')), ['Auth/Recovery/(1)', 'login', 'signup'], 'a folder lists folders first');
// A list in which folders unfold: the rows of an open folder follow it, one level further in, and say which folder they sit in.
const rowShape = rows => rows.map(row => `${row.depth}:${row.in}:${row.kind === 'folder' ? row.path + '/' : row.key}`);
assert.deepEqual(rowShape(rowsAt(tree, items, '', new Set())), ['0::home', '0::Auth/', '0::Archive/'], 'nothing open: one level');
assert.deepEqual(rowShape(rowsAt(tree, items, '', new Set(['Auth']))), ['0::home', '0::Auth/', '1:Auth:Auth/Recovery/', '1:Auth:login', '1:Auth:signup', '0::Archive/'], 'an open folder shows its rows right below it');
assert.deepEqual(rowShape(rowsAt(tree, items, '', new Set(['Auth', 'Auth/Recovery']))).slice(2, 4), ['1:Auth:Auth/Recovery/', '2:Auth/Recovery:reset'], 'and folders inside it unfold the same way');
assert.deepEqual(rowShape(rowsAt(tree, items, '', new Set(['Auth/Recovery']))), ['0::home', '0::Auth/', '0::Archive/'], 'a folder inside one that is folded stays out of sight');
assert.deepEqual([...reopenAs(new Set(['Auth', 'Auth/Recovery', 'Other']), 'Auth', 'Account')].sort(), ['Account', 'Account/Recovery', 'Other'], 'a renamed folder stays open, with what was open inside it');
const states = [{ id: 'state:login/empty', key: 'empty', title: 'Empty' }, { id: 'state:login/wrong', key: 'wrong', title: 'Wrong password' }];
const stateEntries = entriesAt({ folders: ['Error'], place: { wrong: 'Error' }, order: {} }, states, '');
assert.deepEqual(stateEntries.map(entry => entry.kind === 'folder' ? entry.path : entry.item.id), ['Error', 'state:login/empty'], 'states sit in the tree by their name and keep their own item');
// An item can unfold too (a page shows its states): its rows follow it, one level in, read only, named after their own list.
const stateTree = { folders: ['Error'], place: { wrong: 'Error' }, order: {} };
const expand = open => item => item.id === 'login' ? { space: 'states:login', tree: stateTree, items: states.map(({ id, key, title }) => ({ id, key, title })), open: new Set(), unfolded: open } : null;
assert.deepEqual(rowsAt(tree, items, 'Auth', new Set(), expand(false)).map(row => [row.key, row.foldable ?? false, row.unfolded ?? false]).filter(([key]) => key === 'login'), [['login', true, false]], 'a page with states can unfold, folded to begin with');
const withStates = rowsAt(tree, items, 'Auth', new Set(), expand(true));
const loginAt = withStates.findIndex(row => row.key === 'login');
assert.deepEqual(withStates.slice(loginAt + 1, loginAt + 3).map(row => [row.space, row.readonly, row.depth, entryId(row), row.under]), [
  ['states:login', true, 1, 'folder:states:login/Error', ['item:login']],
  ['states:login', true, 1, 'item:states:login/empty', ['item:login']],
], 'its states follow it one level in, in their own folders, saying which row they sit under');
assert.equal(withStates.filter(row => !row.space).every(row => row.under.length === 0 || row.under.every(id => id.startsWith('folder:'))), true, 'rows of the list itself are not read only');
assert.notEqual(entryId({ kind: 'item', key: 'empty' }), entryId({ kind: 'item', key: 'empty', space: 'states:login' }), 'a state and a page can share a name');
assert.deepEqual(searchEntries(tree, items, 'auth').map(entry => `${entry.in}:${entry.kind === 'folder' ? entry.path + '/' : entry.key}`), [':Auth/', 'Auth:Auth/Recovery/', 'Auth/Recovery:reset', 'Auth:login', 'Auth:signup'], 'a folder name brings everything in it, each saying where it is');
assert.deepEqual(searchEntries(tree, items, 'reset').map(entry => entry.in), ['Auth/Recovery'], 'a found page says which folder it is in');
assert.deepEqual(searchEntries(tree, items, ' '), [], 'a blank search finds nothing (the folder shows instead)');
assert.equal(entryId({ kind: 'folder', path: 'Auth/Recovery' }), 'folder:Auth/Recovery');

// ---- Drag and Move to ----
assert.deepEqual(reorderKeys(['a', 'b', 'c', 'd'], ['d'], 'b'), ['a', 'd', 'b', 'c']);
assert.deepEqual(reorderKeys(['a', 'b', 'c', 'd'], ['a', 'c'], null), ['b', 'd', 'a', 'c'], 'carried together, in their order');
assert.deepEqual(reorderKeys(['a', 'b', 'c'], ['b'], 'b'), ['a', 'b', 'c'], 'dropped where it was');
const pages = { group: 'pageFolder', args: { in: 'production' } };
const atTop = entriesAt(tree, items, '');
const home = atTop[0], auth = atTop[1], archive = atTop[2];
assert.deepEqual(dropCommands(pages, [{ ...home, from: '' }, { ...archive }], { into: 'Auth' }), [
  { command: 'pageFolder.put', in: 'production', items: ['home'], folder: 'Auth' },
  { command: 'pageFolder.move', in: 'production', path: 'Archive', parent: 'Auth' },
], 'pages are put, folders are moved');
assert.deepEqual(dropCommands(pages, [auth], { into: 'Auth/Recovery' }), [], 'a folder never goes into a folder inside it');
assert.equal(canDropInto([auth], 'Auth/Recovery'), false); assert.equal(canDropInto([home], 'Auth'), true);
assert.deepEqual(dropCommands(pages, [{ ...home, from: 'Auth' }], { into: 'Auth' }), [], 'a page dropped into the folder it is in moves nowhere');
// Dragged out of an unfolded folder onto the list itself (between two rows, or past the last one): it is put there, then placed.
const login = { kind: 'item', key: 'login', in: 'Auth' }, topKeys = atTop.map(entry => entry.key);
assert.deepEqual(dropCommands(pages, [login], { reorder: { folder: '', keys: topKeys, before: 'Auth/' } }), [
  { command: 'pageFolder.put', in: 'production', items: ['login'], folder: '' },
  { command: 'pageFolder.order', in: 'production', folder: '', keys: ['home', 'login', 'Auth/', 'Archive/'] },
], 'a page dragged out of a folder, dropped between two rows of the list, leaves the folder and takes that place');
assert.deepEqual(dropCommands(pages, [login], { reorder: { folder: '', keys: topKeys, before: null } }).map(entry => [entry.command, entry.keys?.at(-1)]), [['pageFolder.put', undefined], ['pageFolder.order', 'login']], 'past the last row it goes to the end');
assert.deepEqual(dropCommands(pages, [{ ...auth, in: '' }], { reorder: { folder: 'Auth', keys: ['Auth/Recovery/', 'login', 'signup'], before: null } }), [], 'a folder is never dropped into itself, in a new order or not');
assert.deepEqual(dropCommands(pages, [{ kind: 'folder', key: 'Recovery/', path: 'Auth/Recovery', in: 'Auth' }], { reorder: { folder: '', keys: topKeys, before: 'home' } }).map(entry => entry.command), ['pageFolder.move', 'pageFolder.order'], 'a folder dragged out moves up, then takes its place');
assert.deepEqual(dropCommands({ group: 'canvasFolder', args: {} }, [archive], { reorder: { folder: '', keys: atTop.map(entry => entry.key), before: 'home' } }),
  [{ command: 'canvasFolder.order', folder: '', keys: ['Archive/', 'home', 'Auth/'] }], 'a drop between two entries sets the order');
assert.deepEqual(dropCommands(pages, [home], { reorder: { folder: '', keys: ['home', 'Auth/'], before: 'Auth/' } }), [], 'no change, no command');
assert.deepEqual(folderChoices(tree, 'Production').map(choice => `${' '.repeat(choice.depth)}${choice.name}`), ['Production', ' Archive', ' Auth', '  Recovery'], 'Move to lists every folder under the top');

// ---- Back and Forward, choosing, arrows ----
const undo = createUndo(2);
assert.equal(undo.take('undo'), null, 'nothing to undo at first');
undo.push('a'); undo.push('b'); undo.push('c');
assert.equal(undo.take('undo'), 'c'); undo.done('c', 'undo');
assert.equal(undo.take('undo'), 'b'); undo.done('b', 'undo');
assert.equal(undo.take('undo'), null, 'only the newest steps are kept');
assert.equal(undo.take('redo'), 'b', 'redo goes the other way'); undo.done('b', 'redo');
undo.push('d');
assert.equal(undo.canRedo, false, 'a new step clears what could be redone');
undo.clear(); assert.equal(undo.canUndo, false);
const history = createHistory({ space: 'production', folder: '' });
assert.equal(history.go({ space: 'production', folder: '' }), false, 'going where you are is no step');
history.go({ space: 'production', folder: 'Auth' }); history.go({ space: 'production', folder: 'Auth/Recovery' });
assert.deepEqual(history.back(), { space: 'production', folder: 'Auth' });
assert.equal(history.canForward, true);
history.go({ space: 'prototype', folder: '' });
assert.equal(history.canForward, false, 'going somewhere new drops what was ahead');
assert.deepEqual([history.back(), history.back(), history.back()], [{ space: 'production', folder: 'Auth' }, { space: 'production', folder: '' }, null]);
const ids = ['a', 'b', 'c', 'd', 'e'];
const choice = createChoice();
choice.click(ids, 'b'); choice.click(ids, 'd', { range: true });
assert.deepEqual([...choice.ids], ['b', 'c', 'd'], 'Shift + click chooses a range');
choice.click(ids, 'a', { add: true });
assert.deepEqual([...choice.ids].sort(), ['a', 'b', 'c', 'd'], 'Command + click adds one');
choice.press(ids, 'c', {});
assert.equal(choice.ids.size, 4, 'pressing a chosen one keeps the others (a drag of all of them)');
choice.click(ids, 'c');
assert.deepEqual([...choice.ids], ['c'], 'a click chooses only that one');
choice.keep(['a', 'b']);
assert.equal(choice.ids.size, 0, 'what left the screen is not chosen');
// Drag select: a box in any direction picks what it touches, and only that.
const cells = [{ id: 'a', left: 0, top: 0, right: 100, bottom: 100 }, { id: 'b', left: 120, top: 0, right: 220, bottom: 100 }, { id: 'c', left: 0, top: 120, right: 100, bottom: 220 }];
assert.deepEqual(marqueeHits({ x: 90, y: 90 }, { x: 130, y: 10 }, cells), ['a', 'b'], 'a box touching two cells picks both');
assert.deepEqual(marqueeHits({ x: 230, y: 230 }, { x: 10, y: 110 }, cells), ['c'], 'drawn up and to the left it is the same box');
assert.deepEqual(marqueeHits({ x: 100, y: 0 }, { x: 120, y: 100 }, cells), [], 'a box in the gap touches nothing');
assert.deepEqual([stepIndex(0, 'ArrowRight', 10, 4), stepIndex(1, 'ArrowDown', 10, 4), stepIndex(8, 'ArrowDown', 10, 4), stepIndex(2, 'ArrowUp', 10, 4), stepIndex(-1, 'ArrowDown', 10, 4), stepIndex(3, 'ArrowRight', 10, 1), stepIndex(3, 'End', 10, 4)],
  [1, 5, 9, 0, 0, 3, 9], 'arrows walk a grid; a list ignores left and right');
console.log('PASS home model: windows open, move, resize and stay on screen; folders list, search, drag, Back and Forward, choosing');
