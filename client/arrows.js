import { BOUNCE, springConstants } from './bounce.js';
import { TONE_IDS, toneOf, keptColor } from './palette.js';
import { SIDES, LABEL_MAX, DECISION_TEXT_MAX, ARROW_GAP, SNAP_DOT, SNAP_SIDE, boundPoint, sidePoint, resolvePoint, snapArrow, arrowGeometry, readArrows, pointAlong, nearestAlong, lineLength, dashPieces, placeLabel, labelT } from './arrow-geometry.js';
import { arrowBounds, arrowIntersects, resizeArrows } from './arrow-selection.js';
import { snapRect } from './geometry.js';
import { pin, place } from './arrow-follow.js';
import { axisOf, segmentSpan, routeCorners, freeSegment, detachStart, detachEnd, pruneRoute, removeCorner, splitSegment, moveRoute } from './arrow-route.js';
import { closeSelectMenus, setIcon, menuKeys } from './ui/index.js';
import { extent } from './extent.js';
import { placeBeside, toolbarOnTop } from './toolbar-dock.js';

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
  const ids = new Set(), number = n => Number.isFinite(n) && Math.abs(n) <= 160000;
  return value.slice(0, DECISION_MAX).filter(d => d && typeof d.id === 'string' && d.id.length <= 100 && !ids.has(d.id) && ids.add(d.id) && number(d.x) && number(d.y)
    && Number.isFinite(d.width) && d.width >= 8 && d.width <= 2000 && Number.isFinite(d.height) && d.height >= 8 && d.height <= 2000 && (d.text === undefined || typeof d.text === 'string'))
    .map(d => ({ id: d.id, x: d.x, y: d.y, width: d.width, height: d.height, text: (d.text ?? '').slice(0, DECISION_TEXT_MAX) }));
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
// A decision with text is a box with a point on each side an arrow leaves from; sides with
// no arrow, or an arrow coming in, stay flat.
function decisionPath(width, height, boxed, pointed = new Set()) {
  const cx = width / 2, cy = height / 2;
  if (!boxed) return roundedPath([{ x: cx, y: 0 }, { x: width, y: cy }, { x: cx, y: height }, { x: 0, y: cy }], DECISION_RADIUS);
  const p = DECISION_POINT, b = DECISION_POINT, r = width - p, d = height - p;
  const side = (name, points) => pointed.has(name) ? points : [];
  return roundedPath([[p, p], ...side('top', [[cx - b, p], [cx, 0], [cx + b, p]]), [r, p], ...side('right', [[r, cy - b], [width, cy], [r, cy + b]]), [r, d], ...side('bottom', [[cx + b, d], [cx, height], [cx - b, d]]), [p, d], ...side('left', [[p, cy + b], [0, cy], [p, cy - b]])].map(([x, y]) => ({ x, y })), DECISION_RADIUS);
}
export function createArrows({ snapView = () => undefined, viewport, world, camera, edgePan, objects, screens, movingIds, drawGuides, moveWithScreens, saved, savedDecisions, checkpoint, commit, clearScreens, screenSelectionCount, rank, schedule, stopCanvas }) {
  let arrows = readArrows(saved), tool = 'cursor', drag = null, hover = null, arrowKind = 'elbow';
  const chosen = new Set(), chosenDecisions = new Set();
  let decisions = readDecisions(savedDecisions);
  // Sides of a decision an arrow leaves from.
  const outgoing = id => new Set(arrows.filter(a => a.start.binding?.objectId === id).map(a => a.start.binding.side));
  const boxedDecision = d => editingDecision === d.id || !!d.text.trim();
  const decisionBox = d => {
    const box = { id: d.id, x: d.x - d.width / 2, y: d.y - d.height / 2, width: d.width, height: d.height, pointOnly: !boxedDecision(d) };
    // A flat side of a boxed decision sits inside its box: arrows meet the side as drawn.
    if (boxedDecision(d)) { const out = outgoing(d.id);box.inset = Object.fromEntries(SIDES.map(side => [side, out.has(side) ? 0 : DECISION_POINT])); }
    return box;
  };
  // Everything an arrow can attach to: the canvas's frames and texts, and the decisions.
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
  const sectionButton = document.querySelector('#tool-section'), cursorButton = document.querySelector('#tool-cursor'), arrowButton = document.querySelector('#tool-arrow'), textButton = document.querySelector('#tool-text');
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
    cursorButton.setAttribute('aria-pressed', String(tool === 'cursor'));sectionButton.setAttribute('aria-pressed', String(tool === 'section'));arrowButton.setAttribute('aria-pressed', String(tool === 'arrow'));textButton.setAttribute('aria-pressed', String(tool === 'text'));
    if (tool === 'arrow' || tool === 'text' || tool === 'section') { clearScreens();chosen.clear();chosenDecisions.clear(); }
    document.dispatchEvent(new CustomEvent('tio-canvas:tool', { detail: tool }));
    schedule();
  }
  cursorButton.onclick = () => setTool('cursor');sectionButton.onclick = () => setTool('section');arrowButton.onclick = () => setTool('arrow');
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
  setKind(arrowKind);
  // The button opens the menu itself (popovertarget); the menu sits above the toolbar, left-aligned with the group.
  kindMenu.addEventListener('beforetoggle', event => {
    if (event.newState !== 'open') return;
    const bar = document.querySelector('#edit-tools').getBoundingClientRect(), anchor = arrowButton.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(kindMenu).getPropertyValue('--canvas-menu-offset'));
    if (toolbarOnTop()) { kindMenu.style.bottom = 'auto';kindMenu.style.top = `${bar.bottom + gap}px`; }
    else { kindMenu.style.top = 'auto';kindMenu.style.bottom = `${innerHeight - bar.top + gap}px`; }
    kindMenu.style.left = `${anchor.left}px`;
  });
  kindMenu.addEventListener('toggle', event => {
    const open = event.newState === 'open';
    if (open) kindMenu.focus({ preventScroll: true });
    kindButton.setAttribute('aria-expanded', String(open));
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
    settle();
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
      // Picked along with screens: the whole selection moves together.
      if (screenSelectionCount()) { event.preventDefault();event.stopPropagation();moveWithScreens(event);return; }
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
      if (arrow && chosen.has(arrow.id) && screenSelectionCount()) { event.preventDefault();event.stopPropagation();moveWithScreens(event);return; }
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
    edgePan?.track(event, move);
    if (drag.part === 'decision') {
      const point = pointAt(event), dx = point.x - drag.origin.x, dy = point.y - drag.origin.y;
      if (!drag.moved && Math.hypot(dx, dy) * camera.scale < 3) return;
      drag.moved = true;drag.guides = [];
      // Straight first: in line with the far end of each arrow joined to it, so that arrow runs level or upright.
      const joined = arrows.filter(a => [a.start, a.end].some(p => p.binding?.objectId === drag.decision.id));
      const farEnd = a => a.start.binding?.objectId === drag.decision.id ? a.end : a.start;
      const far = joined.filter(a => !drag.moving.has(farEnd(a).binding?.objectId)).map(a => resolvePoint(farEnd(a), allObjects()));
      const d = drag.decision, box = { x: drag.base.x + dx - d.width / 2, y: drag.base.y + dy - d.height / 2, width: d.width, height: d.height };
      const straight = axis => far.map(p => ({ value: p[axis] - box[axis === 'x' ? 'width' : 'height'] / 2, line: p[axis], from: Math.min(p[axis === 'x' ? 'y' : 'x'], box[axis === 'x' ? 'y' : 'x']), to: Math.max(p[axis === 'x' ? 'y' : 'x'], box[axis === 'x' ? 'y' : 'x'] + box[axis === 'x' ? 'height' : 'width']) }));
      const snapped = snapMoving(box, ['x', 'y'], { x: straight('x'), y: straight('y') }, { decisionIds: drag.moving });
      const ox = snapped.x + d.width / 2 - drag.base.x, oy = snapped.y + d.height / 2 - drag.base.y;
      for (const item of drag.group) { item.decision.x = item.x + ox;item.decision.y = item.y + oy; }
      for (const original of drag.originals) {
        const target = arrows.find(a => a.id === original.id);if (!target) continue;
        for (const name of ['start', 'end']) if (!original[name].binding) target[name] = { x: original[name].x + ox, y: original[name].y + oy };
        if (original.route) target.route = moveRoute(original.route, ox, oy);
      }
      drawGuides(drag.guides);schedule();return;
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
      if (arrow.label) { const samples = arrowGeometry(arrow, allObjects()).samples;arrow.label = { text: arrow.label.text, ...placeLabel(nearestAlong(samples, point), lineLength(samples)) }; }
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
        const level = arrow.kind === 'elbow' || Math.abs(arrow.bend) < .01;
        const straight = axis => level ? [{ value: other[axis], line: other[axis], from: Math.min(other[axis === 'x' ? 'y' : 'x'], snapped[axis === 'x' ? 'y' : 'x']), to: Math.max(other[axis === 'x' ? 'y' : 'x'], snapped[axis === 'x' ? 'y' : 'x']) }] : [];
        Object.assign(snapped, snapMoving({ x: snapped.x, y: snapped.y, width: 0, height: 0 }, ['x', 'y'], { x: straight('x'), y: straight('y') }, { arrowId: arrow.id }));
      }
      arrow[name] = snapped;
    }
    drawGuides(drag.guides ?? []);hover = point;schedule();
  }
  function finish(event) {
    if (!drag || event.pointerId !== drag.id) return;
    move(event);edgePan?.stop();const previous = drag;drag = null;drawGuides([]);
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
    edgePan?.stop();const previous = drag;drag = null;drawGuides([]);
    if (viewport.hasPointerCapture(previous.id)) viewport.releasePointerCapture(previous.id);
    if (previous.part === 'decision') for (const item of previous.group) Object.assign(item.decision, { x: item.x, y: item.y });
    if (previous.created) { arrows.splice(arrows.indexOf(previous.arrow), 1);chosen.clear(); }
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
    if (field === 'color') {
      if (!TONE_IDS.includes(value)) return;
      const before = checkpoint();
      for (const arrow of selected()) { delete arrow.color;Object.assign(arrow, keptColor(value)); }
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
  // parallel segment within 6 frame pixels so segments can be lined up again.
  // Snapping while moving a bend, a segment, a free end or a decision, within 6 frame pixels.
  // A value that puts the line straight wins (a segment in line with a parallel one, an end
  // level with the other end, a decision in line with the far end of an arrow joined to it).
  // Otherwise the nearest of: the edges and centres of frames, texts and other decisions,
  // equal spacing between or beside them (as frames snap), and the ends and bends of other
  // arrows. Each snap shows the canvas's guides.
  const SNAP = 6;
  function pointTargets(arrowId, decisionIds = new Set()) {
    const all = allObjects(), points = [];
    for (const a of arrows) {
      // Arrows joined to the decision being moved move with it: they are no fixed reference.
      if (a.id === arrowId || [a.start, a.end].some(p => decisionIds.has(p.binding?.objectId))) continue;
      const g = arrowGeometry(a, all);
      points.push(...(a.kind === 'elbow' ? g.points : [g.start, g.end]));
    }
    return points;
  }
  // `moving` is a box ({ x, y, width, height }; a point or a segment has no width or height).
  // `straight` lists, per axis, { value, line, from, to }: where the box's x or y would go,
  // and the guide to draw. Returns the box's snapped x and y.
  function snapMoving(moving, axes, straight = {}, skip = {}) {
    const tolerance = SNAP / camera.scale, result = { x: moving.x, y: moving.y };
    const spaced = snapRect(moving, [...objects(), ...decisions.filter(d => !skip.decisionIds?.has(d.id)).map(decisionBox)], tolerance, { view: snapView() });
    const points = pointTargets(skip.arrowId, skip.decisionIds);
    for (const axis of axes) {
      const cross = axis === 'x' ? 'y' : 'x', size = axis === 'x' ? 'width' : 'height', crossSize = axis === 'x' ? 'height' : 'width';
      const closest = list => list.reduce((best, c) => Math.abs(c.value - moving[axis]) <= tolerance && (!best || Math.abs(c.value - moving[axis]) < Math.abs(best.value - moving[axis])) ? c : best, null);
      const line = closest(straight[axis] ?? []);
      if (line) { result[axis] = line.value;drag.guides.push({ axis, value: line.line, from: line.from, to: line.to, kind: 'align' });continue; }
      const guides = spaced.guides.filter(g => g.kind === 'gap' ? g.axis === cross : g.axis === axis);
      const centre = moving[cross] + moving[crossSize] / 2;
      const point = closest(points.map(p => ({ value: p[axis] - moving[size] / 2, line: p[axis], from: Math.min(p[cross], moving[cross]), to: Math.max(p[cross], moving[cross] + moving[crossSize], centre) })));
      if (guides.length && (!point || Math.abs(spaced[axis] - moving[axis]) <= Math.abs(point.value - moving[axis]))) { result[axis] = spaced[axis];drag.guides.push(...guides); }
      else if (point) { result[axis] = point.value;drag.guides.push({ axis, value: point.line, from: point.from, to: point.to, kind: 'align' }); }
    }
    return result;
  }
  // Segment i of a route, moved to `value`: in line with a parallel segment of the same route
  // first, then with everything else.
  function snapCoordinate(route, i, value, arrow, start, end) {
    const axis = axisOf(route, i) === 'h' ? 'y' : 'x', cross = axis === 'x' ? 'y' : 'x';
    const extentOf = j => { const [a, b] = segmentSpan(route, j, start, end);return [Math.min(a, b), Math.max(a, b)]; };
    const [from, to] = extentOf(i);
    const straight = route.coords.flatMap((c, j) => j !== i && axisOf(route, j) === axisOf(route, i) ? [{ value: c, line: c, from: Math.min(from, extentOf(j)[0]), to: Math.max(to, extentOf(j)[1]) }] : []);
    const moving = axis === 'x' ? { x: value, y: from, width: 0, height: to - from } : { x: from, y: value, width: to - from, height: 0 };
    return snapMoving(moving, [axis], { [axis]: straight }, { arrowId: arrow.id })[axis];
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
      const coords = [...route.coords];coords[freed.index] = snapCoordinate(route, freed.index, shift(route, freed.index), arrow, g.start, g.end);
      drag.shaped = freed.index;arrow.route = { axis: route.axis, coords };return;
    }
    // Bend k joins segments k and k+1; moving it moves both.
    let k = drag.index;
    if (k === 0) { route = detachStart(route, g.start, g.end, startSide);k = 2; }
    if (k + 1 === route.coords.length - 1) route = detachEnd(route, g.start, g.end, endSide);
    const coords = [...route.coords];
    drag.guides = [];
    for (const i of [k, k + 1]) coords[i] = snapCoordinate(route, i, shift(route, i), arrow, g.start, g.end);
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
  // so it slides with the line when the arrow or its frames move.
  let editingLabel = null, labelBefore = null;
  function editLabel(arrow, point) {
    if (editingLabel) labelElements.get(editingLabel)?.blur();
    labelBefore = checkpoint();
    if (!arrow.label) { const samples = arrowGeometry(arrow, allObjects()).samples;arrow.label = { text: '', ...placeLabel(point ? nearestAlong(samples, point) : .5, lineLength(samples)) }; }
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
    settle();
    stopCanvas();fields.close();event.preventDefault();event.stopPropagation();viewport.focus({ preventScroll: true });
    // Every selected decision moves; so do selected arrows held only by moving decisions or
    // by nothing, and the bends of any arrow running between two moving decisions.
    const group = decisions.filter(d => chosenDecisions.has(d.id) || d === decision), moving = new Set(group.map(d => d.id));
    const held = a => [a.start, a.end].every(p => !p.binding || moving.has(p.binding.objectId));
    const carriedArrows = arrows.filter(a => held(a) && (chosen.has(a.id) || (a.route && a.start.binding && a.end.binding)));
    drag = { id: event.pointerId, part: 'decision', decision, before: checkpoint(), origin: pointAt(event), base: { x: decision.x, y: decision.y }, group: group.map(d => ({ decision: d, x: d.x, y: d.y })), moving, originals: structuredClone(carriedArrows) };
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
    const arrow = { id: crypto.randomUUID(), ...(kind === 'elbow' ? { kind } : {}), start: { ...point, binding }, end: { ...point }, bend: 0, startStyle: 'line', endStyle: 'arrow', width: incoming?.width ?? 4, pattern: incoming?.pattern ?? 'solid', ...keptColor(incoming?.color) };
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
      if (text.innerText.length > DECISION_TEXT_MAX) text.textContent = text.innerText.slice(0, DECISION_TEXT_MAX);
      const target = decisions.find(d => d.id === element.dataset.decisionId);if (target) target.text = text.innerText;
      schedule();
    });
    text.addEventListener('keydown', event => {
      event.stopPropagation();
      // Enter starts a new line, as many as wanted; Escape or Command (Ctrl)+Enter finishes, like a click elsewhere.
      if ((event.key === 'Enter' && (event.metaKey || event.ctrlKey)) || event.key === 'Escape') { event.preventDefault();text.blur();viewport.focus({ preventScroll: true }); }
    });
    text.addEventListener('blur', () => {
      text.contentEditable = 'false';delete text.dataset.editing;
      if (editingDecision !== element.dataset.decisionId) return;
      editingDecision = null;
      const target = decisions.find(d => d.id === element.dataset.decisionId);
      if (target) target.text = text.innerText.replace(/\s+$/, '').slice(0, DECISION_TEXT_MAX).trim() ? text.innerText.replace(/\s+$/, '').slice(0, DECISION_TEXT_MAX) : '';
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
      const boxed = boxedDecision(decision);
      element.toggleAttribute('data-boxed', boxed);
      // Chosen before measuring: a decision not chosen shows three lines of its text (canvas.css), a chosen one all of it.
      element.toggleAttribute('data-selected', chosenDecisions.has(decision.id));
      const width = boxed ? Math.max(DECISION_SIZE, text.offsetWidth + 2 * DECISION_POINT) : DECISION_SIZE;
      const height = boxed ? Math.max(40, text.offsetHeight + 2 * DECISION_POINT) : DECISION_SIZE;
      decision.width = width;decision.height = height;
      Object.assign(element.style, { left: `${decision.x - width / 2}px`, top: `${decision.y - height / 2}px`, width: `${width}px`, height: `${height}px`, zIndex: rank(decision.id) });
      // Its shape is drawn again only when it changes.
      const d = decisionPath(width, height, boxed, outgoing(decision.id)), drawn = `${width}|${height}|${d}`;
      if (element.drawnShape !== drawn) {
        element.drawnShape = drawn;
        const shape = element.firstChild;shape.setAttribute('viewBox', `0 0 ${width} ${height}`);shape.setAttribute('width', width);shape.setAttribute('height', height);
        shape.firstChild.setAttribute('d', d);
      }
    }
    for (const [id, element] of decisionElements) if (!decisions.some(d => d.id === id)) { if (editingDecision === id) editingDecision = null;element.remove();decisionElements.delete(id); }
  }

  // Keeping decisions, elbow bends and free ends in place between frames that move or change
  // size (see arrow-follow.js). The pins are taken from where everything was before the first
  // change, and kept for the whole edit, until settle() (each finished edit, or the start of a
  // new gesture). Whatever moves with the frames as part of the selection is carried instead.
  let seen = null, following = null, rebase = true;
  const carried = new Set();
  // Frames that appeared during this edit (the copies of an Option/Alt drag): nothing hangs on them, so they are not what
  // the pieces drawn between frames keep their place against.
  const fresh = new Set();
  const rectsOf = list => new Map(list.map(r => [r.id, { id: r.id, x: r.x, y: r.y, width: r.width, height: r.height }]));
  // The frames a piece of the drawing is joined to: the frames at the far ends of the arrows that reach it, going on through
  // decisions (a flow that splits is one piece). A frame outside that is not what moves it, however close it lies.
  function joinedFrames(seeds) {
    const frames = new Set(), seen = new Set(), queue = seeds.filter(Boolean);
    while (queue.length) {
      const id = queue.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      if (!decisions.some(d => d.id === id)) { frames.add(id);continue; }
      for (const a of arrows) if ([a.start, a.end].some(p => p.binding?.objectId === id)) queue.push(a.start.binding?.objectId, a.end.binding?.objectId);
    }
    return frames;
  }
  function pins(rects) {
    const list = [...rects.values()].filter(r => !fresh.has(r.id)), all = allObjects(), found = [];
    const adder = near => (set, value, cross, axis) => { const p = pin(value, cross, axis, list, near);if (p) found.push({ p, set }); };
    for (const d of decisions) if (!carried.has(d.id)) {
      const add = adder(joinedFrames([d.id]));
      add(v => { d.x = v; }, d.x, d.y, 'x');add(v => { d.y = v; }, d.y, d.x, 'y');
    }
    for (const a of arrows) {
      if (carried.has(a.id)) continue;
      const add = adder(joinedFrames([a.start.binding?.objectId, a.end.binding?.objectId]));
      for (const name of ['start', 'end']) if (!a[name].binding) {
        const point = a[name];add(v => { point.x = v; }, point.x, point.y, 'x');add(v => { point.y = v; }, point.y, point.x, 'y');
      }
      if (!a.route) continue;
      const g = arrowGeometry(a, all), route = a.route;
      for (let i = 1; i < route.coords.length - 1; i++) {
        const axis = axisOf(route, i) === 'h' ? 'y' : 'x', [from, to] = segmentSpan(route, i, g.start, g.end);
        add(v => { route.coords[i] = v; }, route.coords[i], (from + to) / 2, axis);
      }
    }
    return found;
  }
  function follow() {
    const now = rectsOf(screens());
    if (rebase || !seen) { seen = now;rebase = false;return; }
    for (const id of now.keys()) if (!seen.has(id)) fresh.add(id);
    const moved = [...now].some(([id, r]) => { const o = seen.get(id);return o && (o.x !== r.x || o.y !== r.y || o.width !== r.width || o.height !== r.height); });
    if (moved && !following) following = { before: seen, pins: pins(seen) };
    seen = now;
    if (!moved || !following) return;
    for (const { p, set } of following.pins) {
      const value = place(p, now, following.before);
      if (value !== null) set(Math.round(Math.min(Math.max(value, 0), p.axis === 'x' ? extent.width : extent.height) * 100) / 100);
    }
  }
  function settle() { follow();following = null;carried.clear();fresh.clear(); }
  // Selected decisions and arrows move along with the selected frames.
  function carry(dx, dy) {
    if (!dx && !dy) return;
    for (const d of decisions) if (chosenDecisions.has(d.id)) { d.x += dx;d.y += dy;carried.add(d.id); }
    // A selected arrow goes along unless an end is held by something that stays: then the
    // arrow keeps its shape between the frames like any other.
    const moving = new Set([...movingIds(), ...chosenDecisions]);
    for (const a of selected()) {
      if ([a.start, a.end].some(p => p.binding && !moving.has(p.binding.objectId))) continue;
      for (const name of ['start', 'end']) if (!a[name].binding) { a[name].x += dx;a[name].y += dy; }
      if (a.route) a.route = moveRoute(a.route, dx, dy);
      carried.add(a.id);
    }
    schedule();
  }

  const drawnArrows = new Map();
  function render() {
    follow();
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
      // An arrow whose drawing would come out the same keeps the one it has: panning or moving something else no
      // longer rebuilds every arrow (and its focus) on every frame.
      const signature = [geometry.path, toneOf(arrow.color), rank(arrow.id), arrow.width, arrow.kind, arrow.pattern, arrow.startStyle, arrow.endStyle, active, camera.scale].join('|');
      const kept = drawnArrows.get(arrow.id);
      if (kept && kept.arrow === arrow && kept.signature === signature) contents.push(kept.svg);
      else {
      const svg = svgElement('svg', { class: 'arrow-object', 'data-tint': toneOf(arrow.color), 'data-object-id': arrow.id, width: extent.width, height: extent.height });svg.style.zIndex = rank(arrow.id);
      const defs = svgElement('defs'), length = 6 + arrow.width * 2, headSize = length + arrow.width * 2;
      for (const end of ['start', 'end']) {
        const marker = svgElement('marker', { id: `arrow-${arrow.id}-${end}`, viewBox: `${-length - arrow.width} ${-headSize / 2} ${headSize} ${headSize}`, markerWidth: headSize, markerHeight: headSize, refX: 0, refY: 0, orient: 'auto-start-reverse', markerUnits: 'userSpaceOnUse', overflow: 'visible' });
        marker.append(svgElement('path', { d: `M ${-length} ${-length / 2} L 0 0 L ${-length} ${length / 2}`, fill: 'none', stroke: 'context-stroke', 'stroke-width': arrow.width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));defs.append(marker);
      }
      const path = svgElement('path', { d: geometry.path, class: 'arrow-line', 'stroke-width': arrow.width });
      for (const end of ['start', 'end']) if (arrow[`${end}Style`] === 'arrow') path.setAttribute(`marker-${end}`, `url(#arrow-${arrow.id}-${end})`);
      svg.append(defs, path);
      // Dashed: the full path only carries the arrowheads; the dashes are drawn in pieces
      // pinned to the canvas (see dashPieces).
      const dash = arrow.width * 2, gap = arrow.width * 3, pieces = arrow.pattern !== 'solid' ? dashPieces(geometry, arrow.kind, dash, gap) : null;
      if (pieces) {
        path.dataset.dashed = '';
        for (const piece of pieces) svg.append(svgElement('path', { d: piece.d, class: 'arrow-line arrow-dash', 'stroke-width': arrow.width, 'stroke-dasharray': `${dash} ${gap}`, 'stroke-dashoffset': piece.offset }));
      }
      if (active) {
        const s = camera.scale;
        for (const piece of pieces ?? [{ d: geometry.path }]) svg.append(svgElement('path', { d: piece.d, class: 'arrow-highlight', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke', ...(pieces ? { 'stroke-dasharray': `${dash * s} ${gap * s}`, 'stroke-dashoffset': piece.offset * s } : {}) }));
      }
      const hit = svgElement('path', { d: geometry.path, class: 'arrow-hit', 'data-arrow-id': arrow.id, 'stroke-width': Math.max(16 / camera.scale, arrow.width + 8), tabindex: 0, role: 'button', 'aria-label': 'Select arrow', 'data-tooltip': '', 'aria-pressed': String(active) });
      hit.addEventListener('focus', () => { if (!chosen.has(arrow.id)) choose(arrow); });
      hit.addEventListener('keydown', event => { if (['Enter', ' '].includes(event.key)) { event.preventDefault();choose(arrow, event.shiftKey); } });
      svg.append(hit);contents.push(svg);
      drawnArrows.set(arrow.id, { arrow, signature, svg });
      }
      if (arrow.label) {
        const length = lineLength(geometry.samples);
        // A label saved before labels kept to their end gets its end the first time it is drawn.
        if (!arrow.label.from && !springs.has(arrow.id)) Object.assign(arrow.label, placeLabel(arrow.label.t, length));
        const element = labelElement(arrow), p = pointAlong(geometry.samples, labelT(arrow.label, length));
        if (editingLabel !== arrow.id && element.textContent !== arrow.label.text) element.textContent = arrow.label.text;
        element.style.left = `${p.x}px`;element.style.top = `${p.y}px`;element.style.zIndex = rank(arrow.id);
        element.dataset.tint = toneOf(arrow.color);
        element.toggleAttribute('data-selected', active);
      }
    }
    for (const id of drawnArrows.keys()) if (!arrows.some(a => a.id === id)) drawnArrows.delete(id);
    if (contents.length !== layer.children.length || contents.some((svg, i) => layer.children[i] !== svg)) layer.replaceChildren(...contents);
    for (const [id, element] of labelElements) if (!arrows.some(a => a.id === id && a.label)) { if (editingLabel === id) editingLabel = null;element.remove();labelElements.delete(id); }
    if (focusedId) [...layer.querySelectorAll('[data-arrow-id]')].find(node => node.dataset.arrowId === focusedId)?.focus({ preventScroll: true });
    dots.replaceChildren();
    // A side's dot, in the middle of the side, shows only while the pointer is right over that side (inside the
    // shape or outside it). It fills with the accent when the pointer is close enough to take it: a press there
    // (or letting go of an arrow end there) binds the arrow to that side's middle.
    if (hover && (tool === 'arrow' || (drag && ['start', 'end', 'create'].includes(drag.part)))) {
      const taken = snapArrow(hover, all, camera.scale).binding;
      for (const object of all) for (const side of SIDES) {
        const p = screenPoint(sidePoint(object, side)), pointer = screenPoint(hover);
        const a = screenPoint(sidePoint(object, side, 0)), b = screenPoint(sidePoint(object, side, 1));
        // Distance from the pointer to the side's line (to the dot alone for a diamond).
        const reach = object.pointOnly ? { x: p.x, y: p.y } : { x: Math.min(Math.max(pointer.x, Math.min(a.x, b.x)), Math.max(a.x, b.x)), y: Math.min(Math.max(pointer.y, Math.min(a.y, b.y)), Math.max(a.y, b.y)) };
        if (Math.hypot(pointer.x - reach.x, pointer.y - reach.y) > (object.pointOnly ? SNAP_DOT : SNAP_SIDE)) continue;
        const dot = document.createElement('span');dot.className = 'arrow-snap';dot.dataset.side = side;
        let active = taken?.objectId === object.id && taken.side === side && taken.t === .5;
        if (drag && ['start', 'end', 'create'].includes(drag.part)) { const held = drag.arrow[drag.part === 'create' ? 'end' : drag.part].binding;active ||= held?.objectId === object.id && held.side === side && held.t === .5; }
        dot.toggleAttribute('data-active', active);
        dot.style.left = `${p.x}px`;dot.style.top = `${p.y}px`;dots.append(dot);
      }
    }
    nodes.replaceChildren();toolbar.hidden = !targets.length || !!drag;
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
      // The end being pulled gives its handle up while it is snapped to something, so the snap dot under it shows.
      const pulled = drag && drag.arrow === arrow ? (drag.part === 'create' ? 'end' : drag.part) : null;
      for (const name of arrow.kind === 'elbow' ? ['start', 'end'] : ['start', 'middle', 'end']) {
        if (name === pulled && arrow[name].binding) continue;
        const p = screenPoint(geometry[name]), button = document.createElement('button');button.type = 'button';button.className = 'smart-handle arrow-node';button.dataset.arrowNode = name;
        button.setAttribute('aria-label', name === 'middle' ? 'Bend arrow symmetrically' : `Move arrow ${name}`);
        // What a double click does here is not visible: say it. An attached end has to be pulled off before it can take a decision.
        button.dataset.tooltip = name === 'middle' ? 'Drag to bend. Double-click to add text.' : arrow[name].binding ? 'Drag to move or detach' : 'Drag to move. Double-click to add a decision.';
        button.style.left = `${p.x}px`;button.style.top = `${p.y}px`;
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
      const values = targets.map(a => field.dataset.arrowField === 'kind' ? a.kind ?? 'straight' : field.dataset.arrowField === 'color' ? toneOf(a.color) : a[field.dataset.arrowField]), same = values.every(value => value === values[0]);
      if (document.activeElement !== field) field.value = same ? String(values[0]) : '';
    }
    fields.update();
    for (const element of toolbar.querySelectorAll('[data-curved-only]')) element.hidden = targets.every(a => Math.abs(a.bend) < .01);
    for (const element of toolbar.querySelectorAll('[data-shaped-only]')) element.hidden = !targets.some(a => a.route);
    for (const element of toolbar.querySelectorAll('[data-label-free]')) element.hidden = targets.length !== 1 || !!targets[0].label;
    placeBeside(toolbar, parseFloat(getComputedStyle(toolbar).getPropertyValue('--canvas-panel-inset')));
  }
  return {
    render,
    capture: () => structuredClone(arrows),
    captureDecisions: () => structuredClone(decisions),
    count: () => arrows.length + decisions.length,
    // Every decision and arrow as a box in canvas units, for measuring to the one being pointed at.
    measurable() {
      const all = allObjects();
      return [
        ...decisions.map(d => ({ key: `decision:${d.id}`, x: d.x - d.width / 2, y: d.y - d.height / 2, width: d.width, height: d.height })),
        ...arrows.map(a => ({ key: `arrow:${a.id}`, ...arrowBounds([a], all) })).filter(box => box.width !== undefined),
      ];
    },
    follow,
    settle,
    carry,
    // Decisions with their middle in a box, and arrows with both ends in it (free or held by
    // something in it), as they are now; the function moves them by (dx, dy) from there.
    gather(box) {
      const inside = p => p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height, all = allObjects();
      const ds = decisions.filter(inside).map(d => ({ d, x: d.x, y: d.y }));
      const as = arrows.filter(a => { const g = arrowGeometry(a, all);return inside(g.start) && inside(g.end); }).map(a => structuredClone(a));
      return (dx, dy) => {
        for (const { d, x, y } of ds) { d.x = x + dx;d.y = y + dy;carried.add(d.id); }
        for (const original of as) {
          const target = arrows.find(a => a.id === original.id);if (!target) continue;
          for (const name of ['start', 'end']) if (!original[name].binding) target[name] = { x: original[name].x + dx, y: original[name].y + dy };
          if (original.route) target.route = moveRoute(original.route, dx, dy);
          carried.add(original.id);
        }
        schedule();
      };
    },
    // Copies, in place, the decisions in these boxes and the arrows with both ends in them.
    // A copied arrow's ends hold on to the copies of what the originals held (`ids`: old → new).
    copyInside(boxes, ids) {
      const all = allObjects(), inside = p => boxes.some(box => p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height);
      const ds = decisions.filter(inside), as = arrows.filter(a => { const g = arrowGeometry(a, all);return inside(g.start) && inside(g.end); });
      if (decisions.length + ds.length > 500 || arrows.length + as.length > 1000) return;
      const map = new Map(ids);
      for (const d of ds) { const copy = { ...structuredClone(d), id: crypto.randomUUID() };decisions.push(copy);map.set(d.id, copy.id);carried.add(copy.id); }
      for (const a of as) {
        const copy = { ...structuredClone(a), id: crypto.randomUUID() };
        for (const name of ['start', 'end']) if (copy[name].binding) copy[name].binding.objectId = map.get(copy[name].binding.objectId) ?? copy[name].binding.objectId;
        arrows.push(copy);carried.add(copy.id);
      }
      // The copies stay where they are: they do not follow the frames the drag moves.
      schedule();
    },
    // Adds to the selection what gather() would move with these boxes.
    selectInside(boxes) {
      if (!boxes.length) return;
      const all = allObjects(), inside = p => boxes.some(box => p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height);
      for (const d of decisions) if (inside(d)) chosenDecisions.add(d.id);
      for (const a of arrows) { const g = arrowGeometry(a, all);if (inside(g.start) && inside(g.end)) chosen.add(a.id); }
      schedule();
    },
    // Leaves out of the selection what gather() would move with these boxes.
    deselectInside(boxes) {
      if (!boxes.length || !chosen.size && !chosenDecisions.size) return;
      const all = allObjects(), inside = p => boxes.some(box => p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height);
      for (const d of decisions) if (chosenDecisions.has(d.id) && inside(d)) chosenDecisions.delete(d.id);
      for (const a of arrows) if (chosen.has(a.id)) { const g = arrowGeometry(a, all);if (inside(g.start) && inside(g.end)) chosen.delete(a.id); }
      schedule();
    },
    selectAll() { for (const a of arrows) chosen.add(a.id);for (const d of decisions) chosenDecisions.add(d.id);schedule(); },
    get selectedDecisionIds() { return [...chosenDecisions]; },
    restore(value, ids, savedDecisions) { rebase = true;following = null;carried.clear();cancel();arrows = readArrows(value);decisions = readDecisions(savedDecisions);chosen.clear();chosenDecisions.clear();for (const id of Array.isArray(ids) ? ids : [ids]) if (arrows.some(a => a.id === id)) chosen.add(id);schedule(); },
    get ids() { return arrows.map(a => a.id); },
    get selectedIds() { return [...chosen]; },
    /** The canvas area taken up by the chosen arrows and decisions, as one box per kind, for fitting the view to them. */
    fitTargets() {
      const boxes = [], lines = arrowBounds(selected(), allObjects());
      if (lines) boxes.push(lines);
      for (const decision of decisions) if (chosenDecisions.has(decision.id)) { const { x, y, width, height } = decisionBox(decision);boxes.push({ x, y, width, height }); }
      return boxes;
    },
    /** What the Layers panel lists: each arrow (its text, its kind and the objects at its ends) and each decision (its text). */
    layers: () => ({
      arrows: arrows.map(a => ({ id: a.id, kind: a.kind === 'elbow' ? 'elbow' : 'straight', label: a.label?.text ?? '', from: a.start.binding?.objectId ?? null, to: a.end.binding?.objectId ?? null })),
      decisions: decisions.map(d => ({ id: d.id, text: d.text })),
    }),
    /** Chooses exactly these arrows and decisions (ids that do not exist are ignored). */
    select(arrowIds = [], decisionIds = []) {
      chosen.clear();chosenDecisions.clear();
      for (const id of arrowIds) if (arrows.some(a => a.id === id)) chosen.add(id);
      for (const id of decisionIds) if (decisions.some(d => d.id === id)) chosenDecisions.add(id);
      schedule();
    },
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
