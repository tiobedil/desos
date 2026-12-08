// Elbow arrows: a path made only of horizontal and vertical segments.
//
// A route is { axis, coords }. Segment i runs along `axis` when i is even and along the
// other axis when i is odd, so neighbours always meet at a right angle. coords[i] is the
// coordinate that segment keeps: y for a horizontal segment, x for a vertical one.
// The first and last coords always come from the arrow's two ends (normalizeRoute sets
// them), so moving an end, or the screen it is attached to, can never bend a segment
// off the grid: the segments next to it just grow or shrink.
//
// Rules that keep a route sensible:
// - An end attached to a screen leaves that side straight out. When the route meets it
//   the other way, a short segment (STUB long) is added there.
// - A single straight segment stands only while both ends line up; otherwise it becomes
//   three, with the middle one halfway.
// - Moving the first or last segment, which are held by the ends, adds two segments at
//   that end, so the end stays where it is and the dragged segment comes loose.
// - Segments that shrink to nothing after an edit are removed with their neighbour, so
//   lining a segment up with its neighbours takes the bend away.
export const STUB = 24;

const other = axis => axis === 'h' ? 'v' : 'h';
export const axisOf = (route, i) => i % 2 ? other(route.axis) : route.axis;
export const sideAxis = side => side === 'left' || side === 'right' ? 'h' : 'v';
const sideSign = side => side === 'right' || side === 'bottom' ? 1 : -1;
// The coordinate a segment along `axis` through p keeps, and the one it runs along.
const fixed = (axis, p) => axis === 'h' ? p.y : p.x;
const along = (axis, p) => axis === 'h' ? p.x : p.y;

/** The route an elbow arrow takes when nobody has shaped it: the fewest bends that leave and meet each side straight. */
export function autoRoute(start, end, startSide, endSide) {
  const dx = end.x - start.x, dy = end.y - start.y;
  const startAxis = startSide ? sideAxis(startSide) : Math.abs(dx) >= Math.abs(dy) ? 'h' : 'v';
  const endAxis = endSide ? sideAxis(endSide) : startAxis;
  // Which way each end points: out of its side, or, when free, toward the other end.
  // endDir points away from the end, so the arrow arrives moving the other way.
  const startDir = startSide ? sideSign(startSide) : Math.sign(along(startAxis, end) - along(startAxis, start)) || 1;
  const endDir = endSide ? sideSign(endSide) : -(Math.sign(along(endAxis, end) - along(endAxis, start)) || 1);
  const startRoom = startSide ? STUB : 0, endRoom = endSide ? STUB : 0;
  if (startAxis === endAxis) {
    const axis = startAxis, s = along(axis, start), e = along(axis, end), sf = fixed(axis, start), ef = fixed(axis, end);
    if (Math.abs(sf - ef) < .5 && (e - s) * startDir > 0 && (s - e) * endDir > 0) return { axis, coords: [sf] };
    const middle = (s + e) / 2;
    if ((middle - s) * startDir >= startRoom && (middle - e) * endDir >= endRoom) return { axis, coords: [sf, middle, ef] };
    if (startDir === endDir) return { axis, coords: [sf, startDir > 0 ? Math.max(s, e) + STUB : Math.min(s, e) - STUB, ef] };
    // The ends face away from each other: step out of both, then cross over halfway.
    return { axis, coords: [sf, s + startDir * STUB, (sf + ef) / 2, e + endDir * STUB, ef] };
  }
  const corner = startAxis === 'h' ? { x: end.x, y: start.y } : { x: start.x, y: end.y };
  if ((along(startAxis, corner) - along(startAxis, start)) * startDir >= startRoom && (along(endAxis, corner) - along(endAxis, end)) * endDir >= endRoom)
    return { axis: startAxis, coords: [fixed(startAxis, start), fixed(endAxis, end)] };
  return { axis: startAxis, coords: [fixed(startAxis, start), along(startAxis, start) + startDir * STUB, along(endAxis, end) + endDir * STUB, fixed(endAxis, end)] };
}

/** A stored route made valid for where the ends are now. With no stored route, the automatic one. */
export function normalizeRoute(route, start, end, startSide, endSide) {
  if (!route?.coords?.length) return autoRoute(start, end, startSide, endSide);
  let axis = route.axis, coords = [...route.coords];
  const lastAxis = () => axisOf({ axis }, coords.length - 1);
  if (coords.length === 1) {
    const misaligned = Math.abs(fixed(axis, start) - fixed(axis, end)) > .5;
    const turns = (startSide && sideAxis(startSide) !== axis) || (endSide && sideAxis(endSide) !== axis);
    if (misaligned || turns) coords = [coords[0], (along(axis, start) + along(axis, end)) / 2, coords[0]];
  }
  if (startSide && sideAxis(startSide) !== axis) {
    const out = sideAxis(startSide);
    coords = [0, along(out, start) + sideSign(startSide) * STUB, ...coords.slice(1)];axis = out;
  }
  if (endSide && sideAxis(endSide) !== lastAxis()) {
    const out = sideAxis(endSide);
    coords = [...coords.slice(0, -1), along(out, end) + sideSign(endSide) * STUB, 0];
  }
  coords[0] = fixed(axis, start);coords[coords.length - 1] = fixed(lastAxis(), end);
  return { axis, coords };
}

/** The corners of a route, between its two ends. */
export function routeCorners(route) {
  const corners = [];
  for (let i = 0; i < route.coords.length - 1; i++) {
    const a = route.coords[i], b = route.coords[i + 1];
    corners.push(axisOf(route, i) === 'h' ? { x: b, y: a } : { x: a, y: b });
  }
  return corners;
}
/** Every point the line passes through, in order, with repeated points dropped. */
export function routePoints(route, start, end) {
  const points = [start, ...routeCorners(route), end];
  return points.filter((p, i) => !i || Math.abs(p.x - points[i - 1].x) > 1e-6 || Math.abs(p.y - points[i - 1].y) > 1e-6);
}
/** Where segment i begins and ends, along its own axis. */
export function segmentSpan(route, i, start, end) {
  const axis = axisOf(route, i), last = route.coords.length - 1;
  return [i === 0 ? along(axis, start) : route.coords[i - 1], i === last ? along(axis, end) : route.coords[i + 1]];
}

/** Loosen the first segment from the start: two segments are added so it can move while the start stays put. */
export function detachStart(route, start, end, startSide) {
  const axis = route.axis, c = route.coords;
  const next = c.length > 1 ? c[1] : along(axis, end);
  const dir = startSide ? sideSign(startSide) : Math.sign(next - along(axis, start)) || 1;
  return { axis, coords: [c[0], along(axis, start) + dir * STUB, c[0], ...c.slice(1)] };
}
/** Loosen the last segment from the end, the same way. */
export function detachEnd(route, start, end, endSide) {
  const c = route.coords, last = c.length - 1, axis = axisOf(route, last);
  const previous = last > 0 ? c[last - 1] : along(axis, start);
  const dir = endSide ? sideSign(endSide) : Math.sign(previous - along(axis, end)) || 1;
  return { axis: route.axis, coords: [...c, along(axis, end) + dir * STUB, c[last]] };
}
/** Make segment i free to move: an end segment is detached first. Returns the route and the segment's new index. */
export function freeSegment(route, i, start, end, startSide, endSide) {
  let next = route, index = i;
  if (index === 0) { next = detachStart(next, start, end, startSide);index = 2; }
  if (index === next.coords.length - 1) next = detachEnd(next, start, end, endSide);
  return { route: next, index };
}

/** Remove segments that have shrunk to (almost) nothing, among the given indices, merging their neighbours. */
export function pruneRoute(route, tolerance, indices = null) {
  const coords = [...route.coords];
  const wanted = indices ? new Set(indices) : null;
  for (let j = coords.length - 2; j >= 1; j--) {
    if (j >= coords.length - 1 || (wanted && !wanted.has(j))) continue;
    if (Math.abs(coords[j - 1] - coords[j + 1]) > tolerance) continue;
    // Segment j runs from its neighbour j-1 to j+1; with no length they lie on one line.
    coords.splice(j, 2);
  }
  return { axis: route.axis, coords };
}

/** Take a corner away. Its shorter-lived neighbour goes and the two segments around it join. */
export function removeCorner(route, k) {
  const c = route.coords, n = c.length;
  const j = k + 1 < n - 1 ? k + 1 : k > 0 ? k : null;
  if (j === null) return null;
  const keep = j - 1 === 0 ? c[j - 1] : j + 1 === n - 1 ? c[j + 1] : c[j - 1];
  const coords = [...c.slice(0, j - 1), keep, ...c.slice(j + 2)];
  // One segment cannot join two ends that do not line up: leave a single corner instead.
  return coords.length === 1 ? { axis: route.axis, coords: [c[0], c[n - 1]] } : { axis: route.axis, coords };
}

/** Add a bend to segment i: two corners at its thirds, with the middle third free to drag out. */
export function splitSegment(route, i, start, end) {
  const [a, b] = segmentSpan(route, i, start, end), c = route.coords;
  const first = a + (b - a) / 3, second = a + (b - a) * 2 / 3;
  return { axis: route.axis, coords: [...c.slice(0, i + 1), first, c[i], second, c[i], ...c.slice(i + 1)] };
}

/** Shift a whole route by dx, dy. */
export function moveRoute(route, dx, dy) {
  return { axis: route.axis, coords: route.coords.map((value, i) => value + (axisOf(route, i) === 'h' ? dy : dx)) };
}
/** Scale a route around an anchor point. */
export function scaleRoute(route, anchor, scale) {
  return { axis: route.axis, coords: route.coords.map((value, i) => axisOf(route, i) === 'h' ? anchor.y + (value - anchor.y) * scale : anchor.x + (value - anchor.x) * scale) };
}

export function readRoute(value) {
  if (!value || !['h', 'v'].includes(value.axis) || !Array.isArray(value.coords) || !value.coords.length || value.coords.length > 64) return null;
  if (!value.coords.every(n => Number.isFinite(n) && Math.abs(n) <= 160000)) return null;
  return { axis: value.axis, coords: [...value.coords] };
}
