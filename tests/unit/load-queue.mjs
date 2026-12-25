import assert from 'node:assert/strict';
import { createLoadQueue } from '../../client/load-queue.js';

let time = 0, woken = null, paints = 0;
const queue = createLoadQueue({ redraw: () => paints++, now: () => time, later: (run, ms) => (woken = ms), cancel: () => {} });

queue.look('a');
assert.ok(queue.still(), 'the first view is not a move: the first page starts at once');
assert.ok(queue.free());
queue.take('one');
assert.equal(queue.free(), false, 'one page at a time');
assert.ok(woken >= 4000, 'a paint is asked for when the holder runs out of time');
queue.done('other');
assert.equal(queue.free(), false, 'only the holder ends the turn');
queue.done('one');
assert.ok(queue.free());
assert.equal(paints, 1, 'the next page gets a paint to start in');

queue.look('b');
assert.equal(queue.still(), false, 'a pan or a zoom holds loading back');
assert.ok(woken >= 250);
time = 249; queue.look('b'); assert.equal(queue.still(), false);
time = 250; queue.look('b'); assert.ok(queue.still(), 'still long enough');
queue.look('b', true);
assert.equal(queue.still(), false, 'so does a drag, even with the view unchanged');

queue.take('stuck');
time += 4000;
assert.ok(queue.free(), 'a page that never gets ready cannot keep the others waiting');
queue.take('next'); queue.done('stuck');
assert.equal(queue.free(), false, 'and finishing late does not end another page\'s turn');
console.log('PASS load queue: one page at a time, and none while the view moves');
