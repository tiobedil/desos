// What a dock icon does with the windows of its app: a count when more than one is open, the list of them on hover (click one
// to bring it to the front), and a right-click menu that closes the window, or all of them. The grouping is in windows-model.js.
import { h, Button, Menu, MenuItem, menuKeys, closeMenu } from '../ui/index.js';
import { dockGroups, dockCloseLabel } from './windows-model.js';

const SHOW_DELAY = 150;   // a pass over the dock does not open a list
const AGAIN_DELAY = 600;  // after leaving the list towards its icon: only a pause on the icon opens it again
const HIDE_DELAY = 200;   // time to cross the gap between the icon and its list
const GAP = 12, MARGIN = 8;

/**
 *   const dock = mountDockWindows({ buttons, appOf, titleOf, front, focus, close })
 *   buttons  Map of app id → its dock button        appOf(windowId)  the app id whose icon the window belongs to
 *   dock.update(openIds, frontId)   call whenever a window opens, closes or comes to the front
 */
export function mountDockWindows({ buttons, appOf, titleOf, front, focus, close }) {
  let groups = new Map(), listApp = null, showTimer = 0, hideTimer = 0, dismissed = null;
  const closeLabel = h('span', {}, 'Close');
  const closeItem = MenuItem({ icon: 'close', dataset: { action: 'close' } }, closeLabel);
  const contextMenu = Menu({ id: 'os-dock-menu', label: 'Window' }, closeItem);
  const list = Menu({ id: 'os-dock-windows', label: 'Open windows', popover: 'manual', className: 'os-dock-list' });
  document.body.append(contextMenu, list);
  menuKeys(contextMenu, { onEscape: () => closeMenu(contextMenu) });

  const countOf = app => groups.get(app)?.length ?? 0;
  const menuOpen = () => contextMenu.matches(':popover-open');
  /** Above its icon, centred on it, kept on screen. */
  function placeAbove(popover, button) {
    popover.showPopover();
    reposition(popover, button);
  }
  function reposition(popover, button) {
    const anchor = button.getBoundingClientRect(), width = popover.offsetWidth, height = popover.offsetHeight;
    const left = Math.max(MARGIN, Math.min(anchor.left + anchor.width / 2 - width / 2, innerWidth - width - MARGIN));
    popover.style.left = `${left}px`;
    popover.style.top = `${Math.max(MARGIN, anchor.top - GAP - height)}px`;
    popover.style.transformOrigin = `${anchor.left + anchor.width / 2 - left}px 100%`;
  }

  // ---- The list on hover ----
  function hideList() { clearTimeout(showTimer); clearTimeout(hideTimer); listApp = null; if (list.matches(':popover-open')) list.hidePopover(); }
  function fillList(app) {
    // A row: the window's name (click to bring it to the front) and a button that closes it.
    list.replaceChildren(...(groups.get(app) ?? []).map(id => h('div', { class: 'os-dock-row', role: 'none', dataset: { front: id === front() ? '' : undefined } },
      MenuItem({ dataset: { window: id }, 'aria-current': String(id === front()) }, h('span', { class: 'ui-truncate' }, titleOf(id))),
      Button({ variant: 'ghost', size: 'sm', icon: 'close', label: `Close ${titleOf(id)}`, tooltip: 'Close', className: 'os-dock-row-close', dataset: { closeWindow: id } }))));
  }
  function showList(app) {
    // While the right-click menu is open, no list opens, whatever icon the pointer is over.
    if (countOf(app) < 2 || menuOpen()) return;
    fillList(app); listApp = app; dismissed = null;
    if (list.matches(':popover-open')) list.hidePopover();
    placeAbove(list, buttons.get(app));
  }
  const scheduleHide = () => { clearTimeout(showTimer); clearTimeout(hideTimer); hideTimer = setTimeout(hideList, HIDE_DELAY); };
  list.addEventListener('pointerenter', () => clearTimeout(hideTimer));
  // Once the pointer has been in the list, leaving it closes it at once, also towards the dock. Landing on the icon right after does not
  // flash it open again: that takes a pause on the icon (AGAIN_DELAY), and a fresh visit to the icon is quick again.
  list.addEventListener('pointerleave', () => {
    const app = listApp;
    hideList();
    if (!app) return;
    dismissed = app;
    setTimeout(() => { if (dismissed === app && !buttons.get(app).matches(':hover')) dismissed = null; }, 700);
  });
  list.addEventListener('click', event => {
    const closer = event.target.closest('[data-close-window]');
    if (closer) { close(closer.dataset.closeWindow); return; }
    const row = event.target.closest('[data-window]');
    if (!row) return;
    hideList(); focus(row.dataset.window);
  });

  // ---- The right-click menu ----
  let menuApp = null;
  function openContext(app, button) {
    hideList();
    menuApp = app;
    const count = countOf(app);
    closeItem.disabled = count === 0;
    closeLabel.textContent = dockCloseLabel(count);
    if (contextMenu.matches(':popover-open')) contextMenu.hidePopover();
    placeAbove(contextMenu, button);
    (count ? closeItem : contextMenu).focus({ preventScroll: true });
  }
  contextMenu.addEventListener('click', event => {
    if (!event.target.closest('[data-action="close"]')) return;
    closeMenu(contextMenu);
    for (const id of groups.get(menuApp) ?? []) close(id);
  });

  for (const [app, button] of buttons) {
    button.addEventListener('pointerenter', event => {
      if (event.pointerType === 'touch') return;
      // Pointing at another icon closes the list of this one at once.
      if (listApp && listApp !== app) hideList();
      clearTimeout(hideTimer); clearTimeout(showTimer);
      if (countOf(app) < 2 || listApp === app || menuOpen()) return;
      showTimer = setTimeout(() => showList(app), listApp ? 0 : dismissed === app ? AGAIN_DELAY : SHOW_DELAY);
    });
    button.addEventListener('pointerleave', () => { if (dismissed === app) dismissed = null; scheduleHide(); });
    button.addEventListener('pointerdown', hideList);
    button.addEventListener('contextmenu', event => { event.preventDefault(); openContext(app, button); });
    button.append(h('span', { class: 'os-dock-count', hidden: true, 'aria-hidden': 'true' }));
    button.dataset.baseLabel = button.getAttribute('aria-label') ?? '';
  }

  return {
    update(open, frontId) {
      groups = dockGroups(open, appOf);
      for (const [app, button] of buttons) {
        const count = countOf(app), many = count > 1, badge = button.querySelector('.os-dock-count');
        badge.hidden = !many; badge.textContent = many ? String(count) : '';
        button.setAttribute('aria-label', many ? `${button.dataset.baseLabel}, ${count} windows` : button.dataset.baseLabel);
        // The list says what the icon holds, so its own tooltip steps aside while there are several windows.
        if (many && button.dataset.tipWas === undefined) { button.dataset.tipWas = button.dataset.tooltip ?? ''; button.dataset.tooltip = ''; }
        else if (!many && button.dataset.tipWas !== undefined) { button.dataset.tooltip = button.dataset.tipWas; delete button.dataset.tipWas; }
      }
      if (listApp) { if (countOf(listApp) < 2) hideList(); else { fillList(listApp); reposition(list, buttons.get(listApp)); } }
      if (menuApp && contextMenu.matches(':popover-open') && !countOf(menuApp)) closeMenu(contextMenu);
    },
  };
}
