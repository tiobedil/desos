// Edge panning: while something is being dragged and the pointer comes near an edge of
// the window, the canvas pans that way, faster the closer the pointer gets (and at full
// speed past the edge). After each step the drag is replayed with the same pointer, so
// whatever is held keeps up with the pointer.
//
// It only starts once the pointer has been away from the edges during the drag, so
// grabbing something that already sits by an edge does not set the canvas moving.

export const EDGE_ZONE = 72, EDGE_SPEED = 1600;

/** How fast to pan, in pixels per second, for a pointer at (x, y) in a width × height window. */
export function edgeVelocity(x, y, width, height, zone = EDGE_ZONE, speed = EDGE_SPEED) {
  const pull = distance => { const t = Math.min(1, Math.max(0, (zone - distance) / zone));return speed * t * t; };
  return { x: pull(x) - pull(width - x), y: pull(y) - pull(height - y) };
}

/**
 * camera: { x, y } to move. limit(): keep the camera inside the workspace, after a step.
 * Each drag calls track(event, replay) on every pointer move and stop() when it ends.
 */
export function createEdgePan({ camera, limit, schedule }) {
  let active = null, frame = 0, last = 0;
  function tick(now) {
    frame = 0;
    if (!active) return;
    const seconds = last ? Math.min(.05, (now - last) / 1000) : 0;last = now;
    const v = edgeVelocity(active.x, active.y, innerWidth, innerHeight);
    if (active.armed && (v.x || v.y) && seconds) {
      const before = { x: camera.x, y: camera.y };
      camera.x += v.x * seconds;camera.y += v.y * seconds;limit();
      if (camera.x !== before.x || camera.y !== before.y) { active.replay(active.event);schedule(); }
    }
    frame = requestAnimationFrame(tick);
  }
  return {
    track(event, replay) {
      const v = edgeVelocity(event.clientX, event.clientY, innerWidth, innerHeight);
      active = { x: event.clientX, y: event.clientY, event, replay, armed: active?.armed || (!v.x && !v.y) };
      if (!frame) { last = 0;frame = requestAnimationFrame(tick); }
    },
    stop() { active = null;if (frame) cancelAnimationFrame(frame);frame = 0; },
  };
}
