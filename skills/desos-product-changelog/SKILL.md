---
name: desos-product-changelog
description: Mandatory for the product change log of a desos project (what changed in the product the project builds, by day, with the pages and states each change touched): for filling it from the project's git history when it is new or the package was just updated, and for adding an entry after every change to the product that a user would notice.
---

# Product change log (desos)

**Words** (trust these over an older note): a **page** is one of the project's own web pages, listed in
`dev/canvas/pages.js`. A **state** is a page in one state (empty, filled, an error...), a recipe in `dev/canvas/states/`.
The **product change log** is the project's own story of what changed for the people who use *its product*. It is not
desOS's change log (that one is in the app's Settings and is about the canvas tool itself).

It lives in `dev/canvas/product-changelog.json` and is read in the **Product change log** app of the home screen
(`/desos/`): one list, newest day first, with a date field, a search and a page field. Each change shows its title, its
detail and the pages it touched, and what a person has not seen yet is coloured. A person can only look and search.
**Only you, an agent, write it**, with the commands below (the dev server refuses writes from the browser).

## What a change is

A short **title**, a sentence or two of **detail**, a **type**, a **day** and the **pages** it touched. Write each change
**once**, however many pages it touched.

- `title`: what the user gets, in a few words (aim under 60 characters, at most 90): "Stay signed in", "Search opens at
  once". No full stop.
- `detail`: one or two short sentences that explain it, from the user's side: "Sign in remembers you for a month." Leave it
  out when the title says everything.
- `type`: `new` something a user can now do; `improved` something that works differently or looks better; `fixed`
  something that was wrong and is not any more; `faster` a speed-up.
- Say what the user gets, not what the code did: not "Add a cookie to the login handler". No version numbers, no commit
  hashes. There are no versions here: **the day is the only heading.**
- Never write build, CI, release, refactor, test, dependency or docs work. If a user cannot see or feel it, it is not a change.
- Several commits that are one change for the user (a feature built over three commits, a fix and its follow-up) are
  **one** change, on the day it was finished. One commit with two visible changes is two changes.

## Which pages (`pages`)

- List **every page it is visible on**: `["home", "login"]`.
- A change to one **state** only (the empty form shows a hint) lists the state: `["login/empty"]`. A change visible on a page
  and on one of its states where it looks different lists both.
- A change visible on **every page** is `["all"]`. If you list every page, the command keeps it as `all` for you. A change on
  all pages except one is **not** `all`: list the pages.
- A change you cannot tie to any page (the product as a whole, something behind the scenes a user still notices) is `all`.
- A page that **no longer exists** keeps its history: use `page:<id>` (and `state:<page>/<name>`) with `pageName`, so it is
  still named. Never drop a change because its page was removed.

Judge where a change is *visible*, not where the code lives. A shared component or stylesheet touches the pages that
use it. Read the diff (`git show <sha>`) when the file list is not enough; the `pages` of each commit are only a hint.

## Commands

Every command prints JSON; run them with `npx desos do ...` (MCP: `canvas_do`), several in one list when they belong together.

| Command | What it does |
| --- | --- |
| `productChangelog.list` | how many changes there are, how many are of the whole product, every page and state (also removed ones with history) with how many touched it and the latest day, `reviewedThrough` and `behind` (commits not yet reviewed into the log) |
| `productChangelog.get [--page <p>] [--day YYYY-MM-DD] [--from ...] [--to ...] [--limit 30] [--before YYYY-MM-DD]` | the changes day by day, newest first; `--page` is a page (with its states), `<page>/<state>`, or `all` for the whole-product ones. `limit` days come back; `before` = the last day received gives more (`more` says whether there is any) |
| `productChangelog.search --query <words> [--page <p>]` | the changes whose title, detail or page names hold the words |
| `productChangelog.add --pages '["home","login"]' --type new --title "Stay signed in" --detail "Sign in remembers you for a month." [--day 2026-12-16] [--commit <sha>] [--pageName "Old pricing"]` | writes one change; `day` is today when left out |
| `productChangelog.edit --id <id> [--title ...] [--detail ...] [--type ...] [--day ...] [--pages '[...]']` | changes a change (by the id `add` gave); an empty `--detail` removes it |
| `productChangelog.remove --id <id>` | removes a change |
| `productChangelog.commits [--limit 40]` | the git commits not yet reviewed, oldest first: sha, day, subject, body, files and the pages the files point at (release commits, `chore(release): ...`, are never listed or counted). A `warning` says the commit the log was reviewed through is gone from the history (a rebase or squash): every commit is listed again, so look at what is already written first and do not repeat it |
| `productChangelog.review --through <sha>` | marks the history reviewed up to that commit (the last of the batch you just wrote) |
| `npx desos skill product-changelog` (MCP: `product_changelog_skill`) | prints this skill |

A change is dated the day it was made: a day in the future is refused.

**A log written by an older desOS** (one sentence copied into each page) is read as this shape on its own: the copies become
one change with all its pages, and the sentence becomes its title. Nothing is lost, and the file is rewritten at the next
change. When a title is a long sentence, you may give it a short title and move the sentence to the detail with
`productChangelog.edit`, if the user asks you to tidy the log.

## Filling it from the history (a new project, or after an update)

A project that installs desOS, or updates to the version that has this, starts with an empty log: **fill it from every
commit since the project began**. The home screen says how many commits are not in yet (`behind`). Do this loop until
`productChangelog.commits` returns no commits:

1. `npx desos do productChangelog.commits --limit 40` (it starts after `reviewedThrough`, oldest first).
2. For each commit, decide whether a user would notice it (skip merges' noise, releases, tooling, tests, docs, renames).
   Look at the diff when the subject is vague. Fold commits that are one change into one entry.
3. Write the changes with `productChangelog.add`, `day` = the commit's `day` (the day the change was finished, for a
   change that spans commits), `commit` = its sha. Use `page:<id>` + `pageName` for pages that are not in `pages.js` any more.
4. `productChangelog.review --through <sha of the last commit in the batch>`, **even when the batch held no change**.
5. Repeat. Do not stop halfway through a long history unless you are told to: the batches are cheap.

When it is done, `productChangelog.list` shows `behind: 0`, and every page you know had changes has some. Report how many
changes you wrote, on how many pages, and anything you were unsure of (say which pages and why).

## Keeping it current

After **every change you make to the product** that a user would notice (a feature, a fix, a visible improvement, a
speed-up), add it in the same piece of work, with `day` = today and the pages it touched, and run
`productChangelog.review --through HEAD` once the change is committed. Do it before you say the work is done, the way you
would update a test. If you changed several pages, list each; if it changed every page, global.

Nothing runs this for you: no hook, no watcher. You are the trigger, on **every turn**, not once. Before you report work as
done, ask "would a person using the product notice?" and write the change without being asked. Then run `productChangelog.list`:
if `behind` is above 0, other commits are missing, so read `productChangelog.commits` and write those in too. Tell the user
which changes you added, or why none.

## Never

- Never edit `dev/canvas/product-changelog.json` by hand: ids, the order of keys and `reviewedThrough` are the commands' to keep.
- Never write a version, a release or a build: the log has days only.
- Never write the same change once per page: one change, all its pages.
- Never remove a change because its page was deleted.
- Never claim the log is complete without `behind: 0` from `productChangelog.list`.
