import { h, Section, Button, DialogFooter } from './ui/index.js';

// What changed for the person using the canvas, newest first. Only user-visible
// changes belong here: new things you can do, things that work differently,
// fixes you would have noticed, and speed. Build, release and refactor work
// never gets an entry. `type` is one of: new, improved, fixed, faster.
//
// An entry's `summary` is for the GitHub release notes only; this dialog does not show it.
//
// New items go in the `unreleased` entry on top. On release,
// scripts/stamp-changelog.mjs gives it the real version and date and adds a fresh
// empty one. Keep that entry's shape.
export const entries = [
  {
    unreleased: true,
    summary: 'Frame titles now stay on the frame when you zoom far out: the header and its title shrink together with the canvas. Double-clicking the left panel\u2019s edge restores its default width. The toolbar can be docked in six places. The Add panel opens in the middle of the window. The Arrow tool starts as an elbow arrow. Frames glow while their page loads. Frames added together no longer overlap.',
    items: [
      { type: 'fixed', text: 'Wrapping things with Shift+S now leaves the same room above as double-clicking a section\'s top corner, so the section\'s header has space.' },
      { type: 'fixed', text: 'Adding several frames at once no longer stacks them over each other: each one now starts after the full width of the one before it.' },
      { type: 'improved', text: 'A frame shows a soft, moving colour glow while its page loads, then the page fades in through it.' },
      { type: 'improved', text: 'The Arrow tool now draws elbow arrows to start with. Press A or use the caret beside it for a straight arrow.' },
      { type: 'improved', text: 'The Add panel (Command+K) opens in the middle of the window, is wider (600 px) and floats on a deeper shadow.' },
      { type: 'new', text: 'Drag the handle at the start of the toolbar to dock it bottom or top, left, centre or right. Dashed outlines show each place, and it snaps to the nearest.' },
      { type: 'new', text: 'Double-click the right edge of the left panel to bring it back to its default width.' },
      { type: 'improved', text: 'Zoomed far out, a frame keeps its title: it shrinks together with the header instead of disappearing.' },
    ],
  },
  {
    version: '1.0.0',
    date: '2026-12-08T17:33:10.235Z',
    summary: 'A project can now hold several canvases, and each canvas holds pages, like a design file. Every page saves itself in its own file, so you can open one canvas in two browser tabs, put each tab on a different page, and both stay in step. What you put on the canvas, formerly called a screen, is now a frame, and the Layers panel now lists arrows and decisions too. This release changes where canvases are stored and how agents name them, so it is a major version: your old canvas and saved layouts move into a canvas called Main on first start.',
    items: [
      { type: 'new', text: 'Undo and Redo now also take back and redo what you do to pages and folders: a new page or folder, a rename, a move or reorder, and a delete. They come in the same order as your edits on the page, and they follow you to another page (undoing a new page goes back to the one you were on).' },
      { type: 'improved', text: 'A new folder is no longer chosen when it appears: it goes straight to being named.' },
      { type: 'improved', text: 'New page and New folder open the Pages section when it was closed, so you see what you made.' },
      { type: 'improved', text: 'Deleting the page you are on takes you to the page right above it in the list, or the one below it when there is none above.' },
      { type: 'fixed', text: 'Renaming the page you are on no longer reloads it, so the edits you made on it can still be undone.' },
      { type: 'new', text: 'The top left panel is redesigned in three sections, each folded smoothly by the arrow at the start of its heading: Pages, Arrows (every arrow and decision, closed to start with) and Layers, whose heading has a button that opens or closes every section in the list at once.' },
      { type: 'fixed', text: 'With Arrows closed, the line that resizes the sections above and below it sits on the top edge of Arrows instead of below it.' },
      { type: 'improved', text: 'The top left panel now always fills the height of the window. Each of its sections scrolls on its own and shares the height equally, and a short one takes only what it needs. Drag the line between two sections, which glows while you do, to resize them, and double click it to share the height equally again.' },
      { type: 'improved', text: 'The zoom controls moved to the bottom right, with Undo and Redo just left of them, and the More zoom options button is now the first one.' },
      { type: 'improved', text: 'The top left panel shows the name of the canvas instead of the logo, cut in the middle when it is long, and its collapse button is always there, even on an empty page. Collapsed, the panel is a 200 px bar.' },
      { type: 'new', text: 'A home page at /canvas/ lists every canvas of the project: open one, make a new one, or rename, copy, export, import or delete it from its menu.' },
      { type: 'new', text: 'A canvas now holds pages, and each page is its own board in its own file. Open the same canvas in two tabs, put each tab on a different page, and both stay in step with the files.' },
      { type: 'new', text: 'The pages and folders of a canvas are listed in the Pages section of the top left panel, and they work like layers: click a page to open it (or open it in a new tab from its menu) and a folder to fold or unfold it, drag rows to reorder them or into folders, double click to rename, and Shift or Command click to choose several. The Pages heading has three buttons: fold or unfold every folder, add a folder, and add a page. Pointing between the buttons shows no tooltip. There is nothing to save or load any more: a page keeps itself.' },
      { type: 'new', text: 'Export canvas file in the More menu downloads a whole canvas, with all its pages and folders, as one file; Import canvas file on the home page turns it back into a canvas.' },
      { type: 'improved', text: 'Layer names are now regular weight, and the icons in the top left panel are softer, so the names stand out more.' },
      { type: 'improved', text: 'The fold arrow on a Layers row no longer lights up a grey square when you point at it; only its colour changes.' },
      { type: 'improved', text: 'Your old canvas and saved layouts are moved into a canvas called Main on first start: the canvas is its first page and each layout is a page in the same folders and order.' },
      { type: 'improved', text: 'Editing a page in one tab no longer overwrites changes another tab made to a different page, and a page that someone deletes moves your tab to another page.' },
      { type: 'improved', text: 'What you put on the canvas, a screen before, is now called a frame everywhere: Add frames, the Frames tab, the panel and the messages. The project list is now dev/canvas/frames.js; screens.js is still read.' },
      { type: 'improved', text: 'Command+S no longer opens a Save dialog: it tells you that pages save themselves.' },
      { type: 'improved', text: 'All canvases in the More menu takes you back to the home page.' },
    ],
  },
  {
    version: '0.7.1',
    date: '2026-12-08T11:51:32.250Z',
    summary: 'Sections now behave like the other things on the canvas: Fit to screen, the gap field and Option/Alt alignment for a group, the arrow keys, Option/Alt copying and arrows that attach to them all work with them, and their measurements and snapping start at the top of the header. Letting go of Option/Alt while dragging now cancels the copy, for screens and sections alike. The canvas is twice as wide and tall again. Shift+S wraps a selection in a section, there is a Settings dialog, and the onboarding tour is removed. There are new Tips in the More menu, and the Layers panel moves a row when you drag anywhere on it. Arrow snap dots sit in the middle of each side and only show when you point at that side, the reorder dot sits in the middle of its screen, and the Layers panel closes and opens with sidebar icons. Saved layouts have their own Layouts button in the top left panel and open in a wider, resizable file-explorer style drawer with folders, drag to move, right-click actions, a search that works like the Add panel, Shift-click to choose several rows, and a true full screen. A section\'s header keeps its bottom edge in place and grows upward, and hugging, wrapping and measuring count from the bottom of a header, and hugging from the top leaves 400 px. Everything on the canvas can now also be done by an AI agent, from the command line or over MCP, because the canvas lives in a file in the project.',
    items: [
      { type: 'fixed', text: 'Dragging a screen or section no longer pulls a decision or arrow bend that sits next to other screens far away from it: they stay put unless a screen near them moves.' },
      { type: 'improved', text: 'Hugging a section to its contents from the top side now leaves 400 px above them instead of 200 px; the other sides keep 200 px.' },
      { type: 'fixed', text: 'Hugging a section to its contents, and wrapping things with Shift+S, now count the padding from the bottom of a screen\'s or section\'s header, so the gap is the same at every zoom even though headers change size.' },
      { type: 'fixed', text: 'Holding Option/Alt to measure now takes a section\'s top side from the bottom of its header, like a screen.' },
      { type: 'fixed', text: 'A section\'s header keeps its bottom edge on the section\'s top, like a screen\'s header: when it gets taller (a description, or a second line while you type) it grows upward and never into the section.' },
      { type: 'improved', text: 'When the canvas file changes and nothing of it is in view (an agent filled an empty canvas), the page zooms out to show everything instead of an empty screen.' },
      { type: 'new', text: 'An AI agent can now do everything you can do on the canvas, without a browser or a server running: the canvas is kept in one file in the project (canvas.json), and the tio-canvas command line or an MCP server reads and changes it. The open page shows the change within a second.' },
      { type: 'fixed', text: 'A section\'s outline now wraps its header too, so the header and the box read as one shape.' },
      { type: 'improved', text: 'In dark mode a section\'s outline is a little darker, so it sits quieter on the canvas.' },
      { type: 'new', text: 'Shift+S wraps the selected screens, texts and sections in a new section, with the same padding as double-clicking a section\'s side or corner.' },
      { type: 'new', text: 'Settings in the More menu. For now it holds one switch, under Tio\'s preference, with a note about why most people will not need it: sideways scrolling zooms the canvas, and panning sideways needs Shift. It is off by default.' },
      { type: 'fixed', text: 'While you hold pages or components picked in Add pages, you can still move the canvas (wheel, Space-drag, middle button, or a plain drag) without dropping them. They land when you click.' },
      { type: 'new', text: 'Tips in the More menu, under Guide & hotkeys: short how-tos for everything the interface does not say out loud, in an accordion grouped by topic, with a search field that works like the Add panel: skipped letters still match, the matched letters are coloured, and Up, Down and Enter move through and open the tips.' },
      { type: 'improved', text: 'In the Layers panel you press and drag anywhere on a row to move it, the grip dots are gone, and the line that shows where it will land is in the accent colour. Dragging across rows no longer selects them; click, Shift+click and Command+click still do.' },
      { type: 'improved', text: 'Tooltips were checked: the ends of an arrow now say that a double click adds a decision, and the middle of one says it adds text.' },
      { type: 'new', text: 'Layouts is now a button in the top left panel, between the title bar and the layers, instead of Load layout in the More menu.' },
      { type: 'new', text: 'Layouts can be put in folders, and folders in folders. They are real folders in your project, so they show up in git. The New folder button (a folder with a plus) sits beside the search field.' },
      { type: 'improved', text: 'The Layouts list looks like a file explorer, with Name, Author, Created, Screens and Sections columns (the arrows count is gone). The columns share the drawer\'s width and follow it when you resize it.' },
      { type: 'new', text: 'Press and drag a layout or a folder onto a folder to move it in, or out to the top level. Over a folder it is outlined in the accent colour; between rows a line shows the gap it will take.' },
      { type: 'improved', text: 'In the Layouts list, right-click a row to rename or delete it, or to make a folder inside a folder. Deleting a folder can be undone.' },
      { type: 'improved', text: 'Searching layouts works like the Add panel: skipped letters still match, the matched letters are coloured, and folders are found too. Up, Down and Enter move through the results.' },
      { type: 'improved', text: 'The Layouts drawer is wider (700 px) and can be resized from its right edge between 500 px and the whole window. The button beside Close makes it a true full screen. Its size, full screen and open folders are remembered.' },
      { type: 'improved', text: 'Long names in the Layouts list are cut in the middle, so you still see how they start and end, and pointing at one shows it in full.' },
      { type: 'new', text: 'Choose several layouts or folders in the Layouts list like in a file explorer: Command (Ctrl) + click adds or removes one, Shift + click chooses everything between two. You can only choose rows in the same folder. Drag them together, or right-click to delete them.' },
      { type: 'new', text: 'Save layout has two options: New layout, as before, or Replace a layout, which puts what is on the canvas into a layout you already saved, found by typing in a field (skipped letters still match) or by choosing from a list as wide as the field. It keeps its file, name, folder and place in the list. You are warned first that the old contents are lost, and only an earlier commit in git can bring them back.' },
      { type: 'improved', text: 'Select menus no longer shrink while pressed, and the field that picks a layout to replace turns its chevron up while its list is open, like a select.' },
      { type: 'fixed', text: 'A select menu in a component\'s controls opens right under its field, as wide as the field, instead of shifting sideways to clear a panel; the picker for a layout to replace sits the same distance from its field.' },
      { type: 'improved', text: 'The Save layout dialog keeps its height when you switch between New layout and Replace a layout.' },
      { type: 'fixed', text: 'Making a folder in Layouts before anything was saved to the project no longer fails.' },
      { type: 'new', text: 'The Layouts list now starts in your own order. Drag layouts and folders (mixed, in any folder) into the order you want: a line shows where they will land, and moving the pointer sideways picks the level. The order is kept in the project, in a small file next to your layouts, so anyone who pulls it sees the same order.' },
      { type: 'new', text: 'Click a column title in the Layouts list to sort by it, click again to reverse it, and a third time to go back to your own order. Any other order tints its whole column and shows an arrow on the title.' },
      { type: 'improved', text: 'In the Layouts list a click chooses a layout or folder and a double click opens it, as in a file explorer. The arrow beside a folder still folds it with one click. Clicking empty space lets go of the choice.' },
      { type: 'improved', text: 'Chosen rows in the Layouts list are tinted with a faded accent colour, so they no longer blend into the tint of a sorted column, and chosen rows that touch join into one block. Rows no longer change colour under the pointer.' },
      { type: 'improved', text: 'The search field in Layouts has its own Clear button, in the same style as the rest of the canvas, instead of the browser\'s.' },
      { type: 'improved', text: 'Searching Layouts with no match shows the same "No results" message as the Add panel.' },
      { type: 'fixed', text: 'Closing the confirmation that appears when you load a layout brings you back to that layout in the list, not into the search field.' },
      { type: 'improved', text: 'The focus ring (the outline around a button or field) now appears only after you press Tab. Clicking, arrow keys, Enter and Escape no longer draw one.' },
      { type: 'improved', text: 'Rows you can drag in the Layers panel and the Layouts list keep the normal arrow cursor, not a grabbing hand.' },
      { type: 'improved', text: 'When a file cannot be loaded as a layout, the dialog says so in its title and tells you the file may not be a layout JSON file or may not match one saved from this canvas.' },
      { type: 'improved', text: 'In the Layouts list, Upload file now sits to the right of New folder, a folder shows nothing in its other columns, and the Texts column is gone.' },
      { type: 'improved', text: 'Opening Layouts no longer puts the cursor in the search field, and a row stops being highlighted once the pointer leaves it. Typing or pressing an arrow key still goes to the search.' },
      { type: 'improved', text: 'Typing a space in a folder name makes it a dash, so folder names read like the folders in your repository.' },
      { type: 'fixed', text: 'Two sections side by side no longer show a Gap Y field, however differently their tops line up.' },
      { type: 'fixed', text: 'Cmd+[ and Cmd+] only reorder layers at the same level, so a frame can no longer end up below a frame inside a section without the Layers panel showing it.' },
      { type: 'improved', text: 'The Layouts button in the top left panel has a tree icon, since it opens a list of folders and layouts.' },
      { type: 'improved', text: 'The gap shown while a section snaps into a column is counted from the bottom of its header, like a frame, so it matches the Gap Y you set.' },
      { type: 'improved', text: 'The Created column in the Layouts list shows the date only, without the time, and the delete confirmation is as wide as the menu above it.' },
      { type: 'improved', text: 'In Settings, the note under Tio\'s preference is plain text under the heading, not a grey box.' },
      { type: 'improved', text: 'The onboarding tour is gone, and its menu item with it.' },
      { type: 'improved', text: 'Guide & hotkeys lists the newer shortcuts: wrap in a section, measuring with Option/Alt, centring, fitting a section, resizing with Shift or Option/Alt, and placing picked pages.' },
      { type: 'improved', text: 'Fit to screen (Shift+2) also fits selected sections.' },
      { type: 'new', text: 'Select two or more sections to get the gap fields under them, counted from the bottom of their headers like screens.' },
      { type: 'new', text: 'Option/Alt+W, A, S, D, H and V line up selected sections, alone or together with screens and texts.' },
      { type: 'fixed', text: 'Holding Option/Alt to measure no longer stops the arrow keys from moving the selection, and the arrow keys now move selected sections too.' },
      { type: 'improved', text: 'Measuring and snapping a section count from the top of its header, not from the bottom of it.' },
      { type: 'new', text: 'Arrows can attach to a section, at the top of its header or on any other side.' },
      { type: 'improved', text: 'Pressing Option/Alt while dragging a section leaves a copy behind, like a screen; letting go of Option/Alt takes the copy away again.' },
      { type: 'improved', text: 'Letting go of Option/Alt while dragging a screen takes its copy away and carries on with the screen itself.' },
      { type: 'fixed', text: 'Option/Alt-dragging a screen no longer pulls the arrows and decisions around it along with the copy.' },
      { type: 'improved', text: 'The canvas is twice as wide and tall, and you can zoom out until all of it fits.' },
      { type: 'improved', text: 'The dot an arrow snaps to sits in the middle of each side and only shows while you point at that side, even when the pointer is inside the shape. It is a little bigger and fills with the accent colour when pressing will snap there.' },
      { type: 'fixed', text: 'The dot for reordering screens stays in the middle of the screen when you zoom out, instead of drifting up.' },
      { type: 'improved', text: 'The button that folds the Layers panel now shows a close or open sidebar icon instead of an arrow.' },
      { type: 'improved', text: 'Tooltips describe what a control does without naming screens, texts or arrows, so they stay right as new tools arrive.' },
    ],
  },
  {
    version: '0.7.0',
    date: '2026-12-07T15:52:59.132Z',
    summary: 'Layouts can now be saved into the project and loaded by anyone on the branch, from a new Load drawer with search, rename, and delete with undo, or moved around as a JSON file. Pages that were removed from the project stay as faded frames instead of vanishing. The zoom shortcuts moved into a three-dots menu. New elbow arrows run only across and up and can be reshaped segment by segment, any arrow can carry text, sections group screens, texts and arrows into titled areas that move together, and decision diamonds let a flow branch; they snap like screens and stay between screens when the layout changes. The canvas is twice as wide and tall, with room to zoom out further. The icons above each screen keep pace with the zoom, an empty text box survives being resized, and dialogs have even spacing.',
    items: [
      { type: 'new', text: 'Sections: pick the Section tool (S) next to Cursor and drag a box to group screens, texts, arrows and other sections. Moving a section moves everything in it; click it anywhere to select it, move it by its header, and drag inside it to select what it holds.' },
      { type: 'new', text: 'Drop a screen or text into a section on the canvas, or drag its layer onto a section in the Layers panel. Layers inside a section are listed under it, indented.' },
      { type: 'new', text: 'A section has a header strip like a screen\'s, with its title, a short description under it and a ... button. Double-click to edit them, hide either from the ... menu, and rename the section from its layer: the title and the layer name are the same.' },
      { type: 'improved', text: 'New pages and components land where you click: after picking them, a small thumbnail (or the number picked) follows the pointer until you click the canvas. Escape puts it away.' },
      { type: 'new', text: 'Drag pages and components straight out of Add pages onto the canvas, one or a whole selection at once.' },
      { type: 'improved', text: 'Fit all also takes in sections.' },
      { type: 'new', text: 'Screens and texts dragged inside a section snap to its middle, across and up and down.' },
      { type: 'improved', text: 'The section ... menu shows a switch at the end of each row, and a hidden title or description keeps its words for when you show it again.' },
      { type: 'improved', text: 'A selected screen is outlined once, around its header too with the header\'s rounded top corners, and the header turns a faded accent colour with accent icons.' },
      { type: 'improved', text: 'A screen\'s header carries the same soft shadow as the screen, so the two read as one frame.' },
      { type: 'improved', text: 'Switching a component frame between light and dark changes every colour at once instead of fading through.' },
      { type: 'improved', text: 'When a screen\'s icons do not all fit its header, one ... button takes their place and opens a menu with all of them.' },
      { type: 'new', text: 'Option/Alt-drag a section\'s header to copy it with everything inside: screens, texts, arrows and decisions.' },
      { type: 'improved', text: 'Selecting a section together with what is inside it keeps only the section selected, so moving it moves everything once and arrows keep their shape.' },
      { type: 'fixed', text: 'Arrows meet the top of a screen\'s header instead of running into it.' },
      { type: 'fixed', text: 'Zooming in or out no longer adds bends to arrows or shifts decisions.' },
      { type: 'fixed', text: 'A screen shows all its header icons whenever there is room, and the ... button only when there is not.' },
      { type: 'improved', text: 'Header buttons on screens and sections sit with the same small space above, below and to the right.' },
      { type: 'improved', text: 'A section\'s header keeps its height when selected: an empty description\'s prompt sits beside the title.' },
      { type: 'improved', text: 'Zoomed far out, screen headers shrink with the canvas and leave out the title and icons.' },
      { type: 'new', text: 'Double-click a section\'s side or corner handle to pull that side up to what it holds, 200px away from its headers. Hold Option/Alt while double-clicking to hug every side.' },
      { type: 'new', text: 'Resizing a section over screens, texts or other sections takes them in, and what it no longer covers moves out.' },
      { type: 'fixed', text: 'A section higher in Layers now covers a section below it and everything inside it, header included.' },
      { type: 'new', text: 'Fold a section\'s contents away in Layers with the chevron at the end of its row; the rows slide shut and open again smoothly.' },
      { type: 'improved', text: 'New sections start with their description hidden; turn it on from the section\'s ... menu.' },
      { type: 'improved', text: 'Double-clicking a section side or corner to fit it now slides the section into place.' },
      { type: 'fixed', text: 'Opening another section\'s or screen\'s ... menu no longer leaves the previous ... button looking pressed.' },
      { type: 'fixed', text: 'Dragging a layer in Layers no longer makes the other rows flash.' },
      { type: 'fixed', text: 'Folding a section in Layers no longer makes the rows below it jump at the end.' },
      { type: 'improved', text: 'Selecting something inside a folded section opens that section in Layers so you can see where it is.' },
      { type: 'improved', text: 'A selection box now picks a section as soon as it touches it, like screens.' },
      { type: 'fixed', text: 'Option/Alt measurements now show above the floating toolbars.' },
      { type: 'fixed', text: 'With Option/Alt held, pointing at a floating toolbar measures to what is under it on the canvas.' },
      { type: 'new', text: 'Right-click a section for the same Duplicate and Delete menu as a screen.' },
      { type: 'new', text: 'Duplicate sections with Cmd+D, along with everything inside them.' },
      { type: 'improved', text: 'Deleting a section now deletes everything inside it too.' },
      { type: 'fixed', text: 'Arrows and decisions now always show on top of screens, texts and sections.' },
      { type: 'new', text: 'Option/Alt+H or V with one thing selected centres it in its section, or in view when it is not in one.' },
      { type: 'improved', text: 'A copied section and everything in it now sit right below the originals in Layers.' },
      { type: 'new', text: 'Drag layers to any nesting level: under the last layer of a section, move left to drop below the section or right to drop inside it, and the drop line shows which.' },
      { type: 'fixed', text: 'Nested sections show in the right order in Layers: a section only ever sits inside a larger one that covers it, and layouts with a mixed-up order are put right on load.' },
      { type: 'new', text: 'Hold Option/Alt with something selected to see its distance to what is around it, including the edges of its section; point at something to measure to it.' },
      { type: 'new', text: 'Hold Option/Alt and drag a number field up or down to change its value.' },
      { type: 'fixed', text: 'A fullscreen screen no longer shows thin accent lines down the sides.' },
      { type: 'new', text: 'Hold Shift while resizing a screen or section to keep its proportions, Option/Alt to resize it from the middle, or both together.' },
      { type: 'new', text: 'Each screen has a header strip with its name and icons. Drag anywhere on it to move the screen; it stays visible inside a section.' },
      { type: 'fixed', text: 'Opening a menu no longer trips an error when a tooltip tries to appear at the same moment.' },
      { type: 'fixed', text: 'Undo now also covers moving or editing a decision on its own.' },
      { type: 'new', text: 'Save your layout into the project, so a teammate on the same branch can load it, or download it as a JSON file. Save and Load are at the top of the hamburger menu, and Cmd+S saves.' },
      { type: 'new', text: 'Load opens a drawer on the left with a search box, every layout saved in the project, and Upload file. Each layout has a three-dots menu to rename or delete it.' },
      { type: 'new', text: 'A page that was removed from the project stays on the canvas as a faded frame that says so, and it comes back to life if the page returns.' },
      { type: 'improved', text: 'When the Load drawer has no layouts to list, its message sits in the middle, centred, in a narrow column.' },
      { type: 'improved', text: 'The short messages above the bottom toolbar now have a close button and go away by themselves after 5 seconds. Pointing at one keeps it open.' },
      { type: 'improved', text: 'Moving an arrow end, a bend, an elbow segment or a decision snaps it straight first, then in line with screens and other arrows or at equal spacing between them, as screens do, with guides while it holds. Decisions have softer corners.' },
      { type: 'new', text: 'Decisions, elbow bends and loose arrow ends keep their place between screens when you move or resize screens or change the gap between them.' },
      { type: 'improved', text: 'Selected decisions and arrows move together with the selected screens, whether you drag a screen, a decision or an arrow, or nudge with the arrow keys.' },
      { type: 'fixed', text: 'Select all (Cmd+A) now selects decisions too.' },
      { type: 'improved', text: 'A decision with text only has a point on the sides an arrow leaves from; arrows coming in meet a flat side.' },
      { type: 'improved', text: 'Text on an arrow stays the same distance from the nearer end when the arrow gets longer or shorter. Text in the middle stays in the middle.' },
      { type: 'improved', text: 'Arrows are a solid grey instead of see-through, so crossing or overlapping arrows no longer look darker.' },
      { type: 'fixed', text: 'Dashed arrows lying on top of each other line their dashes up instead of filling each other\'s gaps.' },
      { type: 'improved', text: 'Elbow arrows have softly rounded corners.' },
      { type: 'new', text: 'Press and hold the right edge of the Layers panel for 2 seconds to see its width in pixels above the pointer while you resize it. The number stops at the smallest and largest width.' },
      { type: 'improved', text: 'The Layers panel opens 240 px wide.' },
      { type: 'new', text: 'Drag anything toward an edge of the window and the canvas pans that way, faster the closer you get to the edge, so you can carry screens, texts, arrows and decisions past what is on screen.' },
      { type: 'fixed', text: 'With a screen and an arrow or text selected together, the screen\'s size bar moves clear of the arrow or text toolbar instead of sitting on top of it.' },
      { type: 'new', text: 'Select several decisions and drag one to move them all, with the arrows between them.' },
      { type: 'new', text: 'Decisions: double-click the free end of an arrow to add a diamond where the flow branches, then drag new arrows out of its corners. Double-click it to write in it.' },
      { type: 'improved', text: 'The Arrow tool and its type menu now look like one button, and the caret flips while the menu is open.' },
      { type: 'improved', text: 'Text on an arrow sits in a box the colour of the arrow, with white text.' },
      { type: 'new', text: 'Elbow arrows: pick Elbow arrow from the menu beside the Arrow tool (or press E) for lines that only run across and up. Drag any segment or bend to reshape it, double-click to add or remove a bend, and Reset bends to start over.' },
      { type: 'new', text: 'Put text on any arrow: double-click the line and type. The text stays on the line when you drag it, and wraps after 300px.' },
      { type: 'new', text: 'The canvas is twice as wide and twice as tall, and you can zoom out much further to see the whole of it.' },
      { type: 'improved', text: 'The search field in the Load drawer has a search icon, and the rename field no longer shows a focus ring. Closing a layout\'s three-dots menu by clicking its button again no longer leaves the row highlighted.' },
      { type: 'improved', text: 'Deleting a layout asks in a small box under its three-dots menu, with a red Delete button. Clicking outside or pressing Escape closes the box first, then the menu, and never the drawer. The Delete item stays highlighted while the box is open, and so does the three-dots button while its menu is open.' },
      { type: 'new', text: 'Deleting a layout shows its message inside the Load drawer, with an Undo button that puts the layout back.' },
      { type: 'fixed', text: 'The list in a select menu no longer has less room at the bottom than at the top and sides when it has only a few options.' },
      { type: 'improved', text: 'The Save dialog gives the grey note more room under the name field.' },
      { type: 'improved', text: 'In the Load drawer, Upload file now sits beside the Close button and the footer note is gone. In the Save dialog, the note is in a quiet grey box and Download file has an icon.' },
      { type: 'improved', text: 'Loading a layout over a canvas that has content asks first, and lets you save what is there before it is replaced.' },
      { type: 'improved', text: 'Zoom to 100%, Fit all and Fit to screen now sit in a three-dots menu on the zoom bar. All three are always listed, and a greyed-out one tells you what to do to use it.' },
      { type: 'improved', text: 'The menu button at the top left is now a hamburger icon.' },
      { type: 'improved', text: 'Save layout now has a floppy disk icon and Load layout an open folder icon, so they are easy to tell apart.' },
      { type: 'improved', text: 'Dialogs now have even spacing around their text and buttons, and an error message has its Close button on the right.' },
      { type: 'fixed', text: 'The icons above a screen now resize right away when you zoom, with no lag.' },
      { type: 'fixed', text: 'Resizing an empty text box no longer makes it disappear, and you can pull it wider.' },
    ],
  },
  {
    version: '0.6.0',
    date: '2026-11-19T18:41:04.262Z',
    summary: 'The size toolbar under a selected screen stays on screen while you pan, so you can always reach it.',
    items: [
      { type: 'improved', text: 'The More button stays pressed in while its menu is open.' },
      { type: 'improved', text: 'The More menu sits a little further below the Layers bar, so it no longer crowds it.' },
      { type: 'improved', text: 'The Layers bar shrinks to fit its buttons when it is collapsed or there is nothing on the canvas.' },
      { type: 'new', text: 'Drag the right edge of the Layers panel to make it wider; the edge glows while you drag, stretches a little past its limits and springs back.' },
      { type: 'improved', text: 'Arrows spring back to straight with a slightly calmer bounce.' },
      { type: 'improved', text: 'The size toolbar under a selected screen stays inside the window when the screen is partly off screen.' },
      { type: 'new', text: 'When a selected screen is off screen, a line on the window edge shows which way it is.' },
    ],
  },
  {
    version: '0.5.0',
    date: '2026-11-19T04:28:19.216Z',
    summary: 'Component frames are safer: a renamed or deleted component no longer takes its frames with it, and a new component with the same name never takes over existing frames. Components that fail to draw are listed with their error, can be wrapped in your app\'s providers, and new components show up while the canvas is open, marked New. The Change log groups each release by kind.',
    items: [
      { type: 'improved', text: 'A component frame\'s controls switch to dark or light with the frame, from its own theme button or the canvas theme.' },
      { type: 'improved', text: 'Search results mark the matching letters in the accent colour instead of a highlight box.' },
      { type: 'improved', text: 'Reset to straight springs a curved arrow back like a plucked string, with a quick bounce past straight before it settles.' },
      { type: 'improved', text: 'Resizing a screen snaps its edges to the edges and centres of other objects, with the same guide lines as moving.' },
      { type: 'improved', text: 'With several screens selected, a screen\'s theme or orientation button changes all of them at once.' },
      { type: 'improved', text: 'The Change log groups each release by kind (Feature, Improved, Fixed, Faster), with a heading and a bullet list for each, instead of a label on every line.' },
      { type: 'fixed', text: 'Select menus in a component frame\'s controls no longer squeeze their options when the frame is small or zoomed out.' },
      { type: 'improved', text: 'An option too long for its select menu ends in an ellipsis, and hovering it shows the full text.' },
      { type: 'fixed', text: 'A component frame whose component was renamed, moved or deleted is no longer lost: it waits with its place and settings, comes back once the component is found again, and the Components tab lets you remove it.' },
      { type: 'fixed', text: 'Adding a second component with the same name no longer moves your existing frames over to the new one.' },
      { type: 'improved', text: 'An empty Components tab now says which folders it searched, or why the search failed.' },
      { type: 'improved', text: 'A component\'s picture in Add pages is redrawn after you change the component.' },
      { type: 'new', text: 'A component that cannot be drawn is now listed in the Components tab\'s things to check, with the error, so you see it without opening every frame.' },
      { type: 'new', text: 'Components that need your app\'s providers (theme, router, translations) can now be drawn: point componentPreview.wrapper at one file that wraps them.' },
      { type: 'fixed', text: 'A React component that throws while drawing now shows its error in the frame, instead of an empty frame.' },
      { type: 'new', text: 'Components added or removed while the canvas is open are noticed when you come back to its tab: a dot on the Add button and a Reload button in the Components tab.' },
      { type: 'new', text: 'Components found since your last visit are marked New in the Components tab, until you have seen them once.' },
      { type: 'faster', text: 'A published canvas loads React once for all its component frames, instead of once per component, so each frame opens with a file under a few kilobytes.' },
      { type: 'faster', text: 'A canvas with many component frames opens faster: the frames share one search of your project instead of each searching again.' },
    ],
  },
  {
    version: '0.4.1',
    date: '2026-11-11T09:36:26.151Z',
    summary: '',
    items: [
      { type: 'improved', text: 'The empty Components tab now lists the ways to bring your components in as short numbered steps, instead of one long paragraph.' },
      { type: 'improved', text: 'The Add to canvas button in search now uses the same neutral button as the other main actions, instead of the pink accent color.' },
    ],
  },
  {
    version: '0.4.0',
    date: '2026-11-11T08:17:33.626Z',
    summary: 'Components can now be previewed on the canvas: they are found in your project by themselves, each sits in a frame with a control for every prop, and one notice with a ready prompt covers anything the canvas cannot settle alone. Add pages gets tabs and a faster, more forgiving search.',
    items: [
      { type: 'new', text: 'Components can now be previewed on the canvas: each one sits alone in a frame you can resize, open fullscreen and switch to dark mode on its own.' },
      { type: 'new', text: 'A component frame has controls inside it for every prop, variant and state, so you can try them all without touching code. Minimize them into a floating button when they are in the way.' },
      { type: 'new', text: 'Add pages now has two small tabs, Pages and Components (under the search bar, below a divider; press Tab to switch). Each tab keeps its own selection.' },
      { type: 'new', text: 'Components are found automatically in your usual folders (src/components and a few more), and their controls are read from the code, so nothing has to be listed by hand.' },
      { type: 'new', text: 'When a component is new, moved or changed in a way the canvas cannot sort out, the Components tab shows one notice with a prompt for your coding agent that fixes everything at once.' },
      { type: 'new', text: 'Once you have checked something in Add pages, an Add to canvas button appears at the end of the search bar.' },
      { type: 'improved', text: 'Changing a component or its props updates the canvas without any extra step.' },
      { type: 'improved', text: 'The controls panel in a component frame now fills the frame height, and its select menus open as wide as their field.' },
      { type: 'improved', text: 'The Add pages panel is taller, so more results fit without scrolling.' },
      { type: 'improved', text: 'Search in Add pages now finds a page when you skip letters, like "updte" for "update".' },
      { type: 'fixed', text: 'The empty search result in Add pages no longer repeats what you typed, so a long search no longer breaks the layout.' },
    ],
  },
  {
    version: '0.3.0',
    date: '2026-11-10T09:55:44.504Z',
    items: [
      { type: 'improved', text: 'Add pages is now a search panel above the toolbar: press Cmd+K (Ctrl+K on Windows), type a page or group name, and add one or several pages with Enter.' },
      { type: 'new', text: 'Pages in Add pages now show a small thumbnail, made automatically for every page.' },
    ],
  },
  {
    version: '0.2.1',
    date: '2026-11-09T17:28:39.331Z',
    items: [
      { type: 'fixed', text: 'In Add pages, once you have checked a page, clicking another page checks it instead of adding it right away.' },
      { type: 'fixed', text: 'The canvas keeps your last chosen light or dark mode after a refresh.' },
      { type: 'improved', text: 'Change log dates follow your device\'s time zone.' },
      { type: 'fixed', text: 'Dialogs always open scrolled to the top instead of where you left them.' },
      { type: 'fixed', text: 'Dark mode no longer flashes light when you open or refresh the canvas.' },
      { type: 'fixed', text: 'The Check for update button is now always in the More menu.' },
    ],
  },
  {
    version: '0.2.0',
    date: '2026-11-08',
    items: [
      { type: 'new', text: 'The More menu shows your version and tells you with a red dot when a new one is out, with steps and a prompt to update.' },
      { type: 'new', text: 'The More menu has an Install in a project guide with beginner-friendly steps, ready-to-download files and a prompt to copy for your agent.' },
      { type: 'fixed', text: 'A text box can no longer be dragged shorter than its lines, and its text is never clipped.' },
      { type: 'new', text: 'Each screen has a theme button next to refresh to preview it in dark or light mode.' },
      { type: 'improved', text: 'Icons that do not fit a narrow screen fold behind a ... button and slide in when you hover it.' },
    ],
  },
  {
    version: '0.1.2',
    date: '2026-11-08',
    items: [
      { type: 'new', text: 'A Change log in the More menu lists what changed in each release.' },
    ],
  },
  {
    version: '0.1.0',
    date: '2026-11-08',
    items: [
      { type: 'new', text: 'The exploration canvas is now its own package, so any project can lay its pages out on an infinite board.' },
      { type: 'new', text: 'A demo project ships with the canvas, so you can try it without setting anything up.' },
    ],
  },
];

export const labels = { new: 'Feature', improved: 'Improved', fixed: 'Fixed', faster: 'Faster' };

// A release is stamped with its exact time (UTC), shown here in the device's own time zone. Older entries only have a calendar date, which is shown as written.
const formatDate = value => {
  const options = { day: 'numeric', month: 'short', year: 'numeric' };
  return value.includes('T')
    ? new Date(value).toLocaleDateString('en-GB', options)
    : new Date(`${value}T00:00:00Z`).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
};
const RELEASES_URL = 'https://github.com/tiobedil/tio-canvas/releases';
// The dialog lists the newest releases only; the rest is on GitHub.
const SHOWN_RELEASES = 7;
// Each release lists its items grouped by type, in this order, under the type as a heading.
// The GitHub release notes use the same grouping (scripts/release-notes.mjs).
const typeOrder = ['new', 'improved', 'fixed', 'faster'];

export const groupByType = items => {
  const types = [...typeOrder, ...new Set(items.map(item => item.type).filter(type => !typeOrder.includes(type)))];
  return types.map(type => [type, items.filter(item => item.type === type)]).filter(([, group]) => group.length);
};

/** The bar under the list, linking to every release on GitHub. */
export const ChangelogFooter = () => DialogFooter({},
  h('p', {}, 'Older releases are on GitHub.'),
  Button({ as: 'a', href: RELEASES_URL, target: '_blank', rel: 'noopener noreferrer', dataset: { align: 'end' } }, 'View all releases'));

export function renderChangelog(body, list = entries) {
  body.replaceChildren();
  if (!list.some(entry => entry.items.length)) { body.append(h('p', {}, 'Nothing to show yet.')); return; }
  let released = 0;
  for (const entry of list.filter(entry => entry.items.length)) {
    if (!entry.unreleased && ++released > SHOWN_RELEASES) break;
    const title = [entry.unreleased ? 'Unreleased' : entry.version];
    if (entry.date) title.push(h('time', { dateTime: entry.date }, formatDate(entry.date)));
    body.append(Section({ title, className: 'changelog-entry' },
      ...groupByType(entry.items).map(([type, items]) => h('div', { class: 'changelog-group' },
        h('h4', {}, labels[type] ?? type),
        h('ul', { class: 'changelog-items' }, ...items.map(item => h('li', {}, item.text)))))));
  }
}
