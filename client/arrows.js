import { BOUNCE, springConstants } from './bounce.js';
import { SIDES, LABEL_MAX, boundPoint, resolvePoint, snapArrow, arrowGeometry, readArrows, pointAlong, nearestAlong } from './arrow-geometry.js';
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
export function createArrows({ viewport, world, camera, objects, saved, checkpoint, commit, clearScreens, screenSelectionCount, rank, schedule, stopCanvas }) {
  let arrows = readArrows(saved), tool = 'cursor', drag = null, hover = null, arrowKind = 'straight';
  const chosen = new Set();
  const layer = document.createElement('div');layer.id = 'arrow-layer';world.append(layer);
  const dots = document.createElement('div');dots.id = 'arrow-snaps';
  const nodes = document.createElement('div');nodes.id = 'arrow-nodes';viewport.append(dots, nodes);
  // Text on arrows lives in its own layer that is updated in place, never rebuilt,
  // so a label being typed into keeps its focus and caret while the canvas redraws.
  const labelLayer = document.createElement('div');labelLayer.id = 'arrow-labels';world.append(labelLayer);
  const labelElements = new Map();
  const toolbar = document.querySelector('#arrow-inspector');
  const fields = { update() { for (const field of toolbar.querySelectorAll('.ui-select-field')) field.sync(); }, close: closeSelectMenus };
  const cursorButton = document.querySelector('#tool-cursor'), arrowButton = document.querySelector('#tool-arrow'), textButton = document.querySelector('#tool-text');
  const pointAt = event => ({ x: (event.clientX - camera.x) / camera.scale, y: (event.clientY - camera.y) / camera.scale });
  const screenPoint = point => ({ x: camera.x + point.x * camera.scale, y: camera.y + point.y * camera.scale });
  const selected = () => arrows.filter(a => chosen.has(a.id));
  function choose(arrow, toggle = false) {
    if (!toggle) { chosen.clear();if (arrow) clearScreens(); }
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
  kindButton.addEventListener('click', () => {
    if (kindMenu.matches(':popover-open')) { kindMenu.hidePopover();return; }
    kindMenu.showPopover();
    const bar = document.querySelector('#edit-tools').getBoundingClientRect(), anchor = arrowButton.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(kindMenu).getPropertyValue('--canvas-menu-offset'));
    kindMenu.style.top = 'auto';kindMenu.style.bottom = `${innerHeight - bar.top + gap}px`;kindMenu.style.left = `${anchor.left}px`;
    kindMenu.focus({ preventScroll: true });
  });
  // A press on the button while the menu is open closes it in light dismiss; the click must not reopen it.
  kindButton.addEventListener('pointerdown', event => { if (kindMenu.matches(':popover-open')) { event.preventDefault();kindButton.dataset.closing = ''; } });
  kindButton.addEventListener('click', event => { if ('closing' in kindButton.dataset) { delete kindButton.dataset.closing;event.stopImmediatePropagation();kindMenu.hidePopover(); } }, true);
  kindMenu.addEventListener('toggle', event => kindButton.setAttribute('aria-expanded', String(event.newState === 'open')));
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
    drag = { id: event.pointerId, arrow, part, before, origin: pointAt(event), originals: structuredClone(selected()), created: part === 'create', box: arrowBounds(selected(), objects()) };
    document.body.dataset.arrowDrag = '';viewport.setPointerCapture(event.pointerId);schedule();
  }
  viewport.addEventListener('pointerdown', event => {
    if (document.body.hasAttribute('data-fullscreen') || document.body.hasAttribute('data-space') || event.button !== 0 || event.target.closest('#arrow-inspector')) return;
    const label = event.target.closest('[data-arrow-label]');
    if (editingLabel && labelElements.get(editingLabel) !== label) labelElements.get(editingLabel)?.blur();
    if (label) {
      const arrow = arrows.find(a => a.id === label.dataset.arrowLabel);
      // A press inside the text being typed places the caret.
      if (!arrow || editingLabel === arrow.id) return;
      if (pressedTwice(`label:${arrow.id}`, event)) { event.preventDefault();event.stopPropagation();editLabel(arrow);return; }
      if (event.shiftKey) { event.preventDefault();event.stopPropagation();choose(arrow, true);return; }
      begin(event, arrow, 'label');return;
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
    const before = checkpoint(), start = snapArrow(pointAt(event), objects(), camera.scale);
    const arrow = { id: crypto.randomUUID(), ...(arrowKind === 'elbow' ? { kind: 'elbow' } : {}), start, end: structuredClone(start), bend: 0, startStyle: 'line', endStyle: 'arrow', width: 4, pattern: 'solid' };
    arrows.push(arrow);choose(arrow);begin(event, arrow, 'create', before);
  }, true);
  function move(event) {
    if (!drag) { if (tool === 'arrow') { hover = pointAt(event);schedule(); }return; }
    if (event.pointerId !== drag.id) return;
    const { arrow, part, originals, origin } = drag, point = pointAt(event);
    if (!drag.moved && part !== 'create' && Math.hypot(point.x - origin.x, point.y - origin.y) * camera.scale < 3) return;
    drag.moved = true;
    if (['nw', 'ne', 'sw', 'se'].includes(part)) {
      const next = resizeArrows(originals, drag.box, part, point, origin);
      if (next) for (const model of next) Object.assign(arrows.find(a => a.id === model.id), model);
    } else if (part === 'segment' || part === 'bend') {
      shapeRoute(arrow, originals[0], point);
    } else if (part === 'label') {
      if (arrow.label) arrow.label.t = nearestAlong(arrowGeometry(arrow, objects()).samples, point);
    } else if (part === 'middle') {
      const geometry = arrowGeometry(arrow, objects());
      springs.delete(arrow.id);
      arrow.bend = (point.x - geometry.midpoint.x) * geometry.normal.x + (point.y - geometry.midpoint.y) * geometry.normal.y;
      if (Math.abs(arrow.bend) * camera.scale < 3) arrow.bend = 0;
    } else if (part === 'move') {
      // A bound multi-selection is config-only; moving it would break its bindings.
      if (originals.length > 1 && originals.some(a => a.start.binding || a.end.binding)) return;
      for (const original of originals) for (const name of ['start', 'end']) {
        const base = resolvePoint(original[name], objects()), target = arrows.find(a => a.id === original.id);
        const nextPoint = { x: base.x + point.x - origin.x, y: base.y + point.y - origin.y };
        target[name] = originals.length > 1 ? nextPoint : snapArrow(nextPoint, objects(), camera.scale);
      }
      for (const original of originals) if (original.route) arrows.find(a => a.id === original.id).route = moveRoute(original.route, point.x - origin.x, point.y - origin.y);
    } else arrow[part === 'create' ? 'end' : part] = snapArrow(point, objects(), camera.scale);
    hover = point;schedule();
  }
  function finish(event) {
    if (!drag || event.pointerId !== drag.id) return;
    move(event);const previous = drag;drag = null;
    if (viewport.hasPointerCapture(previous.id)) viewport.releasePointerCapture(previous.id);
    delete document.body.dataset.arrowDrag;
    // Segments an edit squeezed to nothing go, so lining one up with its neighbours takes the bend away.
    const tolerance = 2 / camera.scale, shaped = previous.arrow?.route && previous.moved;
    if (shaped && previous.part === 'segment') previous.arrow.route = pruneRoute(arrowGeometry(previous.arrow, objects()).route, tolerance, [previous.shaped - 1, previous.shaped + 1]);
    if (shaped && previous.part === 'bend') previous.arrow.route = pruneRoute(arrowGeometry(previous.arrow, objects()).route, tolerance, [previous.shaped - 1, previous.shaped, previous.shaped + 1, previous.shaped + 2]);
    if (shaped && ['start', 'end'].includes(previous.part)) previous.arrow.route = pruneRoute(arrowGeometry(previous.arrow, objects()).route, tolerance);
    if (previous.created && arrowGeometry(previous.arrow, objects()).length * camera.scale < 4) { arrows.splice(arrows.indexOf(previous.arrow), 1);chosen.clear(); }
    else if (previous.created) setTool('cursor');
    commit(previous.before);schedule();
  }
  function cancel() {
    if (!drag) return false;
    const previous = drag;drag = null;
    if (viewport.hasPointerCapture(previous.id)) viewport.releasePointerCapture(previous.id);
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
    if (chosen.size && ['Delete', 'Backspace'].includes(event.key) && !event.defaultPrevented) { event.preventDefault();const before = checkpoint();removeSelected();commit(before); }
  });
  function removeSelected() { arrows = arrows.filter(a => !chosen.has(a.id));choose(null); }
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
  function snapCoordinate(route, i, value) {
    const axis = axisOf(route, i), tolerance = 6 / camera.scale;
    let best = null;
    route.coords.forEach((c, j) => { if (j !== i && axisOf(route, j) === axis && Math.abs(c - value) <= tolerance && (best === null || Math.abs(c - value) < Math.abs(best - value))) best = c; });
    return best ?? value;
  }
  function shapeRoute(arrow, original, point) {
    const g = arrowGeometry(original, objects()), startSide = original.start.binding?.side, endSide = original.end.binding?.side;
    const delta = { x: point.x - drag.origin.x, y: point.y - drag.origin.y };
    const shift = (route, i) => route.coords[i] + (axisOf(route, i) === 'h' ? delta.y : delta.x);
    let route = g.route;
    if (drag.part === 'segment') {
      const freed = freeSegment(route, drag.index, g.start, g.end, startSide, endSide);
      route = freed.route;
      const coords = [...route.coords];coords[freed.index] = snapCoordinate(route, freed.index, shift(route, freed.index));
      drag.shaped = freed.index;arrow.route = { axis: route.axis, coords };return;
    }
    // Bend k joins segments k and k+1; moving it moves both.
    let k = drag.index;
    if (k === 0) { route = detachStart(route, g.start, g.end, startSide);k = 2; }
    if (k + 1 === route.coords.length - 1) route = detachEnd(route, g.start, g.end, endSide);
    const coords = [...route.coords];
    for (const i of [k, k + 1]) coords[i] = snapCoordinate(route, i, shift(route, i));
    drag.shaped = k;arrow.route = { axis: route.axis, coords };
  }
  function addBend(arrow, index) {
    const before = checkpoint(), g = arrowGeometry(arrow, objects());
    arrow.route = splitSegment(g.route, index, g.start, g.end);commit(before);schedule();
  }
  function removeBend(arrow, index) {
    const g = arrowGeometry(arrow, objects()), route = removeCorner(g.route, index);
    if (!route) { document.querySelector('#canvas-status').textContent = 'An elbow arrow between these ends needs this bend.';return; }
    const before = checkpoint();arrow.route = route;commit(before);schedule();
  }

  // Text on an arrow: one label per arrow, kept as a fraction of the way along the line,
  // so it slides with the line when the arrow or its screens move.
  let editingLabel = null, labelBefore = null;
  function editLabel(arrow, point) {
    if (editingLabel) labelElements.get(editingLabel)?.blur();
    labelBefore = checkpoint();
    if (!arrow.label) arrow.label = { text: '', t: point ? nearestAlong(arrowGeometry(arrow, objects()).samples, point) : .5 };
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

  function render() {
    const all = objects(), targets = selected();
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
    count: () => arrows.length,
    restore(value, ids) { cancel();arrows = readArrows(value);chosen.clear();for (const id of Array.isArray(ids) ? ids : [ids]) if (arrows.some(a => a.id === id)) chosen.add(id);schedule(); },
    get ids() { return arrows.map(a => a.id); },
    get selectedIds() { return [...chosen]; },
    clearSelection() { choose(null); },
    selectRect(box, initial = []) { chosen.clear();for (const id of initial) if (arrows.some(a => a.id === id)) chosen.add(id);if (box) for (const arrow of arrows) if (arrowIntersects(arrow, box, objects())) chosen.add(arrow.id);schedule(); },
    removeSelected,
    cancel,
    setTool,
  };
}
