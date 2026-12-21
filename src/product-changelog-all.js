// The "All changes" list of the product change log, as a pure function (no file, no Node): the command productChangelog.all runs it
// on the file's data, and a prototype page of the browser runs it on made-up data.
import { cleanTree, kidsOf } from "../client/folder-tree.js";
import { matchRange } from "../client/ui/spotlight-model.js";
import { GLOBAL, pageScope, stateScope, parseScope } from "./product-changelog-scope.js";

const itemOut = item => ({ id: item.id, type: item.type, text: item.text, ...(item.commit ? { commit: item.commit } : {}) });

/**
 * Every change of the product, day by day: the "All changes" list. A day holds the global changes first, then each page that has
 * some, in the order of the Page Manager (Production, then Prototypes, folders unfolded; a removed page last). Inside a page come
 * the changes of the page itself, then its states in the order of the page's states. A change written into several pages is in
 * each of them, and counted in each.
 *
 * `query` keeps the pages and states whose name matches (letters in order, as every search of the home screen). A page that
 * matches keeps its own changes, and only those of its states that match too. A state that matches keeps its page around it,
 * with the state alone. `from`/`to` (YYYY-MM-DD, both included) and `before` (only days earlier than it) narrow the days, and
 * `limit` caps how many come back.
 *
 * pages: [{ id, title, kind }], states: [{ page, name, title }], trees: the page folders by name ("production", "prototype",
 * "states:<page>"). Returns { days: [{ day, count, groups }], dates, more, changes }: `dates` are all days that hold something for
 * the query (newest first, for the calendar), `more` says whether days remain after the ones returned, and `changes` counts every
 * change of the days in range. A group is { scope, kind: "global" | "page", page, title, gone, items, states: [{ scope, name,
 * title, gone, items }] }.
 */
export function allChanges(data, { pages = [], states = [], trees = {}, query = "", from, to, before, limit = 10 } = {}) {
  const needle = String(query ?? "").trim();
  const pageById = new Map(pages.map(page => [page.id, page]));
  const stateAt = new Map(states.map(state => [stateScope(state.page, state.name), state]));
  const flat = (tree, items) => {
    const out = [], walk = at => { for (const kid of kidsOf(tree, items, at)) { if (kid.kind === "folder") walk(kid.path); else out.push(kid.item.id); } };
    walk("");
    return out;
  };
  const pageRank = new Map();
  for (const kind of ["production", "prototype"]) for (const key of flat(cleanTree(trees[kind]), pages.filter(page => page.kind === kind).map(page => ({ id: page.id })))) pageRank.set(key, pageRank.size);
  for (const page of pages) if (!pageRank.has(page.id)) pageRank.set(page.id, pageRank.size);
  const stateRanks = new Map();
  const stateRank = (page, name) => {
    if (!stateRanks.has(page)) {
      const order = flat(cleanTree(trees[`states:${page}`]), states.filter(state => state.page === page).map(state => ({ id: state.name })));
      stateRanks.set(page, new Map(order.map((key, index) => [key, index])));
    }
    return stateRanks.get(page).get(name) ?? 1e9;
  };
  const pageTitle = id => pageById.get(id)?.title ?? data.scopes[pageScope(id)]?.title ?? id;
  const stateTitle = (scope, name) => {
    const state = stateAt.get(scope);
    if (state) return state.title ?? state.name;
    const kept = data.scopes[scope]?.title ?? "";
    return kept.includes(" / ") ? kept.slice(kept.lastIndexOf(" / ") + 3) : name;
  };
  const matches = title => !needle || Boolean(matchRange(title, needle));

  const byDay = new Map();
  for (const [scope, body] of Object.entries(data.scopes)) {
    const parsed = parseScope(scope);
    for (const [day, list] of Object.entries(body.entries)) {
      const groups = byDay.get(day) ?? new Map();
      byDay.set(day, groups);
      if (parsed.kind === "global") { groups.set(GLOBAL, { scope: GLOBAL, kind: "global", page: null, title: "Global", gone: false, items: list.map(itemOut), states: [] }); continue; }
      const group = groups.get(parsed.page) ?? { scope: pageScope(parsed.page), kind: "page", page: parsed.page, title: pageTitle(parsed.page), gone: !pageById.has(parsed.page), items: [], states: [] };
      groups.set(parsed.page, group);
      if (parsed.kind === "page") group.items = list.map(itemOut);
      else group.states.push({ scope, name: parsed.name, title: stateTitle(scope, parsed.name), gone: !stateAt.has(scope), items: list.map(itemOut) });
    }
  }

  const rankOf = group => group.kind === "global" ? -1 : group.gone ? 1e9 : pageRank.get(group.page);
  const days = [];
  for (const [day, groups] of byDay) {
    const shown = [];
    for (const group of groups.values()) {
      const items = matches(group.title) ? group.items : [];
      const kept = group.states.filter(state => matches(state.title)).sort((a, b) => stateRank(group.page, a.name) - stateRank(group.page, b.name) || a.title.localeCompare(b.title));
      if (items.length || kept.length) shown.push({ ...group, items, states: kept });
    }
    if (!shown.length) continue;
    shown.sort((a, b) => rankOf(a) - rankOf(b) || a.title.localeCompare(b.title));
    const count = shown.reduce((sum, group) => sum + group.items.length + group.states.reduce((all, state) => all + state.items.length, 0), 0);
    days.push({ day, count, groups: shown });
  }
  days.sort((a, b) => b.day.localeCompare(a.day));
  const inRange = days.filter(entry => (!from || entry.day >= from) && (!to || entry.day <= to));
  const older = inRange.filter(entry => !before || entry.day < before), cap = Math.max(1, limit);
  return { days: older.slice(0, cap), dates: days.map(entry => entry.day), more: older.length > cap, changes: inRange.reduce((sum, entry) => sum + entry.count, 0) };
}
