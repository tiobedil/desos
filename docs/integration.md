# Using the canvas with your own dev server

This page is for developers who want to wire the canvas into an existing dev
server, or who work on the package itself. If you just want to try the canvas,
the [README](../README.md) has a beginner path.

The canvas is plain HTML, CSS and JavaScript. Its dependencies (`interface-kit`,
`react`, `react-dom`, `esbuild`) exist to build the optional development-only
Interface Kit overlay; `esbuild` also builds the frames of your components. The behaviour of the canvas is described
in [`exploration-canvas.md`](exploration-canvas.md).

## Install

```bash
pnpm add -D @tiodihan/desos     # or: npm i -D @tiodihan/desos
```

## Use it in a project

### Words

They changed in 2.0, so read them before you trust an older note or prompt:

- **Canvas**: a file you open from the home screen. It holds boards.
- **Board**: one sheet of a canvas, like a page in Figma, with its frames, texts, sections and arrows. Called a "page" before 2.0.
- **Page**: one of your project's own web pages, listed in `dev/canvas/pages.js`, production or prototype. Called a "frame" before 2.0.
- **State**: a page shown in one state (empty, filled, an error, signed in), from a recipe.
- **Frame**: a page, a state or a component put on a board, with its header and options. Only that is a frame.

### 1. List your pages

Create `dev/canvas/pages.js` (any path works; pass it as `config`). It is a
standalone ES module that the **browser loads as it stands**, so it must not
import anything.

```js
export const storageKey = 'my-project:canvas:v1'; // where the browser keeps what it remembers about each board
export const pages = [
  { id: 'home', kind: 'production', title: 'Home',
    src: '/', x: 160, y: 160, width: 1440, height: 900, preset: 'laptop' },
];
```

- A page is one of your web pages. Put on a board it shows as a frame. `id` is stable: saved boards refer to it. `kind` is
  `production` or `prototype`. Both are checked and a mistake throws. Only an edit of this file adds a page, removes one, or
  moves it between production and prototype; nothing on the canvas or in the commands does.
- From before 2.0: `dev/canvas/frames.js` with `export const frames` (and the older `screens.js` / `screens`) is still read when
  there is no `pages.js`, and the dev server and the command line say once, on stderr, to rename the file and the export.
- `preset` is a key of the device presets (`laptop`, `iphone-16`, `ipad-air`, …; see `client/registry.js`).
- `storageKey` is optional. Two projects served from one origin (for example
  `localhost:4321`) must not share a key, or they overwrite what each other's browser remembers.

### 2. Serve it from your dev server

The package does not own a server. Your dev server asks it where things are:

```js
import { createCanvasHost } from '@tiodihan/desos/server';
const canvas = createCanvasHost({ root, config: 'dev/canvas/pages.js' });

// For a request under /desos:
const { directory, localPath, project, component } = canvas.locate(pathname);   // which file to read
//   if (project) send `await canvas.projectModule()` as text/javascript instead of the file
//   if (component) send `await canvas.componentModule(component)` as text/javascript instead of the file
// For an HTML page in development:
const { bridge, tools } = canvas.pageScripts(url, request.headers); // scripts to add before </body>
// For GET /__dev/interface-kit.js:
const script = await canvas.interfaceKitBundle();
// Before anything else, so canvases, boards, page folders and states work (see "Canvases and boards"):
if (await canvas.layoutsApi(request, response)) return;
// Reload the workspace when any of these change:
for (const dir of canvas.watchTargets()) watch(dir, { recursive: true }, notify);
```

`tio-web`'s `build/serve.mjs` is the reference integration.

### Canvases and boards

A project holds canvases and a canvas holds boards (like the pages of a design file). Each canvas is a folder in `canvases/` beside
your pages file (`dev/canvas/canvases/<canvas>/`; pass `canvases: 'some/folder'` to `createCanvasHost` to put it elsewhere):
`canvas.json` holds its name and `boards/` holds one file per board (`bd-<id>.json`; boards made before 2.0 keep their `pg-<id>`).
`/desos/` is the home screen (see below); `/desos/?canvas=<id>&board=<id>` opens one board (an old `&page=<id>` link still
works). Several tabs can be open on the same canvas, each on its own board, and stay in step.
`canvas.layoutsApi(request, response)` answers everything under `/desos/api/` (see [docs/agents.md](agents.md) for the routes),
and resolves `true` when it did, so call it first in your request handler. It also redirects the old address: `/canvas` and everything
under it (the query too) go to `/desos`, so an old link or bookmark still works. Earlier versions served the canvas at `/canvas`: a host
written then checks `pathname.startsWith('/canvas/')` before it serves a file, and must check `/desos` instead. The browser and the `desos` command line read
and write the same files.

- **Folders are real folders.** People can make folders in the Boards section of the panel and move boards between them. They are
  plain folders inside the canvas's `boards/` (`boards/Marketing/Launch/bd-<id>.json`), up to 6 deep, so they are in the repository
  the way they are on screen. A new empty folder holds a `.gitkeep`, because git does not keep an empty folder. Moving a board moves
  its file and its id stays. A folder starting with a dot, or named with characters a file system refuses, is left alone.
- **One file per board.** Two people working on different boards never touch the same file, so git has nothing to merge. A board
  is written as it is edited; a write that quotes an old hash is refused (409), so one tab never overwrites another's work.
- **The order is yours.** The Boards section of the panel starts in a custom order that people set by dragging, files and folders
  mixed. It is one file, `boards/.order.json` (`{ "version": 1, "order": { "<folder path>": ["bd-<id>", "<folder name>/", …] } }`).
  What the file does not list comes after, in the default order, and entries for things that are gone are ignored, so a merge or a
  hand edit cannot break the list. Commit it with the boards.
- **A canvas keeps at least one board.** Deleting the last board is refused; deleting a canvas moves its folder into `<canvases>/.trash/` (ignored by git), where it waits a week for Undo or `canvas.restore`.
- **Export and import.** `GET .../canvases/<id>/export` is the whole canvas as one file; `POST /desos/api/canvases` with `{ file }`
  imports one (an export from before 2.0, which lists `pages`, imports too).
- **Commit the folder.** The canvas never runs git. Do not put `canvases/` in `.gitignore`.
- **Only on this computer.** The API accepts only a connection from this machine, opened as `localhost` (or `canvas.localhost`), and
  refuses a change that does not come from the canvas itself. A production copy (`copyCanvas`) has no API: it shows the committed
  canvases, read only.
- **Not personal view.** The camera and the Layers panel width are left out of a board, so opening one never moves anyone's view.
- **A file a merge broke** is named in a message when the canvas opens instead of being hidden.
- **From an earlier version.** A canvas from before 2.0 keeps its boards in `pages/` (the format `tio-canvas-page`): the folder is
  renamed `boards/` the first time the canvas is read, and a `pages/` folder that shows up again (a colleague still on 1.x) is merged
  in without overwriting anything. Old board files are read as they are and saved in the new format on their next change. A project
  from before canvases (one `canvas.json` and a `layouts/` folder) is moved, once, into a canvas called Main.
- **From before the rename to desos.** Files written while the package was called tio-canvas carry the format names `tio-canvas-board`,
  `tio-canvas-canvas`, `tio-canvas-file`, `tio-canvas-folders` and `tio-canvas-page-folders`. They are read as they are and saved with
  the `desos-` names on their next change. The browser keys that started with `tio-canvas:` are copied once to `desos:`, and the
  environment variables `TIO_CANVAS_ROOT`, `TIO_CANVAS_CONFIG`, `TIO_CANVAS_STATES` and `TIO_CANVAS_STATE_DEBUG` still work
  next to the `DESOS_` ones. The state cookie is now `desos-state` (an adapter in your project that reads it must use the new name).
- **Reloading.** The folder is inside your watched directory, so a board being saved looks like a change to `watchTargets()`;
  skip paths under `canvas.project.canvasesDir` (and `page-folders.json` and `component-folders.json`) in your watcher.

### The home screen: Canvas, Page Manager and Component Manager

`/desos/` with no canvas named is the home screen: a desktop (a very faded, dithered photo in the canvas colours, drawn by
`client/home/wallpaper.js`) with a dock of five apps (Canvas, Page Manager, Component Manager, Product change log, and Settings with the theme, the change log and the install guide). Each opens in a 900 × 600 window that can be moved, resized, closed, snapped to
the left or right half (drag it until the pointer touches that edge) and made full screen, edge to edge above the dock (the green
button, or a double click on the title bar; leaving it puts a snapped window back in its half). The whole title bar moves a window,
its buttons and fields included. There is no minimize. Any of them can be open at once; the one in front has focus, and a click on the
other one only brings it to the front. Which windows are open, where each was, and how it was snapped, is remembered in the browser: a reload opens them again.

- **Canvas** lists the canvases like a file manager, in folders. Folders of canvases are kept in `canvases/.folders.json`
  (`{ "format": "desos-folders", "version": 1, "trees": { "canvases": { "folders": [...], "place": { "<canvas id>": "<folder>" }, "order": {...} } } }`).
  Opening a canvas (double click) leaves the home screen; the browser's Back button comes back. A canvas opened in a new tab starts on the editor, so that tab has no Back (it has no
  history to go back through).
- **Page Manager** sorts the project's pages into folders, separately for Production and for Prototypes, as deep as you like, and
  the states of each page into folders of their own inside that page. It never deletes a page and never moves one between
  production and prototype. A new page starts at the top of its kind until it is put in a folder. The folders are kept in
  `dev/canvas/page-folders.json` beside the pages file (pass `pageFolders: 'some/file.json'` to `createCanvasHost` to put it
  elsewhere): `{ "format": "desos-page-folders", "version": 1, "trees": { "production": {...}, "prototype": {...},
  "states:<page id>": {...} } }`, each tree `{ "folders": [...], "place": { "<id>": "<folder>" }, "order": {...} }`. Page ids
  never change because of folders. Commit the file.
- **Component Manager** (the rose shapes) is the Page Manager for components: one set of folders, with no sidebar. A
  component starts in the folder named after its group (a "/" or " · " in a group name nests folders; a component with no group
  sits at the top). From there you make, rename, move and delete folders, drag components anywhere (the group folders too),
  search, and open one alone in a new tab. A component is never deleted, and a renamed or deleted group folder stays that way.
  What you changed is kept in `dev/canvas/component-folders.json` beside the pages file (`componentFolders: 'some/file.json'` on
  `createCanvasHost` puts it elsewhere): `{ "format": "desos-component-folders", "version": 2, "trees": { "components":
  { "folders": [...], "place": {...}, "order": {...}, "moved": [["<from>", "<to>"]] } } }`. A version 1 file (a tree per group) is
  carried over on its own. Commit it. The Components tab of Add pages shows the same folders. A host that regroups components
  in `project.js` sees its own groups as the starting folders; `desos do component.list` sees the groups desOS reads.
- **Product change log** (the emerald clock) shows what changed in the *product the project builds*, as one list, newest day
  first: each change once, with its title, its detail and the pages and states it touched. The title bar narrows it to some
  days, some words or one page; a page chip does the same, and "+N" opens everything a change touched. What you have not seen
  since you last closed the window is coloured, and counted on the dock icon while it is closed. It is read only. See [Product change log](#product-change-log-desos).
- The Add pages panel (Cmd+K on a board) shows the same folders: they unfold in place, a search that matches a folder's name shows
  everything in it, and every result says the folder it is in.

See [docs/agents.md](agents.md) for the commands, MCP and screenshots.

### 3. Publish it with your site (optional)

```js
import { copyCanvas } from '@tiodihan/desos/build';
const pages = await copyCanvas({ root, config: 'dev/canvas/pages.js', target: 'dist/canvas' });
```

This writes the canvas, your pages and components as `project.js`, your canvases and their boards (read only), one script
per component (what they share, React above all, sits once in
`components/chunks/`) and a `noindex` tag. Do not link to it from a public page. The Uses and Used in lists of a component
frame need the dev server, so a published copy does not show them.

### 4. Prototypes

A prototype is a throwaway page for trying an idea: a layout, an interaction, a
motion. It lives on the canvas, next to the pages it changes, so it is compared
in place and never opened on its own. Coding agents in a project that uses the
canvas follow these rules; copy them into the project's `AGENTS.md` (or
`CLAUDE.md`) so every agent sees them:

```md
## Prototypes (desos)

- Every prototype is a prototype page, shown as a frame on the canvas. Never start
  a separate server, port or standalone page for it, and never hand the user a URL
  outside /desos. (Words: a page was called a "frame" before 2.0, and
  the list was `frames.js`.)
- Put its files in the project's prototype folder (create `dev/prototypes/` if
  there is none), served by the project's own dev server in development only.
- List it in `dev/canvas/pages.js` with `kind: 'prototype'`, a stable `id`,
  a clear `title`, and a free spot (x, y) that overlaps no other page.
- When the user names a folder for it (in the home screen's Page Manager), make the
  folders and put it there with `npx desos do pageFolder.create` and
  `pageFolder.put`; otherwise it stays at the top of Prototypes.
- Put tuning controls (for example DialKit sliders) inside the prototype page,
  so they work in its frame on the canvas.
- Before saying it is ready, open /desos, put it on a board and check it loads.
  Tell the user if the dev server must restart to pick up the new page.
- Never link a prototype from a public page or ship it in the production build.
```

When an agent should also arrange the canvas (sections, arrows, positions), add this block as well:

```md
## Canvas (desos)

- Words: a canvas holds boards (a board was a "page" before 2.0); a page is one of this project's web pages in `dev/canvas/pages.js` (a "frame" before 2.0); a frame is a page, state or component put on a board.
- Change the canvas only with `npx desos do ...` (or the MCP tools); never edit the board files in `dev/canvas/canvases/` or `dev/canvas/page-folders.json` by hand.
- Run `npx desos describe` first, and `npx desos schema` to see every command. A batch is all or nothing.
- Leave `x` and `y` out so things land beside the others (the middle of an empty canvas); read the `warnings` in a result when you do give them. Never scatter things or push them to the edges.
- Check the result before saying it is done: open `/desos/` on the running dev server with your browser tool (Playwright or similar) and take a screenshot, or run `npx desos screenshot --out canvas.png` (add `--base <dev server address>` to draw the real pages) and look at it.
- Commit the changed board files (and `page-folders.json`) with the change that made them.
- To put pages in folders (the home screen's Page Manager), use the `pageFolder.*` commands. Never delete a page or move it between production and prototype to tidy up: only an explicit request does that, by editing `dev/canvas/pages.js`.
- To sort components (Component Manager), use `component.list` and the `componentFolder.*` commands. `component.usage` says what a component uses and which pages use it.
```

### 5. States of pages

A page has states that never show at the same time: a sign-in page is empty, filled, shows an error, or signs you in.
A **state** is the page in one of them. Put on a board it is a **state frame**, next to the page's own frame, so all of them are on the canvas at once.

- **No code of its own.** A state frame loads the real page, then a **recipe** puts it in the state: where to start,
  the cookies and storage the browser has first (signed in or out), what the servers answer (mocks, with realistic data)
  and what to do on the page (fill, click, wait, over several pages if needed). A change to the page shows in all of its
  states, and a change made for one state is a change real users meet in that case. The app's code never changes for a state.
- **Files.** `dev/canvas/states/<page>/<state>.mjs`, one recipe each, and `dev/canvas/states/_shared/` for fixtures
  several recipes import (pass `states: 'some/folder'` to `createCanvasHost` to put them elsewhere). Commit them.
- **Only agents attach states**, with `desos state ...` or MCP, following the skill (`npx desos skill states`).
  A person unfolds a page's states in the Add pages panel and places them like any page, and sorts them into folders in the
  Page Manager (folders never change a state's id or its recipe file). Prototypes can have states too;
  `desos state promote` moves them to production once the prototype's code is merged.
- **Each frame is a browser of its own.** With states, the canvas opens on `http://canvas.localhost:<port>/desos/` (it moves
  there by itself) and each state frame on `http://s-<id>.canvas.localhost:<port>/`: its cookies, storage and service worker
  are its own, and the same state can be placed many times. Browsers send `*.localhost` to this computer by themselves. Your dev
  server must accept those host names: Vite, Next.js and Nuxt do; for webpack-dev-server or another server with an allowed-hosts
  list, add `.localhost`.
- **Refresh starts it again.** The refresh button on a state frame clears its cookies (HttpOnly ones too) and storage and runs
  the recipe again. In between, the page is yours to use.
- **Light with many.** A state frame starts its page only once the view holds still and the frame is big enough to see, and
  only a dozen keep a live page at a time; the rest show an icon.

`canvas.layoutsApi` answers `/desos/api/state/...` (the boot page and the service worker), so a host needs no change for
the browser side. Mocks reach the page's own requests in the browser always. For the dev server's own requests (Next.js
server components, Nuxt/Nitro, SvelteKit or Remix loaders, Astro pages), start it with the preload, in development only:

```bash
NODE_OPTIONS="--import @tiodihan/desos/state-preload" next dev     # or nuxt dev, astro dev, vite, ...
```

It answers a server-side `fetch` from the recipe only while the server handles a request of a state frame (it carries the
cookie `desos-state`); every other request goes out as usual. It covers servers on Node that use `fetch`. Another HTTP
client, a backend that is not Node, a direct database read or a data cache shared between requests needs a dev-only
adapter in the project; the skill tells the agent to build it and prove it with `desos state check --base`.

Copy this into the project's `AGENTS.md` (or `CLAUDE.md`) so every agent follows the skill:

```md
## States of pages (desos)

- Before any work on the states of pages (adding, changing, checking, removing or promoting a state), and before
  changing a page that has states, run `npx desos skill states` and follow it step by step. It is mandatory.
- Never change app code to reach a state: recipes in `dev/canvas/states/` drive the real page with realistic mock data.
- Every state passes `npx desos state check --base <dev server>` before you say it is done.
```

## Product change log (desos)

The product change log is the project's own story of what changed for the people who use its product, by day (no
versions), **each change written once with the pages and states it touched**. It is not desOS's change log. It is one file you commit,
`dev/canvas/product-changelog.json` (pass `productChangelog: 'some/file.json'` to `createCanvasHost` to put it elsewhere),
and the home screen's Product change log app reads it.

- **Only agents write it**, with `productChangelog.*` commands (`desos do`, or MCP `canvas_do`), following the skill
  (`npx desos skill product-changelog`). The dev server refuses to write it from the browser.
- **A new project, or one that just updated to the version that has this, starts empty and is filled from every commit of
  its git history**: the skill walks the agent through it in batches (`productChangelog.commits`, `productChangelog.add`,
  `productChangelog.review`). The app says how many commits are not in the log yet.
- **Where a change shows.** A change lists the pages and states it touched; one that touched every page lists none and says
  "All pages". A page that was removed keeps its changes and its name (marked *deleted* in the page field).
- **A log from an older version** (version 1, a copy per page) is read on its own and written in the new shape at the next
  change: copies are merged into one change and its sentence becomes the title. Update the package on every computer that
  writes the log: an older one does not understand the new file and would write over it.
- **It stays current.** After every change to the product that a user would notice, the agent adds an entry for it.

Copy this into the project's `AGENTS.md` (or `CLAUDE.md`) so every agent follows the skill:

```md
## Product change log (desos)

- Before filling the product change log, and whenever you change the product in a way a user would notice (a feature, a
  fix, a visible improvement, a speed-up), run `npx desos skill product-changelog` and follow it. It is mandatory.
- Add it in the same piece of work: a short title and a sentence of detail from the user's side, once, with all the pages
  and states it touched ("all" only when it touched every page). Never write build, CI, release, refactor, test or docs work.
- Check on every turn, not once: before you report a piece of work as done, if the product changed in a way a user would notice,
  write it now (do not wait to be asked, and do not leave it for a later commit). Then run `productChangelog.list`: when
  `behind` is above 0, the commits since the last review are not in the log yet; write them in too before you finish.
- Never edit `dev/canvas/product-changelog.json` by hand, and never claim it is complete unless `productChangelog.list` shows `behind: 0`.
```

## Components

The canvas can also show one component alone in a frame. The frame is resized by
hand (it has no device presets), opens fullscreen and has its own dark mode,
like a page. Inside it, on the right, sit the dials: one control for every prop,
variant and state you list. They are added from the same panel as pages (Cmd+K), in the
Components tab.

The canvas finds your components by itself and reads their props to build the
dials. You only write something down when it cannot be worked out. It never shows
its own components.

### 1. Finding components by themselves

In development the canvas scans these folders, relative to the project root:
`src/components`, `components`, `app/components`, `src/app/components`, `src/ui`,
`ui`, `src/shared/components` and `src/lib/components`. Add your own, and leave
files out, in the config file (both are lists of paths, and the file still imports nothing):

```js
export const componentDirs = ['src/widgets', 'packages/ui/src'];   // added to the folders above
export const componentExclude = ['src/components/legacy'];         // files or folders to leave alone
```

- **What counts as a component.** A `.tsx` or `.jsx` file (not a test, story or
  `.d.ts`, not marked server-only) whose export is written as a React component: a
  capitalised function, an arrow function, a class that extends `Component`, or a
  `forwardRef` / `memo` around one. With TypeScript installed in the project, any
  other export that TypeScript proves is a function returning an element counts too.
- **Dials come from the props.** With TypeScript, a union of literals becomes a
  choice, `boolean` a switch, `string` a text field, `number` a number field, and
  `children` a text field. Defaults come from the destructured parameters
  (`{ variant = 'ghost' }`). Functions, objects and the props an HTML element adds
  (`onClick`, `aria-*`) get no dial. TypeScript is the project's own, found from its
  root, never bundled. Without it, components are listed with no dials.
- **Changes show at once.** The component folders are part of `watchTargets()`, so a
  new component, a changed prop or an edit to the source reloads the workspace and
  the list and the dials are read again.
- A component you list by hand (below) is never listed twice, and the scan leaves
  it as you wrote it.
- **Ids stay put.** A found component's id is its name in kebab case (`Button` is
  `button`). When two found components share a name, both take their folder path
  instead (`forms-button`, and `components-button` for the one at the top of the
  scanned folder), so adding a file never hands an id to another component.
- **Frames of a missing component are kept.** The canvas keeps a frame's place and
  props under its component's id. When that id is no longer found (a renamed or
  deleted file, a folder no longer scanned), the frame is kept aside, the Components
  tab says so, and the frame comes back as soon as the id is found again. The same
  dialog can let those frames go.
- **An empty tab says where it looked.** The development server tells the canvas
  which component folders exist and how many files they hold (or why the search
  failed), and the empty Components tab shows it.

When something cannot be settled, the Components tab shows one notice, "N things
to check in your components", with a button that opens a prompt for your coding
agent. It covers every case at once, and the notice is gone as soon as the config
matches the source. The notice only appears for something certain:

- a listed component whose `module` file is gone, or no longer exports `export`;
- a listed component (without `render`) whose `controls` miss a prop the
  component has, or name a prop it no longer has. To leave a prop out on purpose,
  add `ignore: ['propName']` to the entry;
- a file with functions that may be components, but whose return type TypeScript
  cannot work out (list it by hand, or add it to `componentExclude`);
- TypeScript is not installed, so no dials could be built.

### 2. List a component by hand

Do this for a component the scan cannot draw as it stands (it needs a provider or
a `render` function), or to choose its dials yourself. Add `components` to the same config file as `pages`. The file still imports
nothing: you name the file that exports the component, and the canvas does the
importing when it builds the frame.

```js
export const components = [
  {
    id: 'button',                          // stable; lowercase letters, digits and dashes
    title: 'Button',
    group: 'Actions',                      // the heading it is listed under (default: Components)
    module: '../../src/components/Button.jsx',   // relative to this config file, or any path your project resolves
    export: 'Button',                      // the export to draw (default: the default export)
    controls: {
      variant: ['primary', 'secondary', 'ghost'],   // one of these; the first is the default
      size: ['md', 'sm'],
      disabled: false,                     // a switch
      children: 'Save changes',            // a text field
      radius: { type: 'number', min: 0, max: 24, step: 1, value: 8 },   // a slider
    },
  },
];
```

- **Controls are the component's real props.** Each key of `controls` is passed
  to the component under that name. List what the component actually accepts:
  its props, its variants and its states (`disabled`, `open`, `loading`, …).
  Add a control when you want one more thing to try.
- Short forms: an array is a choice, `true`/`false` a switch, a string a text
  field, a number a number field. The long form is
  `{ type: 'select' | 'boolean' | 'text' | 'number', value, label, options, min, max, step }`;
  a number with both `min` and `max` is a slider. Options may be strings, numbers
  or booleans, or `{ value, label }`.
- `ignore` is a list of prop names the controls leave out on purpose, so the
  notice does not ask for them.
- `width` and `height` set the size a new frame starts with (1100 × 600).
- `fill: true` stretches the component to the frame's width (a navigation bar,
  say). Without it the component keeps its own size and is centred in the room
  the dials leave (in the whole frame once they are minimized).
- `framework` is `'react'` (the default) or `'dom'`. A `dom` component is a
  function that returns a DOM node.
- `render` replaces the default drawing, for a component that needs more than
  its props: `render: (exports, props, createElement) => createElement(exports.Card, props, createElement(exports.CardTitle, null, props.title))`.
  `exports` is everything `module` exports. Return a React element, or a DOM node.
  There is no JSX here, because the browser also loads this file as it stands.

What a frame shows is saved with the board, per frame, so the same component can
be on the canvas several times with different props.

### 3. Styles and theme

A frame is an empty page, so it needs your styles. Styles a component imports
(`import './button.css'`, CSS modules) come along by themselves. For global
styles, name the stylesheets your dev server already serves:

```js
export const componentPreview = {
  styles: ['/assets/site.css'],            // loaded into every component frame
  background: 'var(--page-background)',    // optional: the frame's background
  theme(dark, document) {                  // optional: how your site turns dark
    document.documentElement.classList.toggle('dark', dark);
  },
  wrapper: '../../src/canvas-providers.tsx', // optional: wraps every React component
};
```

`wrapper` is a path, like `module`, so the config still imports nothing. Its
default export receives the component as `children` and wraps it in what your app
provides (theme, router, translations, a store). A component that throws when it
is drawn is listed with the other things to check, and its prompt points here.

Without `theme`, the frame's theme button sets `color-scheme`, toggles the
`dark` class and sets `data-theme="dark" | "light"` on `<html>`.

### 4. Serve them

One more branch in your dev server (see the snippet in "Serve it from your dev
server"): a request for `/desos/components/<id>.js` is answered with
`await canvas.componentModule(id)`. `locate()` names the id as `component`.

The script is built on request with esbuild, from your project: JSX and
TypeScript work, and `react` and `react-dom` are taken from your project, so the
component and the frame share one copy of React. A component that cannot be
built shows the error in its frame. `copyCanvas` writes one script per component
into `<target>/components/`.

Limits: the frame is not your app. A component that needs your framework's
runtime (a router, a server component, `next/image`) or a context provider needs
a `render` function that supplies it, or will not draw.

### 5. What a component uses, and where it is used

In the panel of a component frame, beside the **Properties** tab, **Uses** lists the components it is built from and
**Used in** the pages it is on (directly or through another component); a row goes to that frame on the board, or adds it,
and stays in fullscreen when you are there. `desos do component.usage --id <id>`
answers the same. Both are read from your source with your project's TypeScript, so nothing runs.

A page's source file is found through the Next.js or Astro file routes, a route table (`{ path, element }`) or the module
script of an `.html` page. When none of those fits, say which file it is, relative to the config file:

```js
{ id: 'settings', kind: 'production', title: 'Settings', src: '/settings', source: '../../src/pages/settings.tsx', /* ... */ }
```

A page with no known source is listed as unknown, never as "does not use it".

## Updating

Releases follow semver. A project updates with `pnpm update @tiodihan/desos`.
Nothing else needs to change as long as the major version stays the same.

## Development

```bash
pnpm install
pnpm test        # unit tests and a smoke test of the server and build helpers
```

`client/` is served at `/desos/`. Its files are the canvas exactly as it ran
inside `tio-web` (the commit it was extracted from is in the first commit
message), with two changes: `screens.js` now reads `project.js` and
`registry.js`, and `canvas.js` takes its storage key from the project.

Publishing: `npm login`, then `npm publish` (the scope is public through
`publishConfig`). Bump the version first and tag it `vX.Y.Z`.
