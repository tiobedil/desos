// The logic of the Product change log, with no DOM and no Node: how a day is written, the calendar, which changes a search, a
// page and a range of days keep, where the searched words are, the order of pages and states, and what is new for a person.
// The app (home/changelog-app.js) and the productChangelog.* commands share it.
import { cleanTree, kidsOf } from './folder-tree.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const parts = day => { const [year, month, date] = day.split('-').map(Number); return { year, month, date, weekday: new Date(Date.UTC(year, month - 1, date)).getUTCDay() }; };

/** "17 Dec 2026". */
export const shortDay = day => { const { year, month, date } = parts(day); return `${date} ${MONTHS[month - 1].slice(0, 3)} ${year}`; };
/** "Thursday, 17 December 2026". */
export const longDay = day => { const { year, month, date, weekday } = parts(day); return `${WEEKDAYS[weekday]}, ${date} ${MONTHS[month - 1]} ${year}`; };

/** The days that fall in a range { from, to } (both ends included, YYYY-MM-DD); all of them when there is no range. */
export const daysInRange = (days, range) => range ? days.filter(entry => entry.day >= range.from && entry.day <= range.to) : days;

/** What the date field says: "All days", "17 Dec 2026", or "10 Dec – 17 Dec 2026". */
export function rangeLabel(range) {
  if (!range) return 'All days';
  if (range.from === range.to) return shortDay(range.from);
  const same = range.from.slice(0, 4) === range.to.slice(0, 4);
  return `${same ? shortDay(range.from).replace(/ \d{4}$/, '') : shortDay(range.from)} – ${shortDay(range.to)}`;
}

/** The whole range with both years, for a tooltip when the field is too narrow: "8 Nov 2026 – 18 Dec 2026". */
export const rangeFull = range => !range ? 'All days' : range.from === range.to ? shortDay(range.from) : `${shortDay(range.from)} – ${shortDay(range.to)}`;

/**
 * What a click on a day does to the chosen range: the first click chooses that day alone, a click on another day makes the range
 * between the two (either order), and a click after a range starts again from that day. A click on the only chosen day lets it go.
 */
export function pickDay(range, day) {
  if (!range || range.from !== range.to) return { from: day, to: day };
  if (range.from === day) return null;
  return day < range.from ? { from: day, to: range.from } : { from: range.from, to: day };
}

const pad = value => String(value).padStart(2, '0');
const iso = date => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
const dateOf = day => { const { year, month, date } = parts(day); return new Date(Date.UTC(year, month - 1, date)); };
/** The day `by` days after `day` (before when negative). */
export const addDays = (day, by) => { const date = dateOf(day); date.setUTCDate(date.getUTCDate() + by); return iso(date); };
/** The first day of the month `by` months after the one `day` is in. */
export const addMonths = (day, by) => { const { year, month } = parts(day); return iso(new Date(Date.UTC(year, month - 1 + by, 1))); };
export const monthStart = day => `${day.slice(0, 7)}-01`;
/** "December 2026". */
export const monthLabel = day => { const { year, month } = parts(day); return `${MONTHS[month - 1]} ${year}`; };
/** Today in this computer's time zone, as YYYY-MM-DD. */
export const localToday = (now = new Date()) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
/** `day` held inside [min, max] (YYYY-MM-DD, compared as text). */
export const clampDay = (day, min, max) => day < min ? min : day > max ? max : day;

/** The weeks of the month `day` is in, Monday first: [[day | null, ... 7]]. */
export function monthGrid(day) {
  const { year, month } = parts(day);
  const lead = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: count }, (_, index) => `${year}-${pad(month)}-${pad(index + 1)}`)];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, row) => cells.slice(row * 7, row * 7 + 7));
}

// ---- Words ----
/** Every place the words occur in a text, left to right: [{ start, end }]. Not case sensitive; an empty search has none. */
export function textPlaces(text, query) {
  const needle = String(query ?? '').trim().toLowerCase(), out = [];
  if (!needle) return out;
  const hay = String(text).toLowerCase();
  for (let at = hay.indexOf(needle); at !== -1; at = hay.indexOf(needle, at + needle.length)) out.push({ start: at, end: at + needle.length });
  return out;
}
export const holds = (text, query) => textPlaces(text, query).length > 0;

/** A text cut into [{ text, mark? }] around the given places, each place { start, end }. */
export function highlight(text, places) {
  const out = [];
  let at = 0;
  for (const place of [...places].sort((a, b) => a.start - b.start)) {
    if (place.start < at) continue;
    if (place.start > at) out.push({ text: text.slice(at, place.start) });
    out.push({ text: text.slice(place.start, place.end), mark: true });
    at = place.end;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

// ---- Which changes show ----
// A change is { id, day, type, title, detail?, pages? }: `pages` holds page ids and "<page>/<state>"; none is the whole product.
export const isState = id => id.includes('/');
export const pageOf = id => id.split('/')[0];

/** True when the title, the detail or the name of one of its pages holds the words (all changes when there are none). */
export const changeMatches = (change, query, names = {}) => !String(query ?? '').trim()
  || [change.title, change.detail ?? '', ...(change.pages ?? []).map(id => names[id] ?? id)].some(text => holds(text, query));

/** True when the change touched `page`: its own and its states' for a page, the state alone for "<page>/<state>". No page: all. */
export const changeTouches = (change, page) => !page || (change.pages ?? []).some(id => isState(page) ? id === page : pageOf(id) === page);

/** The changes a search, a page and a range of days { from, to } keep, in the order given. */
export const filterChanges = (changes, { query, page, range, names } = {}) =>
  daysInRange(changes, range).filter(change => changeTouches(change, page) && changeMatches(change, query, names));

/** Changes (newest day first) cut into days: [[day, changes]]. */
export const byDay = changes => [...changes.reduce((days, change) => days.set(change.day, [...(days.get(change.day) ?? []), change]), new Map())];

/** Newest day first and, inside a day, the last written first. `changes` come oldest first, as the file holds them. */
export const newestFirst = changes => [...changes].reverse().sort((a, b) => b.day.localeCompare(a.day));

// ---- The order of pages ----
/**
 * The pages and states in the order of the Page Manager: Production, then Prototypes, folders unfolded, each page followed by
 * its states. pages: [{ id, kind }], states: [{ page, name }], trees: the page folders by name. Returns ids ("<page>/<state>"
 * for a state).
 */
export function pageOrder(pages = [], states = [], trees = {}) {
  const flat = (tree, items) => {
    const out = [], walk = at => { for (const kid of kidsOf(tree, items, at)) { if (kid.kind === 'folder') walk(kid.path); else out.push(kid.item.id); } };
    walk('');
    return out;
  };
  const listed = [...new Set([...['production', 'prototype'].flatMap(kind => flat(cleanTree(trees[kind]), pages.filter(page => page.kind === kind).map(page => ({ id: page.id })))), ...pages.map(page => page.id)])];
  return listed.flatMap(page => [page, ...flat(cleanTree(trees[`states:${page}`]), states.filter(state => state.page === page).map(state => ({ id: state.name }))).map(name => `${page}/${name}`)]);
}
/** Ids in that order; one that is not there (a removed page) comes last. */
export const inOrder = (ids, order) => {
  const rank = new Map(order.map((id, index) => [id, index])), of = id => rank.get(id) ?? order.length;
  return [...ids].sort((a, b) => of(a) - of(b));
};

/**
 * The chips of one change: the ids in the order shown (those the search found first, so they are seen) and how many are shown
 * by name; the rest are behind "+N". One left over is shown as itself: "+1" would take the same room and say less.
 */
export function chipPlan(ids, query, names = {}, max = 3) {
  const found = id => holds(names[id] ?? id, query);
  const ordered = [...ids].sort((a, b) => found(b) - found(a));
  return { ids: ordered, shown: ordered.length > max + 1 ? max : ordered.length };
}

// ---- What is new for a person ----
/**
 * The changes this person has not seen: those whose id is not in the record { day, ids } kept when the log was last closed.
 * Ids, not days: the log only has days, so a change written later the same day would be missed. No record marks nothing.
 */
export function unseenIds(changes, seen) {
  if (!seen) return new Set();
  const known = new Set(seen.ids);
  return new Set(changes.filter(change => !known.has(change.id)).map(change => change.id));
}
/** The number on the dock icon: past 99 it only says there are more. */
export const badgeText = count => count > 99 ? '99+' : String(count);
