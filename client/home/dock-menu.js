// The right-click menu of a dock icon: Close, for the window of its app. An icon whose app has no window open has no menu.
import { h, Menu, MenuItem, menuKeys } from '../ui/index.js';

const GAP = 12, MARGIN = 8;

/**
 *   const menus = mountDockMenu({ buttons, isOpen, close })
 *   buttons  Map of app id → its dock button     isOpen(app), close(app)  of the app's window
 *   menus.update()   call whenever a window opens or closes
 */
export function mountDockMenu({ buttons, isOpen, close }) {
  let app = null;
  const item = MenuItem({ icon: 'close', dataset: { action: 'close' } }, 'Close');
  // Closed here, not by the browser: on macOS the menu opens as the button goes down, and the browser's own light dismiss would
  // shut it again as the same button comes up.
  const menu = Menu({ id: 'os-dock-menu', label: 'Window', popover: 'manual' }, item);
  document.body.append(menu);
  const shown = () => menu.matches(':popover-open');
  const hide = () => { if (shown()) menu.hidePopover(); };
  menuKeys(menu, { onEscape: () => { hide(); buttons.get(app)?.focus(); }, onTab: hide });
  document.addEventListener('pointerdown', event => { if (!menu.contains(event.target)) hide(); }, true);
  addEventListener('blur', hide);
  addEventListener('resize', hide);
  item.addEventListener('click', () => { hide(); close(app); });

  /** Above its icon, centred on it, kept on screen. */
  function show(id, button) {
    hide();
    app = id;
    menu.showPopover();
    const anchor = button.getBoundingClientRect(), width = menu.offsetWidth, height = menu.offsetHeight;
    const left = Math.max(MARGIN, Math.min(anchor.left + anchor.width / 2 - width / 2, innerWidth - width - MARGIN));
    Object.assign(menu.style, { left: `${left}px`, top: `${Math.max(MARGIN, anchor.top - GAP - height)}px`, transformOrigin: `${anchor.left + anchor.width / 2 - left}px 100%` });
    item.focus({ preventScroll: true });
  }
  for (const [id, button] of buttons) {
    // The browser's own menu stays away too, with a window or without.
    button.addEventListener('contextmenu', event => { event.preventDefault(); if (isOpen(id)) show(id, button); else hide(); });
  }

  return { update() { if (shown() && !isOpen(app)) hide(); } };
}
