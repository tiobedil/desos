// The home screen (/desos/ without a canvas in the address): a desktop (a faded dithered photo, home/wallpaper.js) with a dock of four apps, Canvas (every canvas of
// the project), Page Manager (the project's pages and their states, in folders), Product change log (what changed in the product, per page) and Settings (theme, change log, install guide). No window is open when it loads; each
// app opens in a window that moves, resizes and closes (home/windows.js). Desktop only: a phone gets the device notice.
import './legacy-storage.js';
import { h, Icon } from './ui/index.js';
import './tooltip.js';
import { call, API } from './canvas-api.js';
import { createDesktop } from './home/windows.js';
import { CanvasApp } from './home/canvas-app.js';
import { PageManager } from './home/page-manager.js';
import { SettingsApp } from './home/settings-app.js';
import { ChangelogApp, ChangelogViewer } from './home/changelog-app.js';
import { updateAvailable, onUpdateChange, watchForUpdates } from './home/update-state.js';
import { mountWallpaper } from './home/wallpaper.js';
import { mountDockWindows } from './home/dock-windows.js';

document.title = 'desOS';
let storageKey = 'desos';
try { storageKey = (await import('./project.js')).storageKey ?? storageKey; } catch { /* the default key */ }

// ---- A short message at the bottom, above the dock ----
const toast = h('p', { class: 'os-toast', role: 'status', hidden: true });
let toastTimer = null;
function say(text, { error = false } = {}) {
  clearTimeout(toastTimer);
  toast.textContent = text; toast.hidden = !text; toast.dataset.tone = error ? 'error' : 'info';
  if (text) toastTimer = setTimeout(() => { toast.hidden = true; }, error ? 8000 : 4000);
}
try { const notice = sessionStorage.getItem('desos:notice'); sessionStorage.removeItem('desos:notice'); if (notice) setTimeout(() => say(notice), 0); } catch { /* a courtesy only */ }

/** The project's commands (canvas.*, canvasFolder.*, pageFolder.*), run by the dev server: the same an agent runs. */
const run = commands => call('POST', `${API}/commands`, { commands });

// ---- The desktop and its dock ----
const layer = h('div', { class: 'os-windows' });
const browsers = new Map();
const apps = [
  { id: 'canvas', title: 'Canvas', icon: 'canvas', make: () => CanvasApp({ say, storageKey, run }) },
  { id: 'pages', title: 'Page Manager', icon: 'folder', make: () => PageManager({ say, storageKey, run }) },
  { id: 'changelog', title: 'Product change log', icon: 'changelog', make: () => ChangelogApp({ say, storageKey, run, openLog }) },
  { id: 'settings', title: 'Settings', icon: 'gear', make: () => SettingsApp({ storageKey }) },
].map(app => ({
  ...app,
  mount(win) {
    const browser = app.make();
    win.toolbar.append(browser.toolbar);
    win.body.append(browser.el);
    browser.refresh().catch(error => say(error.message, { error: true }));
    browsers.set(app.id, browser);
    return { focus: () => browser.focus(), close: () => { browsers.delete(app.id); browser.close(); } };
  },
}));
const dockButtons = new Map(apps.map(app => [app.id, h('button', { type: 'button', class: 'os-dock-app', id: `os-dock-${app.id}`, dataset: { app: app.id, tooltip: app.title, tooltipPlacement: 'top' }, 'aria-label': app.title, 'aria-pressed': 'false' },
  h('span', { class: 'os-dock-icon', dataset: { app: app.id } }, Icon(app.icon)), h('span', { class: 'os-dock-dot', 'aria-hidden': 'true' }))]));
// A line sets Settings apart from the two apps that hold your work.
const dock = h('nav', { class: 'os-dock', 'aria-label': 'Apps' }, dockButtons.get('canvas'), dockButtons.get('pages'), dockButtons.get('changelog'), h('span', { class: 'os-dock-divider', role: 'separator', 'aria-orientation': 'vertical' }), dockButtons.get('settings'));
const desktop = h('main', { class: 'os-desktop', 'aria-label': 'Home screen' }, layer, toast, dock);
mountWallpaper(desktop);
document.body.append(desktop,
  h('div', { id: 'device-gate', popover: 'manual', role: 'alert' },
    h('div', { class: 'device-gate-icons', 'aria-hidden': 'true' }, Icon('desktop'), Icon('tablet')),
    h('p', {}, 'The canvas works best on a desktop or tablet. Open it on a larger screen.')));
await import('./device-gate.js');

/** The window of one change log. */
const logApp = ({ scope, title, kind }) => ({
  id: `log:${scope}`, icon: 'changelog', tone: 'changelog', title: `${title} Change log`, meta: { scope, title, kind },
  mount(win) {
    const viewer = ChangelogViewer({ scope, title, kind });
    // The title is what the log is of (a state: its page first), then "Change log" quieter; it follows a rename while the window is open.
    const say = name => win.title.replaceChildren(h('span', {}, name), h('span', { class: 'os-title-kind' }, 'Change log'));
    say(title); viewer.onTitle(say);
    win.toolbar.append(viewer.toolbar);
    win.body.append(viewer.el);
    return { focus: () => viewer.focus(), close: () => viewer.close() };
  },
});
/** A change log opens in a window of its own: the same one when it is open already. */
const openLog = log => windows.openApp(logApp(log));
const room = () => ({ width: innerWidth, height: innerHeight, margin: 24, bottom: dock.offsetHeight + 24 });
const windows = createDesktop({
  layer, apps, storageKey, room,
  // A change log that was open before a reload opens again, from what was kept of it.
  revive: (id, meta) => typeof meta?.scope === 'string' && typeof meta.title === 'string' && id === `log:${meta.scope}` ? logApp({ scope: meta.scope, title: meta.title, kind: meta.kind }) : null,
  // The dock icon a window grows from and shrinks to.
  originOf: id => { const box = dockButtons.get(id.startsWith('log:') ? 'changelog' : id)?.getBoundingClientRect(); return box ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : null; },
  onChange({ open, front }) {
    for (const [id, button] of dockButtons) { button.toggleAttribute('data-running', open.includes(id) || (id === 'changelog' && open.some(name => name.startsWith('log:')))); button.setAttribute('aria-pressed', String(open.includes(id) && front === id)); }
    dockWindows.update(open, front);
  },
});
// The count on a dock icon with several windows, the list of them on hover, and the right-click menu (home/dock-windows.js).
const dockWindows = mountDockWindows({ buttons: dockButtons, appOf: id => id.startsWith('log:') ? 'changelog' : id, titleOf: windows.titleOf, front: () => windows.front, focus: windows.focus, close: windows.close });
dockWindows.update(windows.openIds, windows.front);
// A dot on the Settings icon while a newer version of the package is out.
const settingsDock = dockButtons.get('settings');
settingsDock.append(h('span', { class: 'os-dock-badge', 'aria-hidden': 'true' }));
const showUpdateDot = () => { settingsDock.toggleAttribute('data-update', updateAvailable()); settingsDock.dataset.tooltip = updateAvailable() ? 'Settings · update available' : 'Settings'; };
onUpdateChange(showUpdateDot);
watchForUpdates();
windows.reopen();
// Command-Z and Command-Shift-Z (Ctrl-Y too) undo and redo in the window in front, wherever the keyboard focus is (after a
// drag, a menu or a click on the wallpaper it is often on the page itself). A field keeps them for its own text.
document.addEventListener('keydown', event => {
  const mod = event.metaKey || event.ctrlKey, key = event.key.toLowerCase();
  if (!mod || event.altKey || !(key === 'z' || (key === 'y' && event.ctrlKey && !event.metaKey))) return;
  if (event.target.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]') || document.querySelector('dialog[open]')) return;
  const browser = windows.front && browsers.get(windows.front);
  if (!browser?.step) return;
  event.preventDefault();
  browser.step(key === 'y' || event.shiftKey ? 'redo' : 'undo');
});
// Ctrl-W closes the window in front (Command-W too, in a browser that hands it to the page: Chrome, Edge and Firefox keep it for
// the tab). With no window open it is left alone.
document.addEventListener('keydown', event => {
  if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'w' || !windows.front || document.querySelector('dialog[open]')) return;
  event.preventDefault();
  windows.close(windows.front);
});
dock.addEventListener('click', event => { const button = event.target.closest('.os-dock-app'); if (button) windows.open(button.dataset.app); });
// A press on the bare desktop puts no window in front (like clicking the wallpaper), but keeps them all open.
desktop.addEventListener('pointerdown', event => { if (event.target === desktop || event.target === layer) document.activeElement?.blur(); });
document.body.dataset.ready = '';
