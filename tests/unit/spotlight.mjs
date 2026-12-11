import assert from 'node:assert/strict';
import { matchRange, searchGroups, between, createSpotlightState } from '../../client/ui/spotlight-model.js';

const groups = [{ id: 'production', label: 'Production' }, { id: 'prototype', label: 'Prototypes' }, { id: 'empty', label: 'Nothing' }];
const items = [
  { id: 'home', group: 'production', title: 'Home' },
  { id: 'page-test', group: 'production', title: 'page test' },
  { id: 'lab', group: 'prototype', title: 'Lab' },
];
const ids = results => results.flatMap(group => group.items.map(entry => entry.item.id));

assert.deepEqual(matchRange('page test', 'TEST'), [5, 9], 'case does not matter');
assert.equal(matchRange('Home', '  '), null, 'a blank query matches nothing to highlight');
assert.deepEqual(ids(searchGroups(groups, items, '')), ['home', 'page-test', 'lab'], 'a blank query lists everything, empty groups left out');
assert.deepEqual(ids(searchGroups(groups, items, 'TEST')), ['page-test'], 'an uppercase word finds a lowercase title');
assert.deepEqual(ids(searchGroups(groups, items, 'h')), ['home'], 'one letter is enough');
assert.deepEqual(ids(searchGroups(groups, items, 'production')), ['home', 'page-test'], 'a group name brings its whole group');
assert.deepEqual(searchGroups(groups, items, 'prototy').map(group => group.group.id), ['prototype'], 'a partial group name works');
for (const [text, query, found] of [['update', 'updte', true], ['update', 'updaa', false], ['run', 'r', true], ['run', 'rn', true], ['run', 'ru', true], ['run', 'rum', false], ['run', 'ra', false], ['run', 'rnu', false], ['Home', 'hoe', true]])
  assert.equal(matchRange(text, query) !== null, found, `"${query}" ${found ? 'finds' : 'misses'} "${text}": letters in order, skips allowed`);
assert.deepEqual(ids(searchGroups(groups, items, 'zzz')), [], 'no match gives nothing');
assert.deepEqual(between(['a', 'b', 'c', 'd'], 'c', 'a'), ['a', 'b', 'c'], 'a range runs either way');

const list = ['a', 'b', 'c', 'd'];
let state = createSpotlightState();
state.reset(list);
assert.equal(state.active, 'a');
state.move(list, 1); state.move(list, 1);
assert.equal(state.active, 'c');
state.move(list, 1); state.move(list, 1);
assert.equal(state.active, 'd', 'the highlight stops at the end');
state.move(list, 'home');
assert.equal(state.active, 'a');

state.move(list, 1, true); state.move(list, 1, true);
assert.deepEqual([...state.selected], ['a', 'b', 'c'], 'shift+arrow grows a range from where it began');
state.move(list, -1, true);
assert.deepEqual([...state.selected], ['a', 'b'], 'shift+arrow back shrinks it');
state.move(list, -1, true); state.move(list, -1, true);
assert.deepEqual([...state.selected], ['a'], 'at the start the range is just the anchor');
state.move(list, 1);
assert.equal(state.size, 0, 'a plain arrow ends the selection');

state = createSpotlightState(); state.reset(list);
state.toggle('b'); state.toggle('d');
assert.deepEqual([...state.selected], ['b', 'd']);
state.toggle('b');
assert.deepEqual([...state.selected], ['d']);
state.rangeTo(list, 'a');
assert.deepEqual([...state.selected].sort(), ['a', 'b', 'd'], 'shift-click ranges from the last clicked row and keeps the rest');

state = createSpotlightState(); state.reset(list);
state.toggle('a'); state.toggle('d');
const visible = ['b', 'c'];
assert.deepEqual(state.hidden(visible), ['a', 'd'], 'selected rows a query hides are reported');
state.move(visible, 1);
assert.deepEqual([...state.selected].sort(), ['a', 'd'], 'a plain arrow only clears what is on screen');
state.unselectHidden(visible);
assert.equal(state.size, 0, 'unselecting the hidden ones leaves the visible selection alone');
state.selectAll(visible);
assert.deepEqual([...state.selected], ['b', 'c']);
state.remove('b');
assert.deepEqual([...state.selected], ['c'], 'one selected row can be unselected on its own');
state.highlight('c'); state.keep(['b', 'c']);
assert.equal(state.active, 'c', 'keep leaves a surviving highlight');
state.keep(['x', 'y']);
assert.equal(state.active, 'x', 'keep resets when the highlighted row is gone');
import { addPagesPrompt } from '../../client/pages-empty.js';
assert.match(addPagesPrompt, /pages\.js/);
assert.match(addPagesPrompt, /docs\/integration\.md/);
assert.match(addPagesPrompt, /do not show/);
console.log('PASS spotlight model: search by title or group, range selection, hidden selection');

// ---- Folders unfold in place (the page folders of the Page Manager) ----
{
  const groups = [{ id: 'production', label: 'Production' }, { id: 'prototype', label: 'Prototypes' }];
  const items = [
    { id: 'home', group: 'production', title: 'Home' },
    { id: 'login', group: 'production', title: 'Login' },
    { id: 'signup', group: 'production', title: 'Sign up' },
    { id: 'reset', group: 'production', title: 'Reset password' },
    { id: 'state:login/empty', key: 'empty', group: 'production', title: 'Empty', parent: 'login' },
    { id: 'state:login/wrong', key: 'wrong', group: 'production', title: 'Wrong password', parent: 'login' },
    { id: 'state:login/locked', key: 'locked', group: 'production', title: 'Locked', parent: 'login' },
    { id: 'lab', group: 'prototype', title: 'Lab' },
  ];
  const trees = {
    production: { folders: ['Auth', 'Auth/Recovery'], place: { login: 'Auth', signup: 'Auth', reset: 'Auth/Recovery' }, order: { '': ['home', 'Auth/'] } },
    'states:login': { folders: ['Error'], place: { wrong: 'Error', locked: 'Error' }, order: {} },
  };
  const rows = (query, open = new Set()) => searchGroups(groups, items, query, open, { trees }).flatMap(group => group.items.map(entry =>
    `${'  '.repeat(entry.depth)}${entry.folder ? `${entry.folder.name}/${entry.open ? '-' : '+'}${entry.count}` : entry.item.id}${entry.children ? `(${entry.children}${entry.open ? '-' : '+'})` : ''}`));
  assert.deepEqual(rows(''), ['home', 'Auth/+3', 'lab'], 'folders start folded, in the order kept');
  assert.deepEqual(rows('', new Set(['folder:production:Auth'])), ['home', 'Auth/-3', '  Recovery/+1', '  login(3+)', '  signup', 'lab'], 'an open folder shows what it holds, folders first');
  assert.deepEqual(rows('', new Set(['folder:production:Auth', 'login', 'folder:states:login:Error'])),
    ['home', 'Auth/-3', '  Recovery/+1', '  login(3-)', '    Error/-2', '      state:login/wrong', '      state:login/locked', '    state:login/empty', '  signup', 'lab'], 'states sit in their own folders under their page');
  assert.deepEqual(rows('reset'), ['Auth/-1', '  Recovery/-1', '    reset'], 'a found page shows with its folders, unfolded');
  assert.deepEqual(rows('auth'), ['Auth/-3', '  Recovery/-1', '    reset', '  login(3+)', '  signup'], 'a folder name brings all it holds, even what does not match');
  assert.deepEqual(rows('locked'), ['Auth/-1', '  login(1-)', '    Error/-1', '      state:login/locked'], 'a found state unfolds its page and its folders');
  assert.deepEqual(rows('error'), ['Auth/-1', '  login(2-)', '    Error/-2', '      state:login/wrong', '      state:login/locked'], 'a state folder name brings its states');
  assert.deepEqual(rows('production'), ['home', 'Auth/+3'], 'a group name brings the whole group, folders folded');
  const entry = searchGroups(groups, items, 'reset', new Set(), { trees })[0].items.at(-1);
  assert.equal(entry.path, 'Auth/Recovery', 'an item says which folders it is in');
  const gone = searchGroups(groups, items, '', new Set(), { trees: { production: { folders: [], place: { home: 'Gone' }, order: {} } } });
  assert.deepEqual(gone[0].items.map(entry => entry.item.id), ['home', 'login', 'signup', 'reset'], 'an item in a folder that is gone sits at the top');
  assert.deepEqual(searchGroups(groups, items, 'zzz', new Set(), { trees }), [], 'nothing found, no folders');
  console.log('PASS spotlight model: folders unfold in place, folder names find their contents, states have folders');
}
{
  const groups = [{ id: 'production', label: 'Production' }];
  const items = [{ id: 'a', group: 'production', title: 'Alpha' }, { id: 's', key: 'one', group: 'production', title: 'Alpha one', parent: 'a' }];
  const trees = { production: { folders: ['Team'], place: { a: 'Team' }, order: {} } };
  const shape = (query, folded) => searchGroups(groups, items, query, new Set(), { trees, folded }).flatMap(group => group.items.map(entry => entry.folder ? `${entry.folder.name}${entry.open ? '-' : '+'}` : `${entry.item.id}${entry.children ? (entry.open ? '-' : '+') : ''}`));
  assert.deepEqual(shape('one'), ['Team-', 'a-', 's'], 'a query unfolds the way to what it finds');
  assert.deepEqual(shape('one', new Set(['folder:production:Team'])), ['Team+'], 'a folder the query unfolded can be folded');
  assert.deepEqual(shape('one', new Set(['a'])), ['Team-', 'a+'], 'and so can a page');
  assert.deepEqual(shape('', new Set(['folder:production:Team'])), ['Team+'], 'without a query, folded means nothing');
  console.log('PASS spotlight model: what a query unfolds can be folded');
}
