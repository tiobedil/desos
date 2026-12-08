// Placing new frames: after picking pages or components in Add pages, a small card rides at the
// bottom right of the pointer (the page's thumbnail, or the count when there are several) until
// the person clicks the canvas, or, when they dragged rows out of the panel, lets go over it.
// The frames then land with their top left where that happened. Escape, or a click anywhere
// that is not the canvas, puts them back. Moving the canvas does not: the wheel, Space+drag and the
// middle button pan it as always, and so does a plain press that turns into a drag (it is a click,
// and so a placement, only when the pointer is let go close to where it went down).
//
//   const placer = createPlacer({ viewport, thumbnail: id => url, place: (ids, tabId, x, y) => boolean, pan: pointerEvent => void })
//   placer.begin(ids, tabId, { x, y }, dragging)
//   placer.active     true while a card follows the pointer
export const GHOST_OFFSET = 12;
const DRAG_DISTANCE = 4;

export function createPlacer({ viewport, thumbnail, place, pan }) {
  let current = null, pointer = null, press = null;
  addEventListener('pointermove', event => {
    pointer = { x: event.clientX, y: event.clientY };follow();
    if (press && !press.panning && Math.hypot(event.clientX - press.event.clientX, event.clientY - press.event.clientY) >= DRAG_DISTANCE) {
      press.panning = true;pan?.(press.event);
    }
  }, true);

  const ghost = document.createElement('div');
  ghost.className = 'place-ghost';ghost.setAttribute('aria-hidden', 'true');ghost.hidden = true;
  document.body.append(ghost);

  function follow() {
    if (!current || !pointer) return;
    ghost.style.translate = `${pointer.x + GHOST_OFFSET}px ${pointer.y + GHOST_OFFSET}px`;
  }
  // The canvas itself (or what is drawn on it) is under the point, not a toolbar or panel.
  function onCanvas(x, y) {
    const hit = document.elementFromPoint(x, y);
    return !!hit && (hit === viewport || !!hit.closest('#world, #section-nodes'));
  }
  function begin(ids, tabId, at, dragging = false) {
    end();
    current = { ids, tabId, dragging };
    pointer = at ?? pointer ?? { x: innerWidth / 2, y: innerHeight / 2 };
    const url = ids.length === 1 ? thumbnail(ids[0]) : null;
    ghost.replaceChildren();ghost.dataset.count = ids.length > 1 ? 'true' : 'false';
    if (url) {
      const image = document.createElement('img');image.src = url;image.alt = '';image.draggable = false;
      image.addEventListener('error', () => image.remove(), { once: true });
      ghost.append(image);
    } else if (ids.length > 1) ghost.textContent = String(ids.length);
    ghost.hidden = false;follow();
    document.body.toggleAttribute('data-placing', true);
  }
  function end() {
    if (!current) return;
    current = null;press = null;ghost.hidden = true;document.body.removeAttribute('data-placing');
  }
  function drop(x, y) {
    const { ids, tabId } = current;end();
    if (onCanvas(x, y)) place(ids, tabId, x, y);
  }

  addEventListener('pointerdown', event => {
    if (!current || current.dragging) return;
    // Panning the canvas (middle button, or Space held) is the canvas's own and leaves the frames in hand.
    if (event.button === 1 || (event.button === 0 && document.body.hasAttribute('data-space'))) return;
    if (event.button !== 0 || !onCanvas(event.clientX, event.clientY)) { end(); return; }
    // The press belongs to the placer: the canvas below does not also start a marquee or a move. It is a
    // placement once it is let go in place, and a pan if it turns into a drag.
    event.preventDefault();event.stopImmediatePropagation();
    press = { event, panning: false };
  }, true);
  addEventListener('pointerup', event => {
    if (current?.dragging) { drop(event.clientX, event.clientY);return; }
    const pressed = press;press = null;
    if (current && pressed && !pressed.panning && event.button === 0) drop(event.clientX, event.clientY);
  }, true);
  addEventListener('pointercancel', () => { press = null;if (current?.dragging) end(); }, true);
  addEventListener('keydown', event => {
    if (current && event.key === 'Escape') { event.preventDefault();event.stopImmediatePropagation();end(); }
  }, true);
  addEventListener('blur', () => { if (current?.dragging) end(); });

  return { begin, end, get active() { return !!current; } };
}
