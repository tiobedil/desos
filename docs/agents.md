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

## Placing things

Leave `x` and `y` out and the canvas chooses: an empty canvas gets its first thing in the **middle** (40000, 22500); after that new
screens and texts go **beside what is already there**, on the same top line as the group, wrapping under it when the row gets
long, never on top of something and never against the edge. `near` puts a new screen or text to the right of one object.
Keep the work in one group near the middle: do not scatter things across the canvas or push them to the edges.

Give `x` and `y` only when you mean a place. The result then carries `warnings` when the box overlaps something, sits far
(over 4000 pixels) from everything else, or hugs the edge of an otherwise empty canvas. Read them and move it. A section made
with `section.wrap` warns when it spills over something it does not hold: place first, wrap after. A header keeps its size on
screen, so it covers more canvas the further out someone is zoomed; the automatic places leave room for one at 25%.

Sizes you did not set come from an estimate: a text's height and a decision's box depend on how the real font wraps the words,
and nothing in the command line can measure that. The estimates are close (a two-line 40 pixel text: 100 estimated, 103 real).
The first time a page opens the canvas it measures the real ones and corrects the file, so `describe` can differ by a few
pixels until then.

When the open page takes a changed file and nothing of the canvas is in view, it zooms to show everything.

## Seeing the result

Look at the canvas before you say it is done. Pick whichever is easiest where you are:

1. **Your own browser tool (Playwright, a browser MCP, anything that opens a page).** If the project's dev server is running,
   open `/canvas/` on it (the project's own address, for example `http://localhost:3000/canvas/`) and take a screenshot. This
   shows the real pages in their frames, and the page picks up your `tio-canvas do` changes within a second, so there is no
   need to reload. If the first view is empty, press Fit all (Shift+1) or call `tio-canvas describe` to see where things are.
2. **`tio-canvas screenshot`**, which needs nothing running and no setup, and writes a PNG you can open:

```bash
npx tio-canvas screenshot --out canvas.png                         # the whole canvas
npx tio-canvas screenshot --refs section:ab12 --width 1600         # part of it (refs, or --region x,y,width,height)
npx tio-canvas screenshot --base http://localhost:3000             # draw the real pages from a dev server that is already running
npx tio-canvas screenshot --chrome                                 # with the panels and toolbars
```

It starts its own headless Chrome, Chromium or Edge for a moment (set `CHROME_BIN` to choose one) and stops it; it never writes
the canvas file. Without `--base` and without a `devServer` (below) a page's frame says "This is the canvas alone": only the
components, texts, sections, arrows and decisions are drawn. Everything else on this page works without any browser.

```js
// dev/canvas/screens.js: how to start the project's own dev server for pictures (optional)
export const devServer = { command: 'pnpm dev --port {port}', ready: '/canvas/' };
```

With a `devServer` the command picks a free port, waits for `ready`, takes the picture and stops the server it started. A server you
already run is never touched.

## MCP

```bash
claude mcp add tio-canvas -- npx tio-canvas mcp
```

MCP is optional: the command line does everything it does. There is **nothing to start by hand**. The agent program (Claude Code,
Cursor, Codex…) launches `npx tio-canvas mcp` itself when it starts, talks to it over stdin and stdout, and stops it when it
closes; the command above only tells it that command. Any MCP client works the same way. It gives the agent five tools:
`canvas_describe`, `canvas_sources`, `canvas_schema`, `canvas_do` and `canvas_screenshot`.

## Over HTTP

A host that serves the canvas also answers `/canvas/api/document` (the file), `/version` (its hash), `/commands` (POST a batch),
`/describe`, `/sources` and `/schema`. It accepts only this computer, and a write needs the canvas's own header, like Layouts.
A published copy (`copyCanvas`) has `document.json`: a read-only canvas.

## Adding a feature

A feature a person can use on the canvas is not done until an agent can use it. Add the command in `src/document/commands/`
(pure code: no DOM, no browser), and add the Guide or Tips row to `src/document/parity.js` with that command. The
`document-parity` test fails when a row has neither a command nor a reason.
