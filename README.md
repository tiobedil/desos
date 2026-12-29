# desOS: design your website in code, on an infinite canvas

[![npm version](https://img.shields.io/npm/v/@tiodihan/desos?cacheSeconds=3600)](https://www.npmjs.com/package/@tiodihan/desos)
[![license: MIT](https://img.shields.io/npm/l/@tiodihan/desos?cacheSeconds=3600)](LICENSE)
[![node](https://img.shields.io/node/v/@tiodihan/desos?cacheSeconds=3600)](https://nodejs.org)

> **Renamed.** This package was `@tio-canvas/canvas` with the command `tio-canvas`. It is now `@tiodihan/desos` with the command
> `desos`. Updating the old package installs the new one, and the old command keeps working. Nothing in your project has to change.

**See every page, screen size and component state of your website at once, as
the real, working thing.** desOS is a development tool for designing and
reviewing in code: it puts your actual pages on a Figma-style infinite canvas
that you can zoom, arrange and annotate, right next to your code editor. It runs
only on your own computer. Your visitors never see it.

[Install in two minutes](#get-started) ·
[What you get](#what-you-get) ·
[Questions](#questions-people-ask) ·
[Docs](docs/integration.md)

## Designing in code has a blind spot

When the design lives in your code, you lose the overview a design tool gives
you. These are the problems this tool exists to solve:

| The pain | What the canvas does about it |
| --- | --- |
| You can only look at one page, at one size, at a time. | Every page is on one board, side by side, each in a frame the size of a real device. |
| Checking a layout on phone, tablet and laptop means resizing a window again and again. | Device presets (iPhone, iPad, laptop, desktop and more) sit next to each other, live. Rotate a phone or set any custom size. |
| Screenshots pasted into a design tool go stale the moment the code changes. | The frames are the real pages, not pictures, so they always show your latest code (a frame refreshes on its own button, or with your dev server's reload). |
| Nobody can see how the pages connect, so user flows live in someone's head. | Draw arrows, decisions and notes between the real frames, and group them into titled sections. |
| Every state of a component (variants, disabled, loading, dark mode) needs its own story or test page. | A component frame comes with a control for every prop the canvas finds. Flip them and watch. |
| Reviews turn into "which page did you mean?" and a pile of screenshots. | Boards are saved in your project as you work. Anyone on the branch opens the same canvas and sees the same boards. |
| Dark mode and responsive bugs are found late. | Switch one frame, or all of them, to dark mode with one click. |
| A design tool is one more thing to keep in sync with the code. | There is nothing to sync. The canvas reads your project directly. |

## What you get

- **A real board for your real pages.** Pages and components open as live
  frames you can pan, zoom, scroll and use. Open any frame full screen, or
  refresh it on its own.
- **Responsive design at a glance.** Phone, tablet, laptop and desktop presets,
  custom sizes, rotation, and a touch simulation for touch devices.
- **Design tool moves, without leaving your code.** Magnetic snapping with
  guides, equal gaps, alignment and distribution (Option+A/D/W/S/H/V), Option
  to measure distances, Option-drag to copy, undo and redo, and a Layers panel
  with drag-to-reorder.
- **Component explorer.** The canvas finds your React components, reads their
  props and gives each frame dials for them. Try every variant without touching
  code. See [Components](docs/integration.md#components).
- **Sections, arrows and notes.** Group frames into titled sections. Connect
  them with straight or elbow arrows that stay attached when things move. Add
  text, and decision diamonds for branching flows. Perfect for user flows,
  site maps and design reviews.
- **Canvases and boards.** A project holds canvases, and a canvas holds boards, like the pages of a design file. Each
  board has its own file, in folders that are real folders in your repository, so a team shares them through git. Open one
  canvas in two tabs, one on each board, and both stay in step. Export a whole canvas as one file.
- **A home screen like a desktop.** The home screen has a dock with five apps, Canvas, Page Manager, Component Manager, Product change log and Settings, each in a window
  you can move, resize, snap to half the screen or make full screen. Canvas lists your canvases like files, in folders. Page Manager sorts your production and
  prototype pages, and the states of each page, into folders, so a project with hundreds of pages stays easy to search. Component Manager does the same for components, and a component on a board says what it uses and which pages use it. Product change log is one list of what changed in the product you are building and when, with the pages each change
  touched, written by an agent from your git history.
- **Agents can use it too.** The canvas lives in files in your project, and an AI agent can read and change all of it from the
  command line or over MCP, with nothing running. See [Letting an AI agent work on the canvas](docs/agents.md).
- **Prototypes on the same board.** Try an idea as a frame next to the real
  pages, and compare them directly.
- **Every state of a page at once.** Show a page empty, filled, with an error,
  signed in and signed out, each in its own frame beside the others. Each one
  is the real page driven into that state with realistic mock data, so a change
  to the page shows in all of them. Your AI agent sets them up. See
  [States of pages](docs/integration.md#6-states-of-pages).
- **Dark mode, per frame or for everything.**
- **Built-in guide.** More → Guide explains every shortcut and hidden gesture, and
  More → Hotkeys lists them all.
- **Safe by design.** It is a development tool. It ships nothing to visitors and
  is not linked from any public page unless you choose to publish it.
- **Plain JavaScript.** No framework lock-in and no build step for the canvas
  itself. It works with any site you can open in a browser on localhost.

## Who it is for

- **Developers who design in code** and want the overview of a design tool
  without exporting to one.
- **Designers who write code**, or who review what was built, and need to see
  the whole product at once.
- **Teams using AI coding agents** (Claude Code, Cursor, Codex and others):
  the agent installs the canvas for you, and you review what it built on one
  board instead of page by page.
- **Anyone doing a design review, a responsive audit or a flow walkthrough** of
  a site that already exists.

## Get started

It takes about two minutes. The easiest way is to let a coding agent do it.

### Option 1: Ask an AI agent (easiest)

Open your project in a coding agent (Claude Code, Cursor, Codex, and so on),
paste this, and let it work:

```text
Install the @tiodihan/desos package in this project as a development tool.

1. Add it as a dev dependency with this project's package manager: @tiodihan/desos.
2. Read node_modules/@tiodihan/desos/docs/integration.md and follow its "Use it in a project" section.
3. Create dev/canvas/pages.js exporting "pages": the real pages of this project, one entry each (id, kind, title, src, x, y, width, height, preset). Give storageKey a name unique to this project. The file must not import anything.
4. Wire the dev server: serve the package client at /desos with createCanvasHost from "@tiodihan/desos/server" (locate, projectModule, pageScripts, interfaceKitBundle, watchTargets, layoutsApi). Do this for development only.
5. Do not link /desos from any public page, and do not publish it unless I ask.
6. Copy the rules block from the "Prototypes" section of that integration.md into this project's AGENTS.md (or CLAUDE.md), and follow it for every prototype.
7. Run npx desos skill product-changelog, copy the rules block from the "Product change log" section of that integration.md into this project's AGENTS.md (or CLAUDE.md), and fill the product change log from every commit of this project's git history, following the skill.
8. Start the dev server, open /desos, put every page on a board, and confirm each one loads. Tell me the URL and anything you could not verify.
```

### Option 2: Install it yourself

This is for a website made of plain files (`index.html`, `about.html`, and so
on) in one folder. If your site is built with a tool like Next.js, Vite or
WordPress, use Option 1.

1. **Install Node.js.** It is a free program that runs the canvas on your
   computer. Download the version marked **LTS** from [nodejs.org](https://nodejs.org)
   and install it like any other app. You need version 22 or newer.
2. **Open the Terminal in your project folder.** The Terminal is a window where
   you type commands. On a Mac, right-click the folder in Finder and choose
   "New Terminal at Folder". On Windows, open the folder, click the address
   bar, type `cmd`, and press Enter.
3. **Check that Node.js works.** Type this and press Enter. You should see a
   number like `v22.12.0`.
   ```bash
   node -v
   ```
4. **Install the canvas.** Type these one at a time and press Enter after each.
   The first one creates a small list of what your project uses
   (`package.json`). The second one adds the canvas.
   ```bash
   npm init -y
   npm install --save-dev @tiodihan/desos
   ```
5. **Download two files** and put them in the same folder as your `index.html`
   (open each link, then save the page with the same name):
   - [`canvas-server.mjs`](https://raw.githubusercontent.com/tiobedil/desos/main/client/templates/canvas-server.mjs) starts your site with the canvas.
   - [`canvas-pages.mjs`](https://raw.githubusercontent.com/tiobedil/desos/main/client/templates/canvas-pages.mjs) lists the pages the canvas can show.
6. **Tell the canvas which pages to show.** Open `canvas-pages.mjs` in a text
   editor (Notepad, or a free editor such as Visual Studio Code; not Word). Each
   block between `{` and `}` is one page. Change `src` to the address of your
   page, for example `/about.html`. Copy a whole block to add another page.
   The notes at the top of the file explain every field. Save the file.
7. **Start it.** In the Terminal, type this and press Enter. Leave the window
   open, because closing it stops the canvas.
   ```bash
   node canvas-server.mjs
   ```
8. **Open the canvas.** Go to <http://localhost:4400/desos/> in your browser.
   To stop it, click the Terminal and press Ctrl+C.

If a page shows "Not found", its `src` in `canvas-pages.mjs` does not match a
real file name. If you see a red error in the Terminal, read the last line: it
names the file and the problem. Still stuck? Use Option 1.

The same steps, with copy and download buttons, are in the canvas itself under
**More → Install in a project**.

## Update it

The canvas shows its version at the bottom of the **More** menu. A magenta dot
appears there when a newer version is out. Click **Update** for steps, or run
this in the Terminal in your project folder, then start the canvas again:

```bash
npm install --save-dev @tiodihan/desos@latest
```

## Something more advanced?

Letting an AI agent edit the canvas without a browser ([`docs/agents.md`](docs/agents.md)), using your own dev server, publishing the canvas with your site, and working on the package itself are covered in
[`docs/integration.md`](docs/integration.md).

## Questions people ask

**What is desOS?**
A private, development-only canvas that lays out the pages and components of
your website on one infinite board, as real working frames, so you can design,
compare and review in code.

**Is it free?**
Yes. It is open source under the MIT license.

**Does it replace Figma?**
No. It does not draw vector shapes. It is for when the design is already
(or is being) built in code, and you want the overview, the annotations and the
responsive views a design tool gives, using the real pages.

**Does it work with Next.js, Vite, WordPress or plain HTML?**
Yes, with anything you can open in a browser on localhost. For plain HTML files
use the step-by-step option above. For a framework, use the AI agent option, or
wire it into your own dev server with
[`createCanvasHost`](docs/integration.md#2-serve-it-from-your-dev-server).

**Will my visitors see it?**
No. It runs only in development and is never linked from your public pages.
Publishing it with your site is optional and explained in
[the docs](docs/integration.md#3-publish-it-with-your-site-optional).

**Does it work with React components?**
Yes. It finds `.tsx` and `.jsx` components in the usual folders and builds a
control for each prop, using TypeScript if your project has it.

**Does it need an account or an internet connection?**
No account. It runs on your computer. Checking for a newer version is the only
thing that asks the network, and only on your machine.

**How do I share a canvas with my team?**
Commit it. A canvas is a folder of board files in your project (`dev/canvas/canvases/`),
so anyone on the branch opens `/desos/`, picks the canvas and sees the same boards.
There is nothing to save: boards keep themselves. To send one canvas outside the
project, use More, then Export canvas file.

**I used version 1. Where did pages and frames go?**
Version 2 renamed two things. What a canvas holds is now a **board** (it was a
page). Your website's own pages, listed in `dev/canvas/pages.js`, are now
**pages** (they were frames, in `dev/canvas/frames.js`). A **frame** is only a
page, state or component put on a board. Your files move by themselves: a
canvas's `pages/` folder becomes `boards/` the first time it opens, and an old
`frames.js` keeps working, with a note in the terminal to rename it to
`pages.js` and its `frames` list to `pages`.

## License

MIT
