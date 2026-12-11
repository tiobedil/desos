import { h } from './ui/index.js';

// The sections of the top left panel (Boards, Layers, Arrows) share its height. By default CSS shares it: each open section gets an
// equal part, and a section whose content is shorter than its part takes only what it needs (the rest goes to the others).
// A line between two open sections can be dragged. From then on every open section keeps the height it has (`sizes`, in px)
// until the line is double clicked, which hands the sharing back to CSS; the last open section is the exception, it always takes the
// rest of the height. A closed section is just its heading either way.
const ORDER = ['boards', 'layers', 'arrows'];
const MIN_BODY = 46;
const STEP = 16;

export function createSectionSplit({ root, sizes = null, onChange, glide = change => change() }) {
  const els = Object.fromEntries(ORDER.map(name => [name, root.querySelector(`[data-section="${name}"]`)]));
  const valid = value => Number.isFinite(value) && value > 0 && value < 10000;
  let manual = sizes && typeof sizes === 'object' && ORDER.some(name => valid(sizes[name])) ? Object.fromEntries(ORDER.filter(name => valid(sizes[name])).map(name => [name, sizes[name]])) : null;
  const isOpen = name => !els[name].hidden && !els[name].hasAttribute('data-folded');
  const above = name => ORDER.slice(0, ORDER.indexOf(name)).reverse().find(isOpen);
  const headHeight = name => (els[name].querySelector('.layer-heading-row')?.offsetHeight ?? 0) + 1;
  const handles = {};
  const stands = name => name === 'layers' && !els.layers.hidden && !isOpen('arrows');

  function apply() {
    root.toggleAttribute('data-manual', !!manual);
    // The last open section takes whatever the others leave, so the panel is always full and a section that grows (rows opened) is never cut off.
    // Arrows sits at the bottom edge with a height of its own (260px in CSS, then the one that was dragged), so it takes the rest only when
    // it is the one open section. Otherwise the section above it does: the room between them (a short list does not fill its part) goes to
    // that section, so the top of Arrows stays where it is when a drag starts and follows the pointer after.
    // A closed section under it (Layers, under Boards) stops it: the closed section's heading stays where the line was dragged, right under
    // the open one, and the room that is left goes below it (Arrows is pinned to the bottom edge), instead of the open section filling it.
    const main = ['boards', 'layers'], lastOpen = [...main].reverse().find(isOpen);
    const stopped = lastOpen && main.slice(main.indexOf(lastOpen) + 1).some(name => !els[name].hidden && !isOpen(name));
    const last = (lastOpen && !stopped ? lastOpen : undefined) ?? (manual && valid(manual.arrows) && isOpen('arrows') ? 'arrows' : undefined);
    for (const name of ORDER) {
      const el = els[name];
      if (!manual) { el.style.flex = ''; el.style.maxHeight = ''; continue; }
      if (!isOpen(name)) { el.style.flex = '0 0 auto'; el.style.maxHeight = ''; }
      else if (name === last) { el.style.flex = '1 1 0'; el.style.maxHeight = 'none'; }
      else if (valid(manual[name])) { el.style.flex = `0 1 ${manual[name]}px`; el.style.maxHeight = 'none'; }
      else { el.style.flex = ''; el.style.maxHeight = ''; }
    }
  }
  function refresh() {
    for (const name of ORDER.slice(1)) {
      // A closed Layers under an open Boards keeps its line, so Boards can still be resized (Arrows is closed too: when it is open, its own line sits here).
      const upper = above(name), hide = !(upper && (isOpen(name) || stands(name)));
      if (handles[name].hidden !== hide) handles[name].hidden = hide;
      // The line sits where the open section above ends: with a closed section between the two, that is the top of the closed one (just its heading), not below it.
      const host = upper ? els[ORDER.slice(ORDER.indexOf(upper) + 1).find(other => !els[other].hidden)] : els[name];
      if (host && handles[name].parentElement !== host) host.prepend(handles[name]);
    }
    apply();
  }

  // Start a resize between `name` and the open section above it: every open section is fixed at its height now, so only these two move.
  function begin(name) {
    const upper = above(name);
    const solo = !isOpen(name);
    if (!upper || (solo && !stands(name))) return null;
    manual = { ...(manual ?? {}) };
    for (const n of ORDER) if (isOpen(n)) manual[n] = els[n].getBoundingClientRect().height;
    apply();
    // The section that takes the rest may be taller than it was measured (it has the room that was free above Arrows now).
    for (const n of ORDER) if (isOpen(n)) manual[n] = els[n].getBoundingClientRect().height;
    const top = manual[upper];
    // Under a closed section only the open one above moves: the closed heading follows its bottom edge, and the room it can grow into is what is free below.
    if (solo) {
      const free = Math.max(0, root.getBoundingClientRect().height - ORDER.reduce((sum, n) => sum + (els[n].hidden ? 0 : els[n].getBoundingClientRect().height), 0));
      return { upper, name, solo, top, bottom: 0, low: headHeight(upper) + MIN_BODY - top, high: free };
    }
    const bottom = manual[name];
    return { upper, name, top, bottom, low: headHeight(upper) + MIN_BODY - top, high: bottom - headHeight(name) - MIN_BODY };
  }
  const move = (job, delta) => {
    const d = Math.min(Math.max(delta, job.low), Math.max(job.low, job.high));
    manual[job.upper] = job.top + d; if (!job.solo) manual[job.name] = job.bottom - d; apply();
  };
  const commit = () => onChange?.(manual ? { ...manual } : null);
  // Back to equal shares: `glide` lets the sections move to their new heights instead of jumping.
  const reset = () => { glide(() => { manual = null; apply(); }); commit(); };

  for (const name of ORDER.slice(1)) {
    const handle = handles[name] = h('div', { class: 'layers-split', role: 'separator', 'aria-orientation': 'horizontal', 'aria-label': 'Resize sections', tabindex: '0', hidden: true });
    els[name].prepend(handle);
    handle.addEventListener('pointerdown', event => {
      if (event.button !== 0 || event.detail > 1) return;
      const job = begin(name);
      if (!job) return;
      event.preventDefault(); event.stopPropagation();
      handle.setPointerCapture(event.pointerId);
      handle.dataset.resizing = ''; document.body.dataset.layersSplit = '';
      const y0 = event.clientY;
      const onMove = e => move(job, e.clientY - y0);
      const done = () => {
        handle.removeEventListener('pointermove', onMove);
        delete handle.dataset.resizing; delete document.body.dataset.layersSplit; commit();
      };
      handle.addEventListener('pointermove', onMove);
      handle.addEventListener('lostpointercapture', done, { once: true });
    });
    handle.addEventListener('dblclick', event => { event.preventDefault(); reset(); });
    handle.addEventListener('keydown', event => {
      const sign = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
      if (event.key === 'Escape' || event.key === 'Home') { if (manual) { event.preventDefault(); reset(); } return; }
      if (!sign) return;
      event.preventDefault();
      const job = begin(name);
      if (job) { move(job, sign * STEP); commit(); }
    });
  }

  // Sections open, close, appear and go away from several places: look at the attributes instead of being told.
  new MutationObserver(records => { if (records.some(record => record.target.classList?.contains('layers-section'))) refresh(); }).observe(root, { subtree: true, attributes: true, attributeFilter: ['hidden', 'data-folded'] });
  refresh();
  return { refresh, reset };
}
