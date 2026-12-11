---
name: tio-canvas-states
description: Mandatory for any work on the states of tio-canvas pages (a page shown in one state - empty, filled, error, signed in or out - and put on a board as a state frame), for adding, changing, checking, removing, sorting into folders or promoting them, and for any change to a page that has states.
---

# States of pages (tio-canvas)

**Words** (they changed in tio-canvas 2.0; trust these over an older note): a **page** is one of the project's own web
pages, listed in `dev/canvas/pages.js` (it was called a "frame" before 2.0). A **state** is a page in one state. A
**canvas** holds **boards** (a board was called a "page" before 2.0), and a **frame** is a page, state or component put on
a board. So a **state frame** is a state put on a board.

A state shows one of the project's pages in one state, and on a board its state frame sits next to the page's own
frame, so every state can be seen at once (a sign-in page: empty, filled, wrong password, signed in). It has **no code
of its own**: it loads the real page and a **recipe** puts it in the state. So:

- A change to the page shows in all of its states. A change made "for one state" (the error message, say) is a
  change to the page's code for that case, and real users see it when they meet that case.
- Never add code to the app for a state: no URL flag, no prop, no test mode. The recipe drives the real page from the
  outside, like a person would, with realistic mock data.

Only agents attach states, with the commands below (there is no button for it). A person puts a state on a board from
the Add pages panel (the page's row unfolds its states), or you put it there with `frame.add`. In the home screen's
Page Manager a page with states shows how many, and its states can be sorted into folders.

## Commands

Use them; never write the board files by hand. Every command prints JSON; `ok: false` means it failed.

| Command (MCP tool) | What it does |
| --- | --- |
| `npx tio-canvas state list` (`state_list`) | every state: page, title, recipe file, read errors, where it is placed |
| `npx tio-canvas state add <page> <name> --title "Wrong password" [--start /login] [--from file] [--replace]` (`state_add`) | writes the recipe (a template, or the file given) and checks it can be read; a recipe that cannot be read is not kept |
| `npx tio-canvas state remove <page> <name>` (`state_remove`) | deletes the recipe; its state frames on boards stay as removed frames |
| `npx tio-canvas state promote <prototype> <production>` (`state_promote`) | moves a prototype page's states to the production page and repoints their frames on every board of every canvas |
| `npx tio-canvas state check [<page>/<name>] [--base http://localhost:3000]` (`state_check`) | reads the recipes; with `--base` it also runs each one in a headless browser and reports if it reached its state |
| `npx tio-canvas do frame.add --source state:<page>/<name>` (`canvas_do`) | puts a state on a board as a frame; the same state can be put there many times |
| `npx tio-canvas do pageFolder.create --in states:<page> --path Error` and `pageFolder.put --in states:<page> --items '["wrong-password"]' --folder Error` (`canvas_do`) | sorts a page's states into folders (shown in the Page Manager and the Add pages panel); the recipe files do not move |
| `npx tio-canvas skill states` (`state_skill`) | prints this skill |

## Procedure: add states to a page

1. **Read the page.** Open the page's code and list its real states: what the page shows before input, with
   input, for each server answer (success, each error, empty list, slow), signed in and out, and across pages for a
   flow. Ask the user which states they want when it is not clear. Name each state in lowercase with dashes
   (`wrong-password`) and give it a short title (`Wrong password`). A state frame is named after its page and its
   title (`Sign in - Wrong password`), so the title never repeats the page's name.
2. **Find what it asks the servers.** Every request the page makes in the browser (`fetch`, XHR) and every request
   its server code makes (Next.js server components, Nuxt/Nitro routes, SvelteKit and Remix loaders, Astro pages).
   Write down method, URL, and the shape of the answer the code expects.
3. **Write shared fixtures** in `dev/canvas/states/_shared/*.mjs` (beside `pages.js`): realistic people,
   products, messages, in the shape the real API returns, with plausible values (real-looking names, emails, prices,
   dates; the language of the site). Never `foo`, `test`, `lorem`. Recipes import them, so one change updates all.
4. **Add each state**: `npx tio-canvas state add <page> <name> --title "<Title>"`, then edit the file it names
   (`dev/canvas/states/<page>/<name>.mjs`):

   ```js
   import { ana, wrongPassword } from "../_shared/people.mjs";

   export default {
     title: "Wrong password",
     start: "/login",                      // a path of the site; the page's own address when left out
     cookies: {},                          // what the browser holds first, e.g. { session: "..." } to start signed in
     localStorage: {},                     // { key: value }; objects are stored as JSON. sessionStorage works the same
     mocks: [                              // what the servers answer: first match wins
       { method: "POST", url: "/api/login", status: 401, body: { error: wrongPassword } },
       { url: "https://api.example.com/products*", body: [/* ... */], delay: 300 },
     ],
     steps: [                              // what a person does to get there
       { fill: "Email", value: ana.email },
       { fill: "Password", value: "hunter2" },
       { click: "Sign in" },
       { waitFor: "do not match" },
     ],
   };
   ```

   - Fields: `title` (required), `description`, `start`, `preset` (a device size), `cookies`, `localStorage`,
     `sessionStorage`, `mocks`, `steps`. Anything else is refused.
   - A mock: `url` is a path (`/api/login`, the page's own site) or a whole address (`https://api.example.com/*`);
     `*` matches anything; without `?` in the pattern the query is ignored. `method` (any when left out), `status`
     (200), `body` (data is sent as JSON, text as it is), `headers`, `delay` (ms, to show a loading state).
   - Steps find things the way a person does, by visible label, placeholder, button or link text, never by CSS
     class or test id: `fill` + `value`, `select` + `value`, `check`, `uncheck`, `click`, `press` (a key, on the focused
     element), `waitFor` (text), `wait` (ms, up to 5000), `goto` (a path). End a step list with `waitFor` the text
     that proves the state was reached.
   - A flow over several pages is one recipe: steps go on after a page change.
   - While the steps run, password and sign-in fields are hidden from password managers (made plain text fields
     with autocomplete off, then put back), so a recipe that signs in never makes Apple Passwords, the browser or
     1Password offer to save or fill. Do not add anything to the page or recipe for that.
   - Steps never scroll: they focus and click without scrolling into view, so the board around the state frame stays put.
   - Signed in: set the session cookie the app reads, and mock the requests that check it (`/api/me`). Signed out:
     no cookies; every state frame starts with none.
5. **Make the server side answer too.** Mocks reach the browser always. They reach the dev server's own requests
   only when the dev server runs with the preload; check the project's dev script and add it once if it is missing:
   `NODE_OPTIONS="--import @tio-canvas/canvas/state-preload" <the dev command>`. It works for servers on Node that
   use `fetch` (Next.js, Nuxt, SvelteKit, Astro, Remix, Vite). Mock what leaves the app (the external API, the CMS),
   because a framework's call to its own API route may never go over the network (Nuxt's `$fetch('/api/...')` on
   the server). **When the project's framework or data layer is not covered** (another HTTP client such as axios,
   a backend that is not Node, a database read, a data cache that keeps one state frame's answer for another such as
   Next.js `force-cache`), you must make it work for that project yourself, in development only and without
   changing what production does (for example a dev-only adapter that reads the `tio-canvas-state` cookie of the
   request and answers from the recipe), and prove it with `state check --base`. Never leave a state that only works
   in the browser half without saying so.
6. **Check it**: `npx tio-canvas state check --base <dev server address>` (the dev server must be running with the
   preload). Every state must be `ok`. A failed step says which one and why; fix the recipe, or the page when the
   page is wrong.
7. **Sort it** when the page has many states or the user asks: `npx tio-canvas do pageFolder.create --in states:<page> --path Error`
   then `pageFolder.put --in states:<page> --items '["<name>"]' --folder Error`. Folders are names only (kept in
   `dev/canvas/page-folders.json`); the recipe file stays in `dev/canvas/states/<page>/`, so its id never changes.
8. **Put it on a board** when the user wants it on the canvas: `npx tio-canvas do frame.add --source state:<page>/<name>`
   (give `near` the page's frame ref to put it beside it), then look: open `/canvas/?canvas=<id>` (it moves itself to
   `canvas.localhost` when the project has states) or `npx tio-canvas screenshot --base <dev server>`.
9. **Report** the states added, their files, the check result, and anything that needed project-specific work.

## Changing a page that has states

Run `npx tio-canvas state check --base <dev server>` after the change. A label or button text that changed breaks the
steps that use it: update those recipes in the same change. A new request the page makes needs a mock in every
recipe where it matters.

## Prototypes

A prototype page can have states too, written the same way. They never touch production. When the prototype is
approved and its code is merged into a production page: `npx tio-canvas state promote <prototype> <production>`,
then `state check --base`; fix any step the production page answers differently. Promote only after the code is
merged.

## Rules

- One recipe per state, in `dev/canvas/states/<page>/<name>.mjs`; shared data in `_shared/`. Commit them.
- Never delete a page or change its `kind` to move states around; `state promote` moves states, and only an edit of
  `pages.js` the user asked for changes a page.
- Realistic data only, in the shape the real servers return.
- Never change app code to make a state reachable, and never ship the preload or mocks to production.
- Every state passes `state check --base` before you say it is done; name any that could not be checked and why.
- The canvas opens on `http://canvas.localhost:<port>/canvas/` when there are states: each state frame is a host of
  its own under it (`s-….canvas.localhost`), so its cookies, storage and service worker are its own. The dev server
  must accept `*.localhost` hosts (Vite, Next.js and Nuxt do by default; add them to an allowed-hosts setting where a
  server refuses them).
