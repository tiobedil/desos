// When frames move or change size, what is drawn between them keeps its place relative to
// them: decisions, the bends of elbow arrows, and free arrow ends.
//
// Each coordinate is pinned, on its own axis, to the nearest frame edge on each side. The
// nearest one is the shortest distance along the axis plus the distance across it, so a
// frame far up or down the canvas does not count for much.
// - A frame farther than ALONE_REACH across the axis does not count at all.
// - With a frame on both sides it keeps the same fraction of the space between them, so a
//   decision halfway between two frames stays halfway when the gap changes.
// - With a frame on one side only it keeps its distance to that edge, if that frame is
//   near (ALONE_REACH); a far frame moving should not drag it across the canvas.
// - Inside a frame it keeps its fraction of that frame.
// - With `near` (the ids of the frames it is joined to), only those frames count as neighbours: a frame
//   it has nothing to do with, however close, is never what moves it. Inside a frame still counts for any.
// A pin whose frames are gone leaves the value as it is; one whose frames are back where
// they started (a cancelled drag) returns exactly to where it was.

export const ALONE_REACH = 600;
const span = (rect, axis) => axis === 'x' ? [rect.x, rect.x + rect.width] : [rect.y, rect.y + rect.height];
const outside = ([a, b], value) => value < a ? a - value : value > b ? value - b : 0;

/** Pin `value` on `axis` (the point's other coordinate is `cross`) to the rects ({ id, x, y, width, height }); `near`, when given, is the Set of ids that may be neighbours. */
export function pin(value, cross, axis, rects, near = null) {
  const crossAxis = axis === 'x' ? 'y' : 'x';
  let low = null, high = null, inside = null;
  for (const rect of rects) {
    const [a, b] = span(rect, axis), off = outside(span(rect, crossAxis), cross);
    if (value >= a && value <= b && !off) {
      if (b > a && (!inside || rect.width * rect.height < inside.area)) inside = { id: rect.id, area: rect.width * rect.height, f: (value - a) / (b - a) };
      continue;
    }
    if (near && !near.has(rect.id)) continue;
    // A screen far off to the side of the line is not next to the point, however it lines up along it.
    if (off > ALONE_REACH) continue;
    if (b <= value && (!low || value - b + off < low.score)) low = { id: rect.id, score: value - b + off };
    if (a >= value && (!high || a - value + off < high.score)) high = { id: rect.id, score: a - value + off };
  }
  if (inside) return { axis, inside: inside.id, f: inside.f, value };
  if (!low && !high) return null;
  if (low && high) {
    const from = span(rects.find(r => r.id === low.id), axis)[1], to = span(rects.find(r => r.id === high.id), axis)[0];
    return { axis, low: low.id, high: high.id, f: to > from ? (value - from) / (to - from) : .5, value };
  }
  if ((low ?? high).score > ALONE_REACH) return null;
  if (low) return { axis, low: low.id, offset: value - span(rects.find(r => r.id === low.id), axis)[1], value };
  return { axis, high: high.id, offset: value - span(rects.find(r => r.id === high.id), axis)[0], value };
}

/** Where a pin lands with the rects as they are now (Maps of id to rect, now and at the pin); null leaves it alone. */
export function place(p, now, before) {
  if (!p) return null;
  const ids = [p.inside, p.low, p.high].filter(Boolean);
  if (ids.some(id => !now.has(id))) return null;
  // Nothing it hangs on changed: the exact value it had, not a recomputed one.
  if (before && ids.every(id => same(now.get(id), before.get(id)))) return p.value;
  if (p.inside) { const [a, b] = span(now.get(p.inside), p.axis);return a + (b - a) * p.f; }
  const from = p.low && span(now.get(p.low), p.axis)[1], to = p.high && span(now.get(p.high), p.axis)[0];
  if (p.low && p.high) return from + (to - from) * p.f;
  return (p.low ? from : to) + p.offset;
}

export const same = (a, b) => !!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
