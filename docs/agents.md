# Letting an AI agent work on the canvas

An agent can do everything a person can do on the canvas, **without a server running and without the page open**.
It reads and edits the canvas through commands. The canvas is one file in your project, so git shows every change.

## The canvas file

The canvas is kept in `canvas.json`, beside your screens file (`dev/canvas/canvas.json` by default). Pass
`document: 'some/file.json'` to `createCanvasHost`, or `--document` on the command line, to put it elsewhere.

- It holds what is on the canvas: screens, texts, sections, arrows, decisions and the order of the Layers. It does not hold a
  person's view (camera, zoom, panel sizes), which stays in their browser.
- It is written with a stable layout, so a change is a small diff, and it has a `version` that is migrated when the format changes.
- **Commit it.** It is how a canvas is shared. Saved layouts (`layouts/`) stay what they were: named snapshots to switch between.
- When the canvas page is open it checks the file once a second and loads a change as soon as nobody is dragging or typing.
  A change made in the page is written to the file a moment later. A write that finds the file changed by someone else is refused
  (the file carries a hash that the writer must quote), and the page takes the file instead.
- The first time a page meets the file, the canvas this browser had kept is not lost: it is saved as a layout named
  "Canvas from this browser <date>".

## The commands

```bash
npx tio-canvas describe                      # everything on the canvas, as JSON; every object has a "ref"
npx tio-canvas sources                       # the pages and components that can be added
npx tio-canvas schema                        # every command and its arguments (schema screen.add for one)
npx tio-canvas do screen.add --source home --x 200 --y 300 --as a
npx tio-canvas do '[{"command":"screen.add","source":"home","as":"a"},{"command":"section.wrap","refs":["$a"],"title":"Home"}]'
npx tio-canvas do '...' --dry-run            # see the result, write nothing
```

- A batch is **all or nothing**: if command 3 fails nothing is written, and the error names the command.
- `"as": "name"` names what a command made, and `"$name"` uses it in a later command of the batch.
- A `ref` is `screen:<id>`, `text:<id>`, `section:<id>`, `arrow:<id>`, `decision:<id>`. A page's title or a text's words work too
  when only one object has them. The error says what to give when it is not enough.
- Positions are canvas pixels (the canvas is 80000 × 45000). Screens are moved where you say; `screen.add` without `x` and `y`
  finds a free place.
- `document.undo` and `document.redo` step back and forward over the commands an agent ran. Undo is refused when the file
  was edited since, so it never undoes somebody else's work.
- Errors are JSON on stderr with exit code 1 (`{"ok":false,"error":"…","command":3}`).

Commands cover the whole interface: adding and changing screens and their dials, moving, copying and deleting, aligning,
distributing and setting gaps, measuring, sections (create, wrap, fit, set), texts, arrows (ends, kind, route, style),
decisions, the order of Layers, and Layouts (save, load, replace, rename, move, delete, order, folders). Run
`tio-canvas schema` for the list and each argument; `src/document/parity.js` maps every row of the Guide and the Tips to its command.

## Seeing the result

```bash
npx tio-canvas screenshot --out canvas.png                      # the whole canvas
npx tio-canvas screenshot --refs section:ab12 --width 1600        # part of it (refs, or --region x,y,width,height)
npx tio-canvas screenshot --chrome                              # with the panels and toolbars
```

A picture needs a browser, so the command starts one for a moment (any installed Chrome, Chromium or Edge; set `CHROME_BIN`
to choose) and stops it. If the project has a `devServer` (see below) its real pages are drawn; without one the picture shows
components, texts, sections and arrows only, and a page's frame is left as an empty box. Everything else works without a browser.

```js
// dev/canvas/screens.js: how to start the project's own dev server for pictures (optional)
export const devServer = { command: 'pnpm dev --port {port}', ready: '/canvas/' };
```

The command picks a free port, waits for `ready`, takes the picture and stops the server it started. A server you already run is never touched.

## MCP

```bash
claude mcp add tio-canvas -- npx tio-canvas mcp
```

Any MCP client works the same way (a stdio server, command `npx tio-canvas mcp`). It gives the agent five tools:
`canvas_describe`, `canvas_sources`, `canvas_schema`, `canvas_do` and `canvas_screenshot`.

## Over HTTP

A host that serves the canvas also answers `/canvas/api/document` (the file), `/version` (its hash), `/commands` (POST a batch),
`/describe`, `/sources` and `/schema`. It accepts only this computer, and a write needs the canvas's own header, like Layouts.
A published copy (`copyCanvas`) has `document.json`: a read-only canvas.

## Adding a feature

A feature a person can use on the canvas is not done until an agent can use it. Add the command in `src/document/commands/`
(pure code: no DOM, no browser), and add the Guide or Tips row to `src/document/parity.js` with that command. The
`document-parity` test fails when a row has neither a command nor a reason.
