// "All changes" of the Product change log: every change of the product on one list, as accordions. The first level is a day, the
// second a page (Global first, then the pages as the Page Manager lists them), the third a state of that page. A change written into
// several pages shows in each of them. Days come ten at a time: the next ten load when the list is scrolled to its end. The date
// field above the list (the same one a single change log has) and the search of the window look through every day, not only
// the ones loaded: the server does the narrowing (GET /desos/api/product-changelog/all, command productChangelog.all).
//
// AllChanges({ host }) returns { el, toolbar, show(), hide(), search(query), invalidate(), focus(), close() }. `toolbar` is the date field:
// the window puts it in its title bar, left of the search field, while this list is shown. `host.status(text)` takes the line for
// the window's status bar. The window it sits in is client/home/files.js, which draws it in place of its file list.
import { call, ApiError, API } from '../canvas-api.js';
import { h, Icon, Chevron } from '../ui/index.js';
import { marked } from '../ui/spotlight.js';
import { matchRange, NO_RESULTS } from '../ui/spotlight-model.js';
import { groupByType, labels } from '../changelog.js';
import { daysInRange, longDay } from '../product-changelog-model.js';
import { DateRange } from './date-range.js';

const DAYS_PER_LOAD = 10;
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

export function AllChanges({ host }) {
  let days = [], dates = [], more = false, changes = 0, range = null, query = '', loaded = false, failed = '', loading = false;
  let token = 0, dirty = false, visible = false, timer = 0, observer = null;
  // What is unfolded stays unfolded while days are added and while what an agent writes arrives; a new range or new words fold it all.
  const opened = new Set();

  const picker = DateRange({ id: 'cl-all', onChange: value => { range = value; reload(); } });
  const list = h('div', { class: 'ca-list' });
  const note = h('div', { class: 'ca-note', role: 'status' });
  const sentinel = h('div', { class: 'ca-sentinel', 'aria-hidden': 'true' });
  const el = h('div', { class: 'ca', hidden: true }, list, note, sentinel);

  // ---- Drawing ----
  const mark = title => query.trim() ? marked(title, matchRange(title, query)) : [title];
  /** One accordion row and what it holds; what it holds is only made when it is opened. */
  function accordion({ key, level, day, icon, title, tag, count, build }) {
    const open = opened.has(key);
    const head = h('button', { type: 'button', class: 'ca-head', dataset: { level: String(level) }, 'aria-expanded': String(open) },
      Chevron(), ...(icon ? [Icon(icon)] : []),
      h('span', { class: 'ca-title' }, ...(level === 1 ? [title] : mark(title))),
      ...(tag ? [h('span', { class: 'ca-tag' }, tag)] : []),
      h('span', { class: 'ca-count', 'aria-label': plural(count, 'change') }, String(count)));
    const body = h('div', { class: 'ca-body', hidden: !open });
    const fill = () => { if (!body.firstChild) body.append(...build()); };
    if (open) fill();
    head.addEventListener('click', () => {
      const now = head.getAttribute('aria-expanded') !== 'true';
      head.setAttribute('aria-expanded', String(now)); body.hidden = !now;
      if (now) { opened.add(key); fill(); } else opened.delete(key);
    });
    return h('section', { class: 'ca-node', dataset: { level: String(level), ...(day ? { day } : {}) } }, head, body);
  }
  const changeList = items => groupByType(items).map(([type, group]) => h('div', { class: 'changelog-group' },
    h('h4', {}, labels[type] ?? type), h('ul', { class: 'changelog-items' }, ...group.map(item => h('li', { dataset: { id: item.id } }, item.text)))));
  const total = group => group.items.length + group.states.reduce((sum, state) => sum + state.items.length, 0);
  const dayNode = entry => accordion({
    key: entry.day, level: 1, day: entry.day, title: longDay(entry.day), count: entry.count,
    build: () => entry.groups.map(group => accordion({
      key: `${entry.day}|${group.scope}`, level: 2, icon: group.kind === 'global' ? 'package' : 'document', title: group.title, tag: group.gone ? 'Deleted' : '', count: total(group),
      build: () => [...changeList(group.items), ...group.states.map(state => accordion({
        key: `${entry.day}|${state.scope}`, level: 3, icon: 'state', title: state.title, tag: state.gone ? 'Deleted' : '', count: state.items.length,
        build: () => changeList(state.items),
      }))],
    })),
  });
  // While words are searched, the rows that hold a match open by themselves: the day, and a page that holds a state that matched.
  // (The page or state that matched is the row with the marked name; what it holds are its changes, so it stays folded.)
  function openMatches(entries) {
    if (!query.trim()) return;
    for (const entry of entries) {
      opened.add(entry.day);
      for (const group of entry.groups) if (group.states.length) opened.add(`${entry.day}|${group.scope}`);
    }
  }
  const filtered = () => Boolean(range) || Boolean(query.trim());
  function drawNote() {
    note.replaceChildren();
    if (!loaded) note.append(h('p', {}, 'Loading…'));
    else if (failed) note.append(h('strong', {}, 'The change log could not be read'), h('p', {}, failed));
    else if (!days.length && !dates.length && !filtered()) note.append(h('strong', {}, 'No changes yet'), h('p', {}, 'Only an agent writes the change log: it runs `desos skill product-changelog` and records what changed from your commits.'));
    else if (!days.length) note.append(h('strong', {}, NO_RESULTS.title), h('p', {}, query.trim() ? 'No page or state has this name in these days.' : 'Nothing was written in the days you picked.'));
    else if (loading) note.append(h('p', {}, 'Loading…'));
    note.dataset.shown = String(note.childElementCount > 0);
  }
  function drawStatus() {
    if (!loaded || failed) { host.status(''); return; }
    const inRange = daysInRange(dates.map(day => ({ day })), range).length;
    host.status(inRange ? `${plural(inRange, 'day')} · ${plural(changes, 'change')}` : '0 days');
  }
  function drawBar() {
    picker.setDays(dates.map(day => ({ day })));
    // With nothing written, and nothing narrowing it, there is nothing to choose from.
    picker.disable(!dates.length && !range);
  }
  function drawAll() { list.replaceChildren(...days.map(dayNode)); drawNote(); drawStatus(); drawBar(); watch(); }

  // ---- Loading: ten days, and ten more when the end of the list comes into view ----
  const asked = (before, limit) => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (before) params.set('before', before);
    if (range) { params.set('from', range.from); params.set('to', range.to); }
    if (query.trim()) params.set('query', query.trim());
    return call('GET', `${API}/product-changelog/all?${params}`);
  };
  function fail(error) {
    failed = error instanceof ApiError && error.unavailable ? 'The change log is read from your project through its dev server. Open this from localhost to see it.' : error.message;
    days = []; dates = []; more = false; changes = 0;
  }
  /** Start again from the newest day. `keep` loads as many days as are shown now (a refresh), so what is on screen does not jump back to ten. */
  async function reload({ keep = false } = {}) {
    const mine = ++token, limit = keep ? Math.max(DAYS_PER_LOAD, days.length) : DAYS_PER_LOAD;
    dirty = false; loading = true;
    // A new range or new words are a new list: everything is folded again. A refresh (keep) leaves the rows as the person left them.
    if (!keep) opened.clear();
    // What is on screen stays until the new days arrive: the list never goes blank while a search or a range is looked up.
    if (!loaded) drawNote();
    try {
      const found = await asked(null, limit);
      if (mine !== token) return;
      days = found.days; dates = found.dates; more = found.more; changes = found.changes; failed = '';
      if (!keep) openMatches(days);
    } catch (error) { if (mine !== token) return; fail(error); }
    loaded = true; loading = false;
    drawAll();
  }
  async function loadMore() {
    if (!more || loading || !loaded || failed || !days.length) return;
    const mine = token;
    loading = true; drawNote();
    try {
      const found = await asked(days.at(-1).day, DAYS_PER_LOAD);
      if (mine !== token) return;
      openMatches(found.days);
      list.append(...found.days.map(dayNode));
      days = [...days, ...found.days]; dates = found.dates; more = found.more; changes = found.changes;
    } catch (error) { if (mine !== token) return; fail(error); list.replaceChildren(); }
    loading = false;
    drawNote(); drawStatus(); drawBar(); watch();
  }
  // The end of the list: when it is in view and there are more days, they load. It looks again after each load, so a list
  // that is still shorter than the window keeps loading until it fills it.
  function watch() {
    observer?.disconnect();
    const root = el.closest('.fm-content');
    if (!root || !visible || !more) return;
    observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) loadMore(); }, { root, rootMargin: '0px 0px 160px 0px' });
    observer.observe(sentinel);
  }
  // Up and Down walk through the rows that show, Home and End go to the first and the last.
  el.addEventListener('keydown', event => {
    const head = event.target.closest?.('.ca-head');
    if (!head || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const rows = [...el.querySelectorAll('.ca-head')].filter(row => !row.closest('[hidden]'));
    const at = rows.indexOf(head);
    const target = { ArrowDown: rows[at + 1], ArrowUp: rows[at - 1], Home: rows[0], End: rows.at(-1) }[event.key];
    event.preventDefault();
    target?.focus({ preventScroll: false });
  });
  // A window that starts to move or resize takes the calendar with it: it closes at once.
  const onMove = event => { if (event.target.contains(el)) picker.hide(); };
  document.addEventListener('windowmove', onMove);

  return {
    el, toolbar: picker.el,
    show() {
      visible = true; el.hidden = false;
      if (!loaded && !loading) reload(); else if (dirty) reload({ keep: true });
      drawStatus(); watch();
    },
    hide() { visible = false; el.hidden = true; observer?.disconnect(); picker.hide(); },
    /** The words in the window's search: the days are looked through again, all of them. */
    search(next) {
      if (next === query) return;
      query = next;
      clearTimeout(timer);
      timer = setTimeout(() => reload(), query.trim() ? 160 : 0);
    },
    /** What an agent wrote (or a page or state that changed): look again, now if it is on screen, otherwise when it comes back. */
    invalidate() { if (visible && loaded) reload({ keep: true }); else dirty = true; },
    focus() { (list.querySelector('.ca-head') ?? picker.el.querySelector('button')).focus({ preventScroll: true }); },
    close() { clearTimeout(timer); observer?.disconnect(); document.removeEventListener('windowmove', onMove); picker.close(); },
  };
}
