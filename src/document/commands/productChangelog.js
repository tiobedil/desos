// The product change log, as commands: what changed in the product being built (see src/product-changelog.js). A change is
// written once, with the pages and states it touched. Only an agent writes it; a person reads it in the Product change log app of
// the home screen. Like the folder commands, these act on their file at once, not with the rest of a batch.
import { DocumentError } from "../format.js";
import { command } from "./define.js";
import { TYPES, isDay, today, hasCommit, changeOut, newId, commitsAfter, commitsBehind, fullSha } from "../../product-changelog.js";
import { filterChanges, newestFirst, byDay } from "../../../client/product-changelog-model.js";

const store = ctx => { if (!ctx.productChangelog) throw new DocumentError("The product change log is not available here."); return ctx.productChangelog; };
const pagesOf = ctx => ctx.model.project.screens ?? [];
const statesOf = ctx => (ctx.model.project.states ?? []).filter(state => !state.error);
const rootOf = ctx => ctx.model.project.root;
const MAX_TITLE = 90, MAX_DETAIL = 400;
const WHOLE = new Set(["all", "global"]);

/** The title a page or "<page>/<state>" has now in the project, or null when it is not in it any more. */
function titleOf(ctx, id) {
  const [pageId, name] = id.split("/");
  const page = pagesOf(ctx).find(item => item.id === pageId);
  if (name === undefined) return page?.title ?? null;
  const state = statesOf(ctx).find(item => item.page === pageId && item.name === name);
  return page && state ? `${page.title} / ${state.title ?? state.name}` : null;
}
const nameOf = (ctx, data, id) => titleOf(ctx, id) ?? data.names[id] ?? id;
const namesFor = (ctx, data, changes) => Object.fromEntries([...new Set(changes.flatMap(change => change.pages))].map(id => [id, nameOf(ctx, data, id)]));

/** The page or state a word means. "page:<id>" and "state:<page>/<name>" also name one that is gone. */
function resolvePage(ctx, word) {
  if (typeof word !== "string" || !word.trim()) throw new DocumentError('A page is a page id or "<page>/<state>".');
  const value = word.trim();
  const written = /^(?:page|state):(.+)$/.exec(value)?.[1];
  if (written) return written;
  if (titleOf(ctx, value) !== null) return value;
  throw new DocumentError(`"${value}" is not a page in pages.js or a state of one. Use a page id, "<page>/<state>", "all", or page:<id> / state:<page>/<name> for something that no longer exists.`);
}

/** The `pages` a change is kept with: none for the whole product ("all", or every page of the project listed). */
function resolvePages(ctx, words) {
  if (!Array.isArray(words) || !words.length || words.some(item => typeof item !== "string")) throw new DocumentError('"pages" is a list: ["all"], or the page ids and "<page>/<state>" the change touched.');
  const whole = words.some(item => WHOLE.has(item.trim()) && titleOf(ctx, item.trim()) === null);
  if (whole && words.length > 1) throw new DocumentError('"all" is for a change that touched every page: do not list it with pages.');
  if (whole) return { pages: [] };
  const pages = [...new Set(words.map(item => resolvePage(ctx, item)))], every = pagesOf(ctx);
  // Every page of the project is the whole product, whatever else was listed with them (a removed page, a state).
  if (every.length > 1 && every.every(page => pages.includes(page.id))) return { pages: [], note: "It touched every page, so it is kept as a change of the whole product." };
  return { pages };
}
/** Keeps the title of each page, so it is still named after it is removed. */
function keepNames(ctx, data, pages, pageName) {
  for (const id of pages) data.names[id] = titleOf(ctx, id) ?? pageName ?? data.names[id] ?? id;
}

const oneLine = (value, what, max, hint) => {
  const text = String(value).replace(/\s+/g, " ").trim();
  if (text.length > max) throw new DocumentError(`${what} is at most ${max} characters. ${hint}`);
  return text;
};
const checkTitle = value => {
  const title = oneLine(value, "A title", MAX_TITLE, "Keep it short and put the rest in \"detail\".");
  if (!title) throw new DocumentError("The title of a change cannot be empty.");
  return title;
};
const checkDetail = value => oneLine(value, "The detail", MAX_DETAIL, "One or two short sentences.");
const checkDay = (day, name = "day") => { if (!isDay(day)) throw new DocumentError(`"${name}" is a calendar day written YYYY-MM-DD.`); return day; };
const checkPast = day => { checkDay(day); if (day > today()) throw new DocumentError(`"${day}" is in the future: a change is dated the day it was made (today is ${today()}).`); return day; };
const find = (data, id) => {
  const change = data.changes.find(item => item.id === id);
  if (!change) throw new DocumentError(`There is no change with the id "${id}". productChangelog.get lists them.`);
  return change;
};
/** The page a command is asked to keep to: "" for none, "all" for the whole product's changes, else a page or state. */
const askedPage = (ctx, page) => page === undefined ? "" : WHOLE.has(page) && titleOf(ctx, page) === null ? "all" : resolvePage(ctx, page);
const narrowed = (changes, page, options) => page === "all" ? filterChanges(changes.filter(change => !change.pages.length), options) : filterChanges(changes, { ...options, page });

/** Which pages of the project a commit's files point at (a hint for the agent, not a verdict): the page id or the page file's name is in the path. */
function hintPages(ctx, files) {
  const pages = pagesOf(ctx);
  return pages.filter(page => {
    const stem = String(page.src ?? "").split("/").pop()?.replace(/\.[^.]+$/, "");
    return files.some(file => file.toLowerCase().includes(`/${page.id.toLowerCase()}.`) || file.toLowerCase().includes(`/${page.id.toLowerCase()}/`) || (stem && file.toLowerCase().includes(`/${stem.toLowerCase()}.`)));
  }).map(page => page.id);
}

const PAGE_ARG = 'a page id (with its states), "<page>/<state>", or "all" for the changes of the whole product';

export default [
  command({
    name: "productChangelog.list",
    summary: "Says how full the product change log is: how many changes it holds, how many of them are of the whole product, and for every page and state of the project (also those with nothing yet, and removed ones with history) how many touched it and the day of the latest. Also how many git commits are not yet reviewed into it (`behind`).",
    ui: "Product change log on the home screen", returns: "{ reviewedThrough, behind, changes, latest, whole, pages: [{ page, title, kind, changes, latest }] }",
    async run(ctx) {
      const { data } = await store(ctx).read();
      const newest = newestFirst(data.changes);
      const row = (page, kind) => { const mine = newest.filter(change => change.pages.includes(page)); return { page, title: nameOf(ctx, data, page), kind, changes: mine.length, latest: mine[0]?.day ?? null }; };
      const pages = pagesOf(ctx).flatMap(page => [row(page.id, "page"), ...statesOf(ctx).filter(state => state.page === page.id).map(state => row(`${page.id}/${state.name}`, "state"))]);
      for (const id of new Set(data.changes.flatMap(change => change.pages))) if (titleOf(ctx, id) === null) pages.push(row(id, "deleted"));
      return { reviewedThrough: data.reviewedThrough, behind: await commitsBehind(rootOf(ctx), data.reviewedThrough), changes: data.changes.length, latest: newest[0]?.day ?? null, whole: data.changes.filter(change => !change.pages.length).length, pages };
    },
  }),
  command({
    name: "productChangelog.get",
    summary: "Reads the changes day by day, newest first: all of them, or those of one page or state, one day or a range. `limit` days come back; pass `before` = the last day received for more (`more` says whether there are any).",
    ui: "Product change log: the list, its page field and its date field",
    args: {
      page: { type: "string", description: PAGE_ARG },
      day: { type: "string", description: "only this day, YYYY-MM-DD" },
      from: { type: "string", description: "first day, YYYY-MM-DD" },
      to: { type: "string", description: "last day, YYYY-MM-DD" },
      before: { type: "string", description: "only days earlier than this one, YYYY-MM-DD" },
      limit: { type: "integer", min: 1, default: 30, description: "how many days to return at most" },
    },
    returns: "{ days: [{ day, changes: [{ id, type, title, detail?, pages?, commit? }] }], names, more }",
    async run(ctx, { page, day, from, to, before, limit }) {
      for (const [name, value] of [["day", day], ["from", from], ["to", to], ["before", before]]) if (value !== undefined) checkDay(value, name);
      if (from && to && from > to) throw new DocumentError('"from" is after "to".');
      const { data } = await store(ctx).read();
      const range = day ? { from: day, to: day } : from || to ? { from: from ?? "0000-00-00", to: to ?? "9999-99-99" } : null;
      const kept = narrowed(newestFirst(data.changes), askedPage(ctx, page), { range }).filter(change => !before || change.day < before);
      const days = byDay(kept), shown = days.slice(0, limit);
      return { days: shown.map(([day, changes]) => ({ day, changes: changes.map(changeOut) })), names: namesFor(ctx, data, shown.flatMap(([, changes]) => changes)), more: days.length > shown.length };
    },
  }),
  command({
    name: "productChangelog.search",
    summary: "Finds the changes whose title, detail or page names hold some words, newest first.",
    ui: "Product change log: the search field",
    args: {
      query: { type: "string", required: true, description: "words to find (not case sensitive)" },
      page: { type: "string", description: PAGE_ARG },
    },
    returns: "{ query, count, matches: [{ day, id, type, title, detail?, pages?, commit? }], names }",
    async run(ctx, { query, page }) {
      if (!query.trim()) throw new DocumentError("Give some words to find.");
      const { data } = await store(ctx).read();
      const names = namesFor(ctx, data, data.changes);
      const matches = narrowed(newestFirst(data.changes), askedPage(ctx, page), { query, names });
      return { query, count: matches.length, matches: matches.map(change => ({ day: change.day, ...changeOut(change) })), names: namesFor(ctx, data, matches) };
    },
  }),
  command({
    name: "productChangelog.add",
    summary: "Writes one change into the product change log, once, with the pages and states it touched: a short title and a sentence of detail, from the user's side, on a day. `pages` is [\"all\"] only for a change that touched every page (listing every page does the same).",
    ui: "none: only an agent writes the product change log (desos skill product-changelog)",
    args: {
      pages: { type: "array", required: true, description: 'where it shows: ["all"], or page ids and "<page>/<state>" (page:<id> / state:<page>/<name> for one that is gone)' },
      type: { type: "string", required: true, enum: TYPES, description: "new, improved, fixed or faster" },
      title: { type: "string", required: true, description: `what the user gets, in a few words (at most ${MAX_TITLE} characters)` },
      detail: { type: "string", description: "one or two short sentences that explain it" },
      day: { type: "string", description: "YYYY-MM-DD; today when left out (the day of the commit when you are reviewing history)" },
      commit: { type: "string", description: "the commit it comes from (optional)" },
      pageName: { type: "string", description: "the title to keep for a page that is gone (otherwise its id)" },
    },
    returns: "{ id, day, pages }",
    async run(ctx, { pages: words, type, title, detail = "", day = today(), commit = "", pageName }) {
      checkPast(day);
      const { pages, note } = resolvePages(ctx, words);
      const made = { day, type, title: checkTitle(title), detail: checkDetail(detail), pages, commit };
      await store(ctx).edit(data => {
        let id = newId();
        while (data.changes.some(change => change.id === id)) id = newId();
        made.id = id;
        keepNames(ctx, data, pages, pageName);
        data.changes.push(made);
      });
      return { id: made.id, day, pages, ...(note ? { note } : {}) };
    },
  }),
  command({
    name: "productChangelog.edit",
    summary: "Changes a change (by the id add gave): its title, detail, type, day or pages.",
    ui: "none: only an agent writes the product change log",
    args: {
      id: { type: "string", required: true, description: "the id of the change" },
      title: { type: "string", description: "the new title" },
      detail: { type: "string", description: "the new detail; empty removes it" },
      type: { type: "string", enum: TYPES, description: "the new type" },
      day: { type: "string", description: "move it to this day, YYYY-MM-DD" },
      pages: { type: "array", description: "the pages and states it touched, as for add (replaces them)" },
      pageName: { type: "string", description: "the title to keep for a page that is gone" },
    },
    returns: "{ id, day, pages }",
    async run(ctx, { id, title, detail, type, day, pages: words, pageName }) {
      if (day !== undefined) checkPast(day);
      if ([title, detail, type, day, words].every(value => value === undefined)) throw new DocumentError("Say what changes: title, detail, type, day or pages.");
      const next = {
        ...(title === undefined ? {} : { title: checkTitle(title) }), ...(detail === undefined ? {} : { detail: checkDetail(detail) }),
        ...(type === undefined ? {} : { type }), ...(day === undefined ? {} : { day }),
      };
      const placed = words === undefined ? null : resolvePages(ctx, words);
      return store(ctx).edit(data => {
        const change = Object.assign(find(data, id), next);
        if (placed) { change.pages = placed.pages; keepNames(ctx, data, placed.pages, pageName); }
        return { id, day: change.day, pages: change.pages, ...(placed?.note ? { note: placed.note } : {}) };
      });
    },
  }),
  command({
    name: "productChangelog.remove",
    summary: "Removes a change (by its id).",
    ui: "none: only an agent writes the product change log",
    args: { id: { type: "string", required: true, description: "the id of the change" } },
    returns: "{ id }",
    async run(ctx, { id }) {
      return store(ctx).edit(data => {
        data.changes.splice(data.changes.indexOf(find(data, id)), 1);
        return { id };
      });
    },
  }),
  command({
    name: "productChangelog.commits",
    summary: "Lists the git commits not yet reviewed into the product change log, oldest first (what changed and in which files, with the pages the files point at as a hint). This is how a project's whole history is turned into entries: read a batch, write what a user would notice with productChangelog.add, then mark the batch with productChangelog.review.",
    ui: "none: only an agent writes the product change log",
    args: { limit: { type: "integer", min: 1, max: 200, default: 40, description: "how many commits to return at most" } },
    returns: "{ reviewedThrough, remaining, commits: [{ sha, day, subject, body, files, pages }], warning? }",
    async run(ctx, { limit }) {
      const { data } = await store(ctx).read();
      const found = await commitsAfter(rootOf(ctx), { through: data.reviewedThrough, limit });
      if (!found) throw new DocumentError("This project is not a git repository (or has no commit yet), so there is no history to review.");
      const lost = data.reviewedThrough && !await hasCommit(rootOf(ctx), data.reviewedThrough);
      return {
        reviewedThrough: data.reviewedThrough, remaining: found.total, commits: found.commits.map(commit => ({ ...commit, pages: hintPages(ctx, commit.files) })),
        ...(lost ? { warning: `The commit ${data.reviewedThrough.slice(0, 7)} the log was reviewed through is not in this history any more (a rebase or a squash), so every commit is listed again. Before writing, run productChangelog.get and look at what is written, and do not repeat changes that are there.` } : {}),
      };
    },
  }),
  command({
    name: "productChangelog.review",
    summary: "Marks the history reviewed up to a commit (the last of the batch just written), so productChangelog.commits goes on after it.",
    ui: "none: only an agent writes the product change log",
    args: { through: { type: "string", required: true, description: "the sha of the last commit reviewed" } },
    returns: "{ reviewedThrough, remaining }",
    async run(ctx, { through }) {
      const sha = await fullSha(rootOf(ctx), through);
      if (!sha) throw new DocumentError(`"${through}" is not a commit of this repository.`);
      await store(ctx).edit(data => { data.reviewedThrough = sha; });
      return { reviewedThrough: sha, remaining: await commitsBehind(rootOf(ctx), sha) };
    },
  }),
];
