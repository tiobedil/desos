import assert from 'node:assert/strict';
import { autoRoute, normalizeRoute, routePoints, freeSegment, pruneRoute, removeCorner, splitSegment, moveRoute, axisOf, readRoute } from '../../client/arrow-route.js';
import { arrowGeometry, readArrows, pointAlong, nearestAlong } from '../../client/arrow-geometry.js';

console.log('arrow route: elbow arrows stay level and upright');
const upright = (route, start, end) => {
  const points = routePoints(route, start, end);
  for (let i = 1; i < points.length; i++) assert.ok(points[i].x === points[i - 1].x || points[i].y === points[i - 1].y, `segment ${i} is level or upright: ${JSON.stringify(points)}`);
  return points;
};
const a = { x: 0, y: 0 }, b = { x: 400, y: 200 };

// Free ends: one bend halfway (a Z), or straight when they line up.
assert.deepEqual(autoRoute(a, b), { axis: 'h', coords: [0, 200, 200] });
assert.deepEqual(upright(autoRoute(a, b), a, b), [a, { x: 200, y: 0 }, { x: 200, y: 200 }, b]);
assert.deepEqual(autoRoute(a, { x: 300, y: 0 }), { axis: 'h', coords: [0] }, 'level ends need no bend');
assert.deepEqual(autoRoute(a, { x: 10, y: 300 }).axis, 'v', 'a mostly upright arrow starts upright');

// Right side of one screen to the left side of the next: a Z through the gap.
assert.deepEqual(autoRoute(a, b, 'right', 'left'), { axis: 'h', coords: [0, 200, 200] });
// Right side to the right side: around the far end (a U).
assert.deepEqual(autoRoute(a, b, 'right', 'right'), { axis: 'h', coords: [0, 424, 200] });
// Right side to a screen behind it: step out of both sides and cross over.
const back = autoRoute(b, a, 'right', 'left');
assert.equal(back.coords.length, 5);upright(back, b, a);
// Right side to a top side ahead and below: one corner (an L).
assert.deepEqual(autoRoute(a, b, 'right', 'top'), { axis: 'h', coords: [0, 400] });
upright(autoRoute(a, { x: -300, y: -200 }, 'right', 'top'), a, { x: -300, y: -200 });

// A stored straight segment turns into a Z once its ends stop lining up.
assert.deepEqual(normalizeRoute({ axis: 'h', coords: [0] }, a, b), { axis: 'h', coords: [0, 200, 200] });
// Moving an end keeps every segment level or upright: the end segments follow the ends.
const shaped = { axis: 'h', coords: [0, 120, 80, 300, 200] };
for (const end of [{ x: 600, y: 500 }, { x: -50, y: 40 }, b]) upright(normalizeRoute(shaped, a, end), a, end);
// An end attached to a top side gets a short upright segment when the route meets it level.
const fixedTop = normalizeRoute({ axis: 'h', coords: [0, 200, 200] }, a, b, null, 'top');
assert.equal(axisOf(fixedTop, fixedTop.coords.length - 1), 'v');upright(fixedTop, a, b);

// Moving an end segment adds two segments there; the start stays put.
const freed = freeSegment({ axis: 'h', coords: [0, 200, 200] }, 0, a, b);
assert.equal(freed.index, 2);assert.deepEqual(freed.route.coords, [0, 24, 0, 200, 200]);
const dragged = { ...freed.route, coords: freed.route.coords.map((c, i) => i === freed.index ? -80 : c) };
upright(normalizeRoute(dragged, a, b), a, b);
// Moving the only segment of a straight arrow frees both ends.
const straight = freeSegment({ axis: 'h', coords: [0] }, 0, a, { x: 300, y: 0 });
assert.equal(straight.index, 2);assert.equal(straight.route.coords.length, 5);

// A segment lined up with its neighbour's neighbour has no length and goes.
assert.deepEqual(pruneRoute({ axis: 'h', coords: [0, 24, 0, 200, 200] }, 1), { axis: 'h', coords: [0, 200, 200] });
assert.deepEqual(pruneRoute({ axis: 'h', coords: [0, 200, 0] }, 1), { axis: 'h', coords: [0] }, 'a Z with level ends becomes straight');
assert.deepEqual(pruneRoute({ axis: 'h', coords: [0, 24, 0, 200, 200] }, 1, [3]).coords.length, 5, 'only the given segments are checked');

// Adding a bend puts two corners at the thirds; removing one joins the segments around it.
const split = splitSegment({ axis: 'h', coords: [0, 200, 200] }, 1, a, b);
assert.deepEqual(split.coords, [0, 200, 200 / 3, 200, 400 / 3, 200, 200]);upright(split, a, b);
assert.deepEqual(removeCorner({ axis: 'h', coords: [0, 200, 200] }, 0), { axis: 'h', coords: [0, 200] }, 'a Z loses a corner and becomes an L');
assert.equal(removeCorner({ axis: 'h', coords: [0, 400] }, 0), null, 'an L keeps its only corner');
assert.deepEqual(moveRoute({ axis: 'h', coords: [0, 200, 200] }, 10, 5).coords, [5, 210, 205]);
assert.equal(readRoute({ axis: 'h', coords: [0, 'x'] }), null);

// Geometry, saved data, and labels.
const elbow = { id: 'e', kind: 'elbow', start: a, end: b, bend: 0, startStyle: 'line', endStyle: 'arrow', width: 4, pattern: 'solid' };
const g = arrowGeometry(elbow, []);
assert.equal(g.path, 'M 0 0 L 192 0 Q 200 0 200 8 L 200 192 Q 200 200 208 200 L 400 200');assert.equal(g.length, 600);
assert.deepEqual(pointAlong(g.samples, .5), { x: 200, y: 100 });
assert.equal(Math.round(nearestAlong(g.samples, { x: 210, y: 150 }) * 600), 350);
const [read] = readArrows([{ ...elbow, bend: 30, route: { axis: 'h', coords: [0, 250, 200] }, label: { text: 'Next', t: 2 } }]);
assert.deepEqual([read.kind, read.bend, read.route.coords, read.label], ['elbow', 0, [0, 250, 200], { text: 'Next', t: 1 }]);
const [plain] = readArrows([{ ...elbow, kind: undefined, route: { axis: 'h', coords: [1] }, label: { text: '  ', t: .5 } }]);
assert.ok(!('route' in plain) && !('label' in plain) && !('kind' in plain), 'a straight arrow keeps no route, and an empty label is dropped');
assert.equal(readArrows([{ ...elbow, kind: 'zigzag' }]).length, 0);
const curved = arrowGeometry({ ...elbow, kind: undefined, bend: 100 }, []);
assert.equal(curved.samples.length, 49);
