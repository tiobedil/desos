import assert from 'node:assert/strict';
import { pin, place, ALONE_REACH } from '../../client/arrow-follow.js';

const map = list => new Map(list.map(r => [r.id, r]));
const a = { id: 'a', x: 0, y: 0, width: 400, height: 300 }, b = { id: 'b', x: 800, y: 0, width: 400, height: 300 };

// Halfway between two screens stays halfway when the gap changes.
let p = pin(600, 150, 'x', [a, b]);
assert.deepEqual([p.low, p.high, p.f], ['a', 'b', .5]);
assert.equal(place(p, map([a, { ...b, x: 1000 }]), map([a, b])), 700);
assert.equal(place(p, map([{ ...a, width: 600 }, b]), map([a, b])), 700);

// Screens back where they were give back the exact value; a removed screen leaves it alone.
assert.equal(place(p, map([a, b]), map([a, b])), 600);
assert.equal(place(p, map([a]), map([a, b])), null);

// One side only: keep the distance to that edge, but only for a near screen.
p = pin(500, 150, 'x', [a]);
assert.deepEqual([p.low, p.offset], ['a', 100]);
assert.equal(place(p, map([{ ...a, x: 50 }]), map([a])), 550);
assert.equal(pin(400 + ALONE_REACH + 1, 150, 'x', [a]), null);

// Inside a screen: keep the fraction of that screen.
p = pin(100, 150, 'x', [a, b]);
assert.deepEqual([p.inside, p.f], ['a', .25]);
assert.equal(place(p, map([{ ...a, width: 800 }, b]), map([a, b])), 200);

// The nearer screen across the line wins over a far one at the same distance along it.
const far = { id: 'far', x: 800, y: 5000, width: 400, height: 300 };
assert.equal(pin(600, 150, 'x', [a, far, b]).high, 'b');
console.log('arrow-follow ok');
