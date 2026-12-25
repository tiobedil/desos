// When a frame's page may start loading. A page of this origin runs on the canvas's own thread, so pages that start
// together hold up a pan or a zoom: they start one at a time, and only once the view has held still for a moment.
// A page that never says it is ready gives up its turn after `hold`, so it cannot keep the others waiting.
export function createLoadQueue({ redraw, settle = 250, hold = 4000, now = () => performance.now(), later = (run, ms) => setTimeout(run, ms), cancel = id => clearTimeout(id) }) {
  let view = null, movedAt = -Infinity, holder = null, until = 0, timer = null;
  const wake = ms => { cancel(timer); timer = later(redraw, ms + 20); };
  return {
    /** Called on every paint, before asking. A view that changed since the last one, or a drag in progress, is moving. */
    look(next, dragging = false) {
      if (dragging || (view !== null && next !== view)) movedAt = now();
      view = next;
    },
    /** True once the view has held still; otherwise false, and a paint is asked for when it will have. */
    still() {
      const left = movedAt + settle - now();
      if (left <= 0) return true;
      wake(left);
      return false;
    },
    /** True when no page holds the turn; otherwise false, and a paint is asked for when the holder runs out of time. */
    free() {
      if (holder === null) return true;
      const left = until - now();
      if (left <= 0) { holder = null; return true; }
      wake(left);
      return false;
    },
    take(item) { holder = item; until = now() + hold; },
    /** `item` is ready or gone. Only the holder ends the turn: a page that ran out of time no longer has it. */
    done(item) {
      if (holder !== item) return;
      holder = null;
      redraw();
    },
  };
}
