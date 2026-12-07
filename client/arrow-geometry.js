import { normalizeRoute, routePoints, readRoute } from './arrow-route.js';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const LABEL_MAX = 500;
export const SIDES = ['top', 'right', 'bottom', 'left'];
export const ARROW_GAP = 8;

// Bindings use object IDs and a fraction along an edge, not screen-specific data.
export function boundPoint(binding, objects) {
  const object = objects.find(item => item.id === binding.objectId);
  if (!object) return null;
  const { x, y, width, height } = object, t = binding.t;
  if (binding.side === 'top') return { x: x + width * t, y: y - ARROW_GAP };
  if (binding.side === 'bottom') return { x: x + width * t, y: y + height + ARROW_GAP };
  if (binding.side === 'left') return { x: x - ARROW_GAP, y: y + height * t };
  return { x: x + width + ARROW_GAP, y: y + height * t };
}
export function resolvePoint(point, objects) {
  return point.binding ? boundPoint(point.binding, objects) ?? point : point;
}
export function snapArrow(point, objects, scale) {
  let center = null, edge = null;
  for (const object of objects) for (const side of SIDES) {
    const binding = { objectId: object.id, side, t: .5 };
    const middle = boundPoint(binding, objects);
    const distance = Math.hypot(point.x - middle.x, point.y - middle.y) * scale;
    if (distance <= 20 && (!center || distance < center.distance)) center = { ...middle, binding: { ...binding }, distance };
    const horizontal = side === 'top' || side === 'bottom';
    binding.t = clamp((point[horizontal ? 'x' : 'y'] - object[horizontal ? 'x' : 'y']) / object[horizontal ? 'width' : 'height'], 0, 1);
    const projected = boundPoint(binding, objects);
    const edgeDistance = Math.hypot(point.x - projected.x, point.y - projected.y) * scale;
    if (edgeDistance <= 12 && (!edge || edgeDistance < edge.distance)) edge = { ...projected, binding: { ...binding }, distance: edgeDistance };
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
    const path = points.map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`).join(' ');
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
  const number = n => Number.isFinite(n) && Math.abs(n) <= 40000;
  const point = p => p && number(p.x) && number(p.y) && (!p.binding || (typeof p.binding.objectId === 'string' && SIDES.includes(p.binding.side) && Number.isFinite(p.binding.t) && p.binding.t >= 0 && p.binding.t <= 1));
  const ids = new Set();
  return value.slice(0, 1000).filter(a => {
    if (!a || typeof a.id !== 'string' || a.id.length > 100 || ids.has(a.id) || !point(a.start) || !point(a.end) || !number(a.bend) || !['arrow', 'line'].includes(a.startStyle) || !['arrow', 'line'].includes(a.endStyle) || !Number.isFinite(a.width) || a.width < 1 || a.width > 16 || !['solid', 'dashed', 'dotted'].includes(a.pattern)) return false;
    if (a.kind !== undefined && !['straight', 'elbow'].includes(a.kind)) return false;
    ids.add(a.id);return true;
  }).map(a => {
    const arrow = { ...structuredClone(a), width: Math.max(2, Math.min(10, Math.round(a.width / 2) * 2)) };
    delete arrow.kind;delete arrow.route;delete arrow.label;
    if (a.kind === 'elbow') { arrow.kind = 'elbow';arrow.bend = 0;const route = readRoute(a.route);if (route) arrow.route = route; }
    if (typeof a.label?.text === 'string' && a.label.text.trim() && Number.isFinite(a.label.t)) arrow.label = { text: a.label.text.slice(0, LABEL_MAX), t: clamp(a.label.t, 0, 1) };
    return arrow;
  });
}
