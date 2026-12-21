// The product change log, as commands: what changed in the product being built, per page, per state and globally (see
// src/product-changelog.js). Only an agent writes it; a person reads it in the Product change log app of the home screen. Like the
// folder commands, these act on their file at once, not with the rest of a batch.
import { DocumentError } from "../format.js";
import { command } from "./define.js";
import {
  TYPES, GLOBAL, isDay, today, hasCommit, pageScope, stateScope, parseScope, daysOf, countOf, newId, commitsAfter, commitsBehind, fullSha, allChanges,
} from "../../product-changelog.js";

const store = ctx => { if (!ctx.productChangelog) throw new DocumentError("The product change log is not available here."); return ctx.productChangelog; };
const pagesOf = ctx => ctx.model.project.screens ?? [];
const statesOf = ctx => (ctx.model.project.states ?? []).filter(state => !state.error);
const rootOf = ctx => ctx.model.project.root;
const MAX_TEXT = 400;

/** The title a scope has now in the project, or null when its page or state is not in it any more. */
export function titleOf(ctx, scope) {
  const parsed = parseScope(scope);
  if (parsed?.kind === "global") return "Global";
  const page = pagesOf(ctx).find(item => item.id === parsed?.page);
  if (parsed?.kind === "page") return page?.title ?? null;
  const state = statesOf(ctx).find(item => item.page === parsed?.page && item.name === parsed?.name);
  return page && state ? `${page.title} / ${state.title ?? state.name}` : null;
}

/** The scope a name means: "global", a page id, "<page>/<state>", or the full "page:<id>" / "state:<page>/<name>" (also for a page that is gone). */
function resolveScope(ctx, name) {
  if (typeof name !== "string" || !name.trim()) throw new DocumentError('A scope is "global", a page id, "<page>/<state>", or "page:<id>" / "state:<page>/<name>".');
  const value = name.trim();
  if (value === GLOBAL) return GLOBAL;
  if (value.startsWith("page:") || value.startsWith("state:")) {
    if (!parseScope(value)) throw new DocumentError(`"${value}" is not a scope: write page:<id> or state:<page>/<name>.`);
    return value;
  }
  if (pagesOf(ctx).some(page => page.id === value)) return pageScope(value);
  const cut = value.lastIndexOf("/");
  if (cut > 0 && statesOf(ctx).some(state => state.page === value.slice(0, cut) && state.name === value.slice(cut + 1))) return stateScope(value.slice(0, cut), value.slice(cut + 1));
  throw new DocumentError(`"${value}" is not a page in pages.js or a state of one. Use "global", a page id, "<page>/<state>", or page:<id> / state:<page>/<name> for something that no longer exists.`);
}

const kindOf = (ctx, scope) => {
  const parsed = parseScope(scope);
  if (parsed.kind === "global") return "global";
  return titleOf(ctx, scope) === null ? "deleted" : parsed.kind;
};
const itemOut = item => ({ id: item.id, type: item.type, text: item.text, ...(item.commit ? { commit: item.commit } : {}) });
const checkText = text => {
  const value = String(text).replace(/\s+/g, " ").trim();
  if (!value) throw new DocumentError("The text of a change cannot be empty.");
  if (value.length > MAX_TEXT) throw new DocumentError(`A change is one short sentence (at most ${MAX_TEXT} characters).`);
  return value;
};

/** Which pages of the project a commit's files point at (a hint for the agent, not a verdict): the page id or the page file's name is in the path. */
function hintPages(ctx, files) {
  const pages = pagesOf(ctx);
  return pages.filter(page => {
    const stem = String(page.src ?? "").split("/").pop()?.replace(/\.[^.]+$/, "");
    return files.some(file => file.toLowerCase().includes(`/${page.id.toLowerCase()}.`) || file.toLowerCase().includes(`/${page.id.toLowerCase()}/`) || (stem && file.toLowerCase().includes(`/${stem.toLowerCase()}.`)));
  }).map(page => page.id);
}

export default [
  command({
    name: "productChangelog.list",
    summary: "Lists the product change log: the global one, every page and every state of a page (also those with nothing yet), and the pages that no longer exist but keep their history, each with how many changes it holds and the day of the latest. Also how many git commits are not yet reviewed into it (`behind`).",
    ui: "Product change log on the home screen", returns: "{ reviewedThrough, behind, scopes: [{ scope, title, kind, changes, days, latest }] }",
    async run(ctx) {
      const { data } = await store(ctx).read();
      const row = (scope, title, kind) => { const body = data.scopes[scope]; return { scope, title, kind, changes: countOf(body), days: Object.keys(body?.entries ?? {}).length, latest: daysOf(body)[0]?.day ?? null }; };
      const scopes = [row(GLOBAL, "Global", "global")];
      for (const page of pagesOf(ctx)) {
        scopes.push(row(pageScope(page.id), page.title, "page"));
        for (const state of statesOf(ctx).filter(item => item.page === page.id)) scopes.push(row(stateScope(page.id, state.name), `${page.title} / ${state.title ?? state.name}`, "state"));
      }
      const known = new Set(scopes.map(item => item.scope));
      for (const scope of Object.keys(data.scopes)) if (!known.has(scope)) scopes.push(row(scope, data.scopes[scope].title ?? scope, "deleted"));
      return { reviewedThrough: data.reviewedThrough, behind: await commitsBehind(rootOf(ctx), data.reviewedThrough), scopes };
    },
  }),
  command({
    name: "productChangelog.get",
    summary: "Reads the changes of one scope, day by day, newest first (all days, or the one day asked for).",
    ui: "Product change log: open a page's change log",
    args: {
      scope: { type: "string", required: true, description: '"global", a page id, "<page>/<state>", or page:<id> / state:<page>/<name>' },
      day: { type: "string", description: "only this day, YYYY-MM-DD" },
    },
    returns: "{ scope, title, kind, days: [{ day, items: [{ id, type, text, commit? }] }] }",
    async run(ctx, { scope: name, day }) {
      if (day !== undefined && !isDay(day)) throw new DocumentError('"day" is a calendar day written YYYY-MM-DD.');
      const scope = resolveScope(ctx, name), { data } = await store(ctx).read();
      const body = data.scopes[scope];
      const days = daysOf(body).filter(entry => day === undefined || entry.day === day).map(entry => ({ day: entry.day, items: entry.items.map(itemOut) }));
      return { scope, title: titleOf(ctx, scope) ?? body?.title ?? scope, kind: kindOf(ctx, scope), days };
    },
  }),
  command({
    name: "productChangelog.all",
    summary: "Reads every change of the product, day by day, newest first: each day holds Global, then the pages in the order of the Page Manager (a removed page last), and inside a page its own changes and then its states. A change written into several pages is in each of them. Days come a few at a time (`limit`, then `before` the last day received); `from`/`to` keep a range of days and `query` keeps the pages and states whose name matches (a page whose state matches stays, with that state alone).",
    ui: "Product change log: All changes",
    args: {
      from: { type: "string", description: "first day, YYYY-MM-DD" },
      to: { type: "string", description: "last day, YYYY-MM-DD" },
      before: { type: "string", description: "only days earlier than this one, YYYY-MM-DD: the last day of the batch before, to read the next batch" },
      query: { type: "string", description: "keep the pages and states whose name matches (letters in order, not case sensitive)" },
      limit: { type: "integer", min: 1, max: 200, default: 10, description: "how many days to return at most" },
    },
    returns: "{ days: [{ day, count, groups: [{ scope, kind, page, title, gone, items, states: [{ scope, name, title, gone, items }] }] }], dates, more, changes }",
    async run(ctx, { from, to, before, query, limit }) {
      for (const [name, value] of [["from", from], ["to", to], ["before", before]]) if (value !== undefined && !isDay(value)) throw new DocumentError(`"${name}" is a calendar day written YYYY-MM-DD.`);
      if (from && to && from > to) throw new DocumentError('"from" is after "to".');
      const { data } = await store(ctx).read();
      const trees = ctx.pageFolders ? (await ctx.pageFolders.read()).trees : {};
      const pages = pagesOf(ctx).map(page => ({ id: page.id, title: page.title, kind: page.kind }));
      const states = statesOf(ctx).map(state => ({ page: state.page, name: state.name, title: state.title }));
      return allChanges(data, { pages, states, trees, query, from, to, before, limit });
    },
  }),
  command({
    name: "productChangelog.search",
    summary: "Finds the changes whose text holds some words, in every scope or one; newest day first inside each scope.",
    ui: "Product change log: the find bar of a change log, and the search of the file list (by name)",
    args: {
      query: { type: "string", required: true, description: "words to find (not case sensitive)" },
      scope: { type: "string", description: "look in this scope only" },
    },
    returns: "{ query, count, matches: [{ scope, title, day, id, type, text }] }",
    async run(ctx, { query, scope: name }) {
      const needle = query.trim().toLowerCase();
      if (!needle) throw new DocumentError("Give some words to find.");
      const only = name === undefined ? null : resolveScope(ctx, name), { data } = await store(ctx).read();
      const matches = [];
      for (const scope of Object.keys(data.scopes).sort()) {
        if (only && scope !== only) continue;
        for (const { day, items } of daysOf(data.scopes[scope])) for (const item of items) if (item.text.toLowerCase().includes(needle)) matches.push({ scope, title: titleOf(ctx, scope) ?? data.scopes[scope].title ?? scope, day, ...itemOut(item) });
      }
      return { query, count: matches.length, matches };
    },
  }),
  command({
    name: "productChangelog.add",
    summary: "Writes one change into the product change log, on a day, in each scope it touched. A change that touched several pages goes into each of those pages; one that touched every page of the project goes into \"global\" alone (the pages are collapsed into it for you). Global cannot be combined with pages. One short sentence from the user's side, like the desOS change log.",
    ui: "none: only an agent writes the product change log (desos skill product-changelog)",
    args: {
      scopes: { type: "array", required: true, description: 'where it shows: ["global"], or page ids, "<page>/<state>", page:<id> / state:<page>/<name> (also for a page that is gone)' },
      type: { type: "string", required: true, enum: TYPES, description: "new, improved, fixed or faster" },
      text: { type: "string", required: true, description: "one short sentence, from the user's side" },
      day: { type: "string", description: "YYYY-MM-DD; today when left out (the day of the commit when you are reviewing history)" },
      commit: { type: "string", description: "the commit it comes from (optional)" },
      title: { type: "string", description: "the title to keep for a page that is gone (otherwise its id)" },
    },
    returns: "{ id, day, scopes }",
    async run(ctx, { scopes: names, type, text, day = today(), commit, title }) {
      if (!isDay(day)) throw new DocumentError('"day" is a calendar day written YYYY-MM-DD.');
      if (day > today()) throw new DocumentError(`"${day}" is in the future: a change is dated the day it was made (today is ${today()}).`);
      if (!Array.isArray(names) || !names.length || names.some(item => typeof item !== "string")) throw new DocumentError('"scopes" is a list of at least one scope.');
      const clean = checkText(text);
      let scopes = [...new Set(names.map(name => resolveScope(ctx, name)))];
      if (scopes.includes(GLOBAL) && scopes.length > 1) throw new DocumentError('"global" is for a change that touched every page: do not list it with pages. A change that touched some pages goes into each of them.');
      let collapsed = false, made = null;
      const pages = pagesOf(ctx);
      // Every page of the project is global, whatever else was listed with them (a removed page, a state of a page): it touched all of it.
      if (pages.length > 1 && pages.every(page => scopes.includes(pageScope(page.id)))) { scopes = [GLOBAL]; collapsed = true; }
      await store(ctx).edit(data => {
        let id = newId();
        while (Object.values(data.scopes).some(body => Object.values(body.entries).some(items => items.some(item => item.id === id)))) id = newId();
        made = id;
        for (const scope of scopes) {
          const body = data.scopes[scope] ??= { entries: {} };
          const now = titleOf(ctx, scope);
          if (parseScope(scope).kind !== "global") body.title = now ?? title ?? body.title ?? scope.replace(/^(page|state):/, "");
          (body.entries[day] ??= []).push({ id, type, text: clean, ...(commit ? { commit } : {}) });
        }
      });
      return { id: made, day, scopes, ...(collapsed ? { note: "It touched every page, so it is in global." } : {}) };
    },
  }),
  command({
    name: "productChangelog.edit",
    summary: "Changes a change (by the id add gave): its sentence, its type or its day, in every scope it is in.",
    ui: "none: only an agent writes the product change log",
    args: {
      id: { type: "string", required: true, description: "the id of the change" },
      text: { type: "string", description: "the new sentence" },
      type: { type: "string", enum: TYPES, description: "the new type" },
      day: { type: "string", description: "move it to this day, YYYY-MM-DD" },
    },
    returns: "{ id, scopes }",
    async run(ctx, { id, text, type, day }) {
      if (day !== undefined && !isDay(day)) throw new DocumentError('"day" is a calendar day written YYYY-MM-DD.');
      if (day !== undefined && day > today()) throw new DocumentError(`"${day}" is in the future: a change is dated the day it was made (today is ${today()}).`);
      if (text === undefined && type === undefined && day === undefined) throw new DocumentError("Say what changes: text, type or day.");
      const clean = text === undefined ? undefined : checkText(text);
      return store(ctx).edit(data => {
        const touched = [];
        for (const [scope, body] of Object.entries(data.scopes)) {
          for (const [from, items] of Object.entries(body.entries)) {
            const index = items.findIndex(item => item.id === id);
            if (index < 0) continue;
            const [item] = items.splice(index, 1);
            if (clean !== undefined) item.text = clean;
            if (type !== undefined) item.type = type;
            if (!items.length) delete body.entries[from];
            (body.entries[day ?? from] ??= []).push(item);
            touched.push(scope);
          }
        }
        if (!touched.length) throw new DocumentError(`There is no change with the id "${id}". productChangelog.get lists them.`);
        return { id, scopes: touched };
      });
    },
  }),
  command({
    name: "productChangelog.remove",
    summary: "Removes a change (by its id) from every scope it is in.",
    ui: "none: only an agent writes the product change log",
    args: { id: { type: "string", required: true, description: "the id of the change" } },
    returns: "{ id, scopes }",
    async run(ctx, { id }) {
      return store(ctx).edit(data => {
        const touched = [];
        for (const [scope, body] of Object.entries(data.scopes)) {
          for (const [day, items] of Object.entries(body.entries)) {
            const kept = items.filter(item => item.id !== id);
            if (kept.length === items.length) continue;
            touched.push(scope);
            if (kept.length) body.entries[day] = kept; else delete body.entries[day];
          }
          if (!Object.keys(body.entries).length) delete data.scopes[scope];
        }
        if (!touched.length) throw new DocumentError(`There is no change with the id "${id}". productChangelog.get lists them.`);
        return { id, scopes: touched };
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
        ...(lost ? { warning: `The commit ${data.reviewedThrough.slice(0, 7)} the log was reviewed through is not in this history any more (a rebase or a squash), so every commit is listed again. Before writing, run productChangelog.list and look at the days already written, and do not repeat changes that are there.` } : {}),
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
