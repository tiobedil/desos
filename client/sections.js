import { bounds, snapRect, snapEdges, resizeBox } from './geometry.js';
import { readSections, readParents, ancestors, descendants, sectionAt, SECTION_MAX, SECTION_MIN } from './section-tree.js';
import { TONE_IDS, toneOf, keptColor } from './palette.js';

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const DIRECTIONS = [['nw', 0, 0], ['n', 50, 0], ['ne', 100, 0], ['e', 100, 50], ['se', 100, 100], ['s', 50, 100], ['sw', 0, 100], ['w', 0, 50]];
const DEFAULT_SIZE = { width: 800, height: 500 };
// A section's header strip sits on its top edge, as wide as the section and at least HEADER
// pixels tall in screen space (the same at every zoom), like a screen's header. It holds the
// title with the description under it, and a ... button; it is the only place to grab a
// section and move it. It grows to fit the description, always upward: its bottom edge stays on the section's top.
// The ... button is left out when the section is too narrow on screen to hold it.
export const HEADER = 32;
const MORE_ROOM = 80, FIT_PADDING = 200, FIT_PADDING_TOP = 400, FIT_MS = 240;

/**
 * Sections: containers drawn below what is inside them (see section-tree.js).
 * - targets(): every screen and text as { key, x, y, width, height }.
 * - objectOf(key): the live model of a screen or text, to move it.
 * - gather(box): arrows and decisions inside a box; returns move(dx, dy) for them.
 * - selectedKeys(): screens and texts selected now; carry() leaves those to their own drag.
 */
export function createSections({ snapView = () => undefined, viewport, world, camera, edgePan, extent, saved, savedParents, keys, targets, objectOf, gather, checkpoint, commit, schedule, stopCanvas, clearOthers, rank, drawGuides, setTool, moveWithOthers, selectedKeys, onChange, copyObjects, placeCopies, restoreDocument, headerHeight = () => 0 }) {
  let sections = readSections(saved), parents = {}, tool = 'cursor', drag = null, editing = null, lastPress = null, lastHandle = null, fitMotion = null, liftChanged = false;
  const chosen = new Set(), elements = new Map();
  const layer = document.createElement('div');layer.id = 'section-layer';world.append(layer);
  const nodes = document.createElement('div');nodes.id = 'section-nodes';viewport.append(nodes);
  const frame = document.createElement('div');frame.className = 'section-frame';frame.hidden = true;nodes.append(frame);
  const outlines = document.createElement('div');nodes.append(outlines);
  for (const [direction, x, y] of DIRECTIONS) {
    const handle = document.createElement('button');handle.type = 'button';handle.className = 'handle';handle.dataset.sectionHandle = direction;
    handle.setAttribute('aria-label', `Resize section ${direction}`);handle.style.cssText = `left:${x}%;top:${y}%;cursor:${direction}-resize`;
    if (direction.length === 1) handle.dataset.side = x === 50 ? 'horizontal' : 'vertical';
    frame.append(handle);
  }
  const menu = document.querySelector('#section-menu');
  let menuFor = null;
  const find = id => sections.find(s => s.id === id);
  const selected = () => sections.filter(s => chosen.has(s.id));
  const pointAt = event => ({ x: (event.clientX - camera.x) / camera.scale, y: (event.clientY - camera.y) / camera.scale });
  const keyOf = s => `section:${s.id}`;
  const rectOf = key => key.startsWith('section:') ? find(key.slice(8)) : objectOf(key);
  const status = text => { document.querySelector('#canvas-status').textContent = text; };
  // A section as snapping, measuring and arrows see it: its top is the top of its header, not the top of its body.
  const liftOf = s => (elements.get(s.id)?.lift ?? HEADER) / camera.scale;
  // From the top of its header; `lift` is the header's height, for the gap to be counted from its bottom (see snapRect).
  const headed = s => { const lift = liftOf(s);return { id: s.id, key: keyOf(s), x: s.x, y: s.y - lift, width: s.width, height: s.height + lift, lift }; };
  // The outermost chosen sections: what moves, measures and spaces as one.
  const roots = () => selected().filter(s => !ancestors(keyOf(s), parents).some(id => chosen.has(id)));
  function prune() {
    const valid = new Set([...keys(), ...sections.map(keyOf)]);
    parents = readParents(parents, valid, new Set(sections.map(s => s.id)));
    // A section is only ever inside a larger section that covers it. Layouts saved before that
    // rule can say otherwise; then every section, largest first, settles again from the canvas.
    const wrong = sections.some(s => {
      const parent = find(parents[keyOf(s)]);
      return parent && !(parent.x <= s.x && parent.y <= s.y && parent.x + parent.width >= s.x + s.width && parent.y + parent.height >= s.y + s.height && parent.width * parent.height > s.width * s.height);
    });
    if (wrong) {
      for (const s of sections) delete parents[keyOf(s)];
      for (const s of [...sections].sort((a, b) => b.width * b.height - a.width * a.height)) settle(s);
    }
  }
  parents = savedParents ?? {};prune();

  function choose(section, toggle = false) {
    if (!toggle) { clearOthers();chosen.clear(); }
    if (section) { if (toggle && chosen.has(section.id)) chosen.delete(section.id);else chosen.add(section.id); }
    schedule();
  }

  // ---- Membership ---------------------------------------------------------
  // After a move, each moved thing belongs to the innermost section holding its middle.
  // The parents `moved` would have if dropped where they are now, without changing anything.
  function parentsAfter(moved) {
    const next = { ...parents };
    for (const key of moved) {
      const rect = rectOf(key);if (!rect) continue;
      const skip = new Set(key.startsWith('section:') ? [key.slice(8), ...descendants(key.slice(8), parents).filter(k => k.startsWith('section:')).map(k => k.slice(8))] : []);
      const section = sectionAt(rect, sections, skip, key.startsWith('section:'));
      if (section) next[key] = section.id;else delete next[key];
    }
    return next;
  }
  function adopt(moved) {
    const next = parentsAfter(moved);
    for (const key of Object.keys(parents)) if (!(key in next)) delete parents[key];
    Object.assign(parents, next);
    onChange();
  }
  // Moving layers into a section in the drawer: the section grows to hold them, so the
  // canvas shows what the drawer says. Null takes them out to `outside` (the section the
  // drop row is in, or the top level).
  function place(moved, sectionId) {
    for (const key of moved) {
      if (sectionId && (key === `section:${sectionId}` || ancestors(`section:${sectionId}`, parents).includes(key.slice(8)) && key.startsWith('section:'))) continue;
      if (sectionId) parents[key] = sectionId;else delete parents[key];
    }
    let section = sectionId && find(sectionId);
    while (section) {
      const inside = descendants(section.id, parents).filter(k => parents[k] === section.id).map(rectOf).filter(Boolean);
      if (inside.length) {
        const box = bounds([section, ...inside.map(r => ({ x: r.x - 40, y: r.y - 40, width: r.width + 80, height: r.height + 80 }))]);
        Object.assign(section, { x: Math.max(0, box.x), y: Math.max(liftOf(section), box.y), width: Math.min(box.width, extent.width), height: Math.min(box.height, extent.height) });
      }
      section = find(parents[keyOf(section)]);
    }
    onChange();
  }

  // Something moved inside a section snaps its middle to the section's middle, across and
  // up and down, ahead of any other snap. `snap` is a snapRect result for `box` (where the
  // drag puts it), changed in place; sections in `skip` (the ones moving) do not count.
  function centerSnap(snap, box, tolerance, skip = new Set()) {
    const section = sectionAt(box, sections, skip);if (!section) return snap;
    for (const [axis, size, cross, crossSize] of [['x', 'width', 'y', 'height'], ['y', 'height', 'x', 'width']]) {
      const middle = section[axis] + section[size] / 2;
      if (Math.abs(box[axis] + box[size] / 2 - middle) > tolerance) continue;
      snap[axis] = middle - box[size] / 2;
      snap.guides = snap.guides.filter(g => g.kind === 'gap' ? g.axis !== cross : g.axis !== axis);
      snap.guides.push({ axis, value: middle, from: section[cross], to: section[cross] + section[crossSize], kind: 'align' });
    }
    return snap;
  }

  // ---- Elements -----------------------------------------------------------
  function element(section) {
    let el = elements.get(section.id);
    if (el) return el;
    el = document.createElement('div');el.className = 'section';el.dataset.sectionId = section.id;
    const card = document.createElement('div');card.className = 'section-card';card.dataset.sectionId = section.id;
    const words = document.createElement('div');words.className = 'section-words';
    const title = document.createElement('div');title.className = 'section-title';title.dataset.sectionField = 'title';
    const description = document.createElement('div');description.className = 'section-description';description.dataset.sectionField = 'description';description.dataset.placeholder = 'Add a description';
    const more = document.createElement('button');more.type = 'button';more.className = 'section-more';more.dataset.sectionId = section.id;
    more.setAttribute('aria-label', 'Section options');more.setAttribute('aria-haspopup', 'menu');more.setAttribute('aria-expanded', 'false');more.dataset.tooltip = 'Options';
    more.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="4.5" cy="10" r="1.4"/><circle cx="10" cy="10" r="1.4"/><circle cx="15.5" cy="10" r="1.4"/></svg>';
    more.addEventListener('click', () => openMenu(section.id, more));
    // The header is part of the section on the canvas, so a section drawn over it covers its header too.
    words.append(title, description);card.append(words, more);el.card = card;el.more = more;el.fields = { title, description };el.append(card);layer.append(el);elements.set(section.id, el);
    for (const field of [title, description]) {
      field.addEventListener('keydown', event => {
        if (editing?.field !== field) return;
        event.stopPropagation();
        if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault();field.blur(); }
        if (event.key === 'Escape') { event.preventDefault();editing.cancelled = true;field.blur(); }
      });
      field.addEventListener('input', schedule);
      field.addEventListener('blur', () => finishEdit(field));
    }
    return el;
  }
  function edit(section, name) {
    if (editing) editing.field.blur();
    const field = element(section).card.querySelector(`[data-section-field="${name}"]`);
    editing = { section, name, field, before: checkpoint(), cancelled: false };
    field.contentEditable = 'plaintext-only';field.spellcheck = false;field.textContent = section[name];
    field.focus({ preventScroll: true });getSelection()?.selectAllChildren(field);schedule();
  }
  function finishEdit(field) {
    if (editing?.field !== field) return;
    const { section, name, before, cancelled } = editing;editing = null;
    field.removeAttribute('contenteditable');
    const value = field.innerText.replace(/\s+$/, '').slice(0, name === 'title' ? 200 : 500);
    if (!cancelled && value !== section[name]) { section[name] = name === 'title' ? value.trim() || 'Section' : value;commit(before);onChange(); }
    field.textContent = section[name];schedule();
  }

  // ---- Pointer ------------------------------------------------------------
  function begin(event, kind, extra = {}) {
    fitMotion?.finish();
    stopCanvas();event.preventDefault();event.stopPropagation();viewport.focus({ preventScroll: true });
    drag = { id: event.pointerId, kind, origin: pointAt(event), before: checkpoint(), moved: false, ...extra };
    document.body.dataset.sectionDrag = '';viewport.setPointerCapture(event.pointerId);schedule();
  }
  viewport.addEventListener('pointerdown', event => {
    if (drag || event.button !== 0 || document.body.hasAttribute('data-fullscreen') || document.body.hasAttribute('data-space') || event.target.closest('.section-more')) return;
    if (editing && !editing.field.contains(event.target)) editing.field.blur();
    if (tool === 'section') {
      if (sections.length >= SECTION_MAX) { event.preventDefault();event.stopPropagation();status(`The canvas supports up to ${SECTION_MAX} sections.`);return; }
      const point = pointAt(event);
      begin(event, 'create', { point });return;
    }
    if (tool !== 'cursor') return;
    const handle = event.target.closest('[data-section-handle]');
    if (handle && selected().length === 1) {
      const s = selected()[0], part = handle.dataset.sectionHandle, now = performance.now();
      // A double press on a side or corner pulls just that side (or both sides of the corner) to what the section holds, FIT_PADDING away (FIT_PADDING_TOP at the top, for the section's header and room to breathe).
      // With Option/Alt it hugs the contents on every side.
      if (lastHandle && lastHandle.part === part && lastHandle.id === s.id && now - lastHandle.time < 400) {
        lastHandle = null;event.preventDefault();event.stopPropagation();fitSide(s, event.altKey ? 'nesw' : part);return;
      }
      lastHandle = { part, id: s.id, time: now };
      begin(event, 'resize', { part, section: s, base: { ...s } });return;
    }
    // Only the header grabs a section: a press on its body is the canvas's, for a marquee over what is inside.
    const hit = event.target.closest('.section-card'), section = hit && find(hit.dataset.sectionId);
    if (!section) return;
    const field = event.target.closest('[data-section-field]');
    if (field && editing?.field === field) return;
    const now = performance.now(), again = lastPress && lastPress.id === section.id && now - lastPress.time < 400 && Math.hypot(event.clientX - lastPress.x, event.clientY - lastPress.y) < 6;
    lastPress = again || event.shiftKey ? null : { id: section.id, time: now, x: event.clientX, y: event.clientY };
    if (again && field) { event.preventDefault();event.stopPropagation();choose(section);edit(section, field.dataset.sectionField);return; }
    if (event.shiftKey) { event.preventDefault();event.stopPropagation();choose(section, true);return; }
    if (!chosen.has(section.id)) choose(section);
    // Picked along with screens or texts: the whole selection moves together.
    if (selectedKeys().length) { event.preventDefault();event.stopPropagation();moveWithOthers(event);return; }
    startMove(event);
  }, true);
  // Copies the sections, what is inside them and the arrows and decisions in their area, in
  // place. Called after the drag has taken hold of the originals, so the copies stay behind.
  function copyInPlace(roots) {
    const keys = [...new Set(roots.flatMap(s => [keyOf(s), ...descendants(s.id, parents)]))];
    const inner = keys.filter(key => key.startsWith('section:'));
    if (sections.length + inner.length > SECTION_MAX) return false;
    const map = new Map();
    for (const key of inner) { const copy = { ...structuredClone(find(key.slice(8))), id: crypto.randomUUID() };sections.push(copy);map.set(key, keyOf(copy)); }
    for (const [from, to] of copyObjects(keys.filter(key => !key.startsWith('section:')), roots)) map.set(from, to);
    for (const [from, to] of map) {
      const parent = parents[from];if (!parent) continue;
      parents[to] = map.get(`section:${parent}`)?.slice(8) ?? parent;
    }
    placeCopies?.(map);
    return true;
  }
  // What moves with the chosen sections: them, everything inside them, and the arrows and
  // decisions lying inside them. `exclude` is what another drag already moves.
  function moving(exclude = new Set(), only = null) {
    const roots = only ?? selected().filter(s => !ancestors(keyOf(s), parents).some(id => chosen.has(id)));
    const set = new Set();
    for (const s of roots) { set.add(keyOf(s));for (const key of descendants(s.id, parents)) set.add(key); }
    for (const key of exclude) set.delete(key);
    const items = [...set].map(key => ({ key, rect: rectOf(key) })).filter(i => i.rect).map(i => ({ ...i, x: i.rect.x, y: i.rect.y }));
    return { roots, items, carry: roots.map(s => gather(s)) };
  }
  // After a section is drawn or resized: it finds its parent (the smallest section covering
  // it), takes in what it now fully covers from its own level or above, and lets go of
  // members whose middle is no longer inside it (they go to its parent).
  function settle(section) {
    const key = keyOf(section), own = new Set([section.id, ...descendants(section.id, parents).filter(k => k.startsWith('section:')).map(k => k.slice(8))]);
    const parent = sectionAt(section, sections, own, true);
    if (parent) parents[key] = parent.id;else delete parents[key];
    const inside = r => { const x = r.x + r.width / 2, y = r.y + r.height / 2;return x >= section.x && x <= section.x + section.width && y >= section.y && y <= section.y + section.height; };
    for (const [k, p] of Object.entries(parents)) if (p === section.id && rectOf(k) && !inside(rectOf(k))) { if (parent) parents[k] = parent.id;else delete parents[k]; }
    const covered = r => r.x >= section.x && r.y >= section.y && r.x + r.width <= section.x + section.width && r.y + r.height <= section.y + section.height;
    const levels = new Set([null, ...(parent ? [parent.id, ...ancestors(`section:${parent.id}`, parents)] : [])]);
    for (const t of [...targets(), ...sections.filter(s => s !== section).map(s => ({ key: keyOf(s), ...s }))]) {
      if (t.key.startsWith('section:') && t.width * t.height >= section.width * section.height) continue;
      if (levels.has(parents[t.key] ?? null) && covered(t)) parents[t.key] = section.id;
    }
  }
  // The chosen sections with the header strips above them, in world units.
  const withHeaders = key => {
    const r = rectOf(key);if (!r) return null;
    const lift = key.startsWith('section:') ? (elements.get(key.slice(8))?.lift ?? HEADER) / camera.scale : key.startsWith('screen:') ? headerHeight() : 0;
    return { x: r.x, y: r.y - lift, width: r.width, height: r.height + lift };
  };
  // What a section holds, without the header strips: the hug and wrap padding starts at the top of a screen or section's body, the bottom of its header.
  const bodyOf = key => { const r = rectOf(key);return r && { x: r.x, y: r.y, width: r.width, height: r.height }; };
  function fitSide(section, part) {
    const inside = descendants(section.id, parents).map(bodyOf).filter(Boolean);
    if (!inside.length) return;
    const box = bounds(inside), before = checkpoint();
    let left = section.x, top = section.y, right = section.x + section.width, bottom = section.y + section.height;
    if (part.includes('w')) left = Math.max(0, box.x - FIT_PADDING);
    if (part.includes('e')) right = Math.min(extent.width, box.x + box.width + FIT_PADDING);
    if (part.includes('n')) top = Math.max(0, box.y - FIT_PADDING_TOP);
    if (part.includes('s')) bottom = Math.min(extent.height, box.y + box.height + FIT_PADDING);
    const from = { x: section.x, y: section.y, width: section.width, height: section.height };
    const to = { x: Math.round(left), y: Math.round(top), width: Math.round(Math.max(SECTION_MIN, right - left)), height: Math.round(Math.max(SECTION_MIN, bottom - top)) };
    // The sides glide to their new place (FIT_MS, ease-out); the edit is saved once, at the end.
    fitMotion?.finish();
    const done = () => { fitMotion = null;Object.assign(section, to);commit(before);onChange();schedule(); };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { done();return; }
    const start = performance.now();let frame = 0;
    const step = now => {
      const t = Math.min(1, (now - start) / FIT_MS), k = 1 - (1 - t) ** 5;
      for (const name of ['x', 'y', 'width', 'height']) section[name] = from[name] + (to[name] - from[name]) * k;
      schedule();
      if (t < 1) frame = requestAnimationFrame(step);else done();
    };
    fitMotion = { finish() { cancelAnimationFrame(frame);done(); } };
    frame = requestAnimationFrame(step);
  }
  // Shift+S: the chosen screens, texts and sections (and what is chosen with them) go inside a new section, FIT_PADDING
  // away on every side (FIT_PADDING_TOP at the top), measured from their bodies (a header strip does not count), as the hug double click does.
  function wrapSelection() {
    const keys = [...selectedKeys(), ...roots().map(keyOf)];
    const rects = keys.map(bodyOf).filter(Boolean);
    if (!rects.length) return false;
    if (sections.length >= SECTION_MAX) { status(`The canvas supports up to ${SECTION_MAX} sections.`);return false; }
    const box = bounds(rects), before = checkpoint();
    const left = Math.max(0, box.x - FIT_PADDING), top = box.y - FIT_PADDING_TOP;
    const right = Math.min(extent.width, box.x + box.width + FIT_PADDING), bottom = Math.min(extent.height, box.y + box.height + FIT_PADDING);
    const section = { id: crypto.randomUUID(), x: Math.round(left), y: Math.round(top), width: Math.round(right - left), height: Math.round(bottom - top), title: 'Section', description: '', showTitle: true, showDescription: false };
    sections.push(section);settle(section);
    // Whatever was wrapped is inside it, even where the left or bottom edge cut the padding short.
    for (const key of keys) parents[key] = section.id;
    // Too close to the top for the full room above? The section and what it holds move down instead, so the room is never cut short
    // and the section's header stays on the canvas (it is measured once drawn, for its exact height).
    render();
    const need = Math.ceil(liftOf(section) - section.y - 1e-6);
    if (need > 0) shift(moving(new Set(), [section]), 0, need);
    clearOthers();chosen.clear();chosen.add(section.id);
    commit(before);onChange();schedule();return true;
  }
  function startMove(event) {
    begin(event, 'move', { group: moving() });
  }
  // Option/Alt held while moving leaves a copy of the sections, and all inside them, where they started; letting go takes the copy away again and the sections carry on.
  function syncCopy(want) {
    if (!copyObjects) return;
    if (want && !drag.copied && !drag.copyDenied) {
      const { x, y } = drag.offset ?? { x: 0, y: 0 };
      shift(drag.group, 0, 0);
      if (copyInPlace(drag.group.roots)) { drag.copied = true;onChange(); }
      else { drag.copyDenied = true;status(`The canvas supports up to ${SECTION_MAX} sections.`); }
      shift(drag.group, x, y);
    } else if (!want) {
      drag.copyDenied = false;
      if (drag.copied) {
        // Back to the document as it was when the drag began; the drag itself is kept.
        const current = drag;drag = null;
        restoreDocument(current.before);
        drag = current;drag.copied = false;drag.group = moving();
      }
    }
  }
  function shift(group, dx, dy) {
    for (const item of group.items) { item.rect.x = item.x + dx;item.rect.y = item.y + dy; }
    for (const carry of group.carry) carry(dx, dy);
  }
  function move(event) {
    if (!drag || event.pointerId !== drag.id) return;
    drag.last = event;edgePan?.track(event, move);
    const point = pointAt(event), dx = point.x - drag.origin.x, dy = point.y - drag.origin.y;
    if (!drag.moved && Math.hypot(dx, dy) * camera.scale < 3 && drag.kind !== 'create') return;
    drag.moved = true;
    const tolerance = 6 / camera.scale;
    if (drag.kind === 'move') {
      syncCopy(event.altKey === true);
      // A section counts from the top of its header.
      const { group } = drag, box = bounds(group.items.map(i => { const lift = i.key.startsWith('section:') ? liftOf(i.rect) : 0;return { x: i.x, y: i.y - lift, width: i.rect.width, height: i.rect.height + lift }; }));
      const keysMoving = new Set(group.items.map(i => i.key));
      const others = [...targets(), ...sections.map(headed)].filter(t => !keysMoving.has(t.key));
      // The gap above the moving things is counted from the bottom of the top-most section's header.
      const topLift = Math.max(0, ...group.items.filter(i => i.key.startsWith('section:') && Math.abs(i.y - liftOf(i.rect) - box.y) < 0.5).map(i => liftOf(i.rect)));
      const proposal = { ...box, x: box.x + dx, y: box.y + dy, lift: topLift };
      const snap = centerSnap(snapRect(proposal, others, tolerance, { view: snapView() }), proposal, tolerance, new Set(group.items.filter(i => i.key.startsWith('section:')).map(i => i.key.slice(8))));
      // Every header, the sections' and the frames' inside, stays on the canvas.
      const lowest = Math.max(0, ...group.items.map(i => (i.key.startsWith('section:') ? liftOf(i.rect) : i.key.startsWith('screen:') ? headerHeight() : 0) - (i.y - box.y)));
      const ox = Math.round(clamp(snap.x, 0, extent.width - box.width)) - box.x, oy = Math.round(clamp(snap.y, Math.min(lowest, extent.height - box.height), extent.height - box.height)) - box.y;
      drag.offset = { x: ox, y: oy };shift(group, ox, oy);drawGuides(snap.guides);
    } else if (drag.kind === 'resize') {
      // Shift keeps the aspect ratio, Option/Alt resizes around the middle; both can be held.
      const { base, part, section } = drag, shaped = event.shiftKey || event.altKey;
      const next = resizeBox(base, part, dx, dy, { ratio: !!event.shiftKey, center: !!event.altKey, minWidth: SECTION_MIN, minHeight: SECTION_MIN, maxWidth: extent.width, maxHeight: extent.height });
      next.x = clamp(next.x, 0, extent.width - next.width);next.y = clamp(next.y, liftOf(section), extent.height - next.height);
      const edges = { x: part.includes('e') ? 'max' : part.includes('w') ? 'min' : null, y: part.includes('s') ? 'max' : part.includes('n') ? 'min' : null };
      // The top edge being pulled is the top of the header: snap that, then take the header off again.
      const lift = liftOf(section), withHeader = { ...next, y: next.y - lift, height: next.height + lift };
      const snap = snapEdges(withHeader, edges, shaped ? [] : [...targets(), ...sections.filter(s => s !== section).map(headed)], tolerance, { view: snapView() });
      if (snap.width >= SECTION_MIN && snap.height - lift >= SECTION_MIN) Object.assign(next, { x: snap.x, y: snap.y + lift, width: snap.width, height: snap.height - lift });
      Object.assign(section, { x: Math.round(next.x), y: Math.round(next.y), width: Math.round(next.width), height: Math.round(next.height) });
      drawGuides(snap.guides);
    } else if (drag.kind === 'create') {
      const a = drag.point;
      drag.rect = { x: Math.round(clamp(Math.min(a.x, point.x), 0, extent.width)), y: Math.round(clamp(Math.min(a.y, point.y), HEADER / camera.scale, extent.height)) };
      drag.rect.width = Math.round(Math.min(Math.abs(point.x - a.x), extent.width - drag.rect.x));drag.rect.height = Math.round(Math.min(Math.abs(point.y - a.y), extent.height - drag.rect.y));
    }
    schedule();
  }
  function release() {
    const previous = drag;drag = null;edgePan?.stop();drawGuides([]);
    if (viewport.hasPointerCapture(previous.id)) viewport.releasePointerCapture(previous.id);
    delete document.body.dataset.sectionDrag;return previous;
  }
  function finish(event) {
    if (!drag || event.pointerId !== drag.id) return;
    move(event);const previous = release();
    if (previous.kind === 'create') {
      // A click puts down a section of the default size; a drag draws its size.
      let rect = previous.rect;
      if (!rect || rect.width * camera.scale < 8 || rect.height * camera.scale < 8) {
        rect = { x: Math.round(clamp(previous.point.x, 0, extent.width - DEFAULT_SIZE.width)), y: Math.round(clamp(previous.point.y, HEADER / camera.scale, extent.height - DEFAULT_SIZE.height)), ...DEFAULT_SIZE };
      }
      rect.width = Math.max(SECTION_MIN, rect.width);rect.height = Math.max(SECTION_MIN, rect.height);
      const section = { id: crypto.randomUUID(), ...rect, title: 'Section', description: '', showTitle: true, showDescription: false };
      sections.push(section);settle(section);
      clearOthers();chosen.clear();chosen.add(section.id);setTool('cursor');
      commit(previous.before);onChange();schedule();return;
    }
    if (!previous.moved) { schedule();return; }
    if (previous.kind === 'move') adopt(previous.group.roots.map(keyOf));
    if (previous.kind === 'resize') { settle(previous.section);onChange(); }
    commit(previous.before);schedule();
  }
  function cancel() {
    if (!drag) return false;
    const previous = release();
    if (previous.kind === 'move') shift(previous.group, 0, 0);
    if (previous.copied) restoreDocument(previous.before);
    if (previous.kind === 'resize') Object.assign(previous.section, previous.base);
    schedule();return true;
  }
  window.addEventListener('pointermove', move);window.addEventListener('pointerup', finish);window.addEventListener('pointercancel', cancel);
  // Shift and Option/Alt change a resize, and Option/Alt a move, the moment they are pressed or let go.
  const reshape = event => {
    if (!['Shift', 'Alt'].includes(event.key) || !drag?.last || !(drag.kind === 'resize' || (drag.kind === 'move' && event.key === 'Alt'))) return false;
    move({ pointerId: drag.id, clientX: drag.last.clientX, clientY: drag.last.clientY, shiftKey: event.shiftKey, altKey: event.altKey });return true;
  };
  window.addEventListener('keyup', reshape);
  window.addEventListener('keydown', event => {
    if (document.body.hasAttribute('data-fullscreen') || document.querySelector('dialog[open]') || event.target.closest?.('input,textarea,select,[contenteditable],.icon-options')) return;
    if (event.key === 'Escape') { if (!cancel()) { chosen.clear();schedule(); } return; }
    if (reshape(event)) return;
    if (event.key.toLowerCase() === 's' && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) setTool('section');
  });
  document.addEventListener('tio-canvas:tool', event => { tool = event.detail;if (tool !== 'cursor') chosen.clear();schedule(); });
  // The ... menu: show or hide the title and the description of the section it was opened from.
  const paintToggle = (item, on) => { item.setAttribute('aria-checked', String(on));item.querySelector('.ui-switch').setAttribute('aria-checked', String(on)); };
  function openMenu(id, button) {
    const section = find(id);if (!section) return;
    if (menuFor === id && menu.matches(':popover-open')) { menu.hidePopover();return; }
    // A press on the same ... button already closed the menu (light dismiss, whose toggle event
    // may still be on its way): leave it closed.
    if (menuFor === id || (closed?.id === id && performance.now() - closed.time < 500)) { closed = null;menuFor = null;syncMores();return; }
    menuFor = id;
    for (const item of menu.querySelectorAll('[data-section-toggle]')) paintToggle(item, section[item.dataset.sectionToggle]);
    paintColors(section);
    menu.showPopover();syncMores();
    const r = button.getBoundingClientRect();
    Object.assign(menu.style, { position: 'fixed', margin: '0', left: `${Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, r.right - menu.offsetWidth))}px`, top: `${r.bottom + 4}px` });
  }
  // Only the ... button of the section the open menu belongs to looks pressed. The close of a
  // menu that another ... button reopened arrives after the reopen, so it is checked, not trusted.
  const syncMores = () => { const open = menu.matches(':popover-open');for (const [id, el] of elements) el.more.setAttribute('aria-expanded', String(open && id === menuFor)); };
  let closed = null;
  menu.addEventListener('toggle', event => { if (event.newState === 'closed' && !menu.matches(':popover-open')) { closed = { id: menuFor, time: performance.now() };menuFor = null; } syncMores(); });
  const paintColors = section => { for (const swatch of menu.querySelectorAll('[data-section-color]')) swatch.setAttribute('aria-checked', String(swatch.dataset.sectionColor === toneOf(section.color))); };
  // Left and Right walk the row of colours (Up and Down walk the whole menu).
  menu.querySelector('.section-colors')?.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    const swatches = [...event.currentTarget.children], at = swatches.indexOf(document.activeElement);if (at < 0) return;
    event.preventDefault();event.stopPropagation();swatches[(at + (event.key === 'ArrowRight' ? 1 : -1) + swatches.length) % swatches.length].focus();
  });
  menu.addEventListener('click', event => {
    const swatch = event.target.closest('[data-section-color]');
    if (swatch) {
      const section = menuFor && find(menuFor);
      if (section && TONE_IDS.includes(swatch.dataset.sectionColor) && toneOf(section.color) !== swatch.dataset.sectionColor) {
        const before = checkpoint();
        delete section.color;Object.assign(section, keptColor(swatch.dataset.sectionColor));
        paintColors(section);commit(before);onChange();schedule();
      }
      return;
    }
    const item = event.target.closest('[data-section-toggle]'), section = menuFor && find(menuFor);if (!item || !section) return;
    const name = item.dataset.sectionToggle, before = checkpoint();
    section[name] = !section[name];paintToggle(item, section[name]);
    commit(before);schedule();
  });

  // ---- Render -------------------------------------------------------------
  // A web font arriving changes how tall a header's words are: measure every header again.
  document.fonts?.addEventListener('loadingdone', () => { for (const el of elements.values()) el.liftKey = null;schedule(); });
  const screenRect = r => ({ left: camera.x + r.x * camera.scale, top: camera.y + r.y * camera.scale, width: r.width * camera.scale, height: r.height * camera.scale });
  function render() {
    layer.style.setProperty('--canvas-zoom', camera.scale);
    for (const [id, el] of elements) if (!find(id)) { el.remove();el.card.remove();elements.delete(id); }
    const measure = [];
    for (const section of sections) {
      const el = element(section), card = el.card, { title, description } = el.fields;
      Object.assign(el.style, { left: `${section.x}px`, top: `${section.y}px`, width: `${section.width}px`, height: `${section.height}px`, zIndex: String(rank(keyOf(section))) });
      el.toggleAttribute('data-selected', chosen.has(section.id));
      el.dataset.tint = toneOf(section.color);
      const editingTitle = editing?.section === section && editing.name === 'title', editingDescription = editing?.section === section && editing.name === 'description';
      if (!editingTitle && title.textContent !== section.title) title.textContent = section.title;
      if (!editingDescription && description.textContent !== section.description) description.textContent = section.description;
      title.hidden = !section.showTitle && !editingTitle;
      // An empty description only shows, as a prompt, on a selected section.
      description.hidden = !editingDescription && (!section.showDescription || (!section.description && !chosen.has(section.id)));
      // Empty, it is a prompt on the title's line (kept there while it is being typed in).
      if (!editingDescription) description.toggleAttribute('data-inline', !section.description);
      const width = section.width * camera.scale;
      // Inside the section (scaled with the canvas), it is scaled back to keep its size on screen.
      Object.assign(card.style, { left: '0px', width: `${width}px`, transform: `scale(${1 / camera.scale})` });
      card.toggleAttribute('data-selected', chosen.has(section.id));
      el.more.hidden = width < MORE_ROOM;
      // The header's bottom edge stays on the section's top edge (CSS, `bottom: 100%`), so a taller header grows upward;
      // `lift` is its exact height on screen, for the outline and everything that measures from the header's top. It is
      // measured again only when what decides it changes (its width on screen, its words, what shows, typing in it), and
      // after every section is written, so one layout serves them all instead of one per section on every frame.
      const key = `${width}|${section.title}|${section.description}|${title.hidden}|${description.hidden}|${!section.description}|${el.more.hidden}`;
      if (editingTitle || editingDescription || el.liftKey !== key) { el.liftKey = key;measure.push(el); }
      el.outline = [width, section.height * camera.scale];
    }
    for (const el of measure) {
      const measured = el.card.getBoundingClientRect().height || HEADER;
      if (Math.abs(measured - (el.lift ?? HEADER)) > 0.5) liftChanged = true;
      el.lift = measured;
    }
    for (const section of sections) {
      const el = elements.get(section.id), [width, height] = el.outline, lift = el.lift ?? HEADER;
      const outline = `${width}|${height}|${lift}`;if (el.paintedOutline === outline) continue;el.paintedOutline = outline;
      el.style.setProperty('--outline-w', `${width}px`);el.style.setProperty('--outline-h', `${height + lift}px`);el.style.setProperty('--outline-lift', `${lift}px`);
    }
    const list = selected(), single = list.length === 1 && !selectedKeys().length;
    frame.hidden = !single;
    // The selection outline takes in the header.
    const liftOf = s => elements.get(s.id)?.lift ?? HEADER;
    if (single) { const r = screenRect(list[0]), lift = liftOf(list[0]);Object.assign(frame.style, { left: `${r.left}px`, top: `${r.top - lift}px`, width: `${r.width}px`, height: `${r.height + lift}px` }); }
    const ghost = drag?.kind === 'create' && drag.rect ? [drag.rect] : [];
    outlines.replaceChildren(...[...(single ? [] : list), ...ghost].map(s => {
      const r = screenRect(s), box = document.createElement('div'), lift = s === drag?.rect ? 0 : liftOf(s);box.className = 'section-outline';
      Object.assign(box.style, { left: `${r.left}px`, top: `${r.top - lift}px`, width: `${r.width}px`, height: `${r.height + lift}px` });return box;
    }));
    if (menuFor && !find(menuFor)) menu.hidePopover?.();
  }
  // Deleting a section keeps what was inside it, one level up.
  function removeSelected() {
    if (!chosen.size) return;
    for (const id of chosen) {
      const up = parents[`section:${id}`];
      for (const [key, parent] of Object.entries(parents)) if (parent === id) { if (up && !chosen.has(up)) parents[key] = up;else delete parents[key]; }
    }
    sections = sections.filter(s => !chosen.has(s.id));chosen.clear();prune();onChange();schedule();
  }
  return {
    render, cancel, removeSelected, adopt, place, prune, wrapSelection,
    centerSnap: (snap, box, tolerance) => centerSnap(snap, box, tolerance, new Set(chosen)),
    parentOf: key => parents[key] ?? null,
    get parents() { return parents; },
    capture: () => ({ sections: structuredClone(sections), parents: { ...parents } }),
    restore(value, ids = []) {
      if (drag) release();if (editing) { editing.field.removeAttribute('contenteditable');editing = null; }
      sections = readSections(value?.sections);parents = { ...(value?.parents ?? {}) };prune();
      chosen.clear();for (const id of ids) if (find(id)) chosen.add(id);schedule();
    },
    // Deleting a section deletes what is in it: this chooses the sections inside the chosen ones
    // and hands back the other layers inside them and the chosen sections' areas (for arrows).
    chooseContents() {
      const roots = selected().filter(s => !ancestors(keyOf(s), parents).some(id => chosen.has(id)));
      const keys = roots.flatMap(s => descendants(s.id, parents));
      for (const key of keys) if (key.startsWith('section:')) chosen.add(key.slice(8));
      return { keys: keys.filter(key => !key.startsWith('section:')), boxes: roots.map(s => ({ x: s.x, y: s.y, width: s.width, height: s.height })) };
    },
    // The chosen sections (outermost only) with their header strips, in world units.
    selectionBox() {
      const roots = moving(new Set(selectedKeys())).roots;
      return roots.length ? bounds(roots.map(s => withHeaders(keyOf(s)))) : null;
    },
    // Cmd/Ctrl+D: as Option/Alt-dragging the header, a copy stays where the sections are and
    // the chosen ones, with all inside them, move by `offset` and stay chosen.
    duplicateSelected(offset) {
      const group = moving(new Set(selectedKeys()));
      if (!group.roots.length || !copyObjects || !copyInPlace(group.roots)) return false;
      shift(group, offset.x, offset.y);adopt(group.roots.map(keyOf));onChange();schedule();return true;
    },
    // Selected sections, and what is inside them, go along with a drag of screens and texts.
    carry(dx, dy) {
      if (!dx && !dy || !chosen.size) return;
      const group = moving(new Set(selectedKeys()));
      for (const item of group.items) { item.rect.x += dx;item.rect.y += dy; }
      for (const carry of group.carry) carry(dx, dy);
      schedule();
    },
    count: () => sections.length,
    contains: key => Boolean(parents[key]),
    // True once after a header measured a different height than before (its own height is part of how high it may sit).
    consumeLiftChange: () => { const changed = liftChanged;liftChanged = false;return changed; },
    // A section's header, and a frame's, stay on the canvas: each outermost section, with all it holds, moves down just enough for its own header and its frames' headers (`frameTop` tall).
    keepBelowTop(frameTop) {
      let moved = false;
      for (const section of sections.filter(s => !parents[keyOf(s)])) {
        const group = moving(new Set(), [section]);
        let need = 0;
        for (const item of group.items) {
          const limit = item.key.startsWith('section:') ? liftOf(find(item.key.slice(8))) : item.key.startsWith('screen:') ? frameTop : 0;
          need = Math.max(need, limit - item.y);
        }
        need = Math.ceil(need - 1e-6);
        if (need > 0) { shift(group, 0, need);moved = true; }
      }
      if (moved) { onChange();schedule(); }
      return moved;
    },
    objects: () => sections,
    // Every section, and the chosen ones, from the top of their headers.
    headed: () => sections.map(headed),
    // Every section that is not moving with the chosen things (the chosen sections and what is inside them are), from the top of their headers: what a dragged frame or text snaps to.
    parentsAfter,
    // The keys of everything a drag of the chosen sections carries (them and what is inside), when sections are chosen.
    carriedKeys: () => chosen.size ? new Set(moving(new Set(selectedKeys())).items.map(i => i.key)) : new Set(),
    headedStill: () => { const going = new Set(moving(new Set(selectedKeys())).items.map(i => i.key));return sections.filter(s => !going.has(keyOf(s)) && !chosen.has(s.id)).map(headed); },
    headedSelected: () => roots().map(headed),
    // The chosen sections as they are (from the bottom of the header, like a screen), for gaps and alignment.
    selectedRects: () => roots().map(({ id, x, y, width, height }) => ({ id, x, y, width, height })),
    // For fitting the view: each section with the height of its header in screen pixels (a header keeps its size on screen, so its height in the canvas depends on the zoom the view ends up at).
    fitTargets: all => (all ? sections : selected()).map(model => ({ model, lift: elements.get(model.id)?.lift ?? HEADER })),
    // Moves chosen sections, each with what is inside it, by its own offset: [{ id, dx, dy }].
    shiftBy(moves) {
      const done = [];
      for (const { id, dx, dy } of moves) {
        const section = find(id);if (!section || (!dx && !dy)) continue;
        shift(moving(new Set(selectedKeys()), [section]), dx, dy);done.push(section);
      }
      if (!done.length) return;
      adopt(done.map(keyOf));onChange();schedule();
    },
    get ids() { return sections.map(s => s.id); },
    get selectedIds() { return [...chosen]; },
    titleOf: id => find(id)?.title,
    rename(id, value) { const s = find(id), next = value.trim().slice(0, 200) || 'Section';if (!s || s.title === next) return false;s.title = next;return true; },
    find,
    clearSelection() { if (chosen.size) { chosen.clear();schedule(); } },
    select(ids) { chosen.clear();for (const id of ids) if (find(id)) chosen.add(id);schedule(); },
    selectAll() { for (const s of sections) chosen.add(s.id);schedule(); },
    // A marquee takes a section when it touches its header, or its body without touching anything the section holds.
    // Touching what it holds (a frame, a text, a section inside) picks those instead, until the header is touched too.
    // A section the marquee started in is never taken: a marquee drawn inside a section picks what that section holds.
    selectRect(box, initial = [], start = null) {
      chosen.clear();for (const id of initial) if (find(id)) chosen.add(id);
      const touches = r => r && box.x <= r.x + r.width && box.x + box.width >= r.x && box.y <= r.y + r.height && box.y + box.height >= r.y;
      if (box) for (const s of sections) {
        const top = s.y - (elements.get(s.id)?.lift ?? HEADER) / camera.scale;
        if (start && start.x >= s.x && start.x <= s.x + s.width && start.y >= top && start.y <= s.y + s.height) continue;
        if (touches({ x: s.x, y: top, width: s.width, height: s.y - top })) { chosen.add(s.id); continue; }
        if (!touches(s)) continue;
        const holds = descendants(s.id, parents).some(key => touches(key.startsWith('section:') ? withHeaders(key) : bodyOf(key)));
        if (!holds) chosen.add(s.id);
      }
      schedule();
    },
  };
}
