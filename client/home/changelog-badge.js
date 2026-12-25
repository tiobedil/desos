// What a person has not seen of the product change log, and the count of it on the app's dock icon while its window is closed.
// The record { day, ids, opened } is kept in this browser: the changes there were when the window was last closed (`opened`), or,
// before it was ever opened, when the home screen first found some. A change whose id is not in it is new. An empty log records
// nothing, so a person's first visit is never greeted with everything there is.
import { call, ApiError, API } from '../canvas-api.js';
import { badgeText, localToday, unseenIds } from '../product-changelog-model.js';

const EVERY = 4000;

export function seenRecord(storageKey) {
  const key = `${storageKey}:product-changelog-seen`;
  return {
    key,
    read() { try { const value = JSON.parse(localStorage.getItem(key)); return Array.isArray(value?.ids) ? value : null; } catch { return null; } },
    write(ids, opened) { try { localStorage.setItem(key, JSON.stringify({ day: localToday(), ids, opened })); } catch { /* private mode: nothing is kept */ } },
  };
}

/**
 *   const badge = watchNewChanges({ storageKey, button, isOpen })
 *   button   the app's dock icon     isOpen()  whether its window is open: the list is in view then, so there is no count
 *   badge.update()   call whenever a window opens or closes
 */
export function watchNewChanges({ storageKey, button, isOpen }) {
  const record = seenRecord(storageKey);
  const name = button.getAttribute('aria-label'), tooltip = button.dataset.tooltip;
  const badge = document.createElement('span');
  badge.className = 'os-dock-new';
  badge.hidden = true;
  badge.setAttribute('aria-hidden', 'true');
  button.append(badge);
  let ids = null, stamp = '', connected = true, timer = 0;

  function update() {
    const seen = record.read();
    if (!seen && ids?.length) record.write(ids, false);
    const count = seen && ids && !isOpen() ? unseenIds(ids.map(id => ({ id })), seen).size : 0;
    badge.hidden = !count;
    badge.textContent = count ? badgeText(count) : '';
    const label = count ? `${name}, ${count} new ${count === 1 ? 'change' : 'changes'}` : '';
    button.setAttribute('aria-label', label || name);
    button.dataset.tooltip = label || tooltip;
  }
  // Only the ids are asked for, and only sent when the log changed since the last look.
  async function look() {
    if (document.hidden || !connected) return;
    try {
      const found = await call('GET', `${API}/product-changelog/ids?stamp=${encodeURIComponent(stamp)}`);
      if (!found.ids) return;
      ids = found.ids; stamp = found.stamp;
      update();
    } catch (error) {
      // A published copy has no change log to read; anything else is tried again at the next look.
      if (error instanceof ApiError && error.unavailable) { connected = false; clearInterval(timer); }
    }
  }
  timer = setInterval(look, EVERY);
  document.addEventListener('visibilitychange', look);
  // Seen in another tab is seen here too.
  addEventListener('storage', event => { if (event.key === record.key) update(); });
  look();
  return { update };
}
