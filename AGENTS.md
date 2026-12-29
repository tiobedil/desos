# Agent instructions

## Change log

The in-app Change log (More menu → Change log) reads `client/changelog.js`.

- Any change a person using the canvas would notice must add an item in the same
  change: something new, something that works differently, a fix, or a speed-up.
- Add the item to the `unreleased` entry on top. Never write a version or date by
  hand: `scripts/stamp-changelog.mjs` runs in the release (semantic-release) and
  turns it into a real version and date, then adds a fresh empty `unreleased`.
- Also keep `summary` on that entry (GitHub release notes only, never shown in the app): two or three plain sentences about the whole
  release, in the same user-side voice. Update it when the release's theme changes.
  The release notes on GitHub are built from it, the items and every commit
  (`scripts/release-notes.mjs`), so describe each change as its own item.
- The in-app Change log shows the 7 newest releases and links to GitHub releases.
- `type` is `new`, `improved`, `fixed` or `faster` (performance).
- One short sentence, written from the user's side. Say what they get, not what
  the code did ("Zoom stays smooth with 100+ screens", not "refactor render loop").
- Never add build, CI, release, refactor, test or docs work. If the user cannot
  see or feel it, it does not belong.
- **Check on every turn, not once.** Polishing a screen, dialog, icon, spacing, label
  or tooltip counts, including a follow-up fix to something added earlier in the same
  unreleased entry, and a style rule that other screens share (it changes them too).
  Before you report a change as done, run `pnpm check:changelog`. It fails when
  `client/` or `src/` changed and `client/changelog.js` did not. Then re-read the
  `unreleased` items and `summary` against everything done this session, and add what is missing.
  `pnpm check:changelog --none "reason"` is only for a change nobody can see or feel;
  state the reason in your final message.
- Say in your final message which Change log items you added, or why none.

## Guide

More → Guide (`client/tips.js`; it was called Tips) is an accordion of how-tos for everything the interface does
not say out loud: shortcuts, double clicks, modifier keys (Shift, Option/Alt, Command), hidden
handles, gestures and settings.

- Any feature added in the same change as its Change log item of type `new` that a person
  would not find by looking at the screen needs a row in `client/tips.js`, in the group it
  belongs to. When a feature changes how it works, update its row.
- A feature that has a visible button or label of its own and nothing hidden (a plain
  toolbar button, say) does not need one.
- Also update `client/shortcuts.js` (Hotkeys) when a shortcut is added or changed.
- Tooltips follow the same rule as the rest of the interface: when you add or change a
  control, re-read its tooltip. Keep them general (no screen, text or arrow in the words)
  so they stay right as new tools arrive, and say what a hidden double click or drag does.
- `pnpm check:changelog` fails when the unreleased entry has a `new` item and
  `client/tips.js` did not change; use `--no-tip "reason"` only when nothing hidden was added.

## Commit messages

Every commit that lands on `main` publishes a new npm version (see
`.releaserc.json`: patch by default, `feat:` minor, `feat!:` or a
`BREAKING CHANGE` footer major).

- Never write the phrase `[skip ci]` (or `[ci skip]`, `[skip actions]`) anywhere in
  a commit message, subject or body, not even to describe it. GitHub then skips
  the whole workflow and nothing is released. Only the release commit that
  semantic-release makes itself carries it. Write "the skip marker" instead.
- Do not push to `main` unless a release is intended.
- Commit bodies are listed under "All commits" in the release notes: when a commit
  holds several changes, list each one as a `- ` line in the body.

## Prototypes

Every prototype is a prototype page of this repository's own canvas (`pnpm dev`, then
/desos/), shown as a frame on a board. Never a separate server, port, or standalone page.
(Words, since 2.0: a **page** is one of the project's web pages in `dev/canvas/pages.js`, a
"frame" before; a **board** is a sheet of a canvas, a "page" before; a **frame** is only a page
put on a board. `src/document/words.js` holds them.)

- Code: `dev/prototypes/<name>.jsx` (React, DialKit for tuning controls inside
  the page). `dev/serve.mjs` builds it at `/prototypes/<name>.js` and `.css`.
- Page: `dev/site/<name>.html`, loading the canvas tokens and that script, like
  the existing ones.
- Page entry: an entry in `dev/canvas/pages.js` with `kind: 'prototype'` (in a
  page folder when the user asks: `desos do pageFolder.put --in prototype ...`),
  put on a board with `desos do frame.add` where it overlaps no other frame.
- Check it loads through your own `dev/serve.mjs` on a free port, then tell the
  user to restart their dev server to see the new frame.
- Projects that install the package follow the rules in `docs/integration.md`
  ("Prototypes"); keep that section in step with this one.

## This is a package

desOS is an npm package installed in many projects. Nothing may depend on this repository's folders.

- New logic lives in `src/` or `bin/` (and `client/`), and is reachable from `package.json` (`exports`, `files`). No import
  from `dev/`, `tests/` or `scripts/` in shipped code.
- The location of the canvases folder (each canvas is a folder of board files) is configurable per project, with a default.
- Stored formats carry a version and migrate on their own (`src/document/format.js`).
- A headless browser is never a hard dependency: use one if present, and say clearly what to install when it is not.
- New API routes go through `layoutsApi`, so a host needs no change. Update `README.md`, `docs/integration.md`, `docs/agents.md`
  and the rules block in `docs/integration.md` when the setup changes.
- Check a release with `npm pack` into a temporary project before trusting it.

## Agents must be able to do everything

A person can do nothing on the canvas that an agent cannot do from `desos do` / MCP, without a browser.

- A feature that changes the canvas is added as a command in `src/document/commands/` (pure code: no DOM), with a `summary`
  and a `ui` line saying how a person does the same. The page and the command share the same pure helpers; do not copy logic.
- Every row of Hotkeys (`client/shortcuts.js`) and the Guide (`client/tips.js`) has an entry in `src/document/parity.js`: the command
  that does it, or a reason it needs none (view only, personal). `tests/unit/document-parity.mjs` fails otherwise.
- Say in the final message which commands were added or why none.

## Pages and folders

The home screen (`client/home.js`, `client/home/`) has the Canvas app, the Page Manager and the Component Manager (the Page
Manager for components: keep the two the same). Folders of pages, of each page's
states, of components and of canvases are names only (`src/folder-file.js`, `client/folder-tree.js`), changed by `pageFolder.*`,
`componentFolder.*` and `canvasFolder.*` commands; a page id, a recipe file or a canvas never moves.

- Nothing in the interface or the folder commands deletes a page or moves it between production and prototype. Only an
  agent's edit of `dev/canvas/pages.js`, when the user asks, does that.
- The Add pages panel (Spotlight) and the Page Manager search the same way: a folder name brings all it holds, and every
  result says which folders it is in. Keep them in step.
- Check the home screen end to end with `node tests/home-browser.mjs [--shots <folder>]` (its own server on a free port).

## Product change log

The Product change log (home screen, emerald clock) shows what changed in the product a project builds, by day, each change
once with the pages and states it touched. It is not the desOS Change log above. Code: `src/product-changelog.js` (the file
`dev/canvas/product-changelog.json`, git history), `src/document/commands/productChangelog.js` (the commands),
`client/home/changelog-app.js` and `client/product-changelog-model.js` (the app; the model is shared with the commands).

- **Only agents write it** (`productChangelog.*`; the dev server refuses writes from the browser). The app only looks and searches.
- **One list, newest first**: no folders or accordions, one window. The date field, the search and the page field are in its
  title bar; there is no filter by type.
- **A change is written once** (title, detail, type, day, `pages`); no pages means the whole product. Never a copy per page.
- **Use the skill.** `skills/desos-product-changelog/SKILL.md` (`desos skill product-changelog`) is the only copy and moves with the
  package; update it in the same change when a command, an argument or the file changes. `pnpm check:changelog` fails when
  `src/product-changelog.js` or the commands changed and the skill did not (`--no-skill "reason"` only when nothing an agent does changed).
- **Write it yourself, every turn.** There is no hook: the rule is the hook. Before you report any piece of work as done, if a person
  using the product would notice a change, add the entry in the same turn (do not wait to be asked). Then run `productChangelog.list`;
  when `behind` is above 0, write the missing commits in too. Say in your final message which entries you added, or why none.
- Check it end to end with `node tests/changelog-browser.mjs [--shots <folder>]` (its own server on a free port) and `tests/unit/product-changelog.mjs`.

## States of pages

A state shows a page in one state (empty, filled, an error, signed in or out), driven by a recipe in
`dev/canvas/states/<page>/<state>.mjs`; put on a board it is a state frame. Code: `src/states/` (recipes, store, routes, preload, commands, CLI) and
`client/state/` (boot page, service worker, step runner). Only agents attach states; there is no button for it.

- **Use the skill.** Any work on states, in this repository or in a project that installs the package, follows
  `skills/desos-states/SKILL.md` (`desos skill states` prints it). Read it before you add, change, check,
  remove or promote a state, and before you change a page that has states.
- **The skill moves with the package.** It ships in the package and is the only copy; projects hold pointer stubs
  (`desos skill states --install`). When you change what states do (a command, a recipe field, a step, a mock
  rule, the preload, how the canvas shows them), update the skill in the same change. `pnpm check:changelog` fails
  when `src/states/` or `client/state/` changed and the skill did not (`--no-skill "reason"` only when nothing an agent
  does changed), and `tests/unit/states.mjs` fails when a state command, step or recipe field is missing from it.
- **Never change app code to reach a state**, and never let the preload or mocks reach a production build.
- Check states end to end with `node tests/states-browser.mjs` (it starts this repo's dev server on a free port and
  stops it).
