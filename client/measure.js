// Measuring: while Option/Alt is held with something selected, red lines with numbers show
// how far the selection is from what is around it, in canvas pixels. Pointing at a thing
// measures to that thing only; otherwise each side measures to the nearest thing facing it,
// or to the inside edge of what holds the selection (its section).
//
//   const measure = createMeasure({ viewport, camera, objects, shapes, selection })
//     objects()    every frame, text and section: { key, x, y, width, height }
//     shapes()     every decision and arrow, the same way: measured to only while pointed at (they are not what the sides measure to)
//     selection()  the selected keys
//   measure.render()  redraws (call it on every canvas render)

/** Pure: the lines to draw, in world units: { axis, at, from, to, value }. Exported for tests. */
export function measurements(box, others, hovered = null) {
  const right = box.x + box.width, bottom = box.y + box.height;
  const contains = o => o.x <= box.x && o.y <= box.y && o.x + o.width >= right && o.y + o.height >= bottom;
  const lines = [];
  // `axis` is the direction the line runs; `at` is its place across.
  const across = (o, axis) => {
    const [a0, a1, b0, b1] = axis === 'x' ? [box.y, bottom, o.y, o.y + o.height] : [box.x, right, o.x, o.x + o.width];
    const lo = Math.max(a0, b0), hi = Math.min(a1, b1);
    return lo <= hi ? (lo + hi) / 2 : (a0 + a1) / 2;
  };
  const push = (axis, at, from, to) => { if (to - from > 0.5) lines.push({ axis, at, from, to, value: Math.round(to - from) }); };
  const inner = o => {
    push('x', across(o, 'x'), o.x, box.x);push('x', across(o, 'x'), right, o.x + o.width);
    push('y', across(o, 'y'), o.y, box.y);push('y', across(o, 'y'), bottom, o.y + o.height);
  };
  if (hovered) {
    if (contains(hovered)) inner(hovered);
    else {
      if (hovered.x >= right) push('x', across(hovered, 'x'), right, hovered.x);
      if (hovered.x + hovered.width <= box.x) push('x', across(hovered, 'x'), hovered.x + hovered.width, box.x);
      if (hovered.y >= bottom) push('y', across(hovered, 'y'), bottom, hovered.y);
      if (hovered.y + hovered.height <= box.y) push('y', across(hovered, 'y'), hovered.y + hovered.height, box.y);
    }
    return lines;
  }
  // The innermost thing holding the selection, and the nearest thing facing each side.
  const holder = others.filter(contains).sort((a, b) => a.width * a.height - b.width * b.height)[0];
  const overlapsY = o => o.y < bottom && o.y + o.height > box.y, overlapsX = o => o.x < right && o.x + o.width > box.x;
  const free = others.filter(o => !contains(o));
  const sides = [
    ['x', free.filter(o => overlapsY(o) && o.x >= right).sort((a, b) => a.x - b.x)[0], o => [right, o.x], holder && [right, holder.x + holder.width]],
    ['x', free.filter(o => overlapsY(o) && o.x + o.width <= box.x).sort((a, b) => b.x + b.width - (a.x + a.width))[0], o => [o.x + o.width, box.x], holder && [holder.x, box.x]],
    ['y', free.filter(o => overlapsX(o) && o.y >= bottom).sort((a, b) => a.y - b.y)[0], o => [bottom, o.y], holder && [bottom, holder.y + holder.height]],
    ['y', free.filter(o => overlapsX(o) && o.y + o.height <= box.y).sort((a, b) => b.y + b.height - (a.y + a.height))[0], o => [o.y + o.height, box.y], holder && [holder.y, box.y]],
  ];
  for (const [axis, near, span, wall] of sides) {
    const toNear = near && span(near), use = toNear && (!wall || toNear[1] - toNear[0] <= wall[1] - wall[0]) ? toNear : wall;
    if (use) push(axis, across(use === toNear ? near : holder, axis), use[0], use[1]);
  }
  return lines;
}

export function createMeasure({ viewport, camera, objects, shapes = () => [], selection }) {
  const layer = document.createElement('div');layer.id = 'measure';layer.setAttribute('aria-hidden', 'true');document.body.append(layer);
  let holding = false, pointer = null;
  const on = value => { if (holding !== value) { holding = value;render(); } };
  addEventListener('keydown', event => { if (event.key === 'Alt') on(true); else if (holding && !event.altKey) on(false); }, true);
  addEventListener('keyup', event => { if (event.key === 'Alt') on(false); }, true);
  addEventListener('blur', () => on(false));
  addEventListener('pointermove', event => { pointer = { x: event.clientX, y: event.clientY };if (holding) { if (!event.altKey) on(false);else render(); } }, true);

  function hoveredObject(list, chosen) {
    if (!pointer) return null;
    // Toolbars and panels floating over the canvas are not things: look through them.
    const world = document.querySelector('#world');
    const hit = document.elementsFromPoint(pointer.x, pointer.y).find(el => world?.contains(el));
    // A decision or an arrow drawn over a frame is itself what is pointed at, not the frame under it.
    const decisionId = hit?.closest('[data-decision-id]')?.dataset.decisionId;
    const arrowId = hit?.closest('[data-arrow-id]')?.dataset.arrowId ?? hit?.closest('[data-arrow-label]')?.dataset.arrowLabel;
    const key = decisionId ? `decision:${decisionId}` : arrowId ? `arrow:${arrowId}`
      : hit?.closest('.screen') ? `screen:${hit.closest('.screen').dataset.id}`
      : hit?.closest('[data-text-id]') ? `text:${hit.closest('[data-text-id]').dataset.textId}`
      : hit?.closest('[data-section-id]') ? `section:${hit.closest('[data-section-id]').dataset.sectionId}` : null;
    return key && !chosen.has(key) ? [...list, ...shapes()].find(o => o.key === key) ?? null : null;
  }
  function render() {
    layer.replaceChildren();
    if (!holding || document.body.hasAttribute('data-fullscreen')) return;
    const chosen = new Set(selection()), list = objects();
    const picked = list.filter(o => chosen.has(o.key));if (!picked.length) return;
    const x0 = Math.min(...picked.map(o => o.x)), y0 = Math.min(...picked.map(o => o.y));
    const box = { x: x0, y: y0, width: Math.max(...picked.map(o => o.x + o.width)) - x0, height: Math.max(...picked.map(o => o.y + o.height)) - y0 };
    const others = list.filter(o => !chosen.has(o.key));
    for (const line of measurements(box, others, hoveredObject(list, chosen))) {
      const s = v => line.axis === 'x' ? camera.x + v * camera.scale : camera.y + v * camera.scale;
      const across = line.axis === 'x' ? camera.y + line.at * camera.scale : camera.x + line.at * camera.scale;
      const from = s(line.from), to = s(line.to);
      const el = document.createElement('div');el.className = 'measure-line';el.dataset.axis = line.axis;
      Object.assign(el.style, line.axis === 'x' ? { left: `${from}px`, top: `${across}px`, width: `${to - from}px` } : { left: `${across}px`, top: `${from}px`, height: `${to - from}px` });
      const label = document.createElement('span');label.className = 'measure-label';label.textContent = String(line.value);
      el.append(label);layer.append(el);
    }
  }
  return { render, get active() { return holding; } };
}
