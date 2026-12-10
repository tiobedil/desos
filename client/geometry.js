// Pure canvas geometry, in world coordinates. Tolerance is supplied in world
// units so the magnetic distance remains constant on the visitor's frame.
// Quantize document geometry, never the screen-space camera or pointer input.
export function pixelRect(rect) {
  return { ...rect, ...Object.fromEntries(['x','y','width','height'].map(axis => [axis, Math.round(rect[axis])])) };
}
export const intersects = (a, b) => a.width > 0 && a.height > 0 && b.width > 0 && b.height > 0 && a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
export function bounds(rectangles) {
  const x = Math.min(...rectangles.map(r => r.x)), y = Math.min(...rectangles.map(r => r.y));
  return { x, y, width: Math.max(...rectangles.map(r => r.x + r.width)) - x, height: Math.max(...rectangles.map(r => r.y + r.height)) - y };
}
// A rectangle may carry `lift`: the height of a header strip along its top edge, inside the rectangle. Edges and centres
// are taken from the whole rectangle, header included; a gap (the space between two things in a column) is taken from
// the bottom of the header, like a frame's, so what is measured is what the Gap Y field says.
const lift = (rect, axis) => axis === 'y' ? rect.lift ?? 0 : 0;
// `view` (the part of the canvas on screen, in canvas units) limits snapping to objects with some part on screen: one the
// person cannot see never pulls an edge, a middle or an equal gap into line, and never takes part in a gap.
const onScreen = (rect, view) => !view || (rect.x <= view.x + view.width && rect.x + rect.width >= view.x && rect.y <= view.y + view.height && rect.y + rect.height >= view.y);
export function snapRect(moving, others, tolerance, { view } = {}) {
  const result = { x: moving.x, y: moving.y, guides: [] };
  const aligned = others.filter(other => onScreen(other, view));
  for (const [axis, size, cross, crossSize] of [['x','width','y','height'],['y','height','x','width']]) {
    let best = tolerance + Number.EPSILON, match = null;
    const offer = (value, guide) => {
      const distance = Math.abs(value - moving[axis]);
      if (distance <= tolerance && distance < best) { best = distance; match = { value, guide }; }
    };
    for (const other of aligned) {
      for (const anchor of [0,.5,1]) for (const target of [0,.5,1]) {
        const line = other[axis] + other[size] * target;
        offer(line - moving[size] * anchor, { axis, value: line, from: Math.min(moving[cross], other[cross]), to: Math.max(moving[cross]+moving[crossSize], other[cross]+other[crossSize]), kind:'align' });
      }
    }
    // Derive spacing from adjacent frames in the same row/column, not from a
    // fixed grid. Offer that same gap beside any member of the row/column.
    const row = aligned.filter(r => moving[cross] < r[cross]+r[crossSize] && moving[cross]+moving[crossSize] > r[cross]).sort((a,b)=>a[axis]-b[axis]);
    for (let i=1;i<row.length;i++) {
      const gap = row[i][axis] + lift(row[i], axis) - row[i-1][axis] - row[i-1][size];
      if (gap <= 0) continue;
      for (const other of row) {
        for (const before of [false,true]) {
          const value = before ? other[axis]+lift(other, axis)-gap-moving[size] : other[axis]+other[size]+gap-lift(moving, axis);
          const from = before ? value+moving[size] : other[axis]+other[size];
          offer(value, { axis:cross, value:moving[cross]+moving[crossSize]/2, from, to:from+gap, kind:'gap', gap, references:[{axis:cross,value:row[i-1][cross]+row[i-1][crossSize]/2,from:row[i-1][axis]+row[i-1][size],to:row[i][axis]+lift(row[i], axis),kind:'gap',gap,reference:true}] });
        }
      }
      // Equal spacing when inserting between two existing frames.
      const next = row[i][axis] + lift(row[i], axis), available = next - row[i-1][axis] - row[i-1][size] - moving[size] + lift(moving, axis);
      if (available >= 0) {
        const value = (row[i-1][axis]+row[i-1][size] + next - moving[size] - lift(moving, axis)) / 2;
        offer(value, {axis:cross,value:moving[cross]+moving[crossSize]/2,from:row[i-1][axis]+row[i-1][size],to:value+lift(moving, axis),kind:'gap',gap:available/2,
          references:[{axis:cross,value:moving[cross]+moving[crossSize]/2,from:value+moving[size],to:next,kind:'gap',gap:available/2,reference:true}]});
      }
    }
    if (match) { result[axis] = match.value; result.guides.push(match.guide,...(match.guide.references??[])); }
  }
  return result;
}

// Resize snapping: each dragged edge ('min' = left/top, 'max' = right/bottom)
// moves to the nearest edge or centre line of another object within tolerance.
export function snapEdges(rect, edges, all, tolerance, { view } = {}) {
  const result = { ...rect, guides: [] }, others = all.filter(other => onScreen(other, view));
  for (const [axis, size, cross, crossSize] of [['x','width','y','height'],['y','height','x','width']]) {
    const edge = edges[axis];
    if (!edge) continue;
    const position = edge === 'min' ? rect[axis] : rect[axis] + rect[size];
    let best = tolerance + Number.EPSILON, match = null;
    for (const other of others) for (const target of [0,.5,1]) {
      const line = other[axis] + other[size] * target, distance = Math.abs(line - position);
      if (distance < best) { best = distance; match = { line, other }; }
    }
    if (!match) continue;
    if (edge === 'min') { result[size] = rect[axis] + rect[size] - match.line; result[axis] = match.line; }
    else result[size] = match.line - rect[axis];
    result.guides.push({ axis, value: match.line, from: Math.min(rect[cross], match.other[cross]), to: Math.max(rect[cross]+rect[crossSize], match.other[cross]+match.other[crossSize]), kind:'align' });
  }
  return result;
}

// Keep appending to the current row until its right edge is full. Then search
// free rows below, followed by earlier rows, without enlarging the workspace.
// A workspace is a number (square) or { width, height }.
export const workspace = extent => typeof extent === 'number' ? { width: extent, height: extent } : extent;
export function duplicateOffset(box, others, extent, gap=80) {
  const space=workspace(extent);
  const fits=(x,y)=>x>=0 && y>=0 && x+box.width<=space.width && y+box.height<=space.height && !others.some(r=>intersects({x:x-gap,y:y-gap,width:box.width+2*gap,height:box.height+2*gap},r));
  const right=others.reduce((edge,r)=>r.y<box.y+box.height && r.y+r.height>box.y?Math.max(edge,r.x+r.width):edge,box.x+box.width);
  if(fits(right+gap,box.y))return{x:right+gap-box.x,y:0};
  const rows=[...new Set([0,...others.map(r=>r.y+r.height+gap)])].sort((a,b)=>a-b);
  const columns=[...new Set([Math.min(box.x,...others.map(r=>r.x)),...others.map(r=>r.x+r.width+gap).sort((a,b)=>a-b),0])];
  for(const y of [...rows.filter(y=>y>=box.y+box.height+gap),...rows.filter(y=>y<box.y+box.height+gap)])for(const x of columns)if(fits(x,y))return{x:x-box.x,y:y-box.y};
  return null;
}

// The size a frame has: its own (kept between 160 and 3840), or the one its preset sets. A phone or tablet whose saved size is the
// preset's turned round is rotated. `presets` maps a preset name to { width, height, device }.
export function frameSize(definition, preset, value, presets) {
  if (preset === 'custom') {
    const own = (n, fallback) => Number.isFinite(n) ? Math.min(3840, Math.max(160, n)) : fallback;
    return { width: own(value?.width, definition.width), height: own(value?.height, definition.height) };
  }
  const size = presets[preset];
  const rotated = ['phone', 'tablet'].includes(size.device) && value?.width === size.height && value?.height === size.width;
  return rotated ? { width: size.height, height: size.width } : { width: size.width, height: size.height };
}

// Added pages land where the person clicks or drops: the first page's top left at `point`,
// the rest in a row to its right with `gap` between. A row that would run past the workspace
// is moved back inside as a whole; null when the row cannot fit at all.
export function placedPagePositions(pages, point, extent, gap=100) {
  const space=workspace(extent);
  const width=pages.reduce((sum,page)=>sum+page.width,0)+gap*(pages.length-1),height=Math.max(...pages.map(page=>page.height));
  if(!pages.length || width>space.width || height>space.height)return null;
  const left=Math.round(Math.min(Math.max(point.x,0),space.width-width)),top=Math.round(Math.min(Math.max(point.y,0),space.height-height));
  let x=left;
  return pages.map(page=>{const at={x,y:top};x+=page.width+gap;return at;});
}

// Resizing from a handle ('n', 'ne', 'e', …) by (dx, dy) world pixels.
// - ratio (Shift) keeps the base's aspect ratio; a side handle grows the other side around its middle.
// - center (Option/Alt) holds the middle still, so the opposite sides move as a mirror image.
// Each side stays within its min and max (keeping the ratio when there is one).
export function resizeBox(base, part, dx, dy, { ratio = false, center = false, minWidth = 1, minHeight = 1, maxWidth = Infinity, maxHeight = Infinity } = {}) {
  const k = center ? 2 : 1, sx = part.includes('e') ? 1 : part.includes('w') ? -1 : 0, sy = part.includes('s') ? 1 : part.includes('n') ? -1 : 0;
  let width = base.width + sx * dx * k, height = base.height + sy * dy * k;
  const limit = (v, min, max) => Math.min(max, Math.max(min, v));
  if (ratio) {
    const fx = width / base.width, fy = height / base.height;
    let f = sx && sy ? (Math.abs(fx - 1) >= Math.abs(fy - 1) ? fx : fy) : sx ? fx : fy;
    f = limit(f, Math.max(minWidth / base.width, minHeight / base.height), Math.min(maxWidth / base.width, maxHeight / base.height));
    width = base.width * f;height = base.height * f;
  } else { width = limit(width, minWidth, maxWidth);height = limit(height, minHeight, maxHeight); }
  const x = center || (ratio && !sx) ? base.x + (base.width - width) / 2 : sx < 0 ? base.x + base.width - width : base.x;
  const y = center || (ratio && !sy) ? base.y + (base.height - height) / 2 : sy < 0 ? base.y + base.height - height : base.y;
  return { x, y, width, height };
}
