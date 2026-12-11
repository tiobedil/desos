# Private exploration canvas and future interactive gallery

> **Note for the package.** This document was written inside `tio-web`, where the canvas files lived in `dev/canvas/`. In this package they are in `client/`, and the page list (`dev/canvas/pages.js`, `screens.js` in tio-web) and thumbnails belong to the project that installs it. Words since 2.0: a **board** is a sheet of a canvas (a "page" before), a **page** is one of the project's web pages (a "frame" before), and a **frame** is a page put on a board; `/canvas/` without `?canvas=` is the home screen with the Canvas app and the Page Manager (see `integration.md`). Project-specific details (the tioputrad.com pages, Worker gate, prototypes) describe `tio-web`, the reference project.

## Agreed scope

The canvas is a private workspace at `/canvas`, accessible only by typing its URL, in development and in production. It is not a portfolio page, has no site navigation link, carries `noindex`, and is not in the sitemap. `build/build.mjs` copies `dev/canvas/` to `dist/canvas/` with a generated `screens.js`. Prototype pages ship to `dist/prototypes/` too, but the Worker (`src/worker-gate.js`) serves them only to a frame inside the site: they open in the canvas, and a typed address is a 404. A command-line client can forge the headers, so this is not authentication. Interface Kit is injected by the dev server alone and never ships. The production canvas adds its own bridge script to the same-origin frames it frames (the dev server does that for development), and `public/_headers` allows same-origin framing (`X-Frame-Options: SAMEORIGIN`). `pnpm preview` serves `dist/canvas` exactly as a visitor gets it.

The canvas and public gallery are independent. Canvas experiments do not automatically appear in the gallery. Build the canvas first, then tackle the gallery using the requirements below without another requirements interview.

## Canvas behavior

- Finite 80,000 × 45,000 CSS-pixel workspace (`client/extent.js`, the one place the size is set; it is a coordinate bound, nothing is drawn at that size). Zoom out stops where the whole workspace fills the viewport, about 3.6% on a 1440 px wide window. Frame placement, resizing, and pan share the same 0–40,000 by 0–22,500 bounds: a frame at a workspace corner can meet the usable canvas corner when pan reaches that edge (to the right of the expanded Layers drawer), without extra outside whitespace. If a zoomed workspace axis is smaller than the usable viewport, center it on that axis. The expanded Layers drawer reserves its width plus the 10px outside gaps for pan limits and fit calculations; collapsing it restores the full canvas width. At an edge, this hard boundary takes priority over pointer-anchored zoom or centering a fit operation. Device presets move a frame inward if needed to preserve the exact preset size; custom resizing cannot extend past the workspace edge. Ordinary vertical and horizontal wheel/trackpad scrolling pans the canvas on both axes over the background or inactive screens. A single selected frame is active: ordinary scrolling inside it stays native and scrolls its own contents instead of the canvas. Clicking frame content or its title activates it; background selection clearing deactivates it. Multi-selection remains a group drag surface, not an active document. Command/Ctrl+wheel zooms around the pointer on the host and inside frames; trackpad pinch uses the browser's Ctrl+wheel event with a stronger zoom response. Plain scrolling must never change scale. Zoom range: 10–200%. Middle-button drag or Space + primary-button drag pans. Ordinary clicks belong to the screen. Command/Ctrl-modified wheel always zooms, including in an active frame; trackpad pinch zooms through the browser's Ctrl+wheel event. Ordinary active-screen scrolling, scrollbars, and keyboard scrolling remain available. Space+wheel pans even over active content. This is a canvas-only revision, not a change to the future public gallery scroll requirements.
- The top of a header is the top of the workspace for frames and sections: a frame's body never sits above one header height (32px on screen, `32 / max(zoom, 0.1)` in canvas units) and a section's never above its own header's height; dragging, nudging, resizing and creating all stop there, and Shift+S, which would otherwise leave less than its 400px of room above (`FIT_PADDING_TOP`), moves the new section and all it wraps down instead. Zooming out makes headers taller in canvas units, so `keepBelowTop` (`client/canvas.js`, `client/sections.js`) moves whatever sits too high down on the next frame, a section with everything it holds. The move is saved but is not an undo step. Agent commands do not know the zoom: a layout they leave higher is moved down when the page opens.
- Frame document geometry uses whole CSS pixels: x, y, width, and height are always integers. Round restored legacy boards, drag destinations, numeric dimensions, and spacing edits to the nearest pixel. Group movement rounds one shared translation so its internal gaps do not change. Magnetic edge/center/gap snapping is applied before pixel rounding; when an exact center alignment needs half a pixel, whole-pixel geometry wins. Restored fractional positions and custom dimensions are migrated back to storage. Camera pan/zoom and pointer measurements retain fractional precision; this does not constrain the document to device pixels at arbitrary zoom. Gap calculations use the integer document geometry, never transformed browser rectangles, so entering 50 stays exactly 50 rather than a floating-point remainder.
- Frame content is real HTML in a same-origin iframe, not a screenshot or an HTML canvas drawing. Each document owns its styles, fonts, responsive layout, and interaction state.
- Clicking content selects its frame without consuming the click. Shift+click toggles membership in the selection, including clicks inside frame documents. Drag on empty canvas to draw a selection rectangle; any positive-area intersection with a frame's content frame selects it, not just full containment. Shift+drag adds to the current selection. A background press starts with a hidden, cleared selection rectangle; only an actual drag draws it. A click must never redisplay the previous rectangle. Zero-area rectangles do not select screens. Middle-button and Space+drag remain pan gestures.
- Dragging a selected title moves the whole selection without changing its internal spacing. A multi-selection gets individual outlines plus a group bounding outline. Fit to frame and Cmd+D operate on the entire selection. The size inspector and resize handles are hidden for groups; resizing remains a single-screen operation. A group instead has an editable Gap toolbar centered beneath its bounding box, using the same styling and screen-space offset as the single-screen inspector. For a multi-selection, the entire group bounding box is a drag surface, including frame contents and empty gaps. This intentionally takes priority over embedded controls while the group is selected. Return to a single selection to interact with its controls. Shift+click within that surface can still deselect an individual member. Single-screen contents remain interactive, not a drag surface.
- Holding Shift while dragging a title or selection group constrains motion horizontally or vertically relative to the original position. The dominant initial movement chooses the axis, which stays fixed while Shift remains held. Release Shift for free movement; press it again to choose the current dominant axis. The locked coordinate does not magnetically snap away from its original value. A guide follows the original center line. Shift+click still toggles membership when no drag occurs.
- The group Gap toolbar shows Gap X for a predominantly horizontal arrangement or Gap Y for a predominantly vertical one, determined by the larger spread of frame origins (horizontal wins ties). It measures edge-to-edge spacing in workspace pixels, independent of zoom. Unequal distances show Mixed; overlapping equal distances show Overlap. Entering a nonnegative integer distributes the selected frames along that axis in spatial order, anchored at the first frame, while preserving each frame's other coordinate, dimensions, preset, stacking, and mounted document. This is one ordered row or column, not automatic grid packing. Zero gap is allowed. Values are capped to the room remaining in the finite workspace; if the selected sizes cannot fit after the anchor, the field is disabled. A change is one undoable, persisted position edit. Single selection restores the ordinary size inspector.
- While moving a frame or group, snap to other frames' edges/centers or matching gaps in the same row/column. The attraction distance is 6 frame pixels at any zoom. Gap values are measured from existing adjacent frames, not a hardcoded grid; insertion between two frames can also snap to equal gaps. Alignment/spacing guides appear during a move and clear on release/cancel. Equal-gap snapping draws labeled indicators both for the active gap and the existing reference gap. Insertion between two frames draws two separate equal-gap segments, not a line across the moving frame. Snapping does not change the selected frames' relative positions.
- Selected frame titles turn blue. Titles retain their screen-space font size but are ellipsized to the frame's visible width when zoomed out. The native title tooltip and accessible name keep the full name.
- Delete only through Delete/Backspace or the right-click context menu, from the host or a frame document, except while editing text. There is no Delete button in the toolbar. Clicking a frame title or starting a canvas gesture ends host field editing; selecting mobile content also releases a stale host field without taking focus from project editors. Forwarded shortcuts act on the current selection even if keyboard focus remains in an older iframe. Every selected instance can be deleted, including the last instance of a source. An empty canvas stays empty after refresh; removed originals and copies do not return. The source catalog remains available in Add frames without mounting hidden documents. This changes canvas instances only, never source files. Fit to frame stays visible but is disabled when no frame is selected.
- Double-click a frame title to rename it inline. The title editor hugs its text up to the existing title-width limit, with 4px padding on every side. It grows and shrinks as text changes instead of filling the frame width. Enter or blur commits; Escape cancels. A whitespace-only name restores the original source title without a duplicate number. Names are instance-specific, limited to 200 characters, persisted, and undoable. Renaming does not change source IDs, URLs, files, or the numeric naming of future default copies.
- The Layers drawer is on the **left**, inset 10px from the left, top and bottom: expanded, it always fills the height of the window; collapsed, it is only its title bar. One frame is one layer, shown with its current device icon; Custom uses a diagonal two-way arrow. The top row is the frontmost screen. Click to select, Shift+click to select a range from the last click, Command/Ctrl+click to toggle one; dragging across rows does not select. There is no grip: press and drag anywhere on a row (not on its name while it is being renamed, nor on a fold chevron) to reorder, and the drop line and the section outline are in the accent colour. Dragging a selected group preserves its relative order, with an insertion guide and automatic list scrolling at the edges. Escape cancels a layer drag. Cmd+[ / Cmd+] move the selection one layer backward/forward; Cmd+Shift+[ / Cmd+Shift+] send it to the bottom/top. These shortcuts also work from non-editing iframe contexts, while host fields and project editors keep native keyboard behavior. The header button sits at the right of the Layers heading and minimizes the drawer to a header of the same width. Rows have a 4px gap. Double-click a layer name to rename it inline; Enter or blur saves, and Escape cancels. Layer order and minimized state survive reload; order changes are undoable, while minimized state is a view preference outside history. Reordering changes stacking without moving iframe DOM nodes, so documents, scroll, and project state remain intact. Native layer buttons also support Tab, Enter, and Space.
- Canvas document history supports undo/redo for preset changes, numeric sizing, whole resize/move gestures, add/duplicate/delete, rename, and layer order. One drag is one edit. Use Cmd+Z / Cmd+Shift+Z on macOS, Ctrl+Z / Ctrl+Shift+Z or Ctrl+Y elsewhere, or the toolbar buttons. Native text fields, inline rename editing, and project editors retain their own undo behavior. Theme, pan/zoom/fit, drawer minimization, selection-only changes, and new source registration are excluded. History is bounded to 100 edits and resets on refresh; final layout/names remain persisted. New source entries are added in `screens.js`, not through history; its dev reload starts a fresh history session.
- Undo restores canvas document state, not arbitrary project internals. Existing unchanged iframe documents remain mounted during history restoration. Undoing deletion or redoing a duplicate recreates that removed document, so its internal project content starts fresh. This avoids keeping every historically deleted document alive in memory.
- Resize changes the iframe's actual viewport dimensions. Device presets lock both numeric fields and resize handles. The user must explicitly choose Custom before resizing; dragging never switches presets automatically.
- Four corner nodes and four midpoint grabbers resize Custom frames. Midpoint grabbers appear on hover. The selected frame has a toolbar centered 10 frame pixels beneath it, with preset, width, and height. Controls, outline, handles, and the gap retain their screen-space size at every zoom.
- Custom select menus follow their fields on every canvas render, including pan and animated zoom. They open below or above according to available space, stay inside the viewport using `--canvas-panel-inset`, and keep that same clearance from visible fixed toolbars and the Layers drawer. An offscreen field does not hide its open menu: the menu follows as far as the visible free space allows. Long menus scroll within that space. Start/End arrow menus remain above their fields and content-sized; other selects have a 150px minimum width. Changing or clearing selection closes the menu immediately. Choosing an option releases focus rather than returning it to the field. `tests/canvas-menu-position.mjs` checks placement geometry; `tests/canvas-select-menus.mjs` checks live pan tracking, viewport boundaries, toolbar clearance, and menu lifecycle in the browser.
- A select menu in a component's controls (the dials) is as wide as its field and sits right under it (`alignX` in `client/menu-position.js`): only the vertical lane is chosen around fixed chrome, so it does not slide sideways to clear a panel. Other select menus may still move sideways.
- Canvas toolbars share the Frames panel's 10px outside inset. The bottom-center editing toolbar holds Cursor, Arrow, and Add pages and components. The bottom-right corner holds the zoom controls (More options first, then zoom out, the percentage, zoom in), with the Undo and Redo toolbar just to their left (10px apart); below 1000px of window width the editing toolbar moves up above them, to the right. A page saves itself, so there is no Save: Cmd+S (Ctrl+S on Windows) only says so in the toast and never opens the browser's own save dialog. The hamburger menu at the top left lists All canvases (a link to `/canvas/`, so Cmd-click opens a new tab) and Export canvas file (the whole canvas, all pages, as one download), above the theme, settings and help items. **Pages.** The top-left panel's title bar names the canvas (bold, cut in the middle when it does not fit) beside the More and collapse buttons; the collapse button is always there, also on an empty page, and collapsed the panel is a bar 200px wide (`--canvas-layers-collapsed-width`). Under it are three sections, each with a heading row (10px of room on every side of its text, edge to edge, square corners, a hairline above it; the room around what a section holds is `--canvas-section-padding`, 10px, and a closed section is just its heading) whose arrow (at the start, pointing right when closed) folds it, kept in this browser: **Pages** (the pages and folders of this canvas, below), **Arrows** (every arrow and decision, closed to start with; they are always drawn over everything else, so their rows can be chosen but not dragged) and **Layers** (whose heading has a button that folds or unfolds every section row at once). The sections share the panel's height (`client/layers-split.js`): each open one gets an equal part and scrolls by itself, and one with less content than its part takes only its content (`flex: 1 1 0` with `max-height: max-content`). Dragging the line between two open sections (or Up/Down on it; it glows like the panel's edge does while the width is dragged, turned sideways) fixes every open section at its height in pixels, except the last open one, which always takes the rest of the height so the panel stays full and a section that grows is never cut off (kept in this browser as `layersSplit`, a personal key like the panel width, never written to a page file); a double click or Escape on the line hands the sharing back to the layout. With a closed section between the two open ones, the line sits on the top edge of the closed one (its heading), right under the open section above it. The Pages section lists the pages and folders of this canvas (`client/pages-panel.js`, drawn by `client/layers.js` the way layers are): one tree where folders fold with the arrow at the end of their row and nest to 6 levels, the page this tab is on chosen, in the order kept in `pages/.order.json` of the canvas folder (see `docs/integration.md`). Folders unfolded are remembered in this browser (`localStorage['tio-canvas:pages-view']`). Its heading carries three buttons in one `.layer-actions` box (the box has an empty tooltip so the gaps between the buttons show none, not the heading's): fold or unfold every folder (shown only when there are folders), a folder button (adds a folder and names it in place) and a plus button (adds a page and goes to it); the last two use the one folder that is chosen, else the top. A click on a page opens it in this tab (the Enter key and the middle button too; the middle button opens a new tab), a click on a folder folds or unfolds it; Shift and Command (Ctrl) click choose several rows. Rows are dragged like layers (the drop line, the folder outline, the pointer's sideways position picking the level, a drop on the middle of a folder going inside, on top) and move at once while the files follow. Double click a row's name, or F2, renames it in place (the page this tab is on is the only page a double click can reach, since a click on another one opens it). Right-click (or the Menu key) opens the row's menu: Open in new tab and Duplicate (pages), New folder (folders), Rename and Delete; Delete on a folder keeps what is in it (its pages and folders move up into the folder it was in, a folder name already taken there becomes `name-2`, and Undo puts them back), and a delete that would take every page keeps the open page (a canvas with a single page has no Delete); the Delete key deletes the chosen rows too, and the message above the toolbar has an Undo button. The old Pages drawer, with its search, sortable columns, width and full screen, is gone. A new folder is not chosen: it goes straight to being named, and New page and New folder open the Pages section when it is closed. Deleting the page this tab is on goes to the page right above it in the visible list (folders are skipped), else the one below, else home. **Undo and Redo** (the toolbar buttons and Command+Z) cover these steps as well as the edits in the page: `client/page-history.js` keeps each step (new page or folder, rename, move or reorder, delete; a folder made and then named in place is one step) as data in the tab's `sessionStorage` (`tio-canvas:page-history:<canvas>`), so it outlives the page load that a new page or a delete causes, together with the number of edits the page had made when it happened. Undo takes a step only when the page has made no edit since it, so the newest thing done is undone first; Redo follows the order they were undone (`pages-panel.js` knows how to undo and redo each kind; a deleted page is kept whole in its step, and a step that fails is dropped with a message). Steps are per tab and are not shared with an agent (`page.undo` in `docs/agents.md` is the commands' own history; an agent reverses a step with the inverse command). A page opened in two tabs, or a page another tab deletes, is handled by `client/document-sync.js`: it looks at `/canvas/api/canvases/<canvas>/version` every second and also as soon as the dev server's `/events` stream says the pages folder changed, loads this page again when its file changed (once nothing is dragged or typed), merges this tab's unsaved changes with a file that changed meanwhile (`client/state-merge.js`; on a clash of the very same value this tab wins), keeps a change that could not be sent and tries again, sends a waiting change at once when the tab is hidden or closed, refreshes the Pages list when it changed and moves the tab to another page, with a note, when its own is deleted. **Home.** `/canvas/` (`client/home.js`, `client/home.css`, picked by `client/entry.js` when the address has no `?canvas=`) is a plain list of canvases: name, page count and when it last changed, a menu per card (Rename, Duplicate, Export canvas file, Delete, which says only git can bring it back), New canvas and Import canvas file, a search field from six canvases on, and an empty state that says where canvases live. It is always shown, also when there is a single canvas.  The zoom toolbar holds, in order: a three-dots button, magnifying-glass minus, editable zoom percentage and magnifying-glass plus. The three-dots menu opens upward and always lists Zoom to 100%, Fit all (Shift+1) and Fit to screen (Shift+2); an item that would do nothing is disabled, and its tooltip says what turns it on (zoom away from 100%, add a page or component, select a frame or text). Minus and plus change zoom by 10 percentage points at or below 50%, and 20 points above 50%, clamped to 10–200%. The step uses the pending zoom target during an animation so rapid clicks correctly cross the threshold. Tooltips and accessible labels report the current step. Both buttons and Zoom to 100% use the same 260ms eased camera transition as Fit. Rapid clicks accumulate full steps toward the latest target while movement continues from the current camera; reduced motion applies the target immediately. Below 1100px the editing toolbar moves above the zoom toolbar with a 10px gap to avoid overlap. The bottom-left toolbar holds Keyboard shortcuts and the square icon-only theme toggle independently of drawer minimization. Fit all (Shift+1, which takes in frames, texts and sections) and Fit selected frames (Shift+2) ease camera position and scale together over 260ms, including shortcuts forwarded from frame documents. Repeated fits retarget from the current camera; wheel zoom, field edits, or pan interrupts the movement. Reduced motion applies the final camera immediately. Fields, dialogs, and fullscreen previews keep their native keyboard behavior. Add frames opens a Spotlight-style search panel (Cmd+K, Ctrl+K on Windows, or the plus button; both toggle it). It sits in the middle of the viewport, has no scrim, and is 600 × 420px (capped to the viewport) with a deeper shadow than a dialog's (`--canvas-shadow-spotlight`). Two small tabs sit above the search field, Frames and Components; Tab and Shift+Tab switch between them and focus never leaves the search field. Each tab has its own highlight and its own selection: switching tabs never carries a selection over, a tab left with a selection shows its count beside its name and still has it on return, and Enter adds from the tab in view only. The search text is shared; the canvas behind stays usable and a click outside closes it. The search field matches page titles and group names (Production, Prototypes), ignoring case, from one letter; a group name shows the group with all its pages. Groups are static headings. Up and Down move the highlight (hover moves it too) and Enter adds the highlighted page. Shift+Up/Down selects a range Finder-style, Enter then adds all selected pages. Cmd/Ctrl+A keeps its normal job of selecting the text in the search field. Each row has a fixed height with a checkbox, a small thumbnail, a title of at most two lines (longer ones end in an ellipsis) and a pill with the number of copies already on the canvas; a click adds that page, or toggles it while a selection exists, and Shift-click selects a range. Selected pages a search hides stay selected; a bar under the search field then counts those ("2 more selected pages"), unfolds to list them (each can be unselected there), and its checkbox unselects them all. A page the results already show is never listed twice. The hovered row and the arrow-key row are one highlight: moving the mouse moves it, and a key moves it back, so two rows are never highlighted at once. Escape clears the selection, then the search, then closes. The search text survives closing until it is cleared or a page from it is added. With no results the panel says so; with no pages at all it explains how to add them and offers an agent prompt that also diagnoses pages that do not show. At the 200-copy limit every row is disabled and a notice says so (search still works); a selection larger than the room left shows how many fit and Enter is refused. Thumbnails are about 1 KB each and the dev server makes any missing one on demand with a Chromium already on the computer (`src/capture.js`, `ensureThumbnail`). The component is `Spotlight` in `client/ui/spotlight.js`, with its logic in `spotlight-model.js`. Canvas shortcuts are inactive while a modal is open. Adding uses the same 200-copy safety limit as duplication. Picking pages (a click, Enter, or Add to canvas) closes the panel and does not add them yet: a 80 × 52px card rides 12px right and below the pointer, showing the page's thumbnail for one page or the number of pages for several, and the next click on the canvas places them (`client/place-frames.js`). Rows can also be dragged out of the panel (past 5px); a selected row takes the whole selection along, and letting go over the canvas places them. The first frame's top left lands at the click or drop point and the rest follow to its right with 100px gaps (`placedPagePositions`); a row past the workspace edge is moved back inside as a whole, and one wider than the workspace is refused. Escape, a right click, or a click on anything that is not the canvas (a toolbar, a panel) puts the card away without adding. Added frames are selected; the camera does not move. Reset view is intentionally removed. Buttons have gray surfaces and no border. Fields have 8px horizontal padding, centered numeric values, and the preset chevron has a 6px gap after its label.
- A focus ring is drawn only after Tab has been pressed (`client/ui/focus-mode.js` sets `data-tabbing` on `<html>` on Tab and clears it on the next pointer press; `ui.css` hides every `:focus-visible` outline without it). Clicking, arrow keys, Enter, Escape or a dialog moving focus on its own never show one. Rows that can be dragged (Layers panel, Layouts list) keep the default arrow cursor, while idle and while dragging. A layout file that cannot be loaded opens the load dialog titled "Couldn’t load layout", saying the file may not be a layout JSON file or may not match one saved from this canvas; closing the load confirmation returns focus to the row (or Upload file) that opened it.
- Cmd+D duplicates the selected frame(s) when not editing a text field, including when focus is inside that screen. Copies reuse one source URL but mount separate documents with fresh internal state. Names use the original source title plus `(1)`, `(2)`, and so on, even when duplicating a copy. Copies retain their own position, dimensions, and preset after refresh. A copy is placed to the right of the occupied row, selected, and fitted into view. Repeated shortcuts append beyond earlier copies even when keyboard focus stays in the original iframe. Group copies share one translation and preserve internal spacing. When the current row reaches the right workspace boundary, copies wrap to a free row below, then search earlier free rows if necessary. Placement stays inside the finite workspace and never overlaps existing frames. Duplication does nothing only if no candidate placement fits or the instance safety limit would be exceeded; a group is never partially duplicated. At most 200 duplicate instances are retained to bound storage and document count; this is a safety limit, not a performance promise.
- Cmd+D (or Duplicate in the right-click menu) with sections selected works like Option/Alt-dragging their headers: a copy of each section, with all inside it and the arrows and decisions in its area, stays where it is, and the selection moves over by the duplicate offset. Each copy sits right below its original in Layers (`placeCopies`), for Option/Alt-drag too. Right-clicking a section's header, body, or Layers row selects it and opens the same Duplicate/Delete menu as a screen.
- Position, dimensions, preset, name, layer order, minimized drawer state, and camera survive refresh using versioned localStorage. Malformed, oversized, and inaccessible storage falls back safely. Internal project state need not survive refresh.
- A frame is visible if any of its content frame intersects the viewport. Zoom level alone never replaces it with a preview. A not-yet-seen frame loads on its first intersection. Once loaded, it is never unloaded merely for leaving the viewport: input, component state, and scroll remain intact.
- Loaded frames receive visibility notifications, also accounting for a hidden browser tab. Their own animation/timer work must cooperate to pause. Arbitrary third-party code cannot be universally frozen while guaranteeing its state remains intact.
- Mobile exploration is deferred. No framework or dependency was approved for this implementation.

## Component frames

A project may list components next to its frames (`export const components`, see `integration.md`). The canvas shows only those; its own components are listed only in this repository's dev config (`dev/canvas/pages.js`), for testing.

- A component is a source like a page: it is added from the Components tab of the Add pages and components panel, can be on the canvas many times, and counts toward the same 200-copy limit. Its frame shows `/canvas/component.html?component=<id>`, which loads one script built from the project by `src/component-bundle.js` and drawn by `src/component-runtime.js`. React components use the project's own React; `framework: 'dom'` components are functions that return a node.
- The frame behaves like a page frame with the Custom preset: resized by its handles or the W and H fields, renamed, duplicated, layered, opened fullscreen, refreshed, and given its own theme. It has no device presets, so the Preset field is hidden for it and it never rotates. The component is centred in the frame and keeps its own size unless it sets `fill`.
- A new frame is 1100 × 600. The dials sit inside the frame, 12px from its top and right edges, 280px wide. They are part of the frame: they live in the world, so they move with the frame and shrink when the canvas zooms out. When they are taller than the frame their rows scroll (a plain wheel over them scrolls the dials, not the canvas). A press on them selects their frame.
- While the dials are open the component is centred in the room they leave: its distance to the frame's left edge equals its distance to the dials. Minimizing the dials moves it to the centre of the frame. The canvas sends that room with the props (`reserve`) and the frame page keeps it free as right padding.
- One row per control, in the order the project wrote them. A choice is a select menu (`SelectField`) and text is a field, each under its name; a boolean is a `Switch` and a number is a `Slider` when it has both ends and a number field otherwise, each beside its name. The header has Reset (back to the defaults) and Minimize. `DialPanel`, `Switch` and `Slider` are the canvas's own components in `client/ui/dial.js`; DialKit is not used.
- A dial changes the frame at once (`tio-canvas:component` message with the props and the theme). Values are saved per frame with the layout and are part of undo and redo; a value that is still changing (typing, a slider on the move) is one edit. A frame asks for its props when its script runs (`tio-canvas:component-ready`), so a reload or refresh never flashes the defaults. A saved value that no longer fits its control falls back to the default.
- Minimized, the dials become a round floating button (dark, 44px). On the canvas it stays in the frame's top right corner. In fullscreen the dials keep that corner of the preview, and the minimized button sits in a corner, is dragged to another, and never shares a corner with the menu tab or Interface Kit (`client/dial-float.js`, `corners.js`).
- In the Layers drawer a component frame has its own icon. Component thumbnails are 200px squares of the component scaled up to fill them.

## Arrows

The bottom-center toolbar has Cursor (V), Arrow (A), and Add pages and components. Cursor keeps
normal frame interaction, selection, and dragging. In Arrow mode, drag from
empty space or a frame edge to create a connector. Completing an arrow returns
to Cursor and selects it. Escape cancels an unfinished gesture and returns to
Cursor. Space-drag and middle-button pan still work in either tool.

The Arrow tool and its caret are one `ButtonGroup` (two buttons on one surface, split by a hairline). The caret points up to the menu it opens and turns down while it is open. It opens the arrow types: Arrow (A), the straight
arrow above, and Elbow arrow (E), whose line is made only of horizontal and
vertical segments. The chosen type's icon goes on the tool. The arrow toolbar's
first field switches selected arrows between the two types.

An elbow arrow starts with the fewest bends that leave and meet each side
straight: one bend halfway (a Z) between facing sides, an L between a side and a
top or bottom, none when the ends line up. The rules live in
`client/arrow-route.js`. A route is a list of segment coordinates, and the first
and last always come from the ends, so moving an end or its frame can never bend
a segment off the grid. A selected elbow arrow has a pill on every segment long
enough to hold one (drag it across the segment) and a square on every bend (drag
it anywhere). Moving the first or last segment, or a bend next to an end, adds
two segments at that end so the end stays put; an end attached to a frame
always leaves its side straight out, with a short segment added when needed.
Double-click a segment's pill to add a bend, or a bend to remove it. A dragged
segment snaps to parallel segments within 6 frame pixels, and segments squeezed
to nothing go, so lining segments up removes the bend. Reset bends returns to the
automatic route.

Either type of arrow can carry one text label: double-click the line (or use Add
text in the arrow toolbar), type, then press Enter or click away; Shift+Enter
starts a new line. The label sits in a box filled with the arrow's colour (`--canvas-arrow-ink`: the line colour at the arrow fade over the board) with white text, since that grey is too light for dark text, at most 300
canvas pixels wide, and longer text wraps. Drag the box to slide it along the
line; it is kept as a fraction of the way along, so it follows the arrow when the
arrow or its frames move. Emptying the text removes the label.

Double-click a free end of a selected arrow to put a decision there: a diamond in
the arrow's colour, joined to the arrow at the corner facing it so the end does
not move. (An end attached to something must be pulled off first.) Its four
corners are attach points like a frame's side midpoints: a selected decision
shows a handle on each free corner, and dragging one draws a branch of the same
type, width and pattern as the arrow coming in. The Arrow tool also snaps to the
corners. Double-click a decision to type in it; with text it becomes a box with
a small point on each side, as wide as the text needs and at most 300 canvas
pixels, like an arrow label. Decisions move by dragging, delete with Delete, and
are saved in the board as `decisions`. Removing one leaves its arrows where
they were, unattached.

Moving a bend, an elbow segment, a free arrow end, or a decision snaps within 6
frame pixels and shows the canvas guides while it holds. Straight comes first: a
segment in line with a parallel one, a free end level or upright with the other
end, a decision in line with the far end of an arrow joined to it. Otherwise the
nearest of: the edges and centres of frames, texts and other decisions, equal
spacing between or beside them (the same rule frames use), and the ends and bends
of other arrows (arrows joined to a moving decision are not references). Decision
corners are rounded (4px). A decision with text has a point only on the sides an
arrow leaves from (a start binding); other sides are flat, and bindings there are
moved in by the point's depth (`inset` on the bound object) so arrows keep the usual
gap. Dragging a decision moves every selected decision, selected arrows held only
by moving decisions or nothing, and the bends of arrows between moving decisions.

Arrows are drawn in an opaque mix of text and surface colour (`--canvas-arrow-ink`),
so overlaps do not darken. Elbow corners are rounded (8px, at most half a segment).
Dashed arrows are drawn in pieces whose dashes are pinned to canvas coordinates
along each track (`dashPieces`), so overlapping dashed lines coincide; the full
path then only carries the arrowheads. A label keeps its distance from the nearer
end (`from`, `distance`), or its fraction when it sits within 10% of the middle.

Sections (`client/sections.js`, `client/section-tree.js`): the Section tool (S, next to
Cursor) draws a container; a click puts down an 800×500 one. What the new section fully
covers joins it, unless it already sits deeper in another section. Membership is a
map from layer key (`screen:`, `text:`, `section:`) to section id, saved as
`sectionParents` next to `sections`. A dragged frame, text or section joins the
innermost section holding its middle (or none). In the Layers drawer the middle half of
a section row drops into it, on top. A drop between rows lands at a nesting level picked
by how far right the pointer is, between the levels of the rows around the gap: under the
last row of a section it can go inside the section, at its end, or below the section
itself. The drop line starts (with a dot) where a row at that level starts its icon. A
section that gains layers this way grows to hold them (40px margin). A section with
contents has a chevron at the end of its row (up while open, down while folded) that folds
them away, the rows closing up and fading over 180ms (their top margin, the gap between rows, closes
with them). Selecting a layer inside a folded section, on the canvas or anywhere, opens the
sections around it so its row shows (`layerFolds`, kept per person like
the panel width). Everything is drawn in the Layers order: a section right
below what is inside it, so a section higher in the list covers a lower one and all
inside it, header included (the header is a child of the section element, scaled back to
frame size). Arrows, and decisions over them, are drawn over everything, even a frame being
reordered (`ARROW_LAYER` 2000 in `client/canvas.js`). Arrows and decisions are not
members but move with a section when they lie inside it. Moving a section moves its
members, nested sections, and those arrows and decisions; selected sections also go
along with a drag or nudge of frames and texts. Deleting a section deletes everything inside
it: frames, texts, nested sections, and the arrows and decisions in its area. Shift+S wraps the
selected frames, texts and sections in a new section, 200px (the hug padding; 400px at the top) outside their outer
edges, not counting header strips: the padding starts at the bottom of a header (`wrapSelection`). Option/Alt+H
or V with a single frame, text or section selected centres it across the section holding
it, or across the visible canvas when none does (`centerSingle`); a section takes what is
inside it along. Snapping, arrows and the gap field count a section from the
top of its header (`headed()` in `client/sections.js`), while Option/Alt measuring and the
hug-contents double click on a side or corner count from the bottom of the header (the body, as for a frame). The gap that snapping offers (and draws) between sections and frames in a column is counted from the bottom of the header too (`lift` on a rectangle in `snapRect`); edges and centres still use the whole rectangle. Fit to frame takes a section
with its header too. A section has a 32px header strip on its top edge (`.section-card`, scaled back
so it keeps its size at any zoom), styled like a frame's header: the title
(13px), the description under it in muted text (the strip grows to fit it; an empty
description's prompt, shown while selected, sits beside the title so the height holds; a new section starts with its description hidden), and a ... button at its right end
that opens `#section-menu`: a row of colour discs at the top, then switches to show or hide either (left out below 80px on screen).
A section's colour is one of the palette in `client/palette.js` (neutral, blue, indigo, rose, orange, amber, lime, teal); its header and its area each take a soft
shade of it, set by `data-tint` on the section and the `--tint-*` tokens in `client/ui/tokens.css`. Each disc in the menu is split: its top half is the header's colour, its bottom half the area's.
Neutral is the default and is not saved; any other colour is the section's `color`.
The header is the only place that moves a section. A click on its body selects it
(Shift adds or removes it); a drag on its body draws a marquee, as on the empty
canvas, so what is inside can be box-selected at any zoom. A marquee takes every section it
touches, header included, like frames, except the sections it started in.
Option/Alt-dragging the header leaves a copy of the section in place with everything
inside it (frames keep their names; texts, nested sections, and the arrows and
decisions in its area are copied and wired to the copies); Escape during the drag
takes the copy back. A marquee or Select all that takes a section drops what lies in
it from the selection (`absorbIntoSections`), so each thing moves once. The
section's layer name is its title (`Section` when empty).

Resizing a frame or a section (`resizeBox` in `client/geometry.js`): Shift keeps the
aspect ratio (a side handle grows the other side around its middle), Option/Alt holds
the middle still so opposite sides mirror, and both combine. Edge snapping is off
while either is held. Each frame has a 32px header strip (`.screen-header`, a shade
darker than a section) behind its title and icons; pressing it selects and moves the
frame, double-clicking renames it. The icons sit 4px in from the header's top,
bottom and right (24px buttons, 28px apart). While the header has room for every icon
and 40px of title, all of them show; otherwise all of them give way to one ... button that opens `#screen-actions-menu` (Dark mode, Refresh,
Open fullscreen, and Switch orientation for phones and tablets). An arrow to a frame's
top side meets the header's top (a negative `inset` on that side only, `withHeader`);
every other point of a frame stays in world units, so zooming never changes an arrow. Below 10% zoom
(`HEADER_FLOOR`) the header stops keeping its 32px on screen and shrinks with the canvas
and holds no icons (`data-tiny`, `--header-unit`). The title shrinks with it, in the same place.

Double-clicking a selected section's side handle moves that side to the bounds of what it
holds plus 200px (`FIT_PADDING`; 400px on the top side, `FIT_PADDING_TOP`), counted from the bottom of the headers of the frames and sections
inside it (their bodies; a frame's header changes size with the zoom, the padding does not); a corner handle does both of its sides, and Option/Alt with the double-click does
all four. The sides glide there over 240ms (ease-out) and the change is saved once, at the
end; starting another drag finishes it at once. Drawing or resizing a section settles it (`settle` in `client/sections.js`): its
parent is the smallest larger section covering all of it, it takes in what it fully
covers from its own level or above, and members whose middle it no longer holds move to
its parent. A section is never nested in a smaller one; a saved board that says so is
settled again, largest section first, when it loads. Holding
Option/Alt with something selected draws red measurements (`client/measure.js`, a fixed
layer over the toolbars and panels; the pointer looks through toolbars and panels to the
canvas under them): from the
selection's bounds to the nearest thing facing each side, or to the inside edge of the
section holding it when that is nearer; with the pointer on a thing, only to that thing
(all four inside gaps when it holds the selection). A decision or an arrow (its label too) is such a thing: the pointer on one measures to its bounds, and does not see through it to the frame under it. The sides never measure to decisions or arrows, only a pointer on one does. Option/Alt-dragging a number field
(`client/scrub.js`) changes it by one step per pixel, ten with Shift, up to raise. A selected frame's outline takes in
the header, which turns a faded accent with accent icons. Anything dragged inside a
section snaps its middle to the section's middle on either axis first
(`centerSnap` in `client/sections.js`).

Edge panning (`client/edge-pan.js`): during any drag (frames, texts, arrows and
their ends, bends, segments, labels, decisions, resize, reorder, marquee) a pointer
within 72px of a window edge pans the canvas toward it, at up to 1600px per second
growing with the square of how close it is, full speed past the edge. It starts only
after the pointer has been clear of the edges during that drag. Each step replays
the drag with the same pointer, so the held object stays under it.

When frames move or change size (drag, nudge, resize, preset, gap fields,
arrange, smart reorder), decisions, elbow bends and free arrow ends keep their
place between them (`client/arrow-follow.js`). Each coordinate is pinned per axis
to the nearest frame edge on each side, by distance along the axis plus distance
across it: between two frames it keeps its fraction of the gap, beside one near
frame (within 600px) its distance to that edge, inside a frame its fraction of
it. Only the frames a piece is joined to count as neighbours: the frames at the far ends of the arrows that reach a decision (through other decisions too), or at the ends of the arrow that owns a bend or free end. A frame it has nothing to do with is never what moves it, however close; a decision over a frame still keeps its fraction of that frame. Pins are taken when the first frame changes and kept until the edit is
committed, so a cancelled drag puts everything back exactly. Selected decisions,
and selected arrows whose bound ends are all on moving things, are carried with
the selection instead. Dragging a selected decision or arrow while frames are
also selected moves the whole selection.

Arrows can remain free or bind either endpoint to any position along an object's
four edges. Bindings store an object ID, side, and normalized edge position, so
the geometry is not coupled to screens. The four side-center dots use the same
size and surface as reorder dots, a little larger (14px, `--canvas-snap-dot`), and each sits exactly
in the middle of its side. A dot shows only while the pointer is within 12 frame pixels of its side
(inside the shape or outside it), never because the pointer is merely inside the shape; within 14
pixels of the dot it fills with the accent (`data-active`) and a press there binds the arrow to that
side's middle. A diamond decision shows a dot only when the pointer is near the dot itself. Sections
are objects arrows attach to like any other (the top side is the top of the header). The 14 screen-pixel dot capture zone takes priority over the 12 screen-pixel zone along a side. While an end is being pulled and is snapped to a side, its own handle is hidden so the filled dot shows; it comes back when the end is pulled free again or let go.
A bound endpoint stays 8 workspace pixels outside its edge at every position;
zoom scales that distance with the object. Moving or resizing the object updates
the connector. Deleting the object leaves its endpoint at its last position.

Click an arrow to select it; Shift-click toggles membership. A background drag
selects every arrow stroke the rectangle intersects, alongside screens. Selection
uses the actual line or circular arc, not empty space inside its bounding box.
A selected arrow retains its normal ink with a 1px blue center stroke that stays
1px at every zoom. Its head keeps its ordinary ink.

A single arrow retains its two endpoint nodes and balanced-arc middle node. Drag
an endpoint to attach or detach it, its line to move it, or the middle node
perpendicular to its chord to bend it. Focused endpoint nodes accept arrow keys
(one workspace pixel, or ten with Shift); the middle node's arrow keys adjust
its bend. Multiple free arrows have a group box with four corner handles only.
Corner resizing scales endpoint positions and bend uniformly about the opposite
corner, preserving circular arcs; stroke thickness stays unchanged. If any arrow
in the group is bound, group movement and resizing are locked and configuration
remains editable. A mixed screen/arrow selection exposes configuration but not
arrow resize handles.

The arrow toolbar is docked directly above the main toolbar with the same 10px
outside margin as its vertical gap. It follows the main toolbar's responsive
position, keeping within the viewport. It contains two icon-only endpoint menus:
a horizontal line or a left arrow for the start, a horizontal line or a right
arrow for the end. Accessible names still identify each endpoint. After a divider,
line thickness offers exactly 2px, 4px, 6px, 8px, and 10px (default 4px), followed
by Solid/Dotted. Legacy thicknesses are normalized to the nearest allowed value.
The last field is the arrow's colour, a select that shows discs and no names (`ColorSelect`): neutral (default) or a soft shade of the palette in `client/palette.js`, saved as the arrow's `color`
(neutral is not saved). The line, its arrowheads and its text box take the colour; a decision is always neutral, and an arrow drawn from a decision's corner keeps the colour of the arrow into it.
A curved selection adds a final divider and the secondary Reset to straight
button. Configuration edits apply to every selected arrow in one history step;
unequal field values show Mixed. Nodes and tools retain their screen-space size.
Arrow tools are hidden in fullscreen previews without reloading the document.

Frames and arrows share one bottom-to-top object order. Command+[ / Command+]
move the selected objects backward/forward by one position; adding Shift sends
them to the back/front. This includes arrows even though the Layers drawer lists
only screens. Order is persisted and undoable. Every floating canvas toolbar
paints above the entire object stack, regardless of an object's position.

Creation, endpoint edits, movement, bending, styles, reset, and deletion participate
in canvas undo/redo. Delete/Backspace removes a selected arrow unless a field is
being edited. Final arrows and bindings persist alongside the existing board;
selection and active tool do not. Up to 1,000 arrows can be restored, with
validation and a 1 MB total saved-document read limit. All arrow code is served
only by the development canvas and is excluded from production.

Verification: `node tests/canvas-arrow-geometry.mjs` checks geometry, validation,
and history. `node tests/canvas-arrows.mjs` checks the actual browser tools,
endpoint and middle-node dragging, circular midpoint, toolbar placement, styles,
reset, edge binding and detachment, frame movement/resizing, deletion, undo/redo,
reload persistence, cancellation, and the existing iframe/fullscreen flow.
`node tests/canvas-arrow-revisions.mjs` covers marquee and multi-selection,
proportional corner resize, binding locks, batch configuration, icon menus,
docked toolbar spacing, shared dropdown styling, 1px selection, shared-object
stacking, and persistence.

## Fullscreen frame preview

Every frame has a fullscreen icon immediately to the right of Refresh, whether
selected or not. Both icons stay visible without selecting the screen.
This is fullscreen within the browser viewport, not the browser Fullscreen API.
It hides all canvas tools and fills the viewport with the selected document.
The existing iframe stays mounted: page state, scroll, and inputs survive entry
and exit. The preview always follows the browser's viewport dimensions, including window
resizes, without changing the saved frame size. Canvas camera position and zoom
are preserved.

A white tab floats on the left or right edge of the viewport (`client/fullscreen.js`, `#fullscreen-toggle`):
28px wide and 44px tall, flat on the side against the edge and rounded (14px) on the other, with a slimmer
hamburger icon (scaled to .72). It can sit at any height: dragging uses pointer capture and works with mouse or
touch. Within 28px of an edge (`--canvas-float-dock-zone`) the tab stays docked and only slides up and down;
beyond that it lifts off. Between 28px and 100px (`--canvas-float-lift-reach`) its position, width, radius and
icon scale are one continuous function of the pointer's distance from the edge (`--lift`, 0 to 1, written on
every move, no time-based easing while carried), so it grows into a 44px rounded square and catches up with
the pointer without a jump; past 100px it follows the pointer 1:1. On release it snaps to the nearer edge at the height
it was let go (kept inside the viewport inset), and the tab grows back to 28px with its edge-side corners
squared off. The width, corner radius and icon scale animate over 260ms and the move uses a transform
transition. A new drag interrupts from the currently painted position. Reduced motion snaps without travel.
Dragging does not trigger a menu click. The tab keeps clear of Interface Kit and the minimized dial button when
one holds a corner on its side, and holds that corner itself when it sits at the top or bottom of its edge
(`occupiedCorners` in `client/corners.js`).

The button toggles a controls panel containing only Back to canvas. Resolution
presets and custom W/H are available only in the canvas inspector, never in
fullscreen. The panel shares the canvas tools' surfaces, borders, and typography. The panel opens beside the tab, on the side facing the page, 12px away, centred on the tab's height
(held against the top or bottom 12px inset when the tab is near the top or bottom); long panels scroll within the available
height. Clicking outside, including inside the preview document, closes it.
Escape inside the controls closes the panel and returns focus to the button;
Escape on the closed button returns to the canvas. Escape in the project only
closes the controls, leaving project keyboard handling intact.

Exiting restores the frame's canvas dimensions and camera without changing its
preset or adding a history edit. Floating position and fullscreen state are
session-only.

Fullscreen input stays native: the bridge does not intercept canvas keyboard
shortcuts, wheel zoom/pan, Space, or middle-button gestures, and simulated mobile
touch/hover overrides are disabled. Other loaded frames receive hidden-state
notifications while the fullscreen document is visible. Everything here lives
under `dev/canvas/` and is excluded from production output.

## Active frame input, touch preview, and refresh

The host sends each loaded frame its active state and preset input mode, then
resends them after a load, preset/selection change, or history restoration. Only
one selected frame is active. Its wheel listener does not prevent ordinary
scrolling, preserving the browser's own nested scroll containers and page scroll.
Command+wheel is always routed to canvas zoom. Inactive frames still forward
ordinary wheel to canvas pan (with the pointer position and Shift state, for the Settings
below). These policies remain development-only.

**Layer search** (`client/layers-search.js`): the magnifier on the Layers heading, or Command (Ctrl) + F, replaces what sits under the left panel's title bar (Boards, Arrows, Layers) with a search field and a button that closes it; nothing shows under it until something is typed, and "No results" when the text finds nothing. The title bar stays, so its button that collapses the panel ends the search at once. Names match as in the Add panel (`matchRange`: letters in order, skipped letters allowed, the matched span coloured) among frames, texts and sections, folded ones included; the section a result is in shows beside it only where a name repeats. No row is highlighted when results appear. Up/Down (or Home/End) put the highlight on a row, and it stays there; the arrows carry on from it, from the first row (Down) or the last (Up) when it is not on any. A hover is only the row's own hover state under the pointer and never moves the highlight; typing again clears it. Enter selects the highlighted row, or the first result when the arrows were not used, and a click selects the layer and fits it in the work area (`fitEntries(fitSelected())`), Escape or the close button goes back. The panel's content leaves to the left while the search arrives from the right (both fading, 240ms, the snap curve), and the reverse on closing. A collapsed panel opens first. The query is kept between uses. Frames are no longer numbered: copies keep the page's title.

**Guide** (More menu, below Hotkeys, `client/tips.js`) is an accordion of how-tos for hidden features, with a search field that behaves like the Add panel's (`matchRange`: letters in order, skipped letters allowed, the matched span coloured; a tip's text matches as typed and opens the tip; Up/Down move the highlight, Enter opens it, Escape clears then closes); a new feature adds its row in the same change (see AGENTS.md).

**Settings** (More menu, `client/settings.js`) are kept per browser under
`tio-canvas:settings`, not in a board. There is one, under the heading "Tio's preference":
"Sideways scroll zooms" (off by default). When on, a sideways wheel or trackpad scroll zooms at
the pointer (right zooms in), up and down still pans, and panning sideways needs Shift held
(`wheelScroll` in `client/canvas.js`). The dialog says it is a personal preference of the
tool's creator, shaped by what certain devices support, and most people will not need it.

Phone and tablet presets (`touch: true` in `screens.js`) enable a lightweight
mouse touch preview in `touch-preview.js`. It reports pointer positions in iframe CSS pixels to a translucent contact
drawn by the host canvas. Its diameter is 24 logical CSS pixels, scaled with the
frame when the canvas zooms, unlike fixed-size tool chrome. Drawing outside the
iframe keeps the contact above native popovers and dialogs: their browser top
layer bypasses every ordinary `z-index` within that iframe. The host validates
the source window and maps coordinates through the current frame and camera. A primary-button drag on active
non-editor content scrolls eligible containers under the pointer on either
axis, respecting overflow locks and overscroll containment. A stationary tap
keeps normal click behavior; a drag suppresses the following click to prevent
accidental activation. Releasing a moving drag now starts simulated momentum on
the same scroll chain: recent pointer velocity decays exponentially (325ms time
constant), with a 3 CSS-pixels/ms speed cap and no overscroll bounce. Velocity
uses iframe CSS pixels and elapsed time, independent of canvas zoom and refresh
rate. Holding still before release produces no fling. A new press, wheel input,
keyboard input, lost capture, deactivation, preset change, hidden/offscreen
frame, or blur cancels the gesture/coast. `prefers-reduced-motion` retains direct
drag scrolling but omits the inertial tail. Text editors retain ordinary mouse editing, and Space /
middle-button gestures remain canvas pan. The contact hides on exit/blur;
preset changes, cancellation, loss of pointer capture, and hidden documents
release gestures.

This is not Chrome DevTools device emulation. It does not create trusted touch
events, change `pointerType` or touch/hover media queries, emulate multi-touch,
or reproduce native device momentum/physics exactly. The inertial tail is a
local simulation. Browser-native touch gestures and project-specific touch-only
handlers still require actual device/browser tooling.

Mobile presets also disable hover interaction in the preview. `hover-preview.js`
guards `:hover` selectors in readable preview stylesheets without increasing
specificity, including nested rules and styles loaded later. The guard becomes
inert when leaving the mobile preset, restoring desktop hover without reload.
Mouse hover/move handlers are suppressed while ordinary presses, taps, keyboard
focus, and editor drags remain available. This changes only the iframe's live
CSS rules/events, never source files or built production assets. It does not
change browser media-query capabilities; inaccessible cross-origin stylesheets
and closed shadow roots cannot be rewritten by this preview. Current portfolio
styles are same-origin and are covered by the browser regressions.

Simulated taps also suppress native focus outlines and the portfolio's separate
focus-ring overlay while using the pointer. The preview still moves actual focus
into the activity card; it does not blur controls or remove keyboard access.
A non-modifier key restores keyboard focus styling. Focused controls inside an
open popover get a native outline so their keyboard indicator is painted in the
same top layer, rather than behind the card. These overrides are inactive in
desktop presets and never enter the production stylesheets.

Each frame has a fixed-screen-size refresh icon at the right edge of its
name row. It loads a replacement document from that instance's registered source page,
resetting its internal state and scroll without refreshing the canvas or other
screens. The previous document stays painted until the replacement stylesheet,
fonts, and initial layout are ready. The pending frame is invisible, inert, and
hidden from accessibility tools; promotion removes the old frame. This avoids a
blank white navigation frame, including when refreshing a dark page. `screen-loader.js` owns creation, readiness, replacement, and cleanup. While a frame's first page loads (not on a refresh, which keeps the old page in view) `client/frame-glow.js` covers it with a glow of drifting, blurred colour fields, one look for the light theme and one for the dark; when the page is ready the glow fades away over 700ms while the page fades in from a 7px blur. Each frame draws its own arrangement of the fields (a seed taken from its id, so it is the same every time that frame loads). The glow needs only the frame's size, so it works for any page, and it exists only while loading. Its numbers are tuned in the Mesh glow tab of the Frame loading prototype (`dev/prototypes/loading-frames.jsx`). The bridge reports document/font readiness without waiting for images or weather; slow nonessential requests must not hold the refresh button locked. Native lazy loading keeps initial embedded media separate from host load completion. A 15-second refresh deadline preserves the previous document, removes the stalled replacement, unlocks retry, and reports an accessible error if readiness never arrives. The refresh
button is disabled while a replacement is pending, preventing stacked reloads.
Position, dimensions, preset, name, camera, and selection stay unchanged;
refresh is not a canvas history edit. Readiness notification restores active/touch
configuration automatically.

## Canvas tool appearance and isolation

The public [Untitled UI component catalog](https://www.untitledui.com/react/components),
[buttons](https://www.untitledui.com/react/components/buttons),
[inputs](https://www.untitledui.com/react/components/inputs), and
[select](https://www.untitledui.com/react/components/select) pages are visual references,
not installed libraries. The implementation is original native HTML/CSS/JavaScript:
neutral surfaces, compact rounded controls, subtle panel and frame shadows, muted labels,
and a clear keyboard focus ring. It is inspired by the reference, not an exact
port of its React components. No React, Tailwind, Untitled UI package, copied
proprietary component source, external stylesheet, or external font is used.

The canvas chrome is built from the reusable components in `client/ui/` (`tokens.css` holds every design token for light and dark, `ui.css` every component style and state, and the `.js` modules build the elements; `client/shell.js` assembles the whole interface). `canvas.css` only holds canvas-specific layout. Add new UI by composing these components, not by writing new one-off classes. It is loaded
only by the canvas document; iframe documents keep their own design systems.
No portfolio styles or tokens are changed. No tool assets reach production. The canvas background has a subtle dotted grid (muted ink at 12%, reduced from 28%), anchored to camera movement and zoom with minimum spacing to avoid a dense pattern at low zoom. Dots remain behind the iframe surfaces; each frame has a thin shadow to distinguish it from the workspace.

## Files and adding frames

All canvas code is in `dev/canvas/`, outside build inputs. The dev server explicitly serves this directory. Changes reload the development browser.

1. Put a local HTML exploration under `dev/prototypes/web-pages/<experiment>/` or `dev/prototypes/mini-projects/<project>/` (or use an existing local page, such as `/`). Use its `/prototypes/.../` URL. See `dev/prototypes/README.md` for promotion rules.
2. Add an entry in `dev/canvas/pages.js`: stable `id`, `kind` (`production` or `prototype`; the Add pages panel and the Page Manager group them by it), `title`, local `src`, `x`, `y`, `width`, `height`, and `preset`. The default is `id: 'web-page-prod'`, `kind: 'production'`, `title: 'Web Page'`, `src: '/'`, using the 1440 × 900 laptop preset. This renders the local production implementation of tioputrad.com, not the deployed remote domain. Future experiments should use distinct IDs such as `web-page-exp-1`, readable titles such as `Web Page (Exp 1)`, and their own local page. The first frame of a page has no number; its copies are named `Web Page (Exp 1) (1)`, `(2)`, and so on. If the first frame is deleted and the page is added again, the new frame is the unnumbered one. Display names are editable; stable IDs identify sources regardless of rename.
3. Use `custom` or a preset key from that file. Presets specify CSS viewport sizes, not full browser device emulation: no device pixel ratio, user-agent, capability/media-query, or browser-chrome emulation. Phone and tablet presets enable the limited touch preview described below.
4. Do not add production credentials, writes, or unsafe remote fixtures. The initial interaction study is local-only and makes no network calls beyond its local files. A real website preview may load its usual image/weather requests; review this before adding it.

The old Interaction study page is removed from the development canvas. Its small interactive fixture exists only under `tests/fixtures/` and is supplied through test-only browser request interception, never a server route or registered screen. The default portfolio can make its usual image/weather requests and has normal outbound links; it is the local website implementation, not a mock.

The dev server injects `bridge.js` into a frame requested with `?canvasScreen=1`. Its messages are checked by origin and iframe window identity. It forwards selection and canvas gestures without replacing component handlers. This is trusted-document style isolation, not a security sandbox. Do not run untrusted code here.

A cooperating exploration can listen to:

```js
window.addEventListener('canvasvisibilitychange', ({ detail: { visible } }) => {
  // Stop or resume this project's own animation or timer work.
});
```

It can also use `html[data-canvas-visible="false"]` to pause CSS animation. The fixture demonstrates this. No production component imports canvas code.

The canvas host owns the only live-reload EventSource connection. Embedded
`?canvasScreen=1` documents receive the bridge but no individual reload stream;
a host reload already refreshes every mounted screen. One stream per iframe
exhausts the browser's per-origin HTTP connection limit after a few frames and
can block later documents, assets, and refresh replacements indefinitely.

There is a real memory tradeoff: preserving every visited document retains its memory. Visibility notifications reduce active work, not retained memory. Measure realistic collections before claiming that any number of frames remains smooth.

## Future public gallery: preserved requirements

- Keep the existing square tiles and the site's settled layout/motion. Each project has an independent design system; its styles must not affect the portfolio or other projects.
- The primary direction is automatically interactive as a tile comes into view, without a manual activation click. Load only what is necessary near the visible gallery; avoid running every project's animation simultaneously.
- Some later projects may use an opening interaction that fills the main container. This is acknowledged but deferred; do not implement it in the canvas phase.
- Native nested scrolling should continue into the outer page when the inner project reaches its boundary. Test actual iframe/browser behavior before promising reliable scroll chaining.
- Mobile is deferred: possible static UI images instead of interactivity, or a different exploration flow. Do not commit to either yet.
- No custom project keyboard navigation is required. Preserve native buttons, typing, and an escape path from focus; do not deliberately disable native keyboard access.
- A preview must come from the same implementation, at matching dimensions and initial state. Keep it until the live view is ready. Account for fonts, assets, randomized data, and entrance animations so the handoff does not jump or restart visibly. Exact equivalence is not automatic.
- A framework may technically live inside one project's build and iframe without being imported by the portfolio. This is NOT approval to install one. Ask for approval per project and update the repo-wide runtime-dependency policy if an exception is agreed. Keep the portfolio framework-free.
- Measure built bytes, network downloads, frame behavior, and retained memory. Isolation does not remove the cost of frameworks or multiple loaded documents.

## Drag duplication and spatial reorder

Alt/Option can be held before a move or pressed after a frame or selection has
already started moving. The first press creates one copy of each selected frame,
restores the original positions, and continues the drag with the copies without
moving the camera or jumping the pointer. Repeated presses during the same drag
do not create more copies. The complete drag is one history edit. If the 200-added-
instance limit would be exceeded, no part of the group is copied and the original
move can continue.

A multi-selection arranged as a non-overlapping row, column, or complete aligned
grid shows pink center dots. Scattered or overlapping selections do not get dots;
reorder never silently tidies a selection. Drag a dot to insert that frame into
another spatial slot, shifting the frames in between. A blue outline previews
the drop position. Escape,
pointer cancellation, or window blur cancels a reorder and restores all positions.

Reorder changes positions, not the hierarchy in Layers, dimensions, preset, or
iframe identity. Existing horizontal and vertical gaps are preserved. With mixed
frame sizes, row heights and column widths follow the largest frame in each
band; an order that would exceed the workspace boundary is rejected. Each drag
is one undoable edit, and positions survive reload.

`dev/canvas/smart-selection.js` owns layout validation and pure slot planning.
`dev/canvas/smart-handles.js` owns the screen-space buttons and destination marker;
`canvas.js` owns gestures, model updates, and history. Neither module ships in the
production portfolio.

## Verification

Run `node tests/canvas-history.mjs` for history/shortcut checks, `node tests/canvas-geometry.mjs` for pure geometry checks and `node tests/canvas.mjs` after a build for browser checks. This uses the already installed Chromium headless shell and the Chrome DevTools Protocol, without adding a dependency. It checks development routing, preview denial, build exclusion, selection/click-through, preset locks, custom sizing, persistence, gestures, visibility/state retention, two-axis wheel pan and Command-modified inside-screen zoom, editable zoom, fit controls, duplicate shortcuts/restoration, toolbar spacing, multi-selection, partial/additive marquee selection, group movement, snap guides/equal gaps, protected deletion/restoration, title truncation, shared pan/frame bounds at several zoom levels, stale-marquee prevention, full-area group dragging, reference gap indicators, the real portfolio source, native active-screen scrolling, mobile contact scaling/drag/tap, vertical and nested horizontal inertia, deceleration and interruption, reduced-motion behavior, CSS/JavaScript hover suppression and desktop restoration, isolated refresh/configuration restoration, and repeated iframe duplication placement, document undo/redo and its exclusions, native text undo, rename/reset/cancel/persistence, hidden unavailable actions, and browser errors. Test physical trackpad/mouse behavior and platform-specific scrolling manually as well; automation does not replace those checks.

Run `node tests/canvas-activity.mjs` for the focused mobile activity regression. It opens the real portfolio card, compares a screenshot pixel with and without the cursor to prove paint order, checks that a tap has no focus ring, and verifies that Tab restores keyboard focus and a native top-layer outline.

Run `node tests/canvas-regressions.mjs` for field-to-screen Delete focus, native field editing, shortcuts from an older iframe, mobile selection focus, wide-screen row wrapping, seven fully loaded portfolio instances with one host reload stream, and a screenshot-pixel check during deliberately delayed refresh CSS. Pass `delete`, `duplicate`, `connections`, or `refresh` to run one case.

The focused `add-pages` regression covers modal dimensions, catalog indicators, adding duplicates, empty-canvas persistence and re-adding, add undo/redo, multi-page Shift-click and pointer-drag selection using a test-only catalog, and Layers pointer-drag selection. The `layers` regression uses device-icon drag handles for reordering and retains inline rename and iframe-state checks. The older `tests/canvas.mjs` suite still assumes last-instance deletion protection and includes wheel coordinates covered by the Layers drawer; it needs a separate update before its full result is meaningful.

Run `node tests/canvas-smart-selection.mjs` for row/column/grid reorder geometry,
mixed-size gap preservation, insertion, invalid layouts, and bounds.
The focused `node tests/canvas-regressions.mjs smart` browser case verifies dot
centering and hit targets, destination preview, Escape rollback, iframe retention,
plain insertion with modifiers held, absence of arrow-key position changes, and undo/redo. `node tests/canvas-regressions.mjs late-alt` checks
late modifier presses, stable moving-copy positions, group duplication, capacity
rejection, and history.
