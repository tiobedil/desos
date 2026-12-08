// Where new things go. An agent that gives no position gets one that reads well: beside what is already on the canvas,
// in the middle of an empty one, never on top of something and never against the edge. An agent that gives a position
// gets a warning (in the command's result) when it would crowd something, hide behind it or sit far from everything.
import { extent } from "../../client/extent.js";
import { intersects } from "../../client/geometry.js";
import { DocumentError } from "./format.js";
import { allKeys, headedRect, headerHeight } from "./objects.js";

export const GAP = 100;            // the space left between neighbours
export const EDGE = 1500;          // a thing alone on the canvas should be farther than this from the edge
const MARGIN = 100;                // the least room left at an edge
const ROW_WIDTH = 9000;            // a row of screens is wrapped under itself past this width
const FAR = 4000;                  // farther than this from every other object counts as lost
const STEP = 100;
// A header keeps its size on screen, so it covers more of the canvas the further a person zooms out. Room is left for one at 25%.
const ROOMY_ZOOM = 0.25;
export const HEADER_ROOM = headerHeight(ROOMY_ZOOM);

const KINDS = ["screen", "text", "section", "decision"];
const boxesOf = (model, zoom, skip) => KINDS.flatMap(kind => allKeys(model, kind)).filter(key => !skip?.has(key)).map(key => ({ key, ...headedRect(model, key, zoom) }));
const union = boxes => {
  const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y));
  return { x, y, width: Math.max(...boxes.map(b => b.x + b.width)) - x, height: Math.max(...boxes.map(b => b.y + b.height)) - y };
};
const distanceBetween = (a, b) => Math.hypot(Math.max(0, a.x - (b.x + b.width), b.x - (a.x + a.width)), Math.max(0, a.y - (b.y + b.height), b.y - (a.y + a.height)));

/**
 * A free place for a box `width` by `height` (its header, if it has one, is `header` above its top). The answer is the top left.
 * Empty canvas: the middle. Otherwise right of what is there (or of `near`), on the same top line, wrapping under the group
 * when the row gets long; if that spot is taken, the nearest free one.
 */
export function freeSpot(model, { width, height, header = 0, near = null, gap = GAP }) {
  const boxes = boxesOf(model, ROOMY_ZOOM), nearBox = near ? boxes.find(box => box.key === near) : null;
  const total = { width: width + gap, height: height + header + gap };
  let target;
  if (!boxes.length) target = { x: (extent.width - width) / 2, y: (extent.height - height) / 2 };
  else if (nearBox) target = { x: nearBox.x + nearBox.width + gap, y: nearBox.y + header };
  else {
    const all = union(boxes);
    target = all.width + gap + width > ROW_WIDTH && all.width > ROW_WIDTH / 2
      ? { x: all.x, y: all.y + all.height + gap + header }
      : { x: all.x + all.width + gap, y: all.y + header };
  }
  const round = value => Math.ceil(value / STEP) * STEP;
  const free = (x, y) => x >= MARGIN && y - header >= MARGIN && x + width <= extent.width - MARGIN && y + height <= extent.height - MARGIN
    && !boxes.some(box => intersects({ x: x - gap / 2, y: y - header - gap / 2, width: total.width, height: total.height }, box));
  const start = { x: round(target.x), y: round(target.y) };
  for (let ring = 0; ring <= 240; ring++) {
    const r = ring * STEP;
    for (let dx = -r; dx <= r; dx += STEP) for (const dy of ring === 0 ? [0] : Math.abs(dx) === r ? stepsTo(r) : [-r, r]) {
      const x = start.x + dx, y = start.y + dy;
      if (free(x, y)) return { x, y };
    }
  }
  throw new DocumentError("There is no free place left near the other objects. Give x and y.");
}
const stepsTo = r => { const list = []; for (let d = -r; d <= r; d += STEP) list.push(d); return list; };

/**
 * What is wrong with a box put where it is: on top of something, close to the edge of an otherwise empty canvas, or
 * far from everything. `ignore` is a set of keys that do not count (the thing itself, what it is inside).
 * `overlap: false` skips the overlap check (a section is meant to cover what it holds).
 */
export function warningsFor(model, rect, { ignore, overlap = true } = {}) {
  const others = boxesOf(model, ROOMY_ZOOM, ignore), out = [];
  if (overlap) {
    const covered = others.filter(box => intersects(rect, box));
    if (covered.length) out.push(`It overlaps ${covered.slice(0, 3).map(box => box.key).join(", ")}${covered.length > 3 ? " and more" : ""}. Leave ${GAP} pixels between neighbours, or leave x and y out to get a free place.`);
  }
  const nearest = others.length ? Math.min(...others.map(box => distanceBetween(rect, box))) : Infinity;
  if (nearest !== Infinity && nearest > FAR) out.push(`It is ${Math.round(nearest)} pixels from the nearest object. Keep related things close together, or leave x and y out to get a place beside them.`);
  const edge = Math.min(rect.x, rect.y, extent.width - rect.x - rect.width, extent.height - rect.y - rect.height);
  if (edge < EDGE && nearest > 3000) out.push(`It is ${Math.max(0, Math.round(edge))} pixels from the edge of the canvas, which is ${extent.width} by ${extent.height}. Work near the middle (${extent.width / 2}, ${extent.height / 2}) when the canvas is empty, or leave x and y out.`);
  return out;
}
