// The logic of the Product change log app, with no DOM: how a day is written, which days a search of the day list keeps, and
// where the words typed in the find bar occur in a change log (so Next and Previous can walk through them, like Command-F).

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const parts = day => { const [year, month, date] = day.split('-').map(Number); return { year, month, date, weekday: new Date(Date.UTC(year, month - 1, date)).getUTCDay() }; };

/** "17 Dec 2026". */
export const shortDay = day => { const { year, month, date } = parts(day); return `${date} ${MONTHS[month - 1].slice(0, 3)} ${year}`; };
/** "Thursday, 17 December 2026". */
export const longDay = day => { const { year, month, date, weekday } = parts(day); return `${WEEKDAYS[weekday]}, ${date} ${MONTHS[month - 1]} ${year}`; };

/** Every way a person might write the day they look for, as one lowercase string to search. */
const dayWords = day => `${day} ${shortDay(day)} ${longDay(day)} ${day.slice(5)} ${day.slice(8)}/${day.slice(5, 7)}`.toLowerCase();

/** The days that fit what was typed in the day search (all of them when it is empty): "dec", "2026-12", "17 dec", "thursday". */
export function filterDays(days, query) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return days;
  return days.filter(entry => { const text = dayWords(entry.day); return words.every(word => text.includes(word)); });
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

/** What a row of the file list says about a scope: "3 changes · latest 17 Dec 2026", or that it has none. */
export function summaryLine(row) {
  if (!row || !row.changes) return 'No changes yet';
  return `${row.changes} ${row.changes === 1 ? 'change' : 'changes'} · latest ${shortDay(row.latest)}`;
}
