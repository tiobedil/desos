import { normalizeRoute, routePoints, readRoute } from './arrow-route.js';
import { toneOf, DEFAULT_TONE } from './palette.js';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const LABEL_MAX = 500;
// A decision's text may run over many lines (Enter starts a new one); it is cut short only by this length.
export const DECISION_TEXT_MAX = 5000;
export const SIDES = ['top', 'right', 'bottom', 'left'];
export const ARROW_GAP = 8;

// Bindings use object IDs and a fraction along an edge, not screen-specific data.
// `gap` is how far outside the side the point is (the arrow keeps ARROW_GAP away; 0 is on the side itself).
function pointOnSide(object, side, t, gap) {
  const { x, y, width, height } = object;
  if (side === 'top') return { x: x + width * t, y: y - gap };
  if (side === 'bottom') return { x: x + width * t, y: y + height + gap };
  if (side === 'left') return { x: x - gap, y: y + height * t };
  return { x: x + width + gap, y: y + height * t };
}
export function boundPoint(binding, objects) {
  const object = objects.find(item => item.id === binding.objectId);
  if (!object) return null;
  // `inset` moves a side in, for a shape that does not fill its box on that side.
  return pointOnSide(object, binding.side, binding.t, ARROW_GAP - (object.inset?.[binding.side] ?? 0));
}
/** The point on the side itself (where its dot is drawn), not where an arrow stops short of it. */
export function sidePoint(object, side, t = .5) {
  return pointOnSide(object, side, t, -(object.inset?.[side] ?? 0));
}
// How close, in screen pixels, the pointer must be to a side's dot to take it, and to a side to take a point along it.
export const SNAP_DOT = 14, SNAP_SIDE = 12;
export function resolvePoint(point, objects) {
  return point.binding ? boundPoint(point.binding, objects) ?? point : point;
}
// Distances are measured to the side itself and to its dot, which sits in the middle of it. A shape
// with `pointOnly` (a diamond) can only be taken at the dot.
export function snapArrow(point, objects, scale) {
  let center = null, edge = null;
  for (const object of objects) for (const side of SIDES) {
    const binding = { objectId: object.id, side, t: .5 };
    const dot = sidePoint(object, side), middle = boundPoint(binding, objects);
    const distance = Math.hypot(point.x - dot.x, point.y - dot.y) * scale;
    if (distance <= SNAP_DOT && (!center || distance < center.distance)) center = { ...middle, binding: { ...binding }, distance };
    if (object.pointOnly) continue;
    const horizontal = side === 'top' || side === 'bottom';
    binding.t = clamp((point[horizontal ? 'x' : 'y'] - object[horizontal ? 'x' : 'y']) / object[horizontal ? 'width' : 'height'], 0, 1);
    const projected = sidePoint(object, side, binding.t);
    const edgeDistance = Math.hypot(point.x - projected.x, point.y - projected.y) * scale;
    if (edgeDistance <= SNAP_SIDE && (!edge || edgeDistance < edge.distance)) edge = { ...boundPoint(binding, objects), binding: { ...binding }, distance: edgeDistance };
  }
  const result = center ?? edge;
  return result ? { x: result.x, y: result.y, binding: result.binding } : { x: point.x, y: point.y };
}
// An arrow is straight (a line, or an arc when bent) or an elbow (horizontal and vertical
// segments only, see arrow-route.js). Either way, `samples` is the line as a run of points,
// which is what a label slides along.
export function arrowGeometry(arrow, objects) {
  const start = resolvePoint(arrow.start, objects), end = resolvePoint(arrow.end, objects);
  if (arrow.kind === 'elbow') {
    const route = normalizeRoute(arrow.route, start, end, arrow.start.binding?.side, arrow.end.binding?.side);
    const points = routePoints(route, start, end), length = lineLength(points), middle = pointAlong(points, .5);
    const path = roundedLine(points, CORNER);
    return { start, end, route, points, samples: points, length, path, middle, midpoint: middle, normal: { x: 0, y: 1 } };
  }
  const dx = end.x - start.x, dy = end.y - start.y, length = Math.hypot(dx, dy);
  const normal = length ? { x: -dy / length, y: dx / length } : { x: 0, y: 1 };
  const midpoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const middle = { x: midpoint.x + normal.x * arrow.bend, y: midpoint.y + normal.y * arrow.bend };
  const h = Math.abs(arrow.bend);
  const radius = h ? length * length / (8 * h) + h / 2 : 0;
  const path = h > .01 && length > .01
    ? `M ${start.x} ${start.y} A ${radius} ${radius} 0 ${h > length / 2 ? 1 : 0} ${arrow.bend > 0 ? 0 : 1} ${end.x} ${end.y}`
    : `M ${start.x} ${start.y} L ${end.x} ${end.y}`;
  return { start, end, middle, midpoint, normal, length, path, samples: h > .01 && length > .01 ? arcSamples(start, end, midpoint, normal, arrow.bend, length) : [start, end] };
}
// Elbow corners are rounded: each is cut back along both its segments (never more than
// half a segment) and joined with a curve through the corner.
export const CORNER = 8;
const cutBack = (corner, toward, radius) => {
  const length = Math.hypot(toward.x - corner.x, toward.y - corner.y), f = length ? Math.min(radius, length / 2) / length : 0;
  return { x: corner.x + (toward.x - corner.x) * f, y: corner.y + (toward.y - corner.y) * f };
};
function corners(points, radius) {
  return points.slice(1, -1).map((corner, i) => ({ before: cutBack(corner, points[i], radius), corner, after: cutBack(corner, points[i + 2], radius) }));
}
export function roundedLine(points, radius) {
  let path = `M ${points[0].x} ${points[0].y}`;
  for (const c of corners(points, radius)) path += ` L ${c.before.x} ${c.before.y} Q ${c.corner.x} ${c.corner.y} ${c.after.x} ${c.after.y}`;
  const last = points[points.length - 1];
  return `${path} L ${last.x} ${last.y}`;
}
const curveLength = (a, c, b) => {
  let length = 0, previous = a;
  for (let i = 1; i <= 12; i++) {
    const t = i / 12, u = 1 - t, p = { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
    length += Math.hypot(p.x - previous.x, p.y - previous.y);previous = p;
  }
  return length;
};
// A dashed line is drawn in pieces, one per straight run, with the dashes pinned to the
// canvas rather than to where the line starts: two dashed lines on the same track then put
// their dashes in the same places instead of filling each other's gaps. A piece starts with
// the corner before it; a bent (arc) arrow is a single piece.
export function dashPieces(geometry, kind, dash, gap) {
  const period = dash + gap, mod = v => ((v % period) + period) % period;
  if (kind !== 'elbow' && geometry.samples.length > 2) return [{ d: geometry.path, offset: 0 }];
  const points = kind === 'elbow' ? geometry.points : [geometry.start, geometry.end];
  if (points.length < 2) return [];
  const list = corners(points, kind === 'elbow' ? CORNER : 0), pieces = [];
  for (let i = 0; i < points.length - 1; i++) {
    const from = i ? list[i - 1].after : points[0], to = i < list.length ? list[i].before : points[points.length - 1];
    const dx = to.x - from.x, dy = to.y - from.y, length = Math.hypot(dx, dy);
    // Measure along a fixed direction for the line's track, whichever way this piece runs.
    const u = length ? { x: dx / length, y: dy / length } : { x: 1, y: 0 }, forward = u.x > 1e-9 || (Math.abs(u.x) <= 1e-9 && u.y > 0);
    const along = forward ? from.x * u.x + from.y * u.y : -(from.x * u.x + from.y * u.y);
    let offset = forward ? mod(along) : mod(dash - along), d = `M ${from.x} ${from.y}`;
    if (i) { const c = list[i - 1];d = `M ${c.before.x} ${c.before.y} Q ${c.corner.x} ${c.corner.y} ${c.after.x} ${c.after.y}`;offset = mod(offset - curveLength(c.before, c.corner, c.after)); }
    pieces.push({ d: `${d} L ${to.x} ${to.y}`, offset });
  }
  return pieces;
}
// A label sits a fixed distance from the nearer end, so it stays by that end when the arrow
// grows or shrinks; one near the middle keeps its fraction and stays in the middle.
export function placeLabel(t, length) {
  if (Math.abs(t - .5) < .1 || !length) return { t };
  return t < .5 ? { t, from: 'start', distance: t * length } : { t, from: 'end', distance: (1 - t) * length };
}
export function labelT(label, length) {
  if (!label.from || !length) return label.t;
  return clamp(label.from === 'start' ? label.distance / length : 1 - label.distance / length, 0, 1);
}
function arcSamples(start, end, midpoint, normal, bend, length) {
  const radius = length ** 2 / (8 * Math.abs(bend)) + Math.abs(bend) / 2, signed = Math.sign(bend) * radius;
  const center = { x: midpoint.x + normal.x * (bend - signed), y: midpoint.y + normal.y * (bend - signed) };
  const from = Math.atan2(start.y - center.y, start.x - center.x), to = Math.atan2(end.y - center.y, end.x - center.x);
  const direction = bend > 0 ? -1 : 1, sweep = (((to - from) * direction) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
  const points = [];
  for (let i = 0; i <= 48; i++) { const angle = from + direction * sweep * i / 48;points.push({ x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius }); }
  points[0] = start;points[48] = end;return points;
}
export function lineLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return total;
}
/** The point a fraction t (0 to 1) of the way along a run of points. */
export function pointAlong(points, t) {
  const target = lineLength(points) * clamp(t, 0, 1);
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], piece = Math.hypot(b.x - a.x, b.y - a.y);
    if (walked + piece >= target && piece > 0) { const f = (target - walked) / piece;return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }; }
    walked += piece;
  }
  return { ...points[points.length - 1] };
}
/** How far along a run of points (0 to 1) the point closest to p lies. */
export function nearestAlong(points, p) {
  const total = lineLength(points);
  if (!total) return .5;
  let best = { distance: Infinity, at: 0 }, walked = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], dx = b.x - a.x, dy = b.y - a.y, piece = Math.hypot(dx, dy);
    const f = piece ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / piece ** 2, 0, 1) : 0;
    const distance = Math.hypot(a.x + dx * f - p.x, a.y + dy * f - p.y);
    if (distance < best.distance) best = { distance, at: walked + piece * f };
    walked += piece;
  }
  return best.at / total;
}
export function readArrows(value) {
  if (!Array.isArray(value)) return [];
  const number = n => Number.isFinite(n) && Math.abs(n) <= 80000;
  const point = p => p && number(p.x) && number(p.y) && (!p.binding || (typeof p.binding.objectId === 'string' && SIDES.includes(p.binding.side) && Number.isFinite(p.binding.t) && p.binding.t >= 0 && p.binding.t <= 1));
  const ids = new Set();
  return value.slice(0, 1000).filter(a => {
    if (!a || typeof a.id !== 'string' || a.id.length > 100 || ids.has(a.id) || !point(a.start) || !point(a.end) || !number(a.bend) || !['arrow', 'line'].includes(a.startStyle) || !['arrow', 'line'].includes(a.endStyle) || !Number.isFinite(a.width) || a.width < 1 || a.width > 16 || !['solid', 'dashed', 'dotted'].includes(a.pattern)) return false;
    if (a.kind !== undefined && !['straight', 'elbow'].includes(a.kind)) return false;
    ids.add(a.id);return true;
  }).map(a => {
    const arrow = { ...structuredClone(a), width: Math.max(2, Math.min(10, Math.round(a.width / 2) * 2)) };
    delete arrow.kind;delete arrow.route;delete arrow.label;delete arrow.color;
    if (toneOf(a.color) !== DEFAULT_TONE) arrow.color = a.color;
    if (a.kind === 'elbow') { arrow.kind = 'elbow';arrow.bend = 0;const route = readRoute(a.route);if (route) arrow.route = route; }
    if (typeof a.label?.text === 'string' && a.label.text.trim() && Number.isFinite(a.label.t)) {
      arrow.label = { text: a.label.text.slice(0, LABEL_MAX), t: clamp(a.label.t, 0, 1) };
      if (['start', 'end'].includes(a.label.from) && Number.isFinite(a.label.distance) && a.label.distance >= 0 && a.label.distance <= 160000) Object.assign(arrow.label, { from: a.label.from, distance: a.label.distance });
    }
    return arrow;
  });
}
