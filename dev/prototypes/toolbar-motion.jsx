// Prototype for the canvas itself: how the docked toolbar moves. It runs the real dock (client/toolbar-dock.js)
// beside a stand-in Layers panel, and every dial edits `dockMotion`, the object the dock reads, so what feels
// right here is what ships once the numbers are copied over. Not part of the published package.
//   Snap    the spring when the toolbar settles into a place after being pulled (or moved with the arrow keys).
//   Follow  how the toolbar slides when the panel next to it opens or closes.
import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit } from 'dialkit';
import 'dialkit/styles.css';
import { h, Panel, Toolbar, Header, Button, Icon, Divider } from '../../client/ui/index.js';
import { createToolbarDock, dockMotion, SLOTS } from '../../client/toolbar-dock.js';

const rows = Array.from({ length: 5 }, (_, i) => h('li', {}, h('div', { class: 'ui-row layer-row' }, Icon('laptop'), h('span', {}, `Screen ${5 - i}`))));
const list = h('ol', { id: 'layers-list' }, ...rows);
const toggle = Button({ id: 'layers-toggle', icon: 'sidebar-close', label: 'Close sidebar' });
const drawer = Panel({ as: 'aside', id: 'layers', className: 'layers-drawer', 'aria-label': 'Frames' },
  Header({ title: [h('span', { id: 'canvas-name', class: 'layers-name' }, 'Main')], titleId: 'layers-title' }, toggle),
  h('div', { class: 'layers-sections' }, list));

const grab = Button({ id: 'toolbar-grab', variant: 'ghost', tone: 'muted', className: 'toolbar-grab', icon: 'grip', iconOnly: true, label: 'Move toolbar', tooltip: 'Move toolbar' });
const bar = Toolbar({ as: 'nav', id: 'edit-tools', label: 'Canvas controls' }, grab,
  Button({ icon: 'cursor', label: 'Cursor tool', pressed: true }), Button({ icon: 'section', label: 'Section tool' }),
  Button({ icon: 'arrow', label: 'Arrow tool' }), Button({ icon: 'text', label: 'Text tool' }), Divider(),
  Button({ variant: 'primary', icon: 'plus', label: 'Add', iconOnly: true }));
const corner = h('div', { id: 'corner-tools' },
  Toolbar({ as: 'nav', label: 'History controls' }, Button({ icon: 'undo', label: 'Undo', disabled: true }), Button({ icon: 'redo', label: 'Redo', disabled: true })),
  Toolbar({ as: 'nav', label: 'Zoom controls' }, Button({ icon: 'zoom-out', label: 'Zoom out' }), Button({ icon: 'zoom-in', label: 'Zoom in' })));
document.body.append(drawer, bar, corner);

// The panel opens and closes like the real one (client/layers.js): one box, its width and height animated.
const panel = { ms: 200 };
let collapseMotion;
function setCollapsed(value) {
  drawer.toggleAttribute('data-collapsed', value);
  drawer.querySelector('.layers-sections').hidden = value;
  toggle.replaceChildren(Icon(value ? 'sidebar-open' : 'sidebar-close'));
}
function animateCollapse(value) {
  collapseMotion?.cancel();
  const from = drawer.getBoundingClientRect();
  setCollapsed(value);
  const to = drawer.getBoundingClientRect(), sections = drawer.querySelector('.layers-sections');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  sections.hidden = false;
  const motion = collapseMotion = drawer.animate([{ width: `${from.width}px`, height: `${from.height}px` }, { width: `${to.width}px`, height: `${to.height}px` }], { duration: panel.ms, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
  motion.onfinish = motion.oncancel = () => { if (collapseMotion === motion) { collapseMotion = null; sections.hidden = drawer.hasAttribute('data-collapsed'); } };
}
toggle.addEventListener('click', () => animateCollapse(!drawer.hasAttribute('data-collapsed')));

// `remember: false`: this page shares its origin with the canvas, so it must not touch the place the canvas saved.
const dock = createToolbarDock({ remember: false });

const readout = h('pre', { class: 'motion-readout' });
document.body.append(readout);
const show = () => { readout.textContent = JSON.stringify(dockMotion, null, 2).replace(/"/g, ''); };

function Controls() {
  const v = useDialKit('Toolbar motion', {
    snap: {
      visualDuration: [dockMotion.snap.visualDuration, .1, .8, .01],
      bounce: [dockMotion.snap.bounce, 0, .7, .01],
      // How far past the place it goes, in px. The same for a short move and a long one; 0 is no bounce at all.
      overshoot: [dockMotion.snap.overshoot, 0, 24, .5],
    },
    follow: {
      // How long the slide takes when the panel opens or closes, and how sharply it eases out (1 is linear).
      ms: [dockMotion.follow.ms, 0, 800, 10],
      power: [dockMotion.follow.power, 1, 6, .1],
    },
    panel: { ms: [panel.ms, 0, 600, 10] },
    moveTo: { type: 'select', options: SLOTS, default: 'bottom-center' },
    togglePanel: { type: 'action', label: 'Open or close the panel' },
    theme: { type: 'select', options: ['light', 'dark'], default: 'light' },
  }, { onAction: () => animateCollapse(!drawer.hasAttribute('data-collapsed')) });
  useEffect(() => { Object.assign(dockMotion.snap, v.snap); Object.assign(dockMotion.follow, v.follow); panel.ms = v.panel.ms; show(); }, [v.snap, v.follow, v.panel]);
  useEffect(() => { if (dock && dock.slot !== v.moveTo) dock.dock(v.moveTo); }, [v.moveTo]);
  useEffect(() => { document.documentElement.toggleAttribute('data-dark', v.theme === 'dark'); }, [v.theme]);
  return <DialRoot theme={v.theme} />;
}
createRoot(document.body.appendChild(document.createElement('div'))).render(<Controls />);
