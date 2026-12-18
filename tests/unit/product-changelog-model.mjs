import assert from 'node:assert/strict';
import { shortDay, longDay, filterDays, findMatches, highlight, stepMatch, summaryLine } from '../../client/product-changelog-model.js';

assert.equal(shortDay('2026-12-17'), '17 Dec 2026');
assert.equal(longDay('2026-12-17'), 'Thursday, 17 December 2026');

const days = [
  { day: '2026-12-17', items: [{ id: 'a', type: 'new', text: 'Sign in remembers you, so sign in is quicker.' }, { id: 'b', type: 'fixed', text: 'The Home page loads.' }] },
  { day: '2026-11-03', items: [{ id: 'c', type: 'improved', text: 'SIGN IN looks clearer.' }] },
];
assert.deepEqual(filterDays(days, '').map(d => d.day), ['2026-12-17', '2026-11-03']);
assert.deepEqual(filterDays(days, 'nov').map(d => d.day), ['2026-11-03'], 'a month name');
assert.deepEqual(filterDays(days, '2026-12').map(d => d.day), ['2026-12-17'], 'a year and month');
assert.deepEqual(filterDays(days, '17 dec').map(d => d.day), ['2026-12-17'], 'every word has to fit');
assert.deepEqual(filterDays(days, 'thursday').map(d => d.day), ['2026-12-17'], 'a weekday');
assert.deepEqual(filterDays(days, 'zzz'), []);

const found = findMatches(days, 'sign in');
assert.deepEqual(found.map(m => [m.day, m.id, m.start]), [['2026-12-17', 'a', 0], ['2026-12-17', 'a', 26], ['2026-11-03', 'c', 0]], 'every place, newest day first, not case sensitive');
assert.deepEqual(findMatches(days, '  '), []);
assert.equal(stepMatch(0, 3, 1), 1); assert.equal(stepMatch(2, 3, 1), 0); assert.equal(stepMatch(0, 3, -1), 2); assert.equal(stepMatch(0, 0, 1), -1);

assert.deepEqual(highlight('Sign in, sign in', [{ start: 0, end: 7, current: true }, { start: 9, end: 16 }]), [{ text: 'Sign in', mark: 'current' }, { text: ', ' }, { text: 'sign in', mark: 'match' }]);
assert.equal(summaryLine({ changes: 0 }), 'No changes yet');
assert.equal(summaryLine({ changes: 1, latest: '2026-12-17' }), '1 change · latest 17 Dec 2026');
console.log('PASS product change log model: days, find, highlight');
