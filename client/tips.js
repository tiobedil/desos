import { h, Section, Disclosure, Input, Icon } from './ui/index.js';
import { matchRange, NO_RESULTS } from './ui/spotlight-model.js';
import { marked } from './ui/spotlight.js';

// Guide (More menu, in the code still "tips"): how to do the things the interface does not say out loud. One accordion row per
// feature, grouped by what it is about. Keep this current: every feature people can use without a
// visible button or label (a shortcut, a double click, a modifier key, a hidden handle) gets a row
// here, in the same change that adds it. Keys are written for the Mac; on Windows, Option is Alt
// and Command is Ctrl.
const groups = [
  ['Moving around', [
    ['Pan and zoom', 'Hold Space and drag, or drag with the middle mouse button, to pan. Hold Command (Ctrl on Windows) and scroll, or pinch on a trackpad, to zoom at the pointer. The ... button next to the zoom field has Zoom to 100%, Fit all (Shift+1) and Fit to frame (Shift+2), which fills the window with what you selected.'],
    ['Sideways scrolling', 'Scrolling sideways pans, like up and down. If you prefer it to zoom, turn on the switch in More → Settings. Then panning sideways needs Shift held.'],
    ['Edge scrolling', 'Drag something near the edge of the window and the canvas follows, so you can carry it a long way in one move.'],
    ['Keyboard focus', 'Press Tab to move through buttons and fields. The outline that shows where focus is appears only after you press Tab; clicking, arrow keys and Enter do not draw one.'],
    ['Move the toolbar', 'Drag the dotted handle at the start of the toolbar to move it. Dashed outlines show the six places it can sit: left, centre and right, along the bottom or the top. It snaps to the one nearest where you let go, and the one it will take is tinted. With the handle focused, the arrow keys step between the places. Beside the Layers panel it follows the panel as it opens and closes.'],
    ['Find a selection that left the screen', 'When what you selected is out of view, a line on the nearest edge of the window shows which way it is. Shift+2 brings it back.'],
  ]],
  ['Selecting and moving', [
    ['Select several things', 'Click one, then Shift+click to add or remove others. Drag on empty canvas to draw a box around what you want. Command+A selects everything.'],
    ['Keep a drag straight', 'Hold Shift while dragging to move along one line only. The first direction you move in decides which.'],
    ['Copy while dragging', 'Hold Option while you drag to leave a copy behind and carry the copy. You can press Option in the middle of a drag, and letting go of it takes the copy away again. Command+D copies in one step. This works for frames, texts and sections (with everything inside them).'],
    ['Nudge with the keys', 'Arrow keys move the selection 10 px, and 20 px with Shift. It works while Option is held, and for sections too.'],
    ['Snapping and guides', 'Edges, centres and equal gaps snap while you drag or resize, and a guide line shows what you snapped to. Things snap only to objects you can see on screen (even a sliver counts), edges, centres and gaps alike; zoom out to line up with something farther away. Things dropped into a section snap to its middle.'],
    ['Right-click menu', 'Right-click a frame, text, section or layer to duplicate or delete it. Delete and Backspace delete the selection; deleting a section deletes everything inside it.'],
    ['Undo and redo', 'Command+Z and Shift+Command+Z undo and redo almost everything: moves, resizes, new sections, arrows, layer order. One drag is one step. A new board or folder, a rename, a move and a delete in the Boards section are steps too, in the same line as your edits: the newest thing you did comes back first, and Undo takes you back to the board it was done on. These steps are kept for this tab only, until you close it.'],
  ]],
  ['Spacing and alignment', [
    ['Set the gap between things', 'Select two or more and a Gap field appears under them. Type a number to space them evenly. A grid has one for rows and one for columns. For sections the gap is measured from the bottom of the header, like frames.'],
    ['Align and distribute', 'With two or more selected, Option+A, H and D line them up left, centre and right; Option+W, V and S line up top, middle and bottom. Control+Option+H or V spreads three or more with equal gaps. With one thing selected, Option+H or V centres it in its section, or in the window if it is in none.'],
    ['Measure distances', 'Hold Option with something selected to see the gaps to what is around it. Point at another object, a decision or an arrow to measure to that one only.'],
    ['Reorder a row, column or grid', 'Select frames that sit in a neat row, column or grid and a dot appears in the middle of each. Drag one onto another frame\u2019s place and the others shift to make room.'],
  ]],
  ['Frames', [
    ['Resize a frame', 'Pick Custom in the preset menu to drag the handles or type a width and height. Shift keeps the shape, and Option resizes from the middle. Device presets keep their size; phones and tablets get a button to turn them sideways. With several frames selected, the Preset menu under them sets them all at once.'],
    ['Rename a frame', 'Double-click its title, or its name in the Layers panel. Enter saves and Escape cancels.'],
    ['Dark mode for one frame', 'The half-moon button on a frame\u2019s header switches only that frame. With several frames selected it sets them all the same.'],
    ['Preview full screen', 'The expand button on the header shows a frame alone, at the size of the window. Press Escape, or use Back to canvas in the small menu tab on the edge, to come back. Drag the tab to any height on the left or right edge. Near the edge it only slides along it; pull it further away and it lifts off, then snaps to the nearest edge when you let go.'],
    ['Touch screens', 'Frames with a phone or tablet preset act like a touch device: the pointer becomes a round touch dot inside them.'],
    ['Narrow headers', 'When a header is too narrow for all its buttons they fold into one ... button that opens a menu with them. Zoomed far out, headers shrink with the canvas and lose their buttons; the title shrinks with them.'],
    ['States of a page', 'A page can have states: the same page shown empty, filled, with an error, signed in or out, each in a frame of its own. In the Add pages panel the "N states" pill on a page\u2019s row unfolds them (Right and Left do it with an empty search). The stacked icon left of a state frame\u2019s name says which page it is a state of. The page inside is real and works as usual; the refresh button on the header starts it in its state again. Your coding agent adds and changes states; there is no button for that.'],
    ['Frames whose page went missing', 'A page you removed from the project stays as a faded frame with its place and size. It turns back into the page if the page returns.'],
  ]],
  ['Adding pages and components', [
    ['Add pages and components', 'Press Command+K or the + button. Each page or component you add becomes a frame on the board. Tab switches between Pages and Components, Shift+click or Shift+arrows pick a range, and Enter adds what you picked.'],
    ['Place them where you want', 'After picking, a small card follows the pointer. Click the canvas to put them down there, or drag rows straight out of the panel. Escape puts them back. While you hold them you can still move the canvas, with the wheel, Space, the middle button or a plain drag.'],
    ['Component dials', 'A component frame has dials on its right, one for each option the component has. Reset puts them back, and Minimize hides them. Each frame keeps its own values. In a full-screen preview, the minimized dials are a small tab on the edge, like the menu tab: drag it up and down the edge, or pull it away to carry it to the other edge.'],
  ]],
  ['Layers', [
    ['Select and reorder layers', 'Click a layer to select it, Shift+click for a range, Command+click to add or remove one. Press and drag a row to reorder it; a line in the accent colour shows where it will land. Command+[ and ] move the selection one step, and add Shift to send it to the back or front.'],
    ['Sections of the panel', 'The top left panel has three sections, each opened and closed by the arrow at the start of its heading: Boards (the boards and folders of this canvas, see Switch boards), Layers and, at the bottom, Arrows (every arrow and decision, which are always drawn over everything else, so their rows cannot be dragged). Arrows starts closed (its arrow then points up), and closed it stays at the bottom edge of the panel, and opening it slides it up to 260 px (less when it has fewer rows). The button at the end of the Layers heading opens or closes every section in the list at once. Click a row to select it on the canvas; Shift+click and Command+click add more. An arrow is named by its text, or by the two things it joins. The panel fills the height of the window, and its arrow button collapses it to a bar showing only the canvas name. Each section scrolls on its own and gets an equal share of the height; a short one takes only what it needs. Drag the line between two open sections, or focus it and press Up or Down, to resize them, and double click it (or press Escape) to share the height equally again.'],
    ['Layers and sections', 'Drop a layer onto the middle of a section row to put it inside that section, or beside a row to put it at that row\u2019s level. The arrow on a section row folds what is inside. Selecting something inside a folded section opens it.'],
    ['Search layers', 'Click the magnifier on the Layers heading, or press Command+F. The panel turns into a search: type part of a name and click a result, or press Enter on the highlighted one, to select it and bring it into view. Escape or the X goes back to the panel.'],
    ['Resize or close the panel', 'Drag the right edge of the Layers panel to make it wider. Hold still for two seconds to see its width, and double-click the edge to bring it back to the default width. The button in its header closes and opens the sidebar.'],
  ]],
  ['Sections', [
    ['Draw a section', 'Press S, then drag a box, or click once for a default one. A section holds frames, texts, arrows and other sections, and moves them with it. Grab it by its header; dragging inside it draws a box that selects what it holds. A selection box from outside takes the section when it touches its header, or an empty part of it; when it touches only what the section holds, it takes those instead. Drag something over a section and hold it there for half a second: it shows in front of the section, and joins it when you let go.'],
    ['Wrap things in a section', 'Select anything and press Shift+S to wrap it in a new section with comfortable padding.'],
    ['Fit a section to its contents', 'Double-click a side or corner of a selected section to pull just that side (or both sides of the corner) in to what it holds, with padding counted from the bottom of any header (400 px above, 200 px on the other sides). Hold Option while double-clicking to fit every side.'],
    ['Title and description', 'Double-click a section\u2019s title or description to edit it. The ... button on its header shows or hides either one without losing the words.'],
  ]],
  ['Arrows, text and decisions', [
    ['Draw arrows', 'The Arrow tool draws elbow arrows to start with; the caret beside it picks another type. Press A for a straight arrow or E for an elbow arrow, then drag. Point at the edge of a frame, text, section or decision and a dot appears in the middle of that side; when it fills with colour, letting go attaches the arrow there. Attached ends follow the thing when it moves or resizes.'],
    ['Bend and straighten', 'Drag the dot in the middle of a straight arrow to curve it. Reset to straight in the toolbar undoes it. On an elbow arrow, drag a segment to move it, double-click a segment to add a bend and double-click a bend to remove it. Reset bends starts the route again.'],
    ['Text on an arrow', 'Double-click the line, or use Add text in the toolbar. Drag the text to slide it along the arrow.'],
    ['Decisions', 'Double-click a free end of an arrow to turn it into a diamond where the flow splits. Drag out of a free corner of a selected diamond to draw a branch. Double-click it to write text, and it becomes a box. Enter starts a new line, as many as you like; Escape, Command (Ctrl)+Enter or a click elsewhere finishes. A decision that is not selected shows its first three lines; select it to see all of them.'],
    ['Write text', 'Press T, then click, or drag to set the width. Double-click a text or press Enter to edit it. Command+B and Command+I make the selected words, or the whole text, bold or italic.'],
  ]],
  ['Boards and canvases', [
    ['Canvases and boards', 'A canvas is a folder in your project that holds boards, like the pages of a design file. Each board has its own frames, texts, arrows and sections, kept in its own file. Open the same canvas in two tabs and put each tab on a different board: both stay in step with the files, and a change on one board never touches the other.'],
    ['Switch boards', 'The Boards section of the top left panel lists the boards of this canvas, and the board you are on is chosen. Click a board to go to it in this tab; right-click it and choose Open in new tab (or middle-click it) to keep both. The buttons at the end of the Boards heading are, left to right, fold or unfold every folder, add a folder and add a board (it goes to it). Double-click the board you are on, or press F2 on a board, to rename it. There is nothing to save: a board keeps itself, so Command+S only tells you that.'],
    ['Back to the home screen', 'Choose Home screen in the More menu (the three-line button in the top left panel), or press your browser\u2019s Back button after opening a canvas from there, to see every canvas of the project and the Page Manager.'],
    ['Export a canvas as a file', 'More, then Export canvas file, downloads the canvas with all its boards (and their folders) as one file. In the Canvas app of the home screen, right-click a canvas and choose Export, and Import in its toolbar turns such a file back into a canvas.'],
    ['Folders for boards', 'The add-folder button at the end of the Boards heading makes a folder (inside the folder you have chosen, if you chose one) and lets you name it on the spot; right-clicking a folder and choosing New folder makes one inside it. Spaces in a folder name become dashes. They are real folders in your project, so they are in git, and they go up to 6 levels deep. Click the arrow at the end of a folder row to unfold or fold it, and double-click its name to rename it.'],
    ['Move a board or folder', 'Press and drag a row like a layer: over the middle of a folder it goes inside, on top; between rows a line shows the gap it will take, and moving the pointer sideways picks the folder level. Drop it at the top level to take it out of a folder. Escape cancels. A folder moves with everything in it, and the order is saved in a file in the canvas folder (`.order.json`), so it is in git and anyone who pulls sees the same order.'],
    ['Rename or delete a board or folder', 'Right-click a row (or press the Menu key on a focused one) and choose Rename or Delete; the Delete key on a focused row deletes it too. Deleting the board you are on takes you to the board right above it in the list (or the one below, when it was the first). Deleting a folder keeps what is in it: its boards and folders move up into the folder it was in. A canvas always keeps one board: deleting every board keeps the one you are on, and a canvas with a single board has no Delete. A delete can be undone from the message at the bottom of the canvas, folders included.'],
    ['Choose several rows', 'In the Boards section, Command (Ctrl) + click adds or removes one board or folder, and Shift + click chooses everything between the last one you clicked and this one (only these choose: a plain click on a board opens it, a plain click on a folder does nothing, and a folder opens and closes only by the arrow on its row). A click anywhere else, a plain click on a row or a click on the arrow of a folder lets go of the chosen rows. The ones you choose fill with a faded accent color, and the board you are on shows a deeper shade of it when you choose it too, so you still see which one is open. You can start from the board you are on. Drag one of them to move them all, or right-click to delete them.'],
  ]],
  ['Home screen', [
    ['Canvas and Page Manager', 'The home screen is a desktop with four apps in its dock: Canvas, for your canvases, Page Manager, for the pages of your project, Product change log, for what changed in your product, and Settings, for Dark mode, the change log and the install guide (the More menu of a canvas has them too). Click an icon to open its window, and click it again to bring that window to the front. Drag a window by anywhere on its title bar (its buttons and search field too: a drag moves the window, a click still clicks) to move it, and by any edge or corner to resize it. The red button at its top left shuts it; the green one beside it fills the screen edge to edge above the dock (a double click on the title bar does the same), and pressing it again brings the window back, snapped to its half again if it was. Any of them can be open at once: the one in front is the one you work in, and the first click on the one behind only brings it to the front. A reload opens the same windows again, where you left them, with the same one in front.'],
    ['Snap a window to half the screen', 'Drag a window by its title bar until the pointer touches the left or right edge of the screen: a tinted outline shows the half it will fill, and letting go puts it there. Drag it away again and it takes back the size it had.'],
    ['Several windows of one app', 'The Product change log can have many windows (the app, and one for each page, state or Global you open). While more than one is open, its dock icon shows how many, and pointing at the icon lists them above it: click a row to bring that window to the front, or the cross that shows at the end of the row under the pointer to close it. With only one window there is no count and no list.'],
    ['Close windows from the dock', 'Right-click a dock icon and choose Close to shut its window; when the icon holds several windows the choice is Close all. Ctrl+W shuts the window in front, wherever the keyboard focus is. Command+W does the same in a browser that passes it to the page, but Chrome, Edge and Firefox keep it for closing the tab, which is why the shortcut is Ctrl+W.'],
    ['Open a canvas', 'In Canvas, double-click a canvas (or press Enter on it) to open it. Right-click it for Open in new tab, Rename (the name turns into a field you type in; Enter saves, Escape cancels), Duplicate, Export, Move to and Delete. Your browser\u2019s Back button brings you back to the home screen, also in a tab opened with Open in new tab.'],
    ['Folders for canvases', 'New folder in the Canvas toolbar makes a folder where you are, with its name ready to type over; Enter keeps it and Escape keeps \u201cNew folder\u201d. Double-click a folder to go in; Back, or a folder in the path at the top, takes you out. Drag canvases onto a folder, or right-click and choose Move to. Deleting a folder never deletes a canvas: what it held moves up one level.'],
    ['Unfold folders in a list', 'In the list view of Canvas and Page Manager, click the arrow at the left of a folder to unfold it in place: its canvases, pages and folders appear below it, a step further in, and the arrow turns to point up. Click it again to fold it. Only the arrow does this: clicking the folder chooses it, and a double click opens it. With the folder chosen, the Right arrow key unfolds it and the Left arrow key folds it (on a row inside a folder, Left goes to that folder). In Page Manager, a page that has states has an arrow too: unfold it to see its states right below it, in their own folders, and double-click one to open it in a new tab. Those rows are only for looking and opening; to change them, double-click the page and work inside it. Big pictures and search results show one level only.'],
    ['Choose several files with a box', 'In Canvas and Page Manager, press on empty space and drag: a box grows and everything it touches is chosen, then you can drag the lot into a folder or right-click for Move to. Hold Shift or Command to keep what was already chosen. Drag to the top or bottom edge of the window and the list scrolls on. A press on empty space without dragging lets go of everything.'],
    ['Folders for pages', 'Page Manager lists your Production and Prototype pages, chosen in the sidebar. New folder makes a folder where you are, with its name ready to type over; folders go inside folders as deep as you like. Drag pages onto a folder (or onto a folder in the path at the top, or onto their own list in the sidebar), or right-click and choose Move to. Rename a folder with F2, or right-click it and choose Rename: its name becomes a field you type in, Enter saves and Escape cancels; Delete removes a chosen folder. Pages are never deleted here and never move between Production and Prototypes; deleting a folder keeps its pages.'],
    ['States in folders', 'A page with states shows how many it has. Double-click it to open its states like a folder (in the list you can also unfold it with its arrow), and make folders for them there, such as one folder for three error states. Double-click a page without states to open the real page in a new tab.'],
    ['Product change log', 'The emerald clock in the dock opens the change log of the product your project builds (not of desOS: that one is in Settings). Its files follow the Page Manager exactly: the same folders and order, with Global first (changes that touched every page), then Production and Prototypes, each page with its states, and Deleted pages last (a page removed from the project keeps its history there). Above them, under a divider, All changes (the app opens on it) lists every change of the product in folded rows: a day, then the pages that changed that day, then their states. Open them one by one; ten days load first and ten more each time you scroll to the end, the date field in the title bar, left of the search field, works like the one in a single change log, and both it and the search field look through every day, not only the ones loaded. While you search in All changes, the days and pages that hold a match open on their own. A search through Production or Prototypes finds states too: the state shows under its page, and the other states of that page stay hidden. You can only look and search; an agent writes it, from your commits, and a banner says when commits are not in it yet. Double-click a page, a state or Global to open its change log in a window of its own: the days are on the left, newest first, under a date field: click it for a calendar where a click on a day shows only that day and a click on a second day shows every day between them (a dot marks the days that have changes; the arrow keys move through it, and the cross beside the field brings every day back); the changes of the chosen day, grouped like the desOS change log, are on the right. A change that touched several pages shows in each of them, and only one that touched every page shows in Global. There are no versions, only days. The field in the title bar finds words in all the days: it counts the places (3/12) and Enter, or the arrows that appear beside it, goes to the next one, even on another day. Shift+Enter goes back. Command+F (Ctrl+F) jumps to the field, and Escape clears it.'],
    ['Search the files', 'The search field at the top of a window looks through every folder of the list you are in. A folder whose name matches shows everything in it, and every result says which folder it sits in. Command+F (Ctrl+F) jumps to the field and Escape clears it.'],
    ['Choose and arrange', 'Click to choose one, Command+click (Ctrl+click) to add or remove one, Shift+click for a range, and Command+A for all. Arrow keys move through them and Enter opens. Drag one between two others to put it there: the order is kept in the project for everyone. In the list, a line always shows where it will land, even below the last row or below a page\u2019s unfolded states, and moving the pointer left or right changes its level, like in Layers: further right puts it inside the folder above, further left takes it out of that folder. The two buttons beside the search field switch between big pictures and a list; each window remembers its choice. Command+[ and Command+] go Back and Forward, and Command+Up goes up one folder.'],
    ['Undo and Redo on the home screen', 'In Canvas and Page Manager, Command+Z (Ctrl+Z) undoes the last change made in the window in front (wherever the keyboard focus is, except in a text field), and Command+Shift+Z (Ctrl+Shift+Z) redoes it: new, renamed, moved and deleted folders, a new order, things put into folders, and renamed, duplicated, imported or deleted canvases (a deleted canvas comes back with all its boards). Each window keeps its own steps until the page is reloaded. When someone or an agent changed the same thing since, the step is refused and nothing changes.'],
  ]],
  ['AI agents', [
    ['Let an AI agent edit the canvas', 'An agent can do everything you can do here, with nothing running: in the project it runs desos describe to read the canvas and desos do to change it (desos schema lists every command), or it connects to desos mcp. If the canvas is open you see its changes within a second. desos screenshot gives it a picture to check its work.'],
    ['Where boards are kept', 'Each board is kept in a file in the project (dev/canvas/canvases/<canvas>/boards/, beside the list of pages). Commit them to share the canvas; git shows what an agent changed. Your own view, the zoom and the panel sizes, stays in your browser. When a board\u2019s file changes while it is open (an agent, another tab, a git checkout), the tab loads it as soon as you stop dragging or typing. The canvas and layouts of an older version were moved into a canvas called Main, one board each, so nothing is lost. Boards were called pages before version 2; their folder (pages/) is renamed boards/ the first time the canvas opens.'],
  ]],
];

// ---- Search: it works like the search in the Add panel (Command+K) ------------------------------
// A query matches a tip's title, or a group's name (then every tip of the group shows). Every letter of
// the query must appear in the title in the same order, letters may be skipped, and the span from the
// first to the last matched letter is marked. The text of a tip matches too, but only as typed (no
// skipped letters), and a tip found only by its text opens so the mark is visible. Up and Down move
// the highlight, Enter opens or closes the highlighted tip, Escape clears the query, then closes.
const dialog = document.querySelector('#tips');
const body = dialog.querySelector('.tips-body');
const input = Input({ id: 'tips-search', role: 'combobox', 'aria-label': 'Search the guide', 'aria-controls': 'tips-list', 'aria-expanded': 'true', 'aria-autocomplete': 'list', autocomplete: 'off', spellcheck: 'false', placeholder: 'Search the guide' });
input.setAttribute('autofocus', '');
body.before(h('div', { class: 'ui-spotlight-search tips-search' }, Icon('search'), input));
body.id = 'tips-list';
body.setAttribute('role', 'listbox');
const empty = h('div', { class: 'tips-empty' }, h('strong', {}, NO_RESULTS.title), h('p', {}, NO_RESULTS.text));
empty.hidden = true;

const rows = [], sections = [];
let n = 0;
for (const [title, items] of groups) {
  const section = Section({ title, tone: 'muted', className: 'tips-group' });
  const entry = { title, section, heading: section.querySelector('h3'), rows: [] };
  for (const [label, text] of items) {
    const id = `tip-${n++}`;
    const copy = h('p', {}, text);
    const disclosure = Disclosure({ id, label, count: '', open: false, onToggle: () => { row.auto = false; } }, copy);
    const toggle = disclosure.querySelector('.ui-disclosure-toggle');
    toggle.id = `${id}-toggle`; toggle.setAttribute('role', 'option');
    const row = { label, text, disclosure, toggle, copy, labelEl: disclosure.querySelector('.ui-disclosure-label'), auto: false };
    entry.rows.push(row); rows.push(row);
  }
  sections.push(entry);
}

let shown = [], active = null;
const contiguous = (text, query) => { const at = text.toLowerCase().indexOf(query.trim().toLowerCase()); return at < 0 || !query.trim() ? null : [at, at + query.trim().length]; };

function highlight(row, scroll = false) {
  if (active) active.toggle.removeAttribute('data-active');
  active = row;
  if (row) { row.toggle.setAttribute('data-active', ''); if (scroll) row.toggle.scrollIntoView({ block: 'nearest' }); input.setAttribute('aria-activedescendant', row.toggle.id); }
  else input.removeAttribute('aria-activedescendant');
}

function render() {
  const query = input.value, blank = !query.trim();
  shown = [];
  const visible = [];
  for (const entry of sections) {
    const groupRange = matchRange(entry.title, query), found = [];
    entry.heading.replaceChildren(...marked(entry.title, groupRange));
    for (const row of entry.rows) {
      const titleRange = matchRange(row.label, query), textRange = contiguous(row.text, query);
      if (!blank && !groupRange && !titleRange && !textRange) continue;
      row.labelEl.replaceChildren(...marked(row.label, titleRange));
      row.copy.replaceChildren(...marked(row.text, textRange));
      const byText = !blank && !groupRange && !titleRange;
      if (byText && !row.disclosure.open()) { row.disclosure.setOpen(true); row.auto = true; }
      else if (!byText && row.auto) { row.disclosure.setOpen(false); row.auto = false; }
      found.push(row.disclosure); shown.push(row);
    }
    for (const row of entry.rows) if (!shown.includes(row) && row.auto) { row.disclosure.setOpen(false); row.auto = false; }
    entry.section.replaceChildren(entry.heading, ...found);
    if (found.length) visible.push(entry.section);
  }
  body.replaceChildren(...visible, empty);
  empty.hidden = visible.length > 0;
  highlight(shown[0] ?? null);
}
render();

input.addEventListener('input', () => { render(); body.scrollTop = 0; });
input.addEventListener('keydown', event => {
  const { key } = event;
  if (key === 'ArrowDown' || key === 'ArrowUp') {
    event.preventDefault();
    if (!shown.length) return;
    const at = shown.indexOf(active);
    highlight(shown[(at + (key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length], true);
  } else if (key === 'Home' || key === 'End') {
    if (event.metaKey || event.ctrlKey) return;
    event.preventDefault(); highlight(shown[key === 'Home' ? 0 : shown.length - 1] ?? null, true);
  } else if (key === 'Enter') {
    event.preventDefault(); active?.toggle.click();
  } else if (key === 'Escape' && input.value) {
    event.preventDefault(); event.stopPropagation(); input.value = ''; render(); body.scrollTop = 0;
  }
});
// Focus stays in the search field; a click on a tip still opens it. Only a real mouse move moves the highlight.
body.addEventListener('pointerdown', event => event.preventDefault());
let pointerX = -1, pointerY = -1;
body.addEventListener('pointermove', event => {
  const moved = event.clientX !== pointerX || event.clientY !== pointerY;
  pointerX = event.clientX; pointerY = event.clientY;
  const toggle = event.target.closest?.('.ui-disclosure-toggle');
  const row = toggle && rows.find(r => r.toggle === toggle);
  if (moved && row && row !== active) highlight(row);
});
