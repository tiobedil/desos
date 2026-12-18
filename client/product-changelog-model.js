// The logic of the Product change log app, with no DOM: how a day is written, which days a search of the day list keeps, and
// where the words typed in the find bar occur in a change log (so Next and Previous can walk through them, like Command-F).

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

/**
 * Every place the words occur in the change log of a scope, in reading order: newest day first, items in their order, then left to
 * right: [{ day, id, start, end }] (`id` the change, `start`/`end` the characters of its text). Not case sensitive; the same
 * words twice in one text are two places. An empty search has none.
 */
export function findMatches(days, query) {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const found = [];
  for (const { day, items } of days) {
    for (const item of items) {
      const text = item.text.toLowerCase();
      for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + needle.length)) found.push({ day, id: item.id, start: at, end: at + needle.length });
    }
  }
  return found;
}

/** A text cut into [{ text, mark? }] around the given places, each place { start, end, current? }; `mark` is 'current' or 'match'. */
export function highlight(text, places) {
  const out = [];
  let at = 0;
  for (const place of [...places].sort((a, b) => a.start - b.start)) {
    if (place.start < at) continue;
    if (place.start > at) out.push({ text: text.slice(at, place.start) });
    out.push({ text: text.slice(place.start, place.end), mark: place.current ? 'current' : 'match' });
    at = place.end;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

/** The next index in a loop of `count` places (or the one before); -1 when there are none. */
export const stepMatch = (index, count, direction) => count ? (index + (direction < 0 ? -1 : 1) + count) % count : -1;

/** What a row of the file list says about a scope: "3 changes · latest 17 Dec 2026"; empty when it has none. */
export function summaryLine(row) {
  if (!row || !row.changes) return '';
  return `${row.changes} ${row.changes === 1 ? 'change' : 'changes'} · latest ${shortDay(row.latest)}`;
}

/** What a folder row says: the changes of every page and state inside it, "5 changes"; empty when there are none. */
export const folderLine = total => total ? `${total} ${total === 1 ? 'change' : 'changes'}` : '';
