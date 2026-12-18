import { platform, setPlatform } from './platform.js';
import { h, Kbd, Icon, Section } from './ui/index.js';

// One table, written once. A key is a name resolved for the chosen keyboard
// (mod, alt, shift, backspace), a plain label, or a mouse gesture {g}. A row is
// a list of alternatives; an alternative is a list of keys pressed together.
const drag = { g: 'drag' }, click = { g: 'click' }, arrows = { arrows: true };
const sections = [
  ['Editing', [
    ['Duplicate selection', [['mod', 'D']]],
    ['Duplicate while dragging (let go to cancel)', [['alt', drag]]],
    ['Wrap the selection in a section', [['shift', 'S']]],
    ['Resize keeping the ratio', [['shift', drag]]],
    ['Resize from the middle', [['alt', drag]]],
    ['Open the context menu', [[{ g: 'Right-click' }]]],
    ['Delete selection', [['backspace'], ['Delete']]],
    ['Undo', [['mod', 'Z']]],
    ['Redo', { mac: [['mod', 'shift', 'Z']], win: [['mod', 'shift', 'Z'], ['mod', 'Y']] }],
    ['Rename a frame or section', [[{ g: 'Double-click title or layer name' }]]],
  ]],
  ['Navigation and selection', [
    ['Nudge selection by 10 px', [[arrows]]],
    ['Nudge selection by 20 px', [['shift', arrows]]],
    ['Select all', [['mod', 'A']]],
    ['Fit all', [['shift', '1']]],
    ['Fit selection', [['shift', '2']]],
    ['Add or remove from the selection', [['shift', click]]],
    ['Measure distances to what is around the selection (hold)', [['alt']]],
    ['Constrain drag to one axis', [['shift', drag]]],
    ['Pan canvas', [['Space', drag]]],
    ['Pan with mouse', [[{ g: 'Middle-button drag' }]]],
    ['Zoom at pointer', [['mod', { g: 'wheel' }]]],
    ['Close menu, dialog or preview', [['Esc']]],
    ['Release pan', [['Esc']]],
  ]],
  ['Tools', [
    ['Cursor tool', [['V']]],
    ['Arrow tool', [['A']]],
    ['Elbow arrow tool', [['E']]],
    ['Text tool', [['T']]],
    ['Section tool', [['S']]],
    ['Edit a section title or description', [[{ g: 'Double-click it' }]]],
    ['Fit a section to what it holds, on one side or corner', [[{ g: 'Double-click it' }]]],
    ['Fit a section to what it holds, on every side', [['alt', { g: 'Double-click a side' }]]],
    ['Edit selected text', [['Enter']]],
    ['Bold or italic: selected words, or the whole text', [['mod', 'B'], ['mod', 'I']]],
    ['Back to cursor tool and clear arrow selection', [['Esc']]],
    ['Select arrow', [['Enter'], ['Space']]],
    ['Add arrow to selection', [['shift', click]]],
    ['Add or edit text on an arrow', [[{ g: 'Double-click the arrow' }]]],
    ['Add or remove a bend on an elbow arrow', [[{ g: 'Double-click its handle' }]]],
  ]],
  ['Arrange · select two or more objects', [
    ['Align left', [['alt', 'A']]],
    ['Align horizontal centers', [['alt', 'H']]],
    ['Align right', [['alt', 'D']]],
    ['Align top', [['alt', 'W']]],
    ['Align vertical centers', [['alt', 'V']]],
    ['Align bottom', [['alt', 'S']]],
    ['Center one object in its section, or in the view', [['alt', 'H'], ['alt', 'V']]],
    ['Distribute horizontal spacing', [['ctrl', 'alt', 'H']]],
    ['Distribute vertical spacing', [['ctrl', 'alt', 'V']]],
  ]],
  ['Reorder · select a row, column or grid', [
    ['Reorder frames', [[{ g: 'Drag a center dot' }]]],
    ['Cancel reorder drag', [['Esc']]],
  ]],
  ['Add pages and components', [
    ['Open or close the panel', [['mod', 'K']]],
    ['Switch between Pages and Components', [['Tab']]],
    ['Move the highlight', [['↑'], ['↓']]],
    ['Select a range of results', [['shift', '↑'], ['shift', '↓']]],
    ['Unfold or fold a folder or a page\u2019s states (empty search)', [['→'], ['←']]],
    ['Fold or unfold the highlighted folder', [['Enter']]],
    ['Add what is selected in this tab, or the highlighted row', [['Enter']]],
    ['Clear the selection, then the search, then close', [['Esc']]],
    ['Place what you picked, where you click the canvas', [[click]]],
    ['Place rows dragged out of the panel', [[{ g: 'Drag a row onto the canvas' }]]],
    ['Move the canvas while holding them (they stay in hand)', [['Space', drag]]],
    ['Put back what is in hand', [['Esc']]],
  ]],
  ['Home screen · Canvas and Page Manager', [
    ['Bring a window to the front', [[{ g: 'Click it, or its icon in the dock' }]]],
    ['Move or resize a window', [[{ g: 'Drag its title bar, or an edge or corner' }]]],
    ['Snap a window to the left or right half', [[{ g: 'Drag its title bar to the edge' }]]],
    ['Close the window in front', [['ctrl', 'W']]],
    ['Close the windows of a dock icon', [[{ g: 'Right-click its dock icon' }]]],
    ['Pick one of the windows of a dock icon', [[{ g: 'Hover the icon, then click a row' }]]],
    ['Fill the screen with a window, or bring it back', [[{ g: 'Double-click its title bar, or the green button' }]]],
    ['Search every folder of the list', [['mod', 'F']]],
    ['Back, Forward', [['mod', '['], ['mod', ']']]],
    ['Up one folder', [['mod', '↑']]],
    ['Move through the files', [[arrows]]],
    ['Choose several', [['mod', click], ['shift', click], ['mod', 'A']]],
    ['Open a folder, canvas or page', [['Enter'], [{ g: 'Double-click' }]]],
    ['Rename a folder', [['F2']]],
    ['Delete a chosen folder (what it holds moves up)', [['backspace'], ['Delete']]],
    ['Put into a folder, or into a new order', [[{ g: 'Drag onto a folder, or between two' }]]],
    ['Clear the search, then the choice', [['Esc']]],
    ['Undo, Redo a change to folders or canvases', [['mod', 'Z'], ['mod', 'shift', 'Z']]],
  ]],
  ['Home screen · Product change log', [
    ['Find in a change log', [['mod', 'F']]],
    ['Next or previous result in a change log', [['Enter'], ['shift', 'Enter'], ['mod', 'G']]],
    ['Choose a day of a change log', [[{ g: 'Click it' }], [arrows]]],
    ['Choose a range of days in the calendar', [[{ g: 'Click a day, then another' }], [arrows]]],
  ]],
  ['Layers', [
    ['Bring forward', [['mod', ']']]],
    ['Send backward', [['mod', '[']]],
    ['Bring to front', [['mod', 'shift', ']']]],
    ['Send to back', [['mod', 'shift', '[']]],
    ['Select a range', [['shift', click]]],
    ['Toggle individual layers', [['mod', { g: 'click' }]]],
    ['Search layers', [['mod', 'F']]],
    ['Move through the layer results', [['↑'], ['↓']]],
    ['Show the highlighted layer result', [['Enter']]],
    ['Close the layer search', [['Esc']]],
  ]],
  ['Fields and menus', [
    ['Save frame name / apply zoom', [['Enter']]],
    ['Cancel rename / reset zoom', [['Esc']]],
    ['Move through context menu', [['↑'], ['↓']]],
    ['First / last menu item', [['Home'], ['End']]],
    ['Activate menu item', [['Enter'], ['Space']]],
  ]],
];

const names = {
  mac: { mod: ['⌘', 'Command'], alt: ['⌥', 'Option'], shift: ['⇧', 'Shift'], ctrl: ['Ctrl', 'Control'], backspace: ['⌫', 'Backspace'] },
  win: { mod: ['Ctrl', 'Control'], alt: ['Alt', 'Alt'], shift: ['Shift', 'Shift'], ctrl: ['Ctrl', 'Control'], backspace: ['Backspace', 'Backspace'] },
};
const el = (tag, className, text) => h(tag, { class: className || undefined }, text ?? null);

// The four arrow keys laid out as on a keyboard: one above, three below.
const arrowKeys = [['↑', 'Up arrow', 'up'], ['←', 'Left arrow', 'left'], ['↓', 'Down arrow', 'down'], ['→', 'Right arrow', 'right']];
function key(token, kind) {
  if (typeof token === 'object' && token.arrows) {
    const cluster = el('span', 'shortcut-arrows');
    cluster.setAttribute('role', 'group');
    cluster.setAttribute('aria-label', 'Arrow keys');
    for (const [glyph, name, place] of arrowKeys) cluster.append(Kbd({ 'aria-label': name, dataset: { arrow: place } }, glyph));
    return cluster;
  }
  if (typeof token === 'object') {
    return Kbd({ gesture: true }, Icon('mouse'), token.g);
  }
  const named = names[kind][token];
  return Kbd({ 'aria-label': named && named[0] !== named[1] ? named[1] : undefined }, named ? named[0] : token);
}

function render(body, kind) {
  body.replaceChildren();
  sections.forEach(([title, rows], index) => {
    const titleId = `shortcut-group-${index}`;
    const section = Section({ title, titleId, tone: 'muted', 'aria-labelledby': titleId });
    const list = el('dl');
    for (const [label, spec] of rows) {
      const options = Array.isArray(spec) ? spec : spec[kind];
      const row = el('div', 'shortcut-row');
      const keys = el('dd');
      options.forEach((chord, n) => {
        if (n) keys.append(el('span', 'shortcut-or', 'or'));
        const pad = chord.some(token => token.arrows);
        const group = el('span', pad ? 'shortcut-chord shortcut-keypad' : 'shortcut-chord');
        chord.forEach((token, i) => {
          if (pad && i) group.append(el('span', 'shortcut-plus', '+'));
          group.append(key(token, kind));
        });
        if (pad) row.classList.add('shortcut-row-stack');
        keys.append(group);
      });
      row.append(el('dt', '', label), keys);
      list.append(row);
    }
    section.append(list);
    body.append(section);
  });
}

const dialog = document.querySelector('#shortcuts');
const body = dialog.querySelector('.shortcuts-body');
const toggle = dialog.querySelector('#shortcuts-platform');
function sync() {
  const kind = platform();
  const scroll = body.scrollTop;
  render(body, kind);
  body.scrollTop = scroll;
  toggle.setValue(kind);
}
toggle.addEventListener('change', event => setPlatform(event.detail));
window.addEventListener('desos:platform', sync);
sync();
