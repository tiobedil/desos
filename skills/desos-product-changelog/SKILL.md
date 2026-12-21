---
name: desos-product-changelog
description: Mandatory for the product change log of a desos project (what changed in the product the project builds, kept per page, per state of a page and globally, by day): for filling it from the project's git history when it is new or the package was just updated, and for adding an entry after every change to the product that a user would notice.
---

# Product change log (desos)

**Words** (trust these over an older note): a **page** is one of the project's own web pages, listed in
`dev/canvas/pages.js`. A **state** is a page in one state (empty, filled, an error...), a recipe in `dev/canvas/states/`.
The **product change log** is the project's own story of what changed for the people who use *its product*. It is not
desOS's change log (that one is in the app's Settings and is about the canvas tool itself).

It lives in `dev/canvas/product-changelog.json` and is read in the **Product change log** app of the home screen
(`/desos/`), which shows it like the Page Manager: the same folders and order, one change log per page and per state,
a Global one, and the pages that were removed from the project under *Deleted pages*. Above them sits **All changes**: every change of the
product by day, then page, then state, loaded ten days at a time. A person can only look and search.
**Only you, an agent, write it**, with the commands below (the dev server refuses writes from the browser).

## What an entry is

One short sentence, written from the user's side, with a **type** and a **day**:

- `new` something a user can now do; `improved` something that works differently or looks better; `fixed` something
  that was wrong and is not any more; `faster` a speed-up.
- Say what the user gets, not what the code did: "Sign in remembers you for a month", not "Add a cookie to the login
  handler". No version numbers, no commit hashes in the sentence. There are no versions here: **the day is the only heading.**
- Never write build, CI, release, refactor, test, dependency or docs work. If a user cannot see or feel it, it is not an entry.
- Several commits that are one change for the user (a feature built over three commits, a fix and its follow-up) are
  **one** entry, on the day it was finished. One commit with two visible changes is two entries.

## Where an entry goes (the scope)

- A change a user sees on **one or several pages** goes into **each of those pages** (`scopes: ["home", "login"]`).
  It is written once per page, never into global.
- A change visible on **every page** of the project goes into **global** alone (`scopes: ["global"]`). If you list every
  page (with a removed page or a state beside them or not), the command writes it into global for you. A change on all pages except one is **not** global: list the pages it touched.
- A change to one **state** only (the empty form shows a hint) goes into that state (`"login/empty"`).
- A change you cannot tie to any page (the product as a whole, something behind the scenes a user still notices) is global.
- A page that **no longer exists** keeps its history: use `page:<id>` (and `state:<page>/<name>`) with `title` so it is
  listed under *Deleted pages* with its old name. Never drop a page's history because the page was removed.

Judge where a change is *visible*, not where the code lives. A shared component or stylesheet touches the pages that
use it. Read the diff (`git show <sha>`) when the file list is not enough; the `pages` of each commit are only a hint.

## Commands

Every command prints JSON; run them with `npx desos do ...` (MCP: `canvas_do`), several in one list when they belong together.

| Command | What it does |
| --- | --- |
| `productChangelog.list` | every scope (global, each page, each state, each deleted page) with how many changes and the latest day, `reviewedThrough` and `behind` (commits not yet reviewed into it) |
| `productChangelog.get --scope <s> [--day YYYY-MM-DD]` | the changes of one scope, day by day, newest first |
| `productChangelog.search --query <words> [--scope <s>]` | every change whose text holds the words |
| `productChangelog.all [--limit 10] [--before YYYY-MM-DD] [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--query <name>]` | every change of the product by day (newest first): Global, then the pages in the Page Manager's order, each with its own changes and then its states; a change written into several pages shows in each. `limit` days come back; pass `before` = the last day received for the next batch (`more` says whether there is one). `from`/`to` keep a range, `query` keeps the pages and states whose *name* matches (a matching state keeps its page, with that state alone). `dates` lists every day with changes |
| `productChangelog.add --scopes '["home","login"]' --type new --text "Sign in remembers you." --day 2026-12-16 [--commit <sha>] [--title "Old pricing"]` | writes one change into each scope; `day` is today when left out |
| `productChangelog.edit --id <id> [--text ...] [--type ...] [--day ...]` | changes a change (by the id `add` gave) in every scope it is in |
| `productChangelog.remove --id <id>` | removes a change from every scope it is in |
| `productChangelog.commits [--limit 40]` | the git commits not yet reviewed, oldest first: sha, day, subject, body, files and the pages the files point at (release commits, `chore(release): ...`, are never listed or counted). A `warning` says the commit the log was reviewed through is gone from the history (a rebase or squash): every commit is listed again, so look at what is already written first and do not repeat it |
| `productChangelog.review --through <sha>` | marks the history reviewed up to that commit (the last of the batch you just wrote) |
| `npx desos skill product-changelog` (MCP: `product_changelog_skill`) | prints this skill |

A change is dated the day it was made: a day in the future is refused. A scope is `global`, a page id, `<page>/<state>`, or `page:<id>` / `state:<page>/<name>` for something that is gone.

## Filling it from the history (a new project, or after an update)

A project that installs desOS, or updates to the version that has this, starts with an empty log: **fill it from every
commit since the project began**. The home screen says how many commits are not in yet (`behind`). Do this loop until
`productChangelog.commits` returns no commits:

1. `npx desos do productChangelog.commits --limit 40` (it starts after `reviewedThrough`, oldest first).
2. For each commit, decide whether a user would notice it (skip merges' noise, releases, tooling, tests, docs, renames).
   Look at the diff when the subject is vague. Fold commits that are one change into one entry.
3. Write the entries with `productChangelog.add`, `day` = the commit's `day` (the day the change was finished, for a
   change that spans commits), `commit` = its sha. Use `page:<id>` + `title` for pages that are not in `pages.js` any more.
4. `productChangelog.review --through <sha of the last commit in the batch>`, **even when the batch held no entry**.
5. Repeat. Do not stop halfway through a long history unless you are told to: the batches are cheap.

When it is done, `productChangelog.list` shows `behind: 0`, and every page you know had changes has some. Report how many
entries you wrote, in how many scopes, and anything you were unsure of (say which pages and why).

## Keeping it current

After **every change you make to the product** that a user would notice (a feature, a fix, a visible improvement, a
speed-up), add its entry in the same piece of work, with `day` = today, in the scopes it touched, and run
`productChangelog.review --through HEAD` once the change is committed. Do it before you say the work is done, the way you
would update a test. If you changed several pages, list each; if it changed every page, global.

Nothing runs this for you: no hook, no watcher. You are the trigger, on **every turn**, not once. Before you report work as
done, ask "would a person using the product notice?" and write the entry without being asked. Then run `productChangelog.list`:
if `behind` is above 0, other commits are missing, so read `productChangelog.commits` and write those in too. Tell the user
which entries you added, or why none.

## Never

- Never edit `dev/canvas/product-changelog.json` by hand: ids, the order of keys and `reviewedThrough` are the commands' to keep.
- Never write a version, a release or a build: the log has days only.
- Never put a change in global and in pages together; the command refuses it.
- Never delete a deleted page's history.
- Never claim the log is complete without `behind: 0` from `productChangelog.list`.
