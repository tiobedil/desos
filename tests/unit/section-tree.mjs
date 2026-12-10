import assert from 'node:assert/strict';
import { readSections, readParents, ancestors, descendants, treeOrder, layerRows, sectionAt } from '../../client/section-tree.js';

const order = ['section:a', 'screen:1', 'section:b', 'text:t', 'screen:2'];
const parents = { 'screen:1': 'a', 'section:b': 'a', 'text:t': 'b' };
// A section is drawn just below its members; members keep their flat order.
assert.deepEqual(treeOrder(order, parents), ['section:a', 'screen:1', 'section:b', 'text:t', 'screen:2']);
assert.deepEqual(treeOrder(['screen:1', 'section:a'], { 'screen:1': 'a' }), ['section:a', 'screen:1']);
// Layer rows are top first, each section followed by its members one level in.
assert.deepEqual(layerRows(order, parents), [{ key: 'screen:2', depth: 0 }, { key: 'section:a', depth: 0 }, { key: 'section:b', depth: 1 }, { key: 'text:t', depth: 2 }, { key: 'screen:1', depth: 1 }]);
assert.deepEqual(ancestors('text:t', parents), ['b', 'a']);
assert.deepEqual(descendants('a', parents).sort(), ['screen:1', 'section:b', 'text:t']);
// A loop or a missing section is dropped when read.
const read = readParents({ 'section:a': 'b', 'section:b': 'a', 'screen:1': 'gone', 'screen:2': 'a' }, new Set(['section:a', 'section:b', 'screen:1', 'screen:2']), new Set(['a', 'b']));
assert.equal(read['screen:1'], undefined);assert.equal(read['screen:2'], 'a');
assert.ok(!(read['section:a'] && read['section:b']));
// The innermost section holding the middle wins; the thing itself is skipped.
const sections = [{ id: 'a', x: 0, y: 0, width: 1000, height: 1000 }, { id: 'b', x: 100, y: 100, width: 300, height: 300 }];
assert.equal(sectionAt({ x: 150, y: 150, width: 100, height: 100 }, sections).id, 'b');
assert.equal(sectionAt({ x: 150, y: 150, width: 100, height: 100 }, sections, new Set(['b'])).id, 'a');
assert.equal(sectionAt({ x: 2000, y: 0, width: 10, height: 10 }, sections), null);
assert.equal(readSections([{ id: 's', x: 0, y: 0, width: 50, height: 400 }]).length, 0);
assert.deepEqual(readSections([{ id: 's', x: 0, y: 0, width: 400, height: 400 }])[0], { id: 's', x: 0, y: 0, width: 400, height: 400, title: 'Section', description: '', showTitle: true, showDescription: true });
assert.equal(readSections([{ id: 's', x: 0, y: 0, width: 400, height: 400, color: 'blue' }])[0].color, 'blue');
assert.ok(!('color' in readSections([{ id: 's', x: 0, y: 0, width: 400, height: 400, color: 'neutral' }])[0]), 'neutral is never kept');
assert.ok(!('color' in readSections([{ id: 's', x: 0, y: 0, width: 400, height: 400, color: 'magenta' }])[0]), 'an unknown colour is dropped');
console.log('PASS section tree: drawn order, layer rows, membership, innermost section');
{
  const at = sectionAt;
  const big = { id: 'big', x: 0, y: 0, width: 1000, height: 1000 }, small = { id: 'small', x: 400, y: 400, width: 200, height: 200 };
  const middle = { x: 300, y: 300, width: 400, height: 400 };
  assert.equal(at(middle, [big, small]).id, 'small', 'A screen goes into the innermost section holding its middle');
  assert.equal(at(middle, [big, small], new Set(), true).id, 'big', 'A section only goes into a section that covers all of it');
  assert.equal(at(big, [big, small], new Set(), true), null, 'A section never goes into a smaller one');
  console.log('PASS a section is only nested in a larger section that covers it');
}
