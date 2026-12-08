// The canvas's own interface, assembled from the component library. Nothing here
// styles anything: it names parts and puts them in order. Ids are the hooks the
// rest of the canvas finds them by.
import { h, Chevron, Button, ButtonGroup, Toolbar, Divider, Field, Input, Panel, Header, Badge, Callout, Icon, SelectField, IconSelect, Menu, MenuItem, MenuFooter,
  Dialog, Drawer, DialogBody, DialogFooter, SegmentedControl } from './ui/index.js';
import { ChangelogFooter } from './changelog.js';

const moreButton = () => document.querySelector('#layers-more');

function arrowInspector() {
  const endings = start => [
    { value: 'line', icon: 'end-line', label: 'Line' },
    { value: 'arrow', icon: start ? 'end-start' : 'end-finish', label: start ? 'Left arrow' : 'Right arrow' },
  ];
  return Toolbar({ as: 'form', id: 'arrow-inspector', label: 'Arrow settings', hidden: true, enter: true },
    IconSelect({ id: 'arrow-kind', label: 'Type', dataset: { arrowField: 'kind' }, options: [{ value: 'straight', icon: 'arrow', label: 'Arrow' }, { value: 'elbow', icon: 'elbow', label: 'Elbow arrow' }] }),
    Divider(),
    IconSelect({ id: 'arrow-start', label: 'Start style', dataset: { arrowField: 'startStyle' }, options: endings(true) }),
    IconSelect({ id: 'arrow-end', label: 'End style', dataset: { arrowField: 'endStyle' }, options: endings(false) }),
    Divider(),
    SelectField({ id: 'arrow-pattern', label: 'Line pattern', mixed: true, dataset: { arrowField: 'pattern' }, options: [{ value: 'solid', label: 'Solid' }, { value: 'dashed', label: 'Dashed' }] }),
    SelectField({ id: 'arrow-width', label: 'Line thickness', mixed: true, dataset: { arrowField: 'width' }, options: [2, 4, 6, 8, 10].map(n => ({ value: String(n), label: `${n}px` })) }),
    Divider({ hidden: true, 'data-curved-only': '' }),
    Button({ id: 'arrow-straight', hidden: true, 'data-curved-only': '' }, 'Reset to straight'),
    Divider({ hidden: true, 'data-shaped-only': '' }),
    Button({ id: 'arrow-reset-route', hidden: true, 'data-shaped-only': '' }, 'Reset bends'),
    Divider({ hidden: true, 'data-label-free': '' }),
    Button({ id: 'arrow-add-label', icon: 'text', hidden: true, 'data-label-free': '', tooltip: 'Add text (or double-click)' }, 'Add text'));
}

function textInspector() {
  const format = (id, icon, label, shortcut) => Button({ id, icon, label, tooltip: true, shortcut, pressed: false, dataset: { textFormat: true } });
  return Toolbar({ as: 'form', id: 'text-inspector', label: 'Text settings', hidden: true, enter: true },
    SelectField({ id: 'text-size', label: 'Size', mixed: true, dataset: { textField: 'size' }, options: [{ value: 'sm', label: '16 px' }, { value: 'md', label: '24 px' }, { value: 'lg', label: '40 px' }, { value: 'xl', label: '64 px' }] }),
    Divider(),
    format('text-bold', 'bold', 'Bold', 'mod+b'),
    format('text-italic', 'italic', 'Italic', 'mod+i'));
}

function selection() {
  const size = (id, label, tip) => Field({ label }, Input({ id, type: 'number', min: 160, max: 3840, required: true, 'data-tooltip-disabled': tip }));
  return h('div', { id: 'selection', hidden: true },
    h('div', { id: 'handles' }),
    Toolbar({ as: 'form', id: 'inspector', enter: true, centered: true },
      Field({ label: 'Preset', id: 'preset-field' }, SelectField({ id: 'preset', label: 'Preset' })),
      Divider({ id: 'preset-divider' }),
      size('width', 'W', 'Select Custom in Preset to edit the width'),
      size('height', 'H', 'Select Custom in Preset to edit the height')),
    Toolbar({ as: 'form', id: 'group-inspector', hidden: true, enter: true, centered: true },
      Field({ label: h('span', { id: 'gap-label' }, 'Gap X') }, Input({ id: 'gap', type: 'number', min: 0, step: 1, required: true, 'aria-label': 'Gap between selected objects' })),
      Field({ hidden: true, label: h('span', {}, 'Gap Y') }, Input({ id: 'gap-y', type: 'number', min: 0, step: 1, required: true, 'aria-label': 'Vertical gap between selected objects' }))));
}

function tools() {
  const tool = (id, icon, label, tooltip, shortcut, pressed) => Button({ id, icon, label, tooltip, shortcut, pressed });
  return [
    Toolbar({ as: 'nav', id: 'edit-tools', label: 'Canvas controls' },
      tool('tool-cursor', 'cursor', 'Cursor tool', 'Cursor', 'v', true),
      tool('tool-section', 'section', 'Section tool', 'Section', 's', false),
      ButtonGroup({ label: 'Arrow' },
        tool('tool-arrow', 'arrow', 'Arrow tool', 'Arrow', 'a', false),
        // The caret points up to the menu it opens, and turns down while the menu is open.
        Button({ id: 'tool-arrow-kind', className: 'tool-kind', icon: 'chevron-up', iconOnly: true, label: 'Arrow types', tooltip: 'Arrow types', 'aria-haspopup': 'menu', 'aria-controls': 'arrow-kind-menu', 'aria-expanded': 'false', popovertarget: 'arrow-kind-menu' })),
      tool('tool-text', 'text', 'Text tool', 'Text', 't', false),
      Divider(),
      Button({ id: 'add', variant: 'primary', icon: 'plus', label: 'Add frames and components', tooltip: true, shortcut: 'mod+k', iconOnly: true }, Badge({ hidden: true }))),
    // Undo and Redo sit just left of the zoom controls, in the bottom right corner.
    h('div', { id: 'corner-tools' },
    Toolbar({ as: 'nav', id: 'history-tools', label: 'History controls' },
      Button({ id: 'undo', icon: 'undo', label: 'Undo', tooltip: true, shortcut: 'mod+z', disabled: true }),
      Button({ id: 'redo', icon: 'redo', label: 'Redo', tooltip: true, shortcut: 'shift+mod+z', disabled: true })),
    Toolbar({ as: 'nav', id: 'zoom-tools', label: 'Canvas zoom controls' },
      Button({ id: 'zoom-out', icon: 'zoom-out', label: 'Zoom out', tooltip: true }),
      Field({ className: 'zoom-field' }, Input({ id: 'zoom', inputmode: 'decimal', 'aria-label': 'Zoom percentage', value: '80%' })),
      Button({ id: 'zoom-in', icon: 'zoom-in', label: 'Zoom in', tooltip: true }),
      Button({ id: 'zoom-more', icon: 'dots-row', iconOnly: true, label: 'More zoom options', tooltip: true, 'aria-haspopup': 'menu', 'aria-controls': 'zoom-menu', popovertarget: 'zoom-menu' }))),
  ];
}

function layersDrawer() {
  return Panel({ as: 'aside', id: 'layers', className: 'layers-drawer', 'aria-label': 'Frames' },
    // The title bar names the canvas (cut in the middle when it does not fit, canvas.js); the page row and the lists sit under it,
    // each in a section with a heading that folds it.
    Header({ title: [h('span', { id: 'canvas-name', class: 'layers-name' }), h('span', { id: 'frames-count', hidden: true }, '0')], titleId: 'layers-title' },
      Button({ id: 'layers-more', icon: 'menu', iconOnly: true, label: 'More', tooltip: true, 'aria-haspopup': 'menu', 'aria-controls': 'layers-menu', popovertarget: 'layers-menu' }, Badge({ hidden: true })),
      Button({ id: 'layers-toggle', icon: 'sidebar-close', label: 'Close sidebar', 'aria-controls': 'layers-list', 'aria-expanded': 'true' })),
    // Three sections fill the panel's height. Each scrolls on its own, and layers-split.js lets a person drag the line between two
    // of them. Page is always there; the heading of Arrows and Layers is put in by layers.js, and the section hides without one.
    h('div', { class: 'layers-sections' },
      h('section', { class: 'layers-section', dataset: { section: 'page' } },
        h('button', { id: 'pages-section', type: 'button', class: 'layer-row layer-heading-row ui-row', 'aria-expanded': 'true', 'aria-controls': 'pages-section-body', dataset: { kind: 'heading' } },
          Icon('chevron-down', { className: 'layer-chevron' }), h('span', { class: 'layer-label' }, 'Page')),
        h('div', { id: 'pages-section-body', class: 'layers-pages-body' },
          Button({ id: 'pages-open', variant: 'ghost', icon: 'tree', className: 'layers-pages-button', tooltip: 'Pages of this canvas', 'aria-haspopup': 'dialog', 'aria-controls': 'pages-drawer' }, h('span', { id: 'page-current' }, 'Page')))),
      h('section', { class: 'layers-section', dataset: { section: 'arrows' }, hidden: true },
        h('ol', { id: 'arrows-list', 'aria-label': 'Arrows and decisions' })),
      h('section', { class: 'layers-section', dataset: { section: 'layers' }, hidden: true },
        h('ol', { id: 'layers-list', 'aria-label': 'Layers, top layer first' }))),
    h('div', { class: 'layers-grip', 'aria-hidden': 'true' }));
}

function previewControls() {
  return h('div', { id: 'fullscreen-tools', class: 'ui-enter', hidden: true },
    Button({ id: 'fullscreen-toggle', variant: 'bare', icon: 'menu', label: 'Preview controls', 'aria-expanded': 'false', 'aria-controls': 'fullscreen-menu' }),
    Panel({ as: 'section', id: 'fullscreen-menu', 'aria-label': 'Preview controls', hidden: true, enter: true },
      Button({ id: 'fullscreen-back', variant: 'ghost', className: 'ui-menu-item' }, 'Back to canvas')));
}

function dialogs() {
  const back = () => moreButton();
  return [
    Dialog({ id: 'shortcuts', title: 'Guide & hotkeys', returnFocus: back,
      headerEnd: [SegmentedControl({ id: 'shortcuts-platform', label: 'Keyboard layout', options: [{ value: 'mac', label: 'macOS' }, { value: 'win', label: 'Windows' }] })] },
      DialogBody({ padded: true, className: 'shortcuts-body' })),
    Dialog({ id: 'tips', title: 'Tips', returnFocus: back }, DialogBody({ padded: true, className: 'tips-body' })),
    Dialog({ id: 'settings', title: 'Settings', size: 'fit', returnFocus: back }, DialogBody({ padded: true, className: 'settings-body' })),
    Dialog({ id: 'changelog', title: 'Change log', size: 'fit', returnFocus: back }, DialogBody({ padded: true, className: 'changelog-body' }), ChangelogFooter()),
    Dialog({ id: 'install', title: 'Install in a project', size: 'fit', returnFocus: back }, DialogBody({ padded: true, className: 'install-body' })),
    Dialog({ id: 'component-issues', title: 'Fix your components', size: 'fit', returnFocus: () => document.getElementById('add') }, DialogBody({ padded: true, className: 'issues-body' })),
    Drawer({ id: 'pages-drawer', className: 'pages-drawer', title: 'Pages', returnFocus: () => document.getElementById('pages-open'),
      headerEnd: [Button({ id: 'pages-expand', icon: 'fullscreen', label: 'Full frame', tooltip: true, pressed: false })] },
      h('div', { class: 'pages-bar' },
        Input({ id: 'pages-search', icon: 'search', type: 'search', placeholder: 'Search pages and folders', 'aria-label': 'Search pages and folders', autocomplete: 'off', spellcheck: false }),
        Button({ id: 'pages-new-folder', icon: 'folder-plus', label: 'New folder', tooltip: 'New folder' }),
        Button({ id: 'pages-new', icon: 'plus' }, 'New page')),
      DialogBody({ className: 'pages-body', tabIndex: -1 },
        // The header row and the rows share one grid, so the columns line up and scroll sideways together.
        h('div', { id: 'pages-table', class: 'pages-table' },
          h('div', { id: 'pages-sort-bg', class: 'pages-sort-bg', hidden: true, 'aria-hidden': 'true' }),
          h('div', { id: 'pages-head', class: 'pages-head' }),
          h('ul', { id: 'pages-list', class: 'pages-list', 'aria-label': 'Pages and folders' }),
          h('div', { id: 'pages-drop', class: 'pages-drop', hidden: true, 'aria-hidden': 'true' }),
          h('div', { id: 'pages-drop-line', class: 'pages-drop-line', hidden: true, 'aria-hidden': 'true' })),
        h('div', { id: 'pages-note', class: 'pages-note', role: 'status' })),
      // The right edge takes a drag to resize the drawer; the glow shows while it does.
      h('div', { id: 'pages-grip', class: 'pages-grip', 'aria-hidden': 'true' }),
      h('div', { class: 'pages-glow', 'aria-hidden': 'true' }),
      h('div', { id: 'pages-ghost', class: 'page-ghost', hidden: true, 'aria-hidden': 'true' }),
      // The drawer is modal, so the toast above the toolbar would sit behind it: this one is inside.
      h('div', { id: 'pages-toast', class: 'ui-enter pages-toast', hidden: true },
        h('p', { id: 'pages-toast-text', role: 'status' }),
        Button({ id: 'pages-toast-undo', size: 'sm', hidden: true }, 'Undo'),
        Button({ id: 'pages-toast-close', variant: 'ghost', icon: 'close', label: 'Dismiss message', tooltip: 'Dismiss' })),
      // Inside the drawer, so it can be used while the drawer is modal.
      // Both are popover="manual": pages.js closes them in steps (the confirmation first, then the menu), never the drawer with them.
      Menu({ id: 'page-menu', label: 'Page actions', popover: 'manual' },
        MenuItem({ id: 'page-open-tab', icon: 'fullscreen' }, 'Open in new tab'),
        MenuItem({ id: 'page-duplicate', icon: 'duplicate' }, 'Duplicate'),
        MenuItem({ id: 'page-new-folder', icon: 'folder' }, 'New folder'),
        MenuItem({ id: 'page-rename', icon: 'edit' }, 'Rename'),
        MenuItem({ id: 'page-delete', icon: 'trash', danger: true, 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'page-confirm' }, 'Delete')),
      Panel({ id: 'page-confirm', className: 'ui-menu', popover: 'manual', role: 'alertdialog', 'aria-label': 'Delete this page?' },
        h('p', { id: 'page-confirm-text' }, 'Delete this page?'),
        h('div', { class: 'page-confirm-actions' },
          Button({ id: 'page-confirm-keep', size: 'sm' }, 'Keep'),
          Button({ id: 'page-confirm-delete', size: 'sm', variant: 'primary', tone: 'danger' }, 'Delete')))),
    Dialog({ id: 'update', title: 'Update', size: 'fit', returnFocus: back }, DialogBody({ padded: true, className: 'update-body', 'aria-live': 'polite' })),
  ];
}

function menus() {
  return [
    // The two kinds of arrow the Arrow tool draws. The chosen one is checked and its icon goes on the tool.
    Menu({ id: 'arrow-kind-menu', label: 'Arrow types' },
      MenuItem({ id: 'arrow-kind-straight', role: 'menuitemradio', checked: true, icon: 'arrow', dataset: { arrowKind: 'straight' }, 'aria-keyshortcuts': 'A' }, 'Arrow', h('kbd', { class: 'menu-key' }, 'A')),
      MenuItem({ id: 'arrow-kind-elbow', role: 'menuitemradio', checked: false, icon: 'elbow', dataset: { arrowKind: 'elbow' }, 'aria-keyshortcuts': 'E' }, 'Elbow arrow', h('kbd', { class: 'menu-key' }, 'E'))),
    // A section's ... button, above its top right corner: show or hide its title and description.
    Menu({ id: 'section-menu', label: 'Section options' },
      // Each row is a switch, drawn at its right end. Hiding keeps the words for showing again.
      ...[['section-show-title', 'showTitle', 'Show title'], ['section-show-description', 'showDescription', 'Show description']].map(([id, name, text]) =>
        MenuItem({ id, role: 'menuitemcheckbox', checked: true, className: 'section-menu-row', dataset: { sectionToggle: name } }, h('span', {}, text),
          h('span', { class: 'ui-switch', 'aria-hidden': 'true', 'aria-checked': 'true' }, h('span', { class: 'ui-switch-thumb' }))))),
    // A frame's ... button, when its icons do not fit: the same actions, by name.
    Menu({ id: 'screen-actions-menu', label: 'Frame actions' },
      MenuItem({ icon: 'theme', dataset: { screenAction: 'theme' } }, h('span', {}, 'Dark mode')),
      MenuItem({ icon: 'refresh', dataset: { screenAction: 'refresh' } }, h('span', {}, 'Refresh')),
      MenuItem({ icon: 'fullscreen', dataset: { screenAction: 'fullscreen' } }, h('span', {}, 'Open fullscreen')),
      MenuItem({ icon: 'portrait', dataset: { screenAction: 'orientation' } }, h('span', {}, 'Switch to landscape'))),
    Menu({ id: 'zoom-menu', label: 'Zoom options' },
      // Always listed; disabled, with a hint on what enables them, while they would do nothing.
      MenuItem({ id: 'zoom-reset', icon: 'zoom-actual', tooltip: 'Show the canvas at actual size', 'data-tooltip-disabled': 'Already at actual size. Zoom in or out to use this.' }, 'Zoom to 100%'),
      MenuItem({ id: 'fit', icon: 'fit-all', tooltip: 'See everything on the canvas at once', shortcut: 'shift+1', 'aria-keyshortcuts': 'Shift+1', 'data-tooltip-disabled': 'Add something to the canvas to use this.' }, 'Fit all'),
      MenuItem({ id: 'fit-screen', icon: 'fit-selection', tooltip: 'Fill the window with what you selected', shortcut: 'shift+2', 'aria-keyshortcuts': 'Shift+2', 'data-tooltip-disabled': 'Select something to use this.' }, 'Fit to frame')),
    Menu({ id: 'layers-menu', label: 'More' },
      MenuItem({ id: 'home-menu-open', icon: 'folder-open', as: 'a', href: '/canvas/', tooltip: 'See every canvas of the project' }, 'All canvases'),
      MenuItem({ id: 'export-canvas', icon: 'download', tooltip: 'Download this canvas, with all its pages, as one file' }, 'Export canvas file'),
      Divider({ orientation: 'horizontal' }),
      MenuItem({ id: 'theme', icon: 'theme' }, h('span', { id: 'theme-label' }, 'Dark mode')),
      MenuItem({ id: 'settings-open', icon: 'sliders' }, 'Settings'),
      Divider({ orientation: 'horizontal' }),
      MenuItem({ id: 'shortcuts-open', icon: 'book' }, 'Guide & hotkeys'),
      MenuItem({ id: 'tips-open', icon: 'bulb' }, 'Tips'),
      Divider({ orientation: 'horizontal' }),
      MenuItem({ id: 'changelog-open', icon: 'document' }, 'Change log'),
      MenuItem({ id: 'install-open', icon: 'download' }, 'Install in a project'),
      Divider({ orientation: 'horizontal' }),
      MenuFooter(h('span', { id: 'version-label' }), Button({ id: 'update-open', role: 'menuitem' }, 'Check for update'))),
    Menu({ id: 'screen-context', label: 'Frame actions' },
      MenuItem({ icon: 'duplicate', dataset: { action: 'duplicate' } }, 'Duplicate'),
      MenuItem({ icon: 'trash', danger: true, dataset: { action: 'delete' } }, 'Delete')),
  ];
}

function deviceGate() {
  return h('div', { id: 'device-gate', popover: 'manual', role: 'alert' },
    h('div', { class: 'device-gate-icons', 'aria-hidden': 'true' }, Icon('desktop'), Icon('tablet')),
    h('p', {}, 'The canvas works best on a desktop or tablet. Open it on a larger frame.'));
}

export function buildShell() {
  return [
    h('main', { id: 'viewport', 'aria-label': 'Exploration canvas', tabIndex: 0 }, h('div', { id: 'world' }), arrowInspector(), textInspector(), selection(), h('div', { id: 'offscreen-selection', hidden: true, 'aria-hidden': 'true' })),
    ...tools(), layersDrawer(), previewControls(), ...dialogs(), ...menus(), deviceGate(),
    h('div', { id: 'canvas-toast', class: 'ui-enter', hidden: true },
      h('p', { id: 'canvas-status', role: 'status' }),
      Button({ id: 'canvas-toast-close', variant: 'ghost', icon: 'close', label: 'Dismiss message', tooltip: 'Dismiss' })),
  ];
}
