# Letting an AI agent work on the canvas

An agent can do everything a person can do on the canvas, **without a server running and without the page open**.
It reads and edits the canvas through commands. The canvas is one file in your project, so git shows every change.

## Canvases, pages and files

A project holds **canvases**, and a canvas holds **pages**, like the pages of a design file. Each canvas is a folder
(`dev/canvas/canvases/<canvas>/` by default; pass `canvases: 'some/folder'` to `createCanvasHost`, or `--canvases` on the command
line, to put them elsewhere): `canvas.json` holds its name, and `pages/` holds one file per page, in folders that are real folders.

- A page holds what is on it: frames, texts, sections, arrows, decisions and the order of the Layers. It does not hold a person's
  view (camera, zoom, panel sizes), which stays in their browser.
- Files are written with a stable layout, so a change is a small diff, and each has a `version` that is migrated when the format changes.
- **Commit them.** It is how a canvas is shared.
- Every command takes `--canvas <id or name>` and `--page <id or name>`. Without them it uses the only canvas (when there are
  several, the error lists them) and the first page the Pages panel lists.
- Several tabs can be open on the same canvas, each on its own page. A page checks its file once a second and loads a change as soon
  as nobody is dragging or typing; a change made in the page is written to its file a moment later. A write that finds the file
  changed by someone else is refused (the file carries a hash that the writer must quote), and the page takes the file instead.
  A change to another page never disturbs this one.
- A project from before pages (one `canvas.json`, a `layouts/` folder) is moved on first start into a canvas called Main: the old
  canvas is its first page and each saved layout is a page, in the same folders and order. The old files are moved, not deleted.

## The commands

```bash
npx tio-canvas describe                      # everything on the canvas, as JSON; every object has a "ref"
npx tio-canvas sources                       # the frames and components that can be added
npx tio-canvas schema                        # every command and its arguments (schema frame.add for one)
npx tio-canvas do frame.add --source home --x 200 --y 300 --as a
npx tio-canvas do canvas.create --name "Checkout flow"
npx tio-canvas do page.create --name "Mobile" --canvas checkout-flow
npx tio-canvas do frame.add --source home --canvas checkout-flow --page Mobile
npx tio-canvas do '[{"command":"frame.add","source":"home","as":"a"},{"command":"section.wrap","refs":["$a"],"title":"Home"}]'
npx tio-canvas do '...' --dry-run            # see the result, write nothing
```

- A batch is **all or nothing**: if command 3 fails nothing is written, and the error names the command.
- `"as": "name"` names what a command made, and `"$name"` uses it in a later command of the batch.
- A `ref` is `frame:<id>`, `text:<id>`, `section:<id>`, `arrow:<id>`, `decision:<id>`. A frame's title or a text's words work too
  when only one object has them. The error says what to give when it is not enough.
- Positions are canvas pixels (the canvas is 80000 × 45000). Frames are moved where you say; `frame.add` without `x` and `y`
  finds a free place.
- `page.undo` and `page.redo` step back and forward over the commands an agent ran on a page. Undo is refused when the file
  was edited since, so it never undoes somebody else's work.
- Errors are JSON on stderr with exit code 1 (`{"ok":false,"error":"…","command":3}`).

Commands cover the whole interface: adding and changing frames and their dials, moving, copying and deleting, aligning,
distributing and setting gaps, measuring, sections (create, wrap, fit, set), texts, arrows (ends, kind, route, style),
decisions, the order of Layers, pages (create, duplicate, rename, move, delete, order, folders) and canvases (create, rename, duplicate, delete, export, import). Run
`tio-canvas schema` for the list and each argument; `src/document/parity.js` maps every row of Hotkeys and the Guide to its command.

## Placing things

Leave `x` and `y` out and the canvas chooses: an empty canvas gets its first thing in the **middle** (40000, 22500); after that new
frames and texts go **beside what is already there**, on the same top line as the group, wrapping under it when the row gets
long, never on top of something and never against the edge. `near` puts a new frame or text to the right of one object.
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
// dev/canvas/frames.js: how to start the project's own dev server for pictures (optional)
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
closes; the command above only tells it that command. Any MCP client works the same way. It gives the agent five canvas tools (each takes `canvas` and `page`):
`canvas_describe`, `canvas_sources`, `canvas_schema`, `canvas_do` and `canvas_screenshot`, and the state tools below.

## States of frames

A state frame shows a frame's real page in one state (empty, filled, an error, signed in or out), driven there by a recipe file
with realistic mock data. Only agents attach states, following the skill that ships with the package:

```bash
npx tio-canvas skill states             # the procedure; mandatory before any state work (MCP: state_skill)
npx tio-canvas skill states --install   # pointer stubs in .agents/skills and .claude/skills
npx tio-canvas state list               # MCP: state_list
npx tio-canvas state add <frame> <name> --title "Wrong password"   # state_add
npx tio-canvas state check --base http://localhost:3000            # state_check: runs each recipe in a headless browser
npx tio-canvas state promote <prototype> <production>              # state_promote
npx tio-canvas state remove <frame> <name>                         # state_remove
npx tio-canvas do frame.add --source state:<frame>/<name>          # place one on a page
```

`sources` lists every state as `type: "state"` with `stateOf`, its frame. See [States of frames](integration.md#6-states-of-frames)
for the setup.

## Over HTTP

A host that serves the canvas answers `/canvas/api/canvases` (list, create, import), `/canvas/api/canvases/<canvas>` (read, rename,
delete; `/duplicate`, `/export`, `/version`, `/order`, `/folders`), `/canvas/api/canvases/<canvas>/pages` (create, restore) and
`/pages/<page>` (read, `PUT` with `{ state, base }`, rename or move with `PATCH`, delete, `/duplicate`, `/commands` to POST a batch,
`/describe`, `/sources`), and `/canvas/api/schema`. `/version` is `{ pages: { <id>: hash }, structure }`, cheap enough to ask every
second; `/events` is a server-sent events stream that says `changed` the moment anything in the pages folder changes, so a tab need not wait for its next look. A `PUT` with a stale `base` answers 409, and the canvas then merges its own unsaved change with the file instead of dropping either (`client/state-merge.js`). `/canvas/api/state/boot` and `/canvas/api/state/sw.js` start a state frame on its own host. It accepts only this computer, and a write needs the canvas's own header. A published copy (`copyCanvas`) holds the
canvases as read-only files.

## Adding a feature

A feature a person can use on the canvas is not done until an agent can use it. Add the command in `src/document/commands/`
(pure code: no DOM, no browser), and add the Hotkeys or Guide row to `src/document/parity.js` with that command. The
`document-parity` test fails when a row has neither a command nor a reason.
