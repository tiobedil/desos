import { BOUNCE, springConstants } from './bounce.js';
import { SIDES, LABEL_MAX, ARROW_GAP, boundPoint, resolvePoint, snapArrow, arrowGeometry, readArrows, pointAlong, nearestAlong } from './arrow-geometry.js';
import { arrowBounds, arrowIntersects, resizeArrows } from './arrow-selection.js';
import { axisOf, routeCorners, freeSegment, detachStart, detachEnd, pruneRoute, removeCorner, splitSegment, moveRoute } from './arrow-route.js';
import { closeSelectMenus, setIcon, menuKeys } from './ui/index.js';
import { extent } from './extent.js';

const NS = 'http://www.w3.org/2000/svg';
const svgElement = (tag, attributes = {}) => {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
};
// A decision is a diamond at the end of an arrow, where the flow branches: arrows join it at its
// four corners. With text it becomes a box with a small point on each side, as wide as the text
// needs and never wider than 300 canvas pixels, like the text on an arrow.
const DECISION_SIZE = 56, DECISION_POINT = 10, DECISION_MAX = 500;
function readDecisions(value) {
  if (!Array.isArray(value)) return [];
  const ids = new Set(), number = n => Number.isFinite(n) && Math.abs(n) <= 80000;
  return value.slice(0, DECISION_MAX).filter(d => d && typeof d.id === 'string' && d.id.length <= 100 && !ids.has(d.id) && ids.add(d.id) && number(d.x) && number(d.y)
    && Number.isFinite(d.width) && d.width >= 8 && d.width <= 2000 && Number.isFinite(d.height) && d.height >= 8 && d.height <= 2000 && (d.text === undefined || typeof d.text === 'string'))
    .map(d => ({ id: d.id, x: d.x, y: d.y, width: d.width, height: d.height, text: (d.text ?? '').slice(0, LABEL_MAX) }));
}
// The decision's outline in its own box: a diamond, or a box with a point on each side.
// The corners are rounded: each is cut back along both of its edges (never more than half
// an edge) and joined with a curve through the corner.
const DECISION_RADIUS = 4;
function roundedPath(points, radius) {
  const n = points.length, cut = (a, b, r) => { const length = Math.hypot(b.x - a.x, b.y - a.y), f = length ? Math.min(r, length / 2) / length : 0;return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }; };
  let path = '';
  points.forEach((corner, i) => {
    const before = cut(corner, points[(i - 1 + n) % n], radius), after = cut(corner, points[(i + 1) % n], radius);
    path += `${i ? 'L' : 'M'} ${before.x} ${before.y} Q ${corner.x} ${corner.y} ${after.x} ${after.y} `;
  });
  return `${path}Z`;
}
function decisionPath(width, height, boxed) {
  const cx = width / 2, cy = height / 2;
  if (!boxed) return roundedPath([{ x: cx, y: 0 }, { x: width, y: cy }, { x: cx, y: height }, { x: 0, y: cy }], DECISION_RADIUS);
  const p = DECISION_POINT, b = DECISION_POINT, r = width - p, d = height - p;
  return roundedPath([[p, p], [cx - b, p], [cx, 0], [cx + b, p], [r, p], [r, cy - b], [width, cy], [r, cy + b], [r, d], [cx + b, d], [cx, height], [cx - b, d], [p, d], [p, cy + b], [0, cy], [p, cy - b]].map(([x, y]) => ({ x, y })), DECISION_RADIUS);
}
export function createArrows({ viewport, world, camera, objects, saved, savedDecisions, checkpoint, commit, clearScreens, screenSelectionCount, rank, schedule, stopCanvas }) {
  let arrows = readArrows(saved), tool = 'cursor', drag = null, hover = null, arrowKind = 'straight';
  const chosen = new Set(), chosenDecisions = new Set();
  let decisions = readDecisions(savedDecisions);
  const decisionBox = d => ({ id: d.id, x: d.x - d.width / 2, y: d.y - d.height / 2, width: d.width, height: d.height });
  // Everything an arrow can attach to: the canvas's screens and texts, and the decisions.
  const allObjects = () => [...objects(), ...decisions.map(decisionBox)];
  const layer = document.createElement('div');layer.id = 'arrow-layer';world.append(layer);
  const dots = document.createElement('div');dots.id = 'arrow-snaps';
  const nodes = document.createElement('div');nodes.id = 'arrow-nodes';viewport.append(dots, nodes);
  // Text on arrows lives in its own layer that is updated in place, never rebuilt,
  // so a label being typed into keeps its focus and caret while the canvas redraws.
  const labelLayer = document.createElement('div');labelLayer.id = 'arrow-labels';world.append(labelLayer);
  const labelElements = new Map();
  const decisionLayer = document.createElement('div');decisionLayer.id = 'arrow-decisions';world.append(decisionLayer);
  const decisionElements = new Map();
  const toolbar = document.querySelector('#arrow-inspector');
  const fields = { update() { for (const field of toolbar.querySelectorAll('.ui-select-field')) field.sync(); }, close: closeSelectMenus };
  const cursorButton = document.querySelector('#tool-cursor'), arrowButton = document.querySelector('#tool-arrow'), textButton = document.querySelector('#tool-text');
  const pointAt = event => ({ x: (event.clientX - camera.x) / camera.scale, y: (event.clientY - camera.y) / camera.scale });
  const screenPoint = point => ({ x: camera.x + point.x * camera.scale, y: camera.y + point.y * camera.scale });
  const selected = () => arrows.filter(a => chosen.has(a.id));
  function choose(arrow, toggle = false) {
    if (!toggle) { chosen.clear();chosenDecisions.clear();if (arrow) clearScreens(); }
    if (arrow) { if (toggle && chosen.has(arrow.id)) chosen.delete(arrow.id);else chosen.add(arrow.id); }
    schedule();
  }
  function setTool(value) {
    cancel();stopCanvas();fields.close();tool = value;
    document.body.dataset.canvasTool = tool;
    cursorButton.setAttribute('aria-pressed', String(tool === 'cursor'));arrowButton.setAttribute('aria-pressed', String(tool === 'arrow'));textButton.setAttribute('aria-pressed', String(tool === 'text'));
    if (tool === 'arrow' || tool === 'text') { clearScreens();chosen.clear(); }
    document.dispatchEvent(new CustomEvent('tio-canvas:tool', { detail: tool }));
    schedule();
  }
  cursorButton.onclick = () => setTool('cursor');arrowButton.onclick = () => setTool('arrow');
  // The Arrow tool draws one of two kinds, picked from the menu beside it: a straight
  // arrow (which can also bend into an arc) or an elbow arrow (level and upright segments).
  const kindButton = document.querySelector('#tool-arrow-kind'), kindMenu = document.querySelector('#arrow-kind-menu');
  function setKind(kind) {
    arrowKind = kind;
    const elbow = kind === 'elbow';
    setIcon(arrowButton.querySelector('svg'), elbow ? 'elbow' : 'arrow');
    arrowButton.setAttribute('aria-label', elbow ? 'Elbow arrow tool' : 'Arrow tool');
    arrowButton.dataset.tooltip = elbow ? 'Elbow arrow' : 'Arrow';arrowButton.dataset.shortcut = elbow ? 'e' : 'a';
    for (const item of kindMenu.querySelectorAll('[data-arrow-kind]')) item.setAttribute('aria-checked', String(item.dataset.arrowKind === kind));
  }
  // The button opens the menu itself (popovertarget); the menu sits above the toolbar, left-aligned with the group.
  kindMenu.addEventListener('beforetoggle', event => {
    if (event.newState !== 'open') return;
    const bar = document.querySelector('#edit-tools').getBoundingClientRect(), anchor = arrowButton.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(kindMenu).getPropertyValue('--canvas-menu-offset'));
    kindMenu.style.top = 'auto';kindMenu.style.bottom = `${innerHeight - bar.top + gap}px`;kindMenu.style.left = `${anchor.left}px`;
  });
  kindMenu.addEventListener('toggle', event => {
    const open = event.newState === 'open';
    if (open) kindMenu.focus({ preventScroll: true });
    kindButton.setAttribute('aria-expanded', String(open));setIcon(kindButton.querySelector('svg'), open ? 'chevron-down' : 'chevron-up');
  });
  kindMenu.addEventListener('click', event => {
    const item = event.target.closest('[data-arrow-kind]');if (!item) return;
    kindMenu.hidePopover();setKind(item.dataset.arrowKind);setTool('arrow');
  });
  menuKeys(kindMenu);
  // Two quick presses in the same place: pointerdown is cancelled while dragging, which
  // also cancels the browser's own dblclick in some engines, so the pair is counted here.
  let lastPress = null;
  function pressedTwice(key, event) {
    const now = performance.now(), again = lastPress?.key === key && now - lastPress.time < 400 && Math.hypot(event.clientX - lastPress.x, event.clientY - lastPress.y) < 6;
    lastPress = again ? null : { key, time: now, x: event.clientX, y: event.clientY };
    return again;
  }
  function begin(event, arrow, part, before = checkpoint()) {
    if (drag || event.button !== 0) return;
    stopCanvas();fields.close();event.preventDefault();event.stopPropagation();viewport.focus({ preventScroll: true });
    if (arrow && !chosen.has(arrow.id)) choose(arrow);
    drag = { id: event.pointerId, arrow, part, before, origin: pointAt(event), originals: structuredClone(selected()), created: part === 'create', box: arrowBounds(selected(), allObjects()) };
    document.body.dataset.arrowDrag = '';viewport.setPointerCapture(event.pointerId);schedule();
  }
  viewport.addEventListener('pointerdown', event => {
    if (document.body.hasAttribute('data-fullscreen') || document.body.hasAttribute('data-space') || event.button !== 0 || event.target.closest('#arrow-inspector')) return;
    const label = event.target.closest('[data-arrow-label]');
    if (editingLabel && labelElements.get(editingLabel) !== label) labelElements.get(editingLabel)?.blur();
    if (editingDecision) { const text = decisionElements.get(editingDecision)?.querySelector('.decision-text');if (text && !text.contains(event.target)) text.blur(); }
    if (label) {
      const arrow = arrows.find(a => a.id === label.dataset.arrowLabel);
      // A press inside the text being typed places the caret.
      if (!arrow || editingLabel === arrow.id) return;
      if (pressedTwice(`label:${arrow.id}`, event)) { event.preventDefault();event.stopPropagation();editLabel(arrow);return; }
      if (event.shiftKey) { event.preventDefault();event.stopPropagation();choose(arrow, true);return; }
      begin(event, arrow, 'label');return;
    }
    const branch = event.target.closest('[data-decision-branch]');
    if (branch) { startBranch(event, decisions.find(d => d.id === branch.dataset.decisionId), branch.dataset.decisionBranch);return; }
    const decisionHit = event.target.closest('[data-decision-id]');
    if (decisionHit && tool === 'cursor') {
      const decision = decisions.find(d => d.id === decisionHit.dataset.decisionId);
      if (!decision || editingDecision === decision.id) return;
      if (pressedTwice(`decision:${decision.id}`, event)) { event.preventDefault();event.stopPropagation();editDecision(decision);return; }
      if (event.shiftKey) { event.preventDefault();event.stopPropagation();chooseDecision(decision, true);return; }
      if (!chosenDecisions.has(decision.id)) chooseDecision(decision);
      beginDecision(event, decision);return;
    }
    const bendHandle = event.target.closest('[data-arrow-bend]'), segmentHandle = event.target.closest('[data-arrow-segment]');
    if ((bendHandle || segmentHandle) && selected().length === 1) {
      const arrow = selected()[0], index = Number(bendHandle ? bendHandle.dataset.arrowBend : segmentHandle.dataset.arrowSegment);
      if (pressedTwice(`${bendHandle ? 'bend' : 'segment'}:${arrow.id}:${index}`, event)) {
        event.preventDefault();event.stopPropagation();
        if (bendHandle) removeBend(arrow, index);else addBend(arrow, index);
        return;
      }
      begin(event, arrow, bendHandle ? 'bend' : 'segment');drag.index = index;return;
    }
    const corner = event.target.closest('[data-arrow-corner]');
    if (corner) { begin(event, null, corner.dataset.arrowCorner);return; }
    const handle = event.target.closest('[data-arrow-node]');
    if (handle && selected().length === 1) {
      // The bend handle sits on the middle of the line, where a double-click for text usually lands.
      const name = handle.dataset.arrowNode;
      if (name !== 'middle' && pressedTwice(`node:${selected()[0].id}:${name}`, event)) { event.preventDefault();event.stopPropagation();addDecision(selected()[0], name);return; }
      if (handle.dataset.arrowNode === 'middle' && pressedTwice(`line:${selected()[0].id}`, event)) { event.preventDefault();event.stopPropagation();editLabel(selected()[0], pointAt(event));return; }
      begin(event, selected()[0], handle.dataset.arrowNode);return;
    }
    const hit = event.target.closest('[data-arrow-id]');
    if (tool === 'cursor' && hit) {
      const arrow = arrows.find(a => a.id === hit.dataset.arrowId);
      if (arrow && !event.shiftKey && pressedTwice(`line:${arrow.id}`, event)) { event.preventDefault();event.stopPropagation();editLabel(arrow, pointAt(event));return; }
      if (event.shiftKey) { event.preventDefault();event.stopPropagation();choose(arrow, true);return; }
      if (arrow) begin(event, arrow, 'move');return;
    }
    if (tool !== 'arrow') return;
    if (arrows.length >= 1000) { event.preventDefault();event.stopPropagation();document.querySelector('#canvas-status').textContent = 'The canvas supports up to 1,000 arrows.';return; }
    const before = checkpoint(), start = snapArrow(pointAt(event), allObjects(), camera.scale);
    const arrow = { id: crypto.randomUUID(), ...(arrowKind === 'elbow' ? { kind: 'elbow' } : {}), start, end: structuredClone(start), bend: 0, startStyle: 'line', endStyle: 'arrow', width: 4, pattern: 'solid' };
    arrows.push(arrow);choose(arrow);begin(event, arrow, 'create', before);
  }, true);
  function move(event) {
    if (!drag) { if (tool === 'arrow') { hover = pointAt(event);schedule(); }return; }
    if (event.pointerId !== drag.id) return;
    if (drag.part === 'decision') {
      const point = pointAt(event), dx = point.x - drag.origin.x, dy = point.y - drag.origin.y;
      if (!drag.moved && Math.hypot(dx, dy) * camera.scale < 3) return;
      drag.moved = true;drag.guides = [];
      // Straight first: in line with the far end of each arrow joined to it, so that arrow runs level or upright.
      const joined = arrows.filter(a => [a.start, a.end].some(p => p.binding?.objectId === drag.decision.id));
      const far = joined.map(a => resolvePoint(a.start.binding?.objectId === drag.decision.id ? a.end : a.start, allObjects()));
      const targets = alignmentTargets(null, drag.decision.id);
      drag.decision.x = snapAxis('x', drag.base.x + dx, far.map(p => p.x), targets.x);
      drag.decision.y = snapAxis('y', drag.base.y + dy, far.map(p => p.y), targets.y);
      schedule();return;
    }
    const { arrow, part, originals, origin } = drag, point = pointAt(event);
    if (!drag.moved && part !== 'create' && Math.hypot(point.x - origin.x, point.y - origin.y) * camera.scale < 3) return;
    drag.moved = true;
    if (['nw', 'ne', 'sw', 'se'].includes(part)) {
      const next = resizeArrows(originals, drag.box, part, point, origin);
      if (next) for (const model of next) Object.assign(arrows.find(a => a.id === model.id), model);
    } else if (part === 'segment' || part === 'bend') {
      shapeRoute(arrow, originals[0], point);
    } else if (part === 'label') {
      if (arrow.label) arrow.label.t = nearestAlong(arrowGeometry(arrow, allObjects()).samples, point);
    } else if (part === 'middle') {
      const geometry = arrowGeometry(arrow, allObjects());
      springs.delete(arrow.id);
      arrow.bend = (point.x - geometry.midpoint.x) * geometry.normal.x + (point.y - geometry.midpoint.y) * geometry.normal.y;
      if (Math.abs(arrow.bend) * camera.scale < 3) arrow.bend = 0;
    } else if (part === 'move') {
      // A bound multi-selection is config-only; moving it would break its bindings.
      if (originals.length > 1 && originals.some(a => a.start.binding || a.end.binding)) return;
      for (const original of originals) for (const name of ['start', 'end']) {
        const base = resolvePoint(original[name], allObjects()), target = arrows.find(a => a.id === original.id);
        const nextPoint = { x: base.x + point.x - origin.x, y: base.y + point.y - origin.y };
        target[name] = originals.length > 1 ? nextPoint : snapArrow(nextPoint, allObjects(), camera.scale);
      }
      for (const original of originals) if (original.route) arrows.find(a => a.id === original.id).route = moveRoute(original.route, point.x - origin.x, point.y - origin.y);
    } else {
      const name = part === 'create' ? 'end' : part, snapped = snapArrow(point, allObjects(), camera.scale);
      drag.guides = [];
      if (!snapped.binding) {
        // A free end lines up first with the other end, so the arrow runs level or upright
        // (an elbow arrow then needs no bend); then with other things.
        const other = resolvePoint(arrow[name === 'end' ? 'start' : 'end'], allObjects());
        const straight = arrow.kind === 'elbow' || Math.abs(arrow.bend) < .01 ? [other] : [];
        const targets = alignmentTargets(arrow.id);
        snapped.x = snapAxis('x', snapped.x, straight.map(p => p.x), targets.x);snapped.y = snapAxis('y', snapped.y, straight.map(p => p.y), targets.y);
      }
      arrow[name] = snapped;
    }
    hover = point;schedule();
  }
  function finish(event) {
    if (!drag || event.pointerId !== drag.id) return;
    move(event);const previous = drag;drag = null;
    if (viewport.hasPointerCapture(previous.id)) viewport.releasePointerCapture(previous.id);
    delete document.body.dataset.arrowDrag;
    // Segments an edit squeezed to nothing go, so lining one up with its neighbours takes the bend away.
    const tolerance = 2 / camera.scale, shaped = previous.arrow?.route && previous.moved;
    if (shaped && previous.part === 'segment') previous.arrow.route = pruneRoute(arrowGeometry(previous.arrow, allObjects()).route, tolerance, [previous.shaped - 1, previous.shaped + 1]);
    if (shaped && previous.part === 'bend') previous.arrow.route = pruneRoute(arrowGeometry(previous.arrow, allObjects()).route, tolerance, [previous.shaped - 1, previous.shaped, previous.shaped + 1, previous.shaped + 2]);
    if (shaped && ['start', 'end'].includes(previous.part)) previous.arrow.route = pruneRoute(arrowGeometry(previous.arrow, allObjects()).route, tolerance);
    if (previous.created && arrowGeometry(previous.arrow, allObjects()).length * camera.scale < 4) { arrows.splice(arrows.indexOf(previous.arrow), 1);chosen.clear(); }
    else if (previous.created) setTool('cursor');
    commit(previous.before);schedule();
  }
  function cancel() {
    if (!drag) return false;
    const previous = drag;drag = null;
    if (viewport.hasPointerCapture(previous.id)) viewport.releasePointerCapture(previous.id);
    if (previous.part === 'decision') Object.assign(previous.decision, previous.base);
    else if (previous.created) { arrows.splice(arrows.indexOf(previous.arrow), 1);chosen.clear(); }
    else for (const original of previous.originals) { const target = arrows.find(a => a.id === original.id);for (const name of Object.keys(target)) delete target[name];Object.assign(target, structuredClone(original)); }
    delete document.body.dataset.arrowDrag;schedule();return true;
  }
  window.addEventListener('pointermove', move);window.addEventListener('pointerup', finish);window.addEventListener('pointercancel', cancel);window.addEventListener('blur', cancel);
  window.addEventListener('keydown', event => {
    if (document.body.hasAttribute('data-fullscreen') || document.querySelector('dialog[open]') || event.target.closest?.('input,textarea,select,[contenteditable],.icon-options')) return;
    if (event.key === 'Escape') { cancel();choose(null);setTool('cursor'); }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key.toLowerCase() === 'v') setTool('cursor');
    if (event.key.toLowerCase() === 'a') { setKind('straight');setTool('arrow'); }
    if (event.key.toLowerCase() === 'e') { setKind('elbow');setTool('arrow'); }
    if ((chosen.size || chosenDecisions.size) && ['Delete', 'Backspace'].includes(event.key) && !event.defaultPrevented) { event.preventDefault();const before = checkpoint();removeSelected();commit(before); }
  });
  function removeSelected() { arrows = arrows.filter(a => !chosen.has(a.id));decisions = decisions.filter(d => !chosenDecisions.has(d.id));choose(null); }
  toolbar.addEventListener('submit', event => event.preventDefault());
  toolbar.addEventListener('change', event => {
    if (!chosen.size) return;
    const field = event.target.dataset.arrowField;if (!field) return;
    const value = field === 'width' ? Number(event.target.value) : event.target.value;
    if (field === 'kind') {
      if (!['straight', 'elbow'].includes(value)) return;
      const before = checkpoint();
      for (const arrow of selected()) { delete arrow.route;springs.delete(arrow.id);if (value === 'elbow') { arrow.kind = 'elbow';arrow.bend = 0; } else delete arrow.kind; }
      commit(before);schedule();return;
    }
    if ((field === 'width' && ![2, 4, 6, 8, 10].includes(value)) || (['startStyle', 'endStyle'].includes(field) && !['line', 'arrow'].includes(value)) || (field === 'pattern' && !['solid', 'dashed'].includes(value))) return;
    const before = checkpoint();for (const arrow of selected()) arrow[field] = value;commit(before);schedule();
  });
  // Reset to straight saves bend 0 at once, then draws the line springing back
  // like a plucked string: it overshoots past straight and settles.
  // The bounce is the shared token in client/bounce.js.
  const springs = new Map();
  const shown = arrow => springs.has(arrow.id) ? { ...arrow, bend: springs.get(arrow.id).value } : arrow;
  function pluck(arrow) {
    if (Math.abs(arrow.bend) < .01 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // A bigger bend rings a little longer, like a harder pluck.
    const visualDuration = BOUNCE.visualDuration * (.8 + Math.min(Math.abs(arrow.bend) / 300, 1) * .4);
    const { stiffness, damping } = springConstants({ visualDuration, bounce: BOUNCE.bounce });
    springs.set(arrow.id, { value: arrow.bend, velocity: 0, stiffness, damping, time: performance.now() });
    if (springs.size === 1) requestAnimationFrame(step);
  }
  function step(now) {
    for (const [id, s] of springs) {
      let dt = Math.min((now - s.time) / 1000, .064);s.time = now;
      while (dt > 0) { const h = Math.min(dt, 1 / 240);s.velocity += (-s.stiffness * s.value - s.damping * s.velocity) * h;s.value += s.velocity * h;dt -= h; }
      if (Math.abs(s.value) < .05 && Math.abs(s.velocity) < 1) springs.delete(id);
    }
    schedule();
    if (springs.size) requestAnimationFrame(step);
  }
  document.querySelector('#arrow-straight').onclick = () => { if (!chosen.size) return;const before = checkpoint();for (const arrow of selected()) { pluck(arrow);arrow.bend = 0; }commit(before);schedule(); };
  document.querySelector('#arrow-reset-route').onclick = () => {
    if (!selected().some(a => a.route)) return;
    const before = checkpoint();for (const arrow of selected()) delete arrow.route;commit(before);schedule();
  };
  document.querySelector('#arrow-add-label').onclick = () => { if (selected().length === 1) editLabel(selected()[0]); };

  // Elbow arrows. A segment or a bend that an end holds is loosened first (see arrow-route.js),
  // so the end stays where it is; the drag then sets the segment's coordinate, snapping to any
  // parallel segment within 6 screen pixels so segments can be lined up again.
  // Snapping while moving a bend, a segment, a free end or a decision, within 6 screen pixels.
  // A value that puts the line straight wins (a segment in line with a parallel one, an end
  // level with the point before it); otherwise it lines up with the edges and centres of
  // screens and texts, other decisions, and the ends and bends of other arrows.
  // Each snap draws a guide across the canvas.
  const SNAP = 6;
  function alignmentTargets(arrowId, decisionId) {
    const x = [], y = [];
    for (const o of objects()) { x.push(o.x, o.x + o.width / 2, o.x + o.width);y.push(o.y, o.y + o.height / 2, o.y + o.height); }
    for (const d of decisions) if (d.id !== decisionId) { x.push(d.x);y.push(d.y); }
    const all = allObjects();
    for (const a of arrows) {
      // Arrows joined to the decision being moved move with it: they are no fixed reference.
      if (a.id === arrowId || (decisionId && [a.start, a.end].some(p => p.binding?.objectId === decisionId))) continue;
      const g = arrowGeometry(a, all);
      for (const p of a.kind === 'elbow' ? g.points : [g.start, g.end]) { x.push(p.x);y.push(p.y); }
    }
    return { x, y };
  }
  function snapAxis(axis, value, straight, aligned) {
    const tolerance = SNAP / camera.scale;
    const nearest = list => list.reduce((best, c) => Math.abs(c - value) <= tolerance && (best === null || Math.abs(c - value) < Math.abs(best - value)) ? c : best, null);
    const hit = nearest(straight) ?? nearest(aligned);
    if (hit === null) return value;
    drag?.guides?.push({ axis, value: hit });
    return hit;
  }
  function snapCoordinate(route, i, value, arrowId) {
    const axis = axisOf(route, i) === 'h' ? 'y' : 'x', targets = alignmentTargets(arrowId);
    return snapAxis(axis, value, route.coords.filter((c, j) => j !== i && axisOf(route, j) === axisOf(route, i)), targets[axis]);
  }
  function shapeRoute(arrow, original, point) {
    const g = arrowGeometry(original, allObjects()), startSide = original.start.binding?.side, endSide = original.end.binding?.side;
    const delta = { x: point.x - drag.origin.x, y: point.y - drag.origin.y };
    const shift = (route, i) => route.coords[i] + (axisOf(route, i) === 'h' ? delta.y : delta.x);
    let route = g.route;
    if (drag.part === 'segment') {
      const freed = freeSegment(route, drag.index, g.start, g.end, startSide, endSide);
      route = freed.route;
      drag.guides = [];
      const coords = [...route.coords];coords[freed.index] = snapCoordinate(route, freed.index, shift(route, freed.index), arrow.id);
      drag.shaped = freed.index;arrow.route = { axis: route.axis, coords };return;
    }
    // Bend k joins segments k and k+1; moving it moves both.
    let k = drag.index;
    if (k === 0) { route = detachStart(route, g.start, g.end, startSide);k = 2; }
    if (k + 1 === route.coords.length - 1) route = detachEnd(route, g.start, g.end, endSide);
    const coords = [...route.coords];
    drag.guides = [];
    for (const i of [k, k + 1]) coords[i] = snapCoordinate(route, i, shift(route, i), arrow.id);
    drag.shaped = k;arrow.route = { axis: route.axis, coords };
  }
  function addBend(arrow, index) {
    const before = checkpoint(), g = arrowGeometry(arrow, allObjects());
    arrow.route = splitSegment(g.route, index, g.start, g.end);commit(before);schedule();
  }
  function removeBend(arrow, index) {
    const g = arrowGeometry(arrow, allObjects()), route = removeCorner(g.route, index);
    if (!route) { document.querySelector('#canvas-status').textContent = 'An elbow arrow between these ends needs this bend.';return; }
    const before = checkpoint();arrow.route = route;commit(before);schedule();
  }

  // Text on an arrow: one label per arrow, kept as a fraction of the way along the line,
  // so it slides with the line when the arrow or its screens move.
  let editingLabel = null, labelBefore = null;
  function editLabel(arrow, point) {
    if (editingLabel) labelElements.get(editingLabel)?.blur();
    labelBefore = checkpoint();
    if (!arrow.label) arrow.label = { text: '', t: point ? nearestAlong(arrowGeometry(arrow, allObjects()).samples, point) : .5 };
    if (!chosen.has(arrow.id) || chosen.size > 1) choose(arrow);
    editingLabel = arrow.id;render();
    const element = labelElements.get(arrow.id);
    element.contentEditable = 'plaintext-only';element.dataset.editing = '';element.focus({ preventScroll: true });
    getSelection()?.selectAllChildren(element);
  }
  function finishLabel(element) {
    const arrow = arrows.find(a => a.id === element.dataset.arrowLabel);
    element.contentEditable = 'false';delete element.dataset.editing;
    if (editingLabel !== element.dataset.arrowLabel) return;
    editingLabel = null;
    if (arrow) { const text = element.innerText.replace(/\s+$/, '').slice(0, LABEL_MAX);if (text.trim()) arrow.label.text = text;else delete arrow.label; }
    commit(labelBefore);labelBefore = null;schedule();
  }
  function labelElement(arrow) {
    let element = labelElements.get(arrow.id);
    if (element) return element;
    element = document.createElement('div');element.className = 'arrow-label';element.dataset.arrowLabel = arrow.id;
    element.addEventListener('input', () => {
      const target = arrows.find(a => a.id === element.dataset.arrowLabel);
      if (element.innerText.length > LABEL_MAX) element.textContent = element.innerText.slice(0, LABEL_MAX);
      if (target?.label) target.label.text = element.innerText;
    });
    element.addEventListener('keydown', event => {
      event.stopPropagation();
      // Enter finishes; Shift+Enter starts a new line. Long text wraps by itself.
      if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Escape') { event.preventDefault();element.blur();viewport.focus({ preventScroll: true }); }
    });
    element.addEventListener('blur', () => finishLabel(element));
    labelElements.set(arrow.id, element);labelLayer.append(element);
    return element;
  }

  function chooseDecision(decision, toggle = false) {
    if (!toggle) { chosen.clear();chosenDecisions.clear();clearScreens(); }
    if (toggle && chosenDecisions.has(decision.id)) chosenDecisions.delete(decision.id);else chosenDecisions.add(decision.id);
    schedule();
  }
  function beginDecision(event, decision) {
    stopCanvas();fields.close();event.preventDefault();event.stopPropagation();viewport.focus({ preventScroll: true });
    drag = { id: event.pointerId, part: 'decision', decision, before: checkpoint(), origin: pointAt(event), base: { x: decision.x, y: decision.y }, originals: [] };
    document.body.dataset.arrowDrag = '';viewport.setPointerCapture(event.pointerId);schedule();
  }
  // A double-click on a free end of an arrow puts a decision there, joined to the arrow at
  // the corner facing it, so the end does not move.
  function addDecision(arrow, name) {
    if (arrow[name].binding) { document.querySelector('#canvas-status').textContent = 'Pull this end off what it is attached to, then double-click it to add a decision.';return; }
    if (decisions.length >= DECISION_MAX) { document.querySelector('#canvas-status').textContent = 'The canvas supports up to 500 decisions.';return; }
    const samples = arrowGeometry(arrow, allObjects()).samples;
    const tip = name === 'end' ? samples[samples.length - 1] : samples[0], from = name === 'end' ? samples[samples.length - 2] : samples[1];
    const ux = tip.x - from.x, uy = tip.y - from.y;
    const side = Math.abs(ux) >= Math.abs(uy) ? (ux >= 0 ? 'left' : 'right') : (uy >= 0 ? 'top' : 'bottom');
    const half = DECISION_SIZE / 2 + ARROW_GAP;
    const decision = { id: crypto.randomUUID(), x: tip.x + (side === 'left' ? half : side === 'right' ? -half : 0), y: tip.y + (side === 'top' ? half : side === 'bottom' ? -half : 0), width: DECISION_SIZE, height: DECISION_SIZE, text: '' };
    const before = checkpoint();
    decisions.push(decision);arrow[name] = { x: tip.x, y: tip.y, binding: { objectId: decision.id, side, t: .5 } };
    chosen.clear();chosenDecisions.clear();chosenDecisions.add(decision.id);commit(before);schedule();
  }
  // Dragging out of a free corner of a selected decision draws a new branch from it, of the
  // same kind and look as the arrow coming in.
  function startBranch(event, decision, side) {
    if (!decision || event.button !== 0) return;
    if (arrows.length >= 1000) { event.preventDefault();event.stopPropagation();document.querySelector('#canvas-status').textContent = 'The canvas supports up to 1,000 arrows.';return; }
    const before = checkpoint(), binding = { objectId: decision.id, side, t: .5 }, point = boundPoint(binding, allObjects());
    const incoming = arrows.find(a => a.start.binding?.objectId === decision.id || a.end.binding?.objectId === decision.id);
    const kind = incoming ? incoming.kind : arrowKind === 'elbow' ? 'elbow' : undefined;
    const arrow = { id: crypto.randomUUID(), ...(kind === 'elbow' ? { kind } : {}), start: { ...point, binding }, end: { ...point }, bend: 0, startStyle: 'line', endStyle: 'arrow', width: incoming?.width ?? 4, pattern: incoming?.pattern ?? 'solid' };
    arrows.push(arrow);choose(arrow);begin(event, arrow, 'create', before);
  }
  let editingDecision = null, decisionBefore = null;
  function editDecision(decision) {
    if (editingDecision) decisionElements.get(editingDecision)?.querySelector('.decision-text').blur();
    decisionBefore = checkpoint();
    if (!chosenDecisions.has(decision.id) || chosenDecisions.size > 1 || chosen.size) chooseDecision(decision);
    editingDecision = decision.id;render();
    const text = decisionElements.get(decision.id).querySelector('.decision-text');
    text.contentEditable = 'plaintext-only';text.dataset.editing = '';text.focus({ preventScroll: true });
    getSelection()?.selectAllChildren(text);
  }
  function decisionElement(decision) {
    let element = decisionElements.get(decision.id);
    if (element) return element;
    element = document.createElement('div');element.className = 'decision';element.dataset.decisionId = decision.id;
    const shape = svgElement('svg', { class: 'decision-shape' });shape.append(svgElement('path', { class: 'decision-fill' }));
    const text = document.createElement('div');text.className = 'decision-text';
    text.addEventListener('input', () => {
      if (text.innerText.length > LABEL_MAX) text.textContent = text.innerText.slice(0, LABEL_MAX);
      const target = decisions.find(d => d.id === element.dataset.decisionId);if (target) target.text = text.innerText;
      schedule();
    });
    text.addEventListener('keydown', event => {
      event.stopPropagation();
      if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Escape') { event.preventDefault();text.blur();viewport.focus({ preventScroll: true }); }
    });
    text.addEventListener('blur', () => {
      text.contentEditable = 'false';delete text.dataset.editing;
      if (editingDecision !== element.dataset.decisionId) return;
      editingDecision = null;
      const target = decisions.find(d => d.id === element.dataset.decisionId);
      if (target) target.text = text.innerText.replace(/\s+$/, '').slice(0, LABEL_MAX).trim() ? text.innerText.replace(/\s+$/, '').slice(0, LABEL_MAX) : '';
      commit(decisionBefore);decisionBefore = null;schedule();
    });
    element.append(shape, text);decisionLayer.append(element);decisionElements.set(decision.id, element);
    return element;
  }
  // Size each decision to its text first, so arrows meet its corners where they are drawn.
  function renderDecisions() {
    for (const decision of decisions) {
      const element = decisionElement(decision), text = element.querySelector('.decision-text'), editing = editingDecision === decision.id;
      if (!editing && text.textContent !== decision.text) text.textContent = decision.text;
      const boxed = editing || !!decision.text.trim();
      element.toggleAttribute('data-boxed', boxed);
      const width = boxed ? Math.max(DECISION_SIZE, text.offsetWidth + 2 * DECISION_POINT) : DECISION_SIZE;
      const height = boxed ? Math.max(40, text.offsetHeight + 2 * DECISION_POINT) : DECISION_SIZE;
      decision.width = width;decision.height = height;
      Object.assign(element.style, { left: `${decision.x - width / 2}px`, top: `${decision.y - height / 2}px`, width: `${width}px`, height: `${height}px`, zIndex: rank(decision.id) });
      const shape = element.firstChild;shape.setAttribute('viewBox', `0 0 ${width} ${height}`);shape.setAttribute('width', width);shape.setAttribute('height', height);
      shape.firstChild.setAttribute('d', decisionPath(width, height, boxed));
      element.toggleAttribute('data-selected', chosenDecisions.has(decision.id));
    }
    for (const [id, element] of decisionElements) if (!decisions.some(d => d.id === id)) { if (editingDecision === id) editingDecision = null;element.remove();decisionElements.delete(id); }
  }

  function render() {
    renderDecisions();
    const all = allObjects(), targets = selected();
    for (const arrow of arrows) for (const name of ['start', 'end']) {
      const point = arrow[name];if (!point.binding) continue;
      const resolved = boundPoint(point.binding, all);if (resolved) Object.assign(point, resolved);else delete point.binding;
    }
    const focusedId = document.activeElement?.dataset?.arrowId, focusedNode = document.activeElement?.dataset?.arrowNode;
    const contents = [];
    for (const arrow of arrows) {
      const geometry = arrowGeometry(shown(arrow), all), active = chosen.has(arrow.id);
      const svg = svgElement('svg', { class: 'arrow-object', 'data-object-id': arrow.id, width: extent.width, height: extent.height });svg.style.zIndex = rank(arrow.id);
      const defs = svgElement('defs'), length = 6 + arrow.width * 2, headSize = length + arrow.width * 2;
      for (const end of ['start', 'end']) {
        const marker = svgElement('marker', { id: `arrow-${arrow.id}-${end}`, viewBox: `${-length - arrow.width} ${-headSize / 2} ${headSize} ${headSize}`, markerWidth: headSize, markerHeight: headSize, refX: 0, refY: 0, orient: 'auto-start-reverse', markerUnits: 'userSpaceOnUse', overflow: 'visible' });
        marker.append(svgElement('path', { d: `M ${-length} ${-length / 2} L 0 0 L ${-length} ${length / 2}`, fill: 'none', stroke: 'context-stroke', 'stroke-width': arrow.width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));defs.append(marker);
      }
      const path = svgElement('path', { d: geometry.path, class: 'arrow-line', 'stroke-width': arrow.width });
      if (arrow.pattern !== 'solid') path.setAttribute('stroke-dasharray', `${arrow.width * 2} ${arrow.width * 3}`);
      for (const end of ['start', 'end']) if (arrow[`${end}Style`] === 'arrow') path.setAttribute(`marker-${end}`, `url(#arrow-${arrow.id}-${end})`);
      svg.append(defs, path);
      if (active) {
        const highlight = svgElement('path', { d: geometry.path, class: 'arrow-highlight', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke' });
        if (arrow.pattern !== 'solid') highlight.setAttribute('stroke-dasharray', `${arrow.width * 2 * camera.scale} ${arrow.width * 3 * camera.scale}`);
        svg.append(highlight);
      }
      const hit = svgElement('path', { d: geometry.path, class: 'arrow-hit', 'data-arrow-id': arrow.id, 'stroke-width': Math.max(16 / camera.scale, arrow.width + 8), tabindex: 0, role: 'button', 'aria-label': 'Select arrow', 'aria-pressed': String(active) });
      hit.addEventListener('focus', () => { if (!chosen.has(arrow.id)) choose(arrow); });
      hit.addEventListener('keydown', event => { if (['Enter', ' '].includes(event.key)) { event.preventDefault();choose(arrow, event.shiftKey); } });
      svg.append(hit);contents.push(svg);
      if (arrow.label) {
        const element = labelElement(arrow), p = pointAlong(geometry.samples, arrow.label.t);
        if (editingLabel !== arrow.id && element.textContent !== arrow.label.text) element.textContent = arrow.label.text;
        element.style.left = `${p.x}px`;element.style.top = `${p.y}px`;element.style.zIndex = rank(arrow.id);
        element.toggleAttribute('data-selected', active);
      }
    }
    layer.replaceChildren(...contents);
    for (const [id, element] of labelElements) if (!arrows.some(a => a.id === id && a.label)) { if (editingLabel === id) editingLabel = null;element.remove();labelElements.delete(id); }
    if (focusedId) [...layer.querySelectorAll('[data-arrow-id]')].find(node => node.dataset.arrowId === focusedId)?.focus({ preventScroll: true });
    dots.replaceChildren();
    if (tool === 'arrow' || (drag && ['start', 'end', 'create'].includes(drag.part))) for (const object of all) {
      const near = !hover || (hover.x >= object.x - 60 / camera.scale && hover.x <= object.x + object.width + 60 / camera.scale && hover.y >= object.y - 60 / camera.scale && hover.y <= object.y + object.height + 60 / camera.scale);
      if (!near) continue;
      for (const side of SIDES) {
        const binding = { objectId: object.id, side, t: .5 }, p = screenPoint(boundPoint(binding, all));
        const dot = document.createElement('span');dot.className = 'arrow-snap';dot.dataset.side = side;
        if (drag && ['start', 'end', 'create'].includes(drag.part)) { const active = drag.arrow[drag.part === 'create' ? 'end' : drag.part].binding;dot.toggleAttribute('data-active', active?.objectId === object.id && active.side === side && active.t === .5); }
        dot.style.left = `${p.x}px`;dot.style.top = `${p.y}px`;dots.append(dot);
      }
    }
    nodes.replaceChildren();toolbar.hidden = !targets.length || !!drag;
    for (const guide of drag?.moved ? drag.guides ?? [] : []) {
      const line = document.createElement('div');line.className = 'arrow-guide';line.dataset.axis = guide.axis;
      const p = screenPoint({ x: guide.value, y: guide.value });line.style[guide.axis === 'x' ? 'left' : 'top'] = `${p[guide.axis]}px`;nodes.append(line);
    }
    if (chosenDecisions.size === 1 && !targets.length && !drag && !screenSelectionCount()) {
      // A handle on each free corner of the selected decision: drag one to draw a branch.
      const decision = decisions.find(d => chosenDecisions.has(d.id));
      for (const side of SIDES) {
        if (arrows.some(a => [a.start, a.end].some(p => p.binding?.objectId === decision.id && p.binding.side === side))) continue;
        const p = screenPoint(boundPoint({ objectId: decision.id, side, t: .5 }, all)), button = document.createElement('button');
        button.type = 'button';button.className = 'smart-handle arrow-node decision-branch';button.dataset.decisionBranch = side;button.dataset.decisionId = decision.id;
        button.setAttribute('aria-label', 'Draw a branch from this corner');button.dataset.tooltip = 'Drag to draw a branch';
        button.style.left = `${p.x}px`;button.style.top = `${p.y}px`;nodes.append(button);
      }
    }
    if (toolbar.hidden) fields.close();
    if (!targets.length) return;
    if (targets.length === 1 && !screenSelectionCount()) {
      const arrow = targets[0], geometry = arrowGeometry(shown(arrow), all);
      if (arrow.kind === 'elbow' && !drag?.created) {
        // A handle on each segment long enough to hold one, and one on every bend.
        const route = geometry.route, corners = routeCorners(route), points = [geometry.start, ...corners, geometry.end];
        route.coords.forEach((_, i) => {
          const a = points[i], b = points[i + 1];
          if (Math.hypot(b.x - a.x, b.y - a.y) * camera.scale < 32) return;
          const p = screenPoint({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }), button = document.createElement('button');
          button.type = 'button';button.className = 'arrow-segment';button.dataset.arrowSegment = i;button.dataset.axis = axisOf(route, i);
          button.setAttribute('aria-label', 'Move segment');button.dataset.tooltip = 'Drag to move. Double-click to add a bend.';
          button.style.left = `${p.x}px`;button.style.top = `${p.y}px`;nodes.append(button);
        });
        corners.forEach((corner, k) => {
          const p = screenPoint(corner), button = document.createElement('button');
          button.type = 'button';button.className = 'smart-handle arrow-node arrow-bend';button.dataset.arrowBend = k;
          button.setAttribute('aria-label', 'Move bend');button.dataset.tooltip = 'Drag to move. Double-click to remove.';
          button.style.left = `${p.x}px`;button.style.top = `${p.y}px`;nodes.append(button);
        });
      }
      for (const name of arrow.kind === 'elbow' ? ['start', 'end'] : ['start', 'middle', 'end']) {
        const p = screenPoint(geometry[name]), button = document.createElement('button');button.type = 'button';button.className = 'smart-handle arrow-node';button.dataset.arrowNode = name;
        button.setAttribute('aria-label', name === 'middle' ? 'Bend arrow symmetrically' : `Move arrow ${name}`);button.style.left = `${p.x}px`;button.style.top = `${p.y}px`;
        nodes.append(button);
      }
    } else if (targets.length > 1 && !screenSelectionCount()) {
      const box = arrowBounds(targets, all), p = screenPoint(box), frame = document.createElement('div');frame.className = 'arrow-group-box';
      Object.assign(frame.style, { left: `${p.x}px`, top: `${p.y}px`, width: `${box.width * camera.scale}px`, height: `${box.height * camera.scale}px` });nodes.append(frame);
      const locked = targets.some(a => a.start.binding || a.end.binding);frame.dataset.locked = String(locked);
      if (!locked) for (const [corner, x, y] of [['nw', 0, 0], ['ne', 100, 0], ['se', 100, 100], ['sw', 0, 100]]) {
        const button = document.createElement('button');button.type = 'button';button.className = 'handle';button.dataset.arrowCorner = corner;button.setAttribute('aria-label', `Resize arrows ${corner}`);
        button.style.cssText = `left:${x}%;top:${y}%;cursor:${corner}-resize`;frame.append(button);
      }
    }
    if (focusedNode && !drag) nodes.querySelector(`[data-arrow-node="${focusedNode}"]`)?.focus({ preventScroll: true });
    for (const field of toolbar.querySelectorAll('[data-arrow-field]')) {
      const values = targets.map(a => field.dataset.arrowField === 'kind' ? a.kind ?? 'straight' : a[field.dataset.arrowField]), same = values.every(value => value === values[0]);
      if (document.activeElement !== field) field.value = same ? String(values[0]) : '';
    }
    fields.update();
    for (const element of toolbar.querySelectorAll('[data-curved-only]')) element.hidden = targets.every(a => Math.abs(a.bend) < .01);
    for (const element of toolbar.querySelectorAll('[data-shaped-only]')) element.hidden = !targets.some(a => a.route);
    for (const element of toolbar.querySelectorAll('[data-label-free]')) element.hidden = targets.length !== 1 || !!targets[0].label;
    const main = document.querySelector('#edit-tools').getBoundingClientRect(), inset = parseFloat(getComputedStyle(toolbar).getPropertyValue('--canvas-panel-inset'));
    const center = Math.max(inset + toolbar.offsetWidth / 2, Math.min(innerWidth - inset - toolbar.offsetWidth / 2, main.left + main.width / 2));
    toolbar.style.left = `${center}px`;toolbar.style.bottom = `${innerHeight - main.top + inset}px`;
  }
  return {
    render,
    capture: () => structuredClone(arrows),
    captureDecisions: () => structuredClone(decisions),
    count: () => arrows.length + decisions.length,
    restore(value, ids, savedDecisions) { cancel();arrows = readArrows(value);decisions = readDecisions(savedDecisions);chosen.clear();chosenDecisions.clear();for (const id of Array.isArray(ids) ? ids : [ids]) if (arrows.some(a => a.id === id)) chosen.add(id);schedule(); },
    get ids() { return arrows.map(a => a.id); },
    get selectedIds() { return [...chosen]; },
    clearSelection() { choose(null); },
    selectRect(box, initial = []) {
      chosenDecisions.clear();
      if (box) for (const decision of decisions) { const d = decisionBox(decision);if (d.x <= box.x + box.width && d.x + d.width >= box.x && d.y <= box.y + box.height && d.y + d.height >= box.y) chosenDecisions.add(decision.id); }
      chosen.clear();for (const id of initial) if (arrows.some(a => a.id === id)) chosen.add(id);if (box) for (const arrow of arrows) if (arrowIntersects(arrow, box, allObjects())) chosen.add(arrow.id);schedule(); },
    removeSelected,
    cancel,
    setTool,
  };
}
