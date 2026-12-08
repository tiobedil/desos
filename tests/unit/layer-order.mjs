import assert from 'node:assert/strict';
import { reorderLevels, reorderLayers } from '../../client/layer-order.js';

// Bottom to top. A and B are frames at the top level, beside the section S, which holds C and D.
const items = ['screen:A', 'section:S', 'screen:C', 'screen:D', 'screen:B'];
const parents = { 'screen:C': 'S', 'screen:D': 'S' };
const level = key => key.startsWith('arrow:') ? '#arrows' : parents[key] ?? null;
const run = (ids, action) => reorderLevels(items, ids, action, level);
// What the Layers panel shows for one level, bottom to top.
const at = (list, wanted) => list.filter(key => level(key) === wanted).join(' ');
const top = list => at(list, null), inside = list => at(list, 'S');

let result = run(['screen:A'], 'above');
assert.equal(top(result), 'section:S screen:A screen:B', 'A passes the section, the next layer at its level');
assert.equal(inside(result), 'screen:C screen:D', 'and what is inside the section is not touched');
result = run(['screen:A'], 'top');
assert.equal(top(result), 'section:S screen:B screen:A'); assert.equal(inside(result), 'screen:C screen:D');
assert.equal(top(run(['screen:B'], 'below')), 'screen:A screen:B section:S', 'B goes below the section, not below C or D');
result = run(['screen:C'], 'above');
assert.equal(inside(result), 'screen:D screen:C'); assert.equal(top(result), top(items), 'the top level is untouched');
result = run(['screen:D'], 'bottom');
assert.equal(inside(result), 'screen:D screen:C');
// Nothing happens at the end of a level, even when another level has room.
assert.equal(top(run(['screen:B'], 'above')), top(items));
assert.equal(inside(run(['screen:D'], 'above')), inside(items));
// Layers from two levels at once each move inside their own level.
result = run(['screen:A', 'screen:C'], 'above');
assert.equal(top(result), 'section:S screen:A screen:B'); assert.equal(inside(result), 'screen:D screen:C');
// Every layer is still there, once.
assert.deepEqual([...run(['screen:A', 'screen:D'], 'top')].sort(), [...items].sort());
assert.deepEqual(reorderLayers(['a', 'b', 'c'], ['a'], 'above'), ['b', 'a', 'c']);
console.log('PASS layer order: Cmd+[ and Cmd+] only reorder layers at the same level');
