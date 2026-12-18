import assert from 'node:assert/strict';
import { shortDay, longDay, daysInRange, rangeLabel, pickDay, addDays, addMonths, monthGrid, monthLabel, rangeFull, clampDay, localToday, findMatches, highlight, stepMatch, summaryLine, folderLine } from '../../client/product-changelog-model.js';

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

const found = findMatches(days, 'sign in');
assert.deepEqual(found.map(m => [m.day, m.id, m.start]), [['2026-12-17', 'a', 0], ['2026-12-17', 'a', 26], ['2026-11-03', 'c', 0]], 'every place, newest day first, not case sensitive');
assert.deepEqual(findMatches(days, '  '), []);
assert.equal(stepMatch(0, 3, 1), 1); assert.equal(stepMatch(2, 3, 1), 0); assert.equal(stepMatch(0, 3, -1), 2); assert.equal(stepMatch(0, 0, 1), -1);

assert.deepEqual(highlight('Sign in, sign in', [{ start: 0, end: 7, current: true }, { start: 9, end: 16 }]), [{ text: 'Sign in', mark: 'current' }, { text: ', ' }, { text: 'sign in', mark: 'match' }]);
assert.equal(summaryLine({ changes: 0 }), '');
assert.equal(summaryLine(undefined), '');
assert.equal(folderLine(0), '');
assert.equal(folderLine(1), '1 change');
assert.equal(folderLine(5), '5 changes');
assert.equal(summaryLine({ changes: 1, latest: '2026-12-17' }), '1 change · latest 17 Dec 2026');
console.log('PASS product change log model: days, find, highlight');
