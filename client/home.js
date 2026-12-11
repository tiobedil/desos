// The home screen (/canvas/ without a canvas in the address): a desktop (a faded dithered photo, home/wallpaper.js) with a dock of two apps, Canvas (every canvas of
// the project) and Page Manager (the project's pages and their states, in folders). No window is open when it loads; each
// app opens in a window that moves, resizes and closes (home/windows.js). Desktop only: a phone gets the device notice.
import { h, Icon } from './ui/index.js';
import './tooltip.js';
import { call, API } from './canvas-api.js';
import { createDesktop } from './home/windows.js';
import { CanvasApp } from './home/canvas-app.js';
import { PageManager } from './home/page-manager.js';
import { mountWallpaper } from './home/wallpaper.js';

document.title = 'Tio Canvas';
let storageKey = 'tio-canvas';
try { storageKey = (await import('./project.js')).storageKey ?? storageKey; } catch { /* the default key */ }

// ---- A short message at the bottom, above the dock ----
const toast = h('p', { class: 'os-toast', role: 'status', hidden: true });
let toastTimer = null;
function say(text, { error = false } = {}) {
  clearTimeout(toastTimer);
  toast.textContent = text; toast.hidden = !text; toast.dataset.tone = error ? 'error' : 'info';
  if (text) toastTimer = setTimeout(() => { toast.hidden = true; }, error ? 8000 : 4000);
}
try { const notice = sessionStorage.getItem('tio-canvas:notice'); sessionStorage.removeItem('tio-canvas:notice'); if (notice) setTimeout(() => say(notice), 0); } catch { /* a courtesy only */ }

/** The project's commands (canvas.*, canvasFolder.*, pageFolder.*), run by the dev server: the same an agent runs. */
const run = commands => call('POST', `${API}/commands`, { commands });

// ---- The desktop and its dock ----
const layer = h('div', { class: 'os-windows' });
const apps = [
  { id: 'canvas', title: 'Canvas', icon: 'canvas', make: () => CanvasApp({ say, storageKey, run }) },
  { id: 'pages', title: 'Page Manager', icon: 'folder', make: () => PageManager({ say, storageKey, run }) },
].map(app => ({
  ...app,
  mount(win) {
    const browser = app.make();
    win.toolbar.append(browser.toolbar);
    win.body.append(browser.el);
    browser.refresh().catch(error => say(error.message, { error: true }));
    return { focus: () => browser.focus(), close: () => browser.close() };
  },
}));
const dockButtons = new Map(apps.map(app => [app.id, h('button', { type: 'button', class: 'os-dock-app', id: `os-dock-${app.id}`, dataset: { app: app.id, tooltip: app.title, tooltipPlacement: 'top' }, 'aria-label': app.title, 'aria-pressed': 'false' },
  h('span', { class: 'os-dock-icon', dataset: { app: app.id } }, Icon(app.icon)), h('span', { class: 'os-dock-dot', 'aria-hidden': 'true' }))]));
const dock = h('nav', { class: 'os-dock', 'aria-label': 'Apps' }, ...dockButtons.values());
const desktop = h('main', { class: 'os-desktop', 'aria-label': 'Home screen' }, layer, toast, dock);
mountWallpaper(desktop);
document.body.append(desktop,
  h('div', { id: 'device-gate', popover: 'manual', role: 'alert' },
    h('div', { class: 'device-gate-icons', 'aria-hidden': 'true' }, Icon('desktop'), Icon('tablet')),
    h('p', {}, 'The canvas works best on a desktop or tablet. Open it on a larger screen.')));
await import('./device-gate.js');

const room = () => ({ width: innerWidth, height: innerHeight, margin: 24, bottom: dock.offsetHeight + 24 });
const windows = createDesktop({
  layer, apps, storageKey, room,
  onChange({ open, front }) {
    for (const [id, button] of dockButtons) { button.toggleAttribute('data-running', open.includes(id)); button.setAttribute('aria-pressed', String(open.includes(id) && front === id)); }
    document.title = front ? `${apps.find(app => app.id === front).title} · Tio Canvas` : 'Tio Canvas';
  },
});
windows.reopen();
dock.addEventListener('click', event => { const button = event.target.closest('.os-dock-app'); if (button) windows.open(button.dataset.app); });
// A press on the bare desktop puts no window in front (like clicking the wallpaper), but keeps them all open.
desktop.addEventListener('pointerdown', event => { if (event.target === desktop || event.target === layer) document.activeElement?.blur(); });
document.body.dataset.ready = '';
