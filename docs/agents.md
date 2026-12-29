# Letting an AI agent work on the canvas

An agent can do everything a person can do on the canvas, **without a server running and without the page open**.
It reads and edits the canvas through commands. The canvas is one file in your project, so git shows every change.

## Words

These names changed in 2.0. Read them before you trust an older note, prompt or memory:

| Word | What it is | Before 2.0 |
| --- | --- | --- |
| **canvas** | a file you open from the home screen: a folder in the project holding boards | canvas |
| **board** | one sheet of a canvas, like a page in Figma, with its frames, texts, sections and arrows | page |
| **page** | one of the project's own web pages, listed in `dev/canvas/pages.js`, production or prototype | frame |
| **state** | a page shown in one state (empty, filled, an error), from a recipe in `dev/canvas/states/<page>/` | state of a frame |
| **frame** | a page, state or component put on a board: the box with a header and options. Only that is a frame. | frame |

So `frame.add` puts a page on a board, `board.*` works on the boards of a canvas, `boardFolder.*` sorts boards into folders,
`canvasFolder.*` sorts canvases into folders and `pageFolder.*` sorts pages and states into folders. A command by an old name
(`page.create`, `folder.move`) and the old `--page` option are refused with the new name; they never run.

## Canvases, boards and files

A project holds **canvases**, and a canvas holds **boards**. Each canvas is a folder (`dev/canvas/canvases/<canvas>/` by default;
pass `canvases: 'some/folder'` to `createCanvasHost`, or `--canvases` on the command line, to put them elsewhere): `canvas.json`
holds its name, and `boards/` holds one file per board, in folders that are real folders.

- A board holds what is on it: frames, texts, sections, arrows, decisions and the order of the Layers. It does not hold a person's
  view (camera, zoom, panel sizes), which stays in their browser.
- Files are written with a stable layout, so a change is a small diff, and each has a `version` that is migrated when the format changes.
- **Commit them.** It is how a canvas is shared.
- Every command that works on a board takes `--canvas <id or name>` and `--board <id or name>`. Without them it uses the only
  canvas (when there are several, the error lists them) and the first board the Boards section lists.
- Several tabs can be open on the same canvas, each on its own board. A board checks its file once a second and loads a change as
  soon as nobody is dragging or typing; a change made in the tab is written to its file a moment later. A write that finds the file
  changed by someone else is refused (the file carries a hash that the writer must quote), and the tab merges its change with the file.
  A change to another board never disturbs this one.
- A canvas from before 2.0 (a `pages/` folder of `tio-canvas-page` files) is moved to `boards/` the first time it is opened; nothing
  is overwritten. A project from before canvases (one `canvas.json`, a `layouts/` folder) becomes a canvas called Main.

## Folders of pages, components and canvases

The home screen's **Page Manager** sorts the project's pages into folders, and the **Canvas** app sorts canvases. An agent does
the same with commands; nothing has to be running:

```bash
npx desos do pageFolder.list                                          # every page and state with its folder
npx desos do pageFolder.create --in prototype --path "Onboarding/Variant A"   # folders inside folders, made in one go
npx desos do pageFolder.put --in prototype --items '["onboarding-a1","onboarding-a2"]' --folder "Onboarding/Variant A"
npx desos do pageFolder.create --in states:login --path Error          # folders for the states of one page
npx desos do pageFolder.put --in states:login --items '["wrong-password","locked"]' --folder Error
npx desos do component.list                                           # the component folders, and every component with its folder
npx desos do component.usage --id button                              # what it uses, and which pages use it
npx desos do componentFolder.create --path Forms/Inputs               # one set of folders for all components
npx desos do componentFolder.put --items '["text-field","select"]' --folder Forms/Inputs
npx desos do canvasFolder.create --path Clients
npx desos do canvas.create --name "Checkout flow" --folder Clients
npx desos do canvas.delete --id checkout-flow                           # answers { restore, folder }
npx desos do canvas.restore --restore checkout-flow~1a2b3c4d --folder Clients   # brings it back (kept a week)
```

- Undo and Redo on the home screen are commands too: `pageFolder.set`, `componentFolder.set` and `canvasFolder.set` write a whole folder tree back
  (with `expect`, refused when it changed since), and a deleted canvas waits in `<canvases>/.trash/` (ignored by git) for a week
  for `canvas.restore`.

- `in` names the list: `production`, `prototype`, or `states:<page id>` for the states of one page. In a page's states list a state
  is named by its name alone (`wrong-password`); elsewhere as `<page>/<name>`.
- Folders are names only, kept in `dev/canvas/page-folders.json` (format `desos-page-folders`),
  `dev/canvas/component-folders.json` (`desos-component-folders`) and
  `dev/canvas/canvases/.folders.json` (`desos-folders`). A page or component id, a state's recipe file and a canvas never change when they
  move, so frames on boards keep working.
- Deleting a folder deletes nothing in it: what it held moves up one level. `rename`, `move`, `order` and `delete` work the same in
  all three.
- **No command deletes a page or moves it between production and prototype.** Change `kind` in `dev/canvas/pages.js` for that, and
  only when the person asks. A new page goes to the top of its list unless you put it in a folder.

## The commands

```bash
npx desos describe                      # everything on the canvas, as JSON; every object has a "ref"
npx desos sources                       # the pages, states and components that can be put on a board
npx desos schema                        # every command and its arguments (schema frame.add for one)
npx desos do frame.add --source home --x 200 --y 300 --as a
npx desos do canvas.create --name "Checkout flow"
npx desos do board.create --name "Mobile" --canvas checkout-flow
npx desos do frame.add --source home --canvas checkout-flow --board Mobile
npx desos do '[{"command":"frame.add","source":"home","as":"a"},{"command":"section.wrap","refs":["$a"],"title":"Home"}]'
npx desos do '...' --dry-run            # see the result, write nothing
```

- A batch is **all or nothing**: if command 3 fails nothing is written, and the error names the command.
- `"as": "name"` names what a command made, and `"$name"` uses it in a later command of the batch.
- A `ref` is `frame:<id>`, `text:<id>`, `section:<id>`, `arrow:<id>`, `decision:<id>`. A frame's title or a text's words work too
  when only one object has them. The error says what to give when it is not enough.
- Positions are canvas pixels (the canvas is 80000 × 45000). Frames are moved where you say; `frame.add` without `x` and `y`
  finds a free place.
- `board.undo` and `board.redo` step back and forward over the commands an agent ran on a board. Undo is refused when the file
  was edited since, so it never undoes somebody else's work.
- Errors are JSON on stderr with exit code 1 (`{"ok":false,"error":"…","command":3}`).

Commands cover the whole interface: adding and changing frames and their dials, moving, copying and deleting, aligning,
distributing and setting gaps, measuring, sections (create, wrap, fit, set), texts, arrows (ends, kind, route, style),
decisions, the order of Layers, boards (create, duplicate, rename, move, delete, order, folders), canvases (create, rename, duplicate, delete, export, import, folders) and the folders of pages, states and components. Run
`desos schema` for the list and each argument; `src/document/parity.js` maps every row of Hotkeys and the Guide to its command.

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
The first time a browser opens the board it measures the real ones and corrects the file, so `describe` can differ by a few
pixels until then.

When the open tab takes a changed file and nothing of the board is in view, it zooms to show everything.

## Seeing the result

Look at the canvas before you say it is done. Pick whichever is easiest where you are:

1. **Your own browser tool (Playwright, a browser MCP, anything that opens a page).** If the project's dev server is running,
   open `/desos/?canvas=<id>` on it (the project's own address, for example `http://localhost:3000/desos/?canvas=main`) and take
   a screenshot (`/desos/` alone is the home screen). This shows the real pages in their frames, and the tab picks up your
   `desos do` changes within a second, so there is no need to reload. If the first view is empty, press Fit all (Shift+1) or call `desos describe` to see where things are.
2. **`desos screenshot`**, which needs nothing running and no setup, and writes a PNG you can open:

```bash
npx desos screenshot --out canvas.png                         # the whole canvas
npx desos screenshot --refs section:ab12 --width 1600         # part of it (refs, or --region x,y,width,height)
npx desos screenshot --base http://localhost:3000             # draw the real pages from a dev server that is already running
npx desos screenshot --chrome                                 # with the panels and toolbars
```

It starts its own headless Chrome, Chromium or Edge for a moment (set `CHROME_BIN` to choose one) and stops it; it never writes
the canvas file. Without `--base` and without a `devServer` (below) a page's frame says "This is the canvas alone": only the
components, texts, sections, arrows and decisions are drawn. Everything else in this document works without any browser.

```js
// dev/canvas/pages.js: how to start the project's own dev server for pictures (optional)
export const devServer = { command: 'pnpm dev --port {port}', ready: '/desos/' };
```

With a `devServer` the command picks a free port, waits for `ready`, takes the picture and stops the server it started. A server you
already run is never touched.

## MCP

```bash
claude mcp add desos -- npx desos mcp
```

MCP is optional: the command line does everything it does. There is **nothing to start by hand**. The agent program (Claude Code,
Cursor, Codex…) launches `npx desos mcp` itself when it starts, talks to it over stdin and stdout, and stops it when it
closes; the command above only tells it that command. Any MCP client works the same way. It gives the agent five canvas tools (each takes `canvas` and `board`):
`canvas_describe`, `canvas_sources`, `canvas_schema`, `canvas_do` and `canvas_screenshot`, and the state tools below.

## States of pages

A state shows a page in one state (empty, filled, an error, signed in or out), driven there by a recipe file
with realistic mock data. Only agents attach states, following the skill that ships with the package:

```bash
npx desos skill states             # the procedure; mandatory before any state work (MCP: state_skill)
npx desos skill states --install   # pointer stubs in .agents/skills and .claude/skills
npx desos state list               # MCP: state_list
npx desos state add <page> <name> --title "Wrong password"    # state_add
npx desos state check --base http://localhost:3000            # state_check: runs each recipe in a headless browser
npx desos state promote <prototype> <production>              # state_promote
npx desos state remove <page> <name>                          # state_remove
npx desos do frame.add --source state:<page>/<name>           # put one on a board as a frame
```

`sources` lists every state as `type: "state"` with `stateOf`, its page. See [States of pages](integration.md#6-states-of-pages)
for the setup.

## Product change log

The home screen's **Product change log** shows what changed in the product the project builds, by day, with the pages and
states each change touched (not desOS's own change log). Only agents write it, following the skill that ships with the package:

```bash
npx desos skill product-changelog                     # the procedure; mandatory (MCP: product_changelog_skill)
npx desos skill product-changelog --install           # pointer stubs in .agents/skills and .claude/skills
npx desos do productChangelog.list                    # every page with its count; behind = commits not reviewed into it yet
npx desos do productChangelog.commits --limit 40      # the next commits to turn into entries, oldest first, with their files
npx desos do productChangelog.add --pages '["home","login"]' --type new --title "Stay signed in" --detail "Sign in remembers you for a month." 
npx desos do productChangelog.review --through <sha>  # the batch is done
```

`get`, `search`, `edit` and `remove` read and correct it. A change is written once with all the pages and states it touched;
`["all"]` is for one that touched every page (listing every page does that for you); a removed page keeps its changes
(`page:<id>` with a `pageName`). The file is `dev/canvas/product-changelog.json`; never edit it by hand. See
[Product change log](integration.md#product-change-log-desos) for the rules block to copy into AGENTS.md.

## Over HTTP

A host that serves the canvas answers `/desos/api/canvases` (list with the folder tree, create, import),
`/desos/api/canvases/<canvas>` (read, rename, delete; `/duplicate`, `/export`, `/version`, `/events`, `/order`, `/folders`),
`/desos/api/canvases/<canvas>/boards` (create, restore) and `/boards/<board>` (read, `PUT` with `{ state, base }`, rename or move
with `PATCH`, delete, `/duplicate`, `/commands` to POST a batch, `/describe`, `/sources`), `/desos/api/commands` (a batch of
`canvas.*`, `canvasFolder.*`, `pageFolder.*`, `component.*` and `componentFolder.*` commands: the home screen's), `/desos/api/pages` (every page and state with the page
folders; `/pages/version` changes when any of them does), `/desos/api/components` (the same for components, with `/version` and
`/usage`) and `/desos/api/schema`. A canvas's `/version` is
`{ boards: { <id>: hash }, structure }`, cheap enough to ask every second; `/events` is a server-sent events stream that says
`changed` the moment anything in the boards folder changes. A `PUT` with a stale `base` answers 409, and the tab then merges its own
unsaved change with the file instead of dropping either (`client/state-merge.js`). `/desos/api/state/boot` and
`/desos/api/state/sw.js` start a state frame on its own host. It accepts only this computer, and a write needs the canvas's own
header. A published copy (`copyCanvas`) holds the canvases and pages as read-only files.

## Adding a feature

A feature a person can use on the canvas is not done until an agent can use it. Add the command in `src/document/commands/`
(pure code: no DOM, no browser), and add the Hotkeys or Guide row to `src/document/parity.js` with that command. The
`document-parity` test fails when a row has neither a command nor a reason.
