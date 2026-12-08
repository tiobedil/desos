# Plan: canvases, pages and frames

Status: agreed in conversation on 2026-12-08, not started. This file is not shipped (it is not in `package.json` `files`).

## Why

- Today a project has one canvas file (`dev/canvas/canvas.json`) and many saved layouts. To look at another layout you
  must load it, which replaces the content of **every** tab that has the canvas open (all tabs follow the one file).
- Goal: open the same canvas file in two browser tabs, each showing a different page, both staying in sync with the file.
  Several canvas files per project, each with its own pages. What can be added from Add frame stays the same for all.

## Decisions (from Tio)

1. A **canvas** is a file you open. It holds **pages** (like Figma pages). A saved layout becomes a page.
2. Many canvases per project, now, not later.
3. Which page a tab shows belongs to that tab (the URL), like the camera does today. The content of a page is shared and synced.
4. Switching pages is instant. There is no "Load layout" that replaces content, and no "Save layout": every page saves itself.
5. Export and import work on a whole canvas file (all pages, folders, order), not on one layout.
6. Folders stay (pages in folders, folders in folders). The look moves from "desktop file explorer" to Figma. The top-left
   panel is redesigned later, in its own phase, with Tio.
7. Naming: what is put on the canvas (what was "page"/"screen") is a **frame**. The Add pages spotlight becomes **Add frame**.
   "Page" now only means a Figma-style page. The internal `text-frame` becomes `text-box`.
8. One file per page, as long as it stays efficient, future-proof and invisible to the person using the canvas.
9. Home page: always shown at `/canvas/`. Opening a canvas needs its URL or a click on its card. No "open last" jump.
   Cards are text only (name, number of pages, last changed). A flat list, no folders on the home page for now.
   Also needs an empty state for a project with no canvas file at all.

## Storage

```
dev/canvas/
  screens.js                 shared: the frames and components that can be added (unchanged)
  thumbnails/                shared (unchanged)
  canvases/
    <canvas-id>/             e.g. main, checkout-flow (a stable slug; never changes)
      canvas.json            the index: name, tree of folders and pages (ids, names, order)
      pages/<page-id>.json   one page: its state (what canvas.json holds today)
```

- `canvas.json` (index): `{ format: "tio-canvas-file", version: 1, name, tree: [ { type: "page", id, name } | { type: "folder", id, name, children: [...] } ] }`.
  Page names, folders and order live here, so renaming or moving a page never rewrites its page file, and listing needs no page read.
- Page file: `{ format: "tio-canvas-page", version: 1, id, state }`; `state` is the current canvas state without the personal view data.
- Names in files are ids (stable), never the display name, so a rename is a one-line diff and not a git rename.
- No global index of canvases: the list is the folders in `canvases/`. Two people adding canvases never touch the same file.
- Written like today: temporary file, then rename. Keys in a fixed order so a change is a small diff.
- Personal view data (camera, panel width, folds) stays in the browser, keyed by canvas and page.
- Configurable like the other locations, with a default: `canvases` option (default `<config dir>/canvases`).
- Both files carry a version and migrate on their own (`src/document/format.js` is the pattern).

### Migration (automatic, once)

- `dev/canvas/canvas.json` becomes `canvases/main/pages/<id>.json`, the page named "Page 1".
- Each saved layout (`layouts/<lay-xxxxxxxx>.json`, with its folders and `.order.json`) becomes a page in `main`, same folder tree, same order, same name.
- The old files are moved, not deleted in place, and the move is reported. Git has the history; a restore tag is made first.
- A project with nothing yet gets nothing created. The home page's empty state covers it.
- The old options `document` and `layouts` are accepted only as migration sources.

## Sync

- `GET /canvas/api/canvases/<c>/version` returns `{ index: hash, pages: { <id>: hash } }`. One cheap request per second, as now. A tab refetches only the index or the pages that changed.
- A tab writes only its page: `PUT .../pages/<id> { state, base }`; a 409 conflicts only with another writer of **that page**, and the tab adopts it, as now. A tab on page 2 is never disturbed by edits to page 1.
- Structure changes (create, rename, move, reorder, delete a page or folder) are small operations on the index applied by the server, not "replace the whole index", so two tabs renaming different pages do not conflict. The server applies them one at a time per canvas.
- A page deleted while another tab shows it: that tab says so and switches to the first page. A canvas deleted: the tab goes to the home page with a message.
- Two tabs on the same page behave as today (live follow, loads a change once nothing is being dragged or typed).
- Undo in the browser stays in memory, one stack per page for as long as the tab lives. The history for commands (`tio-canvas undo`) is per page.

## HTTP API (`layoutsApi` keeps being the one entry point, so a host needs no change)

Replaces `/canvas/api/document` and `/canvas/api/layouts`.

```
GET    /canvas/api/canvases                               list: id, name, pages, changed
POST   /canvas/api/canvases                               { name } or an exported file; makes one
PATCH  /canvas/api/canvases/<c>                           { name }
DELETE /canvas/api/canvases/<c>
POST   /canvas/api/canvases/<c>/duplicate
GET    /canvas/api/canvases/<c>                           index + hash
GET    /canvas/api/canvases/<c>/export                    the whole canvas as one file
GET    /canvas/api/canvases/<c>/version                   hashes (polled)
GET|PUT /canvas/api/canvases/<c>/pages/<p>                a page's state ({ state, base } on PUT)
POST   /canvas/api/canvases/<c>/ops                       { op: "page.create" | "page.rename" | "page.move" | "page.delete" | "folder.*" ... }
POST   /canvas/api/canvases/<c>/pages/<p>/commands        runs commands, as `tio-canvas do` does
GET    /canvas/api/canvases/<c>/pages/<p>/describe | /sources | /schema
```

## URLs

- `/canvas/` is the home page.
- `/canvas/?canvas=<id>&page=<id>` is the editor. No `page`: the first page. Unknown canvas: home, with a message.
- Real links, so Command-click or middle click opens a canvas or page in a new tab.

## Home page

- A page of its own (`client/home.html` + `client/home.js`, small, loads none of the editor), built from the same UI components.
- Canvas cards: name, number of pages, last changed. New canvas, Import canvas file. A menu on each card: Rename, Duplicate, Export, Delete (says that only git can bring it back). A search field when there are many.
- Empty state (no canvas file): a short welcome, New canvas and Import canvas file, one line saying canvases are files in `dev/canvas/canvases/`.
- Back from the editor: the logo and an "All canvases" item in the hamburger menu.
- Published copy (`copyCanvas`, no server): the build ships every canvas as static files, the home page lists them from a built index, and nothing needs the API.

## Agents (every UI feature is a command)

- New commands in `src/document/commands/`, pure, each with `summary` and `ui`:
  `canvas.list|create|rename|duplicate|delete|export|import` (act on files at once, like the layout commands do today),
  `page.list|create|rename|duplicate|delete|move|order`, `folder.create|rename|move|delete` (for page folders).
- Removed: `layout.*`. The `folder.*` commands now act on page folders.
- Every other command acts on one page: `--canvas <id> --page <id>` on the CLI, `canvas` and `page` in the MCP tools and the HTTP body.
  Defaults: the only canvas, or an error listing them; the first page.
- `describe` includes the canvas name and the list of pages. `src/document/parity.js` gets rows for every new Guide and Tips entry.
- `screen.*` commands become `frame.*`; `screen.*` stays as an alias for one release so existing agent setups keep working.
  The project config keeps exporting `screens` (a stored format, not renamed in this work).

## Interface

Phase 4 reuses the existing Layouts drawer (it already has folders, drag, rename, search) re-pointed at pages, so it is not thrown away.
The Figma-style redesign of the top-left panel (pages and folders above layers) is a separate phase, designed with Tio first as a
prototype on this canvas (see AGENTS.md, "Prototypes"), because it is a visual decision.

## Phases

0. **Safety.** Restore tag `before-pages-canvases-20261208`. Decide what to do with the uncommitted work in the tree (the empty-canvas Layouts/Save menu change). Work on a branch, nothing pushed to `main`.
1. **Format and store** (`src/canvases/`, pure): index and page files, ids, tree operations, migration from `canvas.json` and `layouts/`, unit tests (migration, tree ops, version bump).
2. **Server API and per-page sync**: the endpoints above, hashes per page, ops applied in order, static build of canvases. Tests: two writers, different pages (no conflict), same page (409), delete while open.
3. **Commands, CLI, MCP**: `canvas.*`, `page.*`, `--canvas/--page`, history per page, parity rows, `frame.*` aliases.
4. **Client sync and routing**: `document-sync.js` per page, URL routing, personal view data keyed by canvas and page, page deleted/canvas deleted handling, the Layouts drawer pointed at pages (renamed Pages), Save layout removed, canvas export/import in the menu.
5. **Home page**: list, empty state, create/rename/duplicate/delete/export/import, "All canvases" entry.
6. **Names**: Add pages becomes Add frame (spotlight, tooltips, Guide, Tips, docs), `text-frame` becomes `text-box` (6 places in `client/canvas.css` and `client/text.js`).
7. **Panel redesign** (Figma-like pages and folders): prototype first, then build. Own plan.
8. **Docs and release readiness**: README, `docs/integration.md` (incl. the rules block), `docs/agents.md`, Tips, Guide, Change log items and `summary`, a real two-tab browser check (tab 1 on page 1, tab 2 on page 2, edit in each), `npm pack` into a temporary project.

## Acceptance checks

- Two browser tabs on one canvas, different pages: an edit in either shows in the other tab when it opens that page, and never disturbs the page a tab is showing.
- Two tabs on one page follow each other within a second, as today.
- An existing project (one `canvas.json`, some layouts, with folders) opens after the update with everything in place as pages of "Main".
- `/canvas/` always shows the home page, also with exactly one canvas, and with none.
- Everything a person can do with pages and canvases is a command; `tests/unit/document-parity.mjs` passes.
- `pnpm test` and `pnpm check:changelog` pass. A canvas with 50 pages opens by reading the index and one page.

## Risks and notes

- This changes stored layout and the agent command set: a breaking release (`feat!:` publishes a major). Nothing lands on `main` without a decision to release.
- `frame` is already a word in the code for the component frame (`component.html`, the preview frame). Only user-visible text and commands change in phase 6; internal names change one by one when touched.
- The canvas is shared by everything that reads the old paths (`tio-canvas` CLI, MCP, the screenshot capture, `copyCanvas`, the dev server's `layoutsApi`): each is covered in phases 2, 3 and 8.
- Layout export files in the old format can still be imported as a new canvas with one page, so nobody's downloaded layouts are stranded (decide in phase 4 whether this is worth keeping).
