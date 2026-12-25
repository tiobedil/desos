import assert from 'node:assert/strict';
import { shortDay, longDay, daysInRange, rangeLabel, pickDay, addDays, addMonths, monthGrid, monthLabel, rangeFull, clampDay, localToday, textPlaces, highlight, filterChanges, byDay, newestFirst, pageOrder, inOrder, chipPlan, unseenIds, badgeText } from '../../client/product-changelog-model.js';

assert.equal(shortDay('2026-12-17'), '17 Dec 2026');
assert.equal(longDay('2026-12-17'), 'Thursday, 17 December 2026');

const days = [
  { day: '2026-12-17', items: [{ id: 'a', type: 'new', text: 'Sign in remembers you, so sign in is quicker.' }, { id: 'b', type: 'fixed', text: 'The Home page loads.' }] },
  { day: '2026-11-03', items: [{ id: 'c', type: 'improved', text: 'SIGN IN looks clearer.' }] },
];
assert.deepEqual(daysInRange(days, null).map(d => d.day), ['2026-12-17', '2026-11-03'], 'no range: every day');
assert.deepEqual(daysInRange(days, { from: '2026-12-17', to: '2026-12-17' }).map(d => d.day), ['2026-12-17'], 'one day');
assert.deepEqual(daysInRange(days, { from: '2026-11-01', to: '2026-12-17' }).map(d => d.day), ['2026-12-17', '2026-11-03'], 'both ends count');
assert.deepEqual(daysInRange(days, { from: '2026-11-04', to: '2026-12-16' }), [], 'nothing in between');
assert.equal(rangeLabel(null), 'All days'); assert.equal(rangeLabel({ from: '2026-12-17', to: '2026-12-17' }), '17 Dec 2026');
assert.equal(rangeLabel({ from: '2026-12-10', to: '2026-12-17' }), '10 Dec – 17 Dec 2026'); assert.equal(rangeLabel({ from: '2025-12-30', to: '2026-01-02' }), '30 Dec 2025 – 2 Jan 2026');
assert.equal(rangeFull({ from: '2026-11-08', to: '2026-12-18' }), '8 Nov 2026 – 18 Dec 2026'); assert.equal(rangeFull(null), 'All days');
assert.deepEqual(pickDay(null, '2026-12-10'), { from: '2026-12-10', to: '2026-12-10' }, 'first click: that day');
assert.deepEqual(pickDay({ from: '2026-12-10', to: '2026-12-10' }, '2026-12-17'), { from: '2026-12-10', to: '2026-12-17' }, 'second click: the range');
assert.deepEqual(pickDay({ from: '2026-12-10', to: '2026-12-10' }, '2026-12-03'), { from: '2026-12-03', to: '2026-12-10' }, 'either order');
assert.deepEqual(pickDay({ from: '2026-12-03', to: '2026-12-10' }, '2026-12-20'), { from: '2026-12-20', to: '2026-12-20' }, 'after a range: start again');
assert.equal(pickDay({ from: '2026-12-10', to: '2026-12-10' }, '2026-12-10'), null, 'the only chosen day lets go');
assert.equal(addDays('2026-12-31', 1), '2027-01-01'); assert.equal(addDays('2026-03-01', -1), '2026-02-28');
assert.equal(addMonths('2026-12-17', 1), '2027-01-01'); assert.equal(addMonths('2026-01-31', -1), '2025-12-01'); assert.equal(monthLabel('2026-12-17'), 'December 2026');
assert.equal(clampDay('2026-12-30', '2026-11-03', '2026-12-18'), '2026-12-18'); assert.equal(clampDay('2026-10-01', '2026-11-03', '2026-12-18'), '2026-11-03'); assert.equal(clampDay('2026-12-01', '2026-11-03', '2026-12-18'), '2026-12-01');
assert.equal(localToday(new Date(2026, 11, 5)), '2026-12-05');
const grid = monthGrid('2026-12-17');
assert.equal(grid.length, 5); assert.ok(grid.every(week => week.length === 7), 'weeks of seven');
assert.deepEqual(grid[0], [null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'], 'December 2026 starts on a Tuesday; the week starts on Monday');
assert.equal(grid.flat().filter(Boolean).length, 31); assert.equal(monthGrid('2026-02-10').flat().filter(Boolean).length, 28);

// Words, pages and what is new.
assert.deepEqual(textPlaces('Sign in, SIGN IN', ' sign in '), [{ start: 0, end: 7 }, { start: 9, end: 16 }]);
assert.deepEqual(textPlaces('anything', '  '), []);
assert.deepEqual(highlight('Sign in, sign in', textPlaces('Sign in, sign in', 'sign in')), [{ text: 'Sign in', mark: true }, { text: ', ' }, { text: 'sign in', mark: true }]);
const changes = [
  { id: 'a', day: '2026-12-17', title: 'Calmer notices', detail: 'One quiet style.' },
  { id: 'b', day: '2026-12-16', title: 'Stay signed in', pages: ['login', 'login/empty'] },
  { id: 'c', day: '2026-11-03', title: 'Faster list', pages: ['home'] },
];
const names = { login: 'Sign in', 'login/empty': 'Sign in / Empty', home: 'Home' };
const ids = options => filterChanges(changes, { names, ...options }).map(change => change.id);
assert.deepEqual(ids({}), ['a', 'b', 'c']);
assert.deepEqual(ids({ query: 'QUIET' }), ['a'], 'the detail');
assert.deepEqual(ids({ query: 'empty' }), ['b'], 'a page name');
assert.deepEqual(ids({ page: 'login' }), ['b']); assert.deepEqual(ids({ page: 'login/empty' }), ['b']);
assert.deepEqual(ids({ page: 'home', query: 'calm' }), []);
assert.deepEqual(ids({ range: { from: '2026-11-01', to: '2026-12-16' } }), ['b', 'c']);
assert.deepEqual(byDay(changes).map(([day, items]) => [day, items.length]), [['2026-12-17', 1], ['2026-12-16', 1], ['2026-11-03', 1]]);
assert.deepEqual(newestFirst([{ day: '2026-12-01', id: 1 }, { day: '2026-12-02', id: 2 }, { day: '2026-12-02', id: 3 }]).map(change => change.id), [3, 2, 1]);
// Pages in the Page Manager's order, each followed by its states; a removed one last.
const order = pageOrder(
  [{ id: 'lab', kind: 'prototype' }, { id: 'home', kind: 'production' }, { id: 'login', kind: 'production' }],
  [{ page: 'login', name: 'empty' }, { page: 'login', name: 'filled' }],
  { production: { folders: ['Auth'], place: { login: 'Auth' }, order: {} } });
assert.deepEqual(order, ['login', 'login/empty', 'login/filled', 'home', 'lab']);
assert.deepEqual(inOrder(['gone', 'lab', 'login/filled', 'login'], order), ['login', 'login/filled', 'lab', 'gone']);
assert.deepEqual(chipPlan(['a', 'b', 'c', 'd'], ''), { ids: ['a', 'b', 'c', 'd'], shown: 4 }, 'one left over is shown, not "+1"');
assert.deepEqual(chipPlan(['a', 'b', 'c', 'd', 'e'], ''), { ids: ['a', 'b', 'c', 'd', 'e'], shown: 3 });
assert.deepEqual(chipPlan(['home', 'login', 'lab', 'x', 'y'], 'y', {}).ids[0], 'y', 'what was searched for comes first');
assert.deepEqual([...unseenIds(changes, { day: '2026-12-01', ids: ['c'] })], ['a', 'b']);
assert.equal(unseenIds(changes, null).size, 0, 'no record marks nothing');
assert.deepEqual([badgeText(1), badgeText(99), badgeText(100)], ['1', '99', '99+']);
console.log('PASS product change log model: days, calendar, words, pages, order, what is new');
