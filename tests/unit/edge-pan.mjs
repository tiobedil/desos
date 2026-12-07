import assert from 'node:assert/strict';
import { edgeVelocity, EDGE_ZONE, EDGE_SPEED } from '../../client/edge-pan.js';

// Away from the edges: no panning.
assert.deepEqual(edgeVelocity(500, 400, 1000, 800), { x: 0, y: 0 });
// Near the left edge the canvas pans right (shows what is to the left), faster closer in.
const far = edgeVelocity(EDGE_ZONE * .75, 400, 1000, 800).x, near = edgeVelocity(EDGE_ZONE * .25, 400, 1000, 800).x;
assert.ok(far > 0 && near > far);
// Right and bottom edges pan the other way; past an edge is full speed.
assert.equal(edgeVelocity(1200, 400, 1000, 800).x, -EDGE_SPEED);
assert.equal(edgeVelocity(500, 790, 1000, 800).y < 0, true);
console.log('PASS edge pan: speed grows toward each edge');
