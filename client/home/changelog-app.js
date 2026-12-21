// The Product change log app of the home screen: what changed in the product the project builds, kept for each page, for each
// state of a page, and for the product as a whole (global). It is read only: only an agent writes it (desos skill product-changelog).
//
// ChangelogApp is a file window that lists the pages the way the Page Manager does (same folders, same order, same states) with
// how much each has to tell. Opening one opens a window of its own, ChangelogViewer: the days on the left (newest first, with a
// search of days) and the changes of the chosen day on the right, with a find bar that walks through the words it finds.
// Above the pages, "All changes" (changelog-all.js) lists every change of the product by day, page and state.
import { call, ApiError, API } from '../canvas-api.js';
import { h, Button, Input, CopyButton } from '../ui/index.js';
import { DateRange } from './date-range.js';
import { emptyTree, cleanTree, folderOf } from '../folder-tree.js';
import { NO_RESULTS } from '../ui/spotlight-model.js';
import { groupByType, labels } from '../changelog.js';
import { daysInRange, findMatches, highlight, stepMatch, longDay, shortDay, summaryLine, folderLine } from '../product-changelog-model.js';
import { FileBrowser } from './files.js';
import { AllChanges } from './changelog-all.js';

const SPACES = [
  { id: 'all', label: 'All changes', icon: 'changelog', divider: true },
  { id: 'global', label: 'Global', icon: 'package' },
  { id: 'production', label: 'Production', icon: 'global' },
  { id: 'prototype', label: 'Prototypes', icon: 'flask' },
  { id: 'deleted', label: 'Deleted pages', icon: 'trash' },
];
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
/** What the person pastes into their agent to fill the log from the git history (the procedure itself is the skill's). */
export const fillPrompt = behind => `Write the product change log of this project from its git history${behind ? ` (${behind} commits are not in it yet)` : ''}.

1. Run npx desos skill product-changelog and follow it step by step. It is mandatory.
2. Work in batches with productChangelog.commits, productChangelog.add and productChangelog.review until productChangelog.list shows behind: 0. Do not stop halfway.
3. Write only what a user of the product would notice, as one short sentence from the user's side. Put each change in the pages and states it touched (global only when it touched every page), on the day of its commit.
4. Do not edit dev/canvas/product-changelog.json by hand.
5. When it is done, tell me how many entries you wrote, in how many pages, and anything you were unsure of.`;

/**
 * Scrolls `box` (and only `box`) so `node` shows: centred, or by the least that brings it in. Element.scrollIntoView also scrolls every
 * ancestor, and a window's body (overflow hidden) would slide up under its title bar.
 */
function reveal(box, node, { center = false } = {}) {
  if (!node) return;
  const outer = box.getBoundingClientRect(), inner = node.getBoundingClientRect();
  const above = inner.top - outer.top, below = inner.bottom - outer.bottom;
  if (center) box.scrollTop += above - (outer.height - inner.height) / 2;
  else if (above < 0) box.scrollTop += above;
  else if (below > 0) box.scrollTop += below;
}

/** The scope of a page and of a state in the change log's file. */
export const pageScope = id => `page:${id}`;

export function ChangelogApp({ say, storageKey, run, openLog }) {
  let data = { pages: [], states: [], trees: {}, warnings: [], log: { scopes: [], behind: null, reviewedThrough: null } }, connected = true, loaded = false;
  const rows = () => new Map(data.log.scopes.map(row => [row.scope, row]));
  const pageOf = space => space.startsWith('states:') ? data.pages.find(page => page.id === space.slice('states:'.length)) : null;
  const statesOf = id => data.states.filter(state => state.page === id);
  const treeNamed = name => data.trees[name] ? cleanTree(data.trees[name]) : emptyTree();

  let all = null;
  async function load() {
    all?.invalidate();
    try { data = await call('GET', `${API}/product-changelog`); connected = true; }
    catch (error) {
      if (!(error instanceof ApiError) || !error.unavailable) throw error;
      // A published copy has no change log to read: it comes from the project's own file, through its dev server.
      connected = false;
      data = { ...data, pages: [], states: [], trees: {}, log: { scopes: [], behind: null, reviewedThrough: null } };
    }
    loaded = true;
  }

  const withRow = (item, scope, map = rows()) => ({ ...item, scope, meta: summaryLine(map.get(scope)) });
  const source = {
    start: { space: 'all', folder: '' },
    spaces: SPACES,
    load,
    // "All changes" draws its own list (accordions of days, pages and states) in place of the file list.
    panel: (space, host) => space === 'all' ? (all ??= AllChanges({ host })) : null,
    // The sidebar shows no numbers: how much there is to read is on the rows of each list.
    count: () => '',
    // A search through pages also finds their states, under the page that holds them.
    searchStates: true,
    close() { all?.close(); all = null; },
    // Nothing can be changed here: no folder is made, renamed, moved or deleted. It follows the Page Manager.
    editable: () => false,
    has: space => SPACES.some(item => item.id === space) || Boolean(pageOf(space)),
    spaceOf: space => pageOf(space)?.kind ?? space,
    tree: name => SPACES.some(item => item.id === name) && name !== 'production' && name !== 'prototype' ? emptyTree() : treeNamed(name),
    topName: space => pageOf(space)?.title ?? SPACES.find(item => item.id === space)?.label ?? 'Top level',
    items(space) {
      const map = rows();
      if (space === 'all') return [];
      if (space === 'global') return [withRow({ id: 'global', title: 'Global', icon: 'package' }, 'global', map)];
      if (space === 'deleted') return data.log.scopes.filter(row => row.kind === 'deleted').map(row => withRow({ id: row.scope, title: row.title, icon: 'document' }, row.scope, map));
      const page = pageOf(space);
      if (page) return statesOf(page.id).map(state => withRow({ id: state.id, key: state.name, title: state.title, icon: 'state', thumbnail: state.thumbnail }, state.id, map));
      return data.pages.filter(item => item.kind === space).map(item => {
        const count = statesOf(item.id).length;
        return withRow({ id: item.id, title: item.title, icon: 'document', thumbnail: item.thumbnail, page: item,
          ...(count ? { badge: { icon: 'state', text: String(count), tooltip: `${plural(count, 'state')}: right-click to see them` } } : {}) }, pageScope(item.id), map);
      });
    },
    /** A folder says how many changes all the pages and states inside it hold, folders within folders included. */
    folderMeta(entry, space) {
      const map = rows(), tree = treeNamed(space), count = scope => map.get(scope)?.changes ?? 0;
      const inside = id => { const at = folderOf(tree, id); return at === entry.path || at.startsWith(`${entry.path}/`); };
      const page = pageOf(space);
      if (page) return folderLine(statesOf(page.id).filter(state => inside(state.id)).reduce((sum, state) => sum + count(state.id), 0));
      return folderLine(data.pages.filter(item => item.kind === space && inside(item.id))
        .reduce((sum, item) => sum + count(pageScope(item.id)) + statesOf(item.id).reduce((all, state) => all + count(state.id), 0), 0));
    },
    /** In a list a page with states unfolds: its states, with their own change logs, right below it. */
    children(item) {
      if (!item.page || !statesOf(item.id).length) return null;
      const space = `states:${item.id}`;
      return { space, tree: treeNamed(space), items: source.items(space) };
    },
    /** Production / Auth / Login: in a page's states, the path to the page comes first. */
    crumbs(place) {
      const page = pageOf(place.space);
      const kind = page ? page.kind : place.space;
      const top = SPACES.find(item => item.id === kind) ?? SPACES[0];
      const out = [{ label: top.label, place: { space: kind, folder: '' } }];
      const add = (space, folder) => { let path = ''; for (const part of folder ? folder.split('/') : []) { path = path ? `${path}/${part}` : part; out.push({ label: part, place: { space, folder: path } }); } };
      if (page) { add(kind, folderOfPage(page.id)); out.push({ label: page.title, place: { space: place.space, folder: '' } }); }
      add(place.space, place.folder);
      return out;
    },
    scope: () => ({ group: 'pageFolder', args: {} }),
    refuseSpace: () => 'The change log lists only; folders are changed in the Page Manager.',
    open(entry) { const owner = entry.item.scope.startsWith('state:') ? data.pages.find(page => entry.item.scope.startsWith(`state:${page.id}/`)) : null; openLog({ scope: entry.item.scope, title: owner ? `${owner.title} / ${entry.item.title}` : entry.item.title, kind: entry.item.scope === 'global' ? 'global' : entry.item.scope.startsWith('state:') ? 'state' : 'page' }); return null; },
    itemMenu(entries) {
      if (entries.length !== 1) return [];
      const [entry] = entries, item = entry.item;
      const withStates = item.page && statesOf(item.id).length > 0;
      return [
        { id: 'open-log', label: 'Open change log', icon: 'document', run: () => source.open(entry) },
        ...(withStates ? [{ id: 'open-states', label: 'Show states', icon: 'state', run: () => browser.go({ space: `states:${item.id}`, folder: '' }) }] : []),
      ];
    },
    notice() {
      if (!connected) return 'The change log is read from your project through its dev server. Open this from localhost to see it.';
      const behind = data.log.behind;
      if (!behind) return null;
      return { text: `${plural(behind, 'commit')} ${behind === 1 ? 'is' : 'are'} not in the change log yet. Ask your agent to write them in.`, action: CopyButton('Copy prompt', fillPrompt(behind)) };
    },
    empty(place, query) {
      if (!loaded) return h('p', {}, 'Loading…');
      if (query.trim()) return [h('strong', {}, NO_RESULTS.title), h('p', {}, NO_RESULTS.text)];
      if (place.space === 'deleted') return [h('strong', {}, 'No deleted pages'), h('p', {}, 'A page that is removed from the project keeps its change log here.')];
      if (pageOf(place.space) || place.folder) return [h('strong', {}, 'This folder is empty'), h('p', {}, 'Folders follow the Page Manager.')];
      return [h('strong', {}, place.space === 'prototype' ? 'No prototypes yet' : 'No pages yet'), h('p', {}, 'Pages come from the project, as in the Page Manager.')];
    },
    version: async () => connected ? (await call('GET', `${API}/product-changelog/version`)).version : 'static',
  };
  // The folder of a page in the Production or Prototype list, so the path to a page's states starts with its folders.
  const folderOfPage = id => { const tree = treeNamed(data.pages.find(page => page.id === id)?.kind ?? 'production'); return tree.place[id] ?? ''; };
  const browser = FileBrowser({ id: 'product-changelog', label: 'Product change log', source, run, say, viewKey: `${storageKey}:product-changelog-view`, defaultView: 'list' });
  return browser;
}

/**
 * One change log in a window of its own. `scope` is "global", "page:<id>" or "state:<page>/<name>"; `title` is what the window and
 * its heading say. Returns { el, toolbar, focus(), refresh(), close() } like the other apps.
 */
export function ChangelogViewer({ scope, title, kind }) {
  let titleSaid = () => {};
  let days = [], day = null, range = null, findQuery = '', current = -1, matches = [], loaded = false, failed = '', version = null, timer = 0;

  // ---- The find bar (in the window's title bar): how many places, and Next and Previous, like Command-F in a browser ----
  const findWrap = Input({ icon: 'search', type: 'search', placeholder: 'Find in this change log', 'aria-label': `Find in the change log of ${title}`, autocomplete: 'off', spellcheck: false });
  const find = findWrap.querySelector('input');
  const count = h('span', { class: 'cl-count', 'aria-live': 'polite' });
  const previous = Button({ variant: 'ghost', icon: 'chevron-up', label: 'Previous result', tooltip: true, shortcut: 'shift+enter', className: 'cl-step' });
  const next = Button({ variant: 'ghost', icon: 'chevron-down', label: 'Next result', tooltip: true, shortcut: 'enter', className: 'cl-step' });
  // The count and the arrows sit left of the search field, and only show while something is typed in it.
  const steps = h('div', { class: 'cl-steps', hidden: true }, count, previous, next);
  const toolbar = h('div', { class: 'fm-toolbar cl-toolbar' }, steps, findWrap);

  // ---- The days on the left, the changes of one day on the right ----
  // The days shown: all of them, or the ones in the range picked on the calendar (the days that have changes carry a dot there).
  const picker = DateRange({ id: `cl-${scope.replace(/[^a-z0-9]+/gi, '-')}`, onChange: value => onRange(value) });
  const list = h('div', { class: 'cl-days', role: 'listbox', 'aria-label': 'Days' });
  const sidebar = h('nav', { class: 'fm-sidebar', 'aria-label': 'Days' }, picker.el, list);
  const content = h('div', { class: 'fm-content cl-content', tabIndex: -1 });
  const el = h('div', { class: 'fm cl', dataset: { sidebar: 'true', kind } }, sidebar, h('div', { class: 'fm-main' }, content));

  // The days on the left: those in the range picked, and, while something is typed in the find bar, only those that contain it.
  const shownDays = () => {
    const inRange = daysInRange(days, range);
    if (!findQuery.trim()) return inRange;
    const hits = new Set(findMatches(inRange, findQuery).map(place => place.day));
    return inRange.filter(entry => hits.has(entry.day));
  };
  const mark = () => matches[current] ?? null;

  function drawDays() {
    const shown = shownDays();
    list.replaceChildren(...(shown.length
      ? shown.map(entry => h('button', { type: 'button', role: 'option', class: 'fm-space cl-day', dataset: { day: entry.day, ...(entry.day === day ? { current: '' } : {}) }, 'aria-selected': String(entry.day === day) },
        h('span', {}, shortDay(entry.day)), h('span', { class: 'fm-space-count' }, String(entry.items.length))))
      : [h('div', { class: 'settings-app-none', role: 'status' }, days.length ? [h('strong', {}, NO_RESULTS.title), h('p', {}, findQuery.trim() ? 'No day has these words.' : 'No change log in these days.')] : [h('p', {}, 'No days yet.')])]));
  }

  const itemNode = (item, places) => {
    const text = h('span', { class: 'cl-text' }, ...highlight(item.text, places).map(part => part.mark ? h('mark', { class: 'cl-mark', dataset: { mark: part.mark } }, part.text) : part.text));
    return h('li', { dataset: { id: item.id } }, text);
  };
  function drawContent({ scroll = true } = {}) {
    if (!loaded) { content.replaceChildren(h('p', { class: 'cl-note' }, 'Loading…')); return; }
    if (failed) { content.replaceChildren(h('div', { class: 'cl-empty' }, h('strong', {}, 'The change log could not be read'), h('p', {}, failed))); return; }
    if (!days.length) {
      content.replaceChildren(h('div', { class: 'cl-empty' }, h('strong', {}, 'No changes yet'),
        h('p', {}, `Nothing has been written for ${title}. Only an agent writes the change log: it runs \`desos skill product-changelog\` and records what changed from your commits.`)));
      return;
    }
    const entry = days.find(item => item.day === day);
    if (!entry) {
      content.replaceChildren(shownDays().length ? h('p', { class: 'cl-note' }, 'Pick a day on the left.')
        : h('div', { class: 'cl-empty' }, h('strong', {}, NO_RESULTS.title), h('p', {}, findQuery.trim() ? 'No day has these words.' : 'Nothing was written in the days you picked.')));
      return;
    }
    const here = current >= 0 ? matches[current] : null;
    const places = id => matches.map((place, index) => ({ ...place, current: index === current })).filter(place => place.day === entry.day && place.id === id);
    content.replaceChildren(h('section', { class: 'changelog-entry cl-day-section' },
      h('h3', {}, h('time', { dateTime: entry.day }, longDay(entry.day))),
      ...groupByType(entry.items).map(([type, items]) => h('div', { class: 'changelog-group' },
        h('h4', {}, labels[type] ?? type),
        h('ul', { class: 'changelog-items' }, ...items.map(item => itemNode(item, places(item.id))))))));
    if (scroll && here) reveal(content, content.querySelector('mark[data-mark="current"]'), { center: true });
    else if (scroll) content.scrollTop = 0;
  }
  function drawCount() {
    const query = findQuery.trim();
    steps.hidden = !query;
    count.textContent = `${matches.length ? current + 1 : 0}/${matches.length}`;
    count.dataset.empty = String(Boolean(query) && !matches.length);
    previous.disabled = next.disabled = matches.length < 2;
  }
  function draw() { drawDays(); drawContent(); drawCount(); }

  function pickDay(value, { scroll = true } = {}) { day = value; drawDays(); drawContent({ scroll }); reveal(list, list.querySelector('[data-current]')); }
  function search() {
    matches = findMatches(daysInRange(days, range), findQuery);
    // The first place to show is the first one of the day on screen (in the order it is read); when that day has none, the first of the topmost day left.
    const first = matches.findIndex(place => place.day === day);
    current = matches.length ? Math.max(first, 0) : -1;
    if (current >= 0 && matches[current].day !== day) day = matches[current].day;
    else if (findQuery.trim() && !matches.length) day = null;
    else if (day === null || !shownDays().some(entry => entry.day === day)) day = shownDays()[0]?.day ?? null;
    draw();
  }
  // A day picked on the left puts the selection on the first result of that day.
  function selectDay(value) {
    const first = matches.findIndex(place => place.day === value);
    if (first >= 0) current = first;
    pickDay(value);
    drawCount();
  }
  function step(direction) {
    if (matches.length < 1) return;
    current = stepMatch(current, matches.length, direction);
    const place = matches[current];
    if (place.day !== day) { day = place.day; drawDays(); }
    drawContent();
    drawCount();
    reveal(list, list.querySelector('[data-current]'));
  }

  async function refresh() {
    try {
      const found = await call('GET', `${API}/product-changelog/${encodeURIComponent(scope)}`);
      days = (found.days ?? []).map(entry => ({ ...entry, items: groupByType(entry.items).flatMap(([, group]) => group) })); failed = ''; picker.setDays(days);
      if (found.title && found.title !== title) { title = found.title; titleSaid(title); }
    } catch (error) { failed = error instanceof ApiError && error.unavailable ? 'The change log is read from your project through its dev server. Open this from localhost to see it.' : error.message; days = []; }
    loaded = true;
    // With nothing written there is nothing to filter or find.
    find.disabled = !days.length; picker.disable(!days.length);
    if (!shownDays().some(entry => entry.day === day)) day = shownDays()[0]?.day ?? null;
    if (findQuery.trim()) { const here = mark(); matches = findMatches(shownDays(), findQuery); current = matches.length ? Math.max(0, here ? matches.findIndex(place => place.id === here.id && place.start === here.start) : 0) : -1; }
    draw();
  }
  // The window looks again every few seconds while it is open, so what an agent just wrote shows without closing it.
  async function look() {
    try {
      const next = (await call('GET', `${API}/product-changelog/version`)).version;
      if (version !== null && next !== version) await refresh();
      version = next;
    } catch { /* the next look tries again */ }
  }

  list.addEventListener('click', event => { const button = event.target.closest('.cl-day'); if (button) selectDay(button.dataset.day); });
  list.addEventListener('keydown', event => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const shown = shownDays(), index = shown.findIndex(entry => entry.day === day);
    const target = shown[Math.max(0, Math.min(shown.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))];
    if (target) { event.preventDefault(); selectDay(target.day); list.querySelector('[data-current]')?.focus({ preventScroll: true }); }
  });
  // The days picked narrow the list, the words found, and what is shown: the topmost day left opens (nothing when none is left).
  function onRange(value) {
    range = value;
    const shown = shownDays();
    if (!shown.some(entry => entry.day === day) && (range || day === null)) day = shown[0]?.day ?? null;
    search();
  }
  find.addEventListener('input', () => { findQuery = find.value; search(); });
  find.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); step(event.shiftKey ? -1 : 1); }
    else if (event.key === 'Escape' && find.value) { event.preventDefault(); event.stopPropagation(); find.value = ''; findQuery = ''; search(); }
  });
  previous.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));
  // Command-F finds in this change log (the window's own find bar, not the browser's).
  const onKey = event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') { event.preventDefault(); find.focus(); find.select(); }
    else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'g') { event.preventDefault(); step(event.shiftKey ? -1 : 1); }
  };
  // A window that starts to move or resize takes the calendar with it: it closes at once.
  const onMove = event => { if (event.target.contains(el)) picker.hide(); };
  document.addEventListener('windowmove', onMove);
  el.addEventListener('keydown', onKey);
  toolbar.addEventListener('keydown', onKey);

  draw();
  refresh().then(look);
  timer = setInterval(() => { if (!document.hidden) look(); }, 4000);
  return {
    el, toolbar,
    focus() { (list.querySelector('[data-current]') ?? picker.el.querySelector('button')).focus({ preventScroll: true }); },
    refresh,
    onTitle(callback) { titleSaid = callback; },
    close() { clearInterval(timer); document.removeEventListener('windowmove', onMove); picker.close(); },
    get day() { return day; },
  };
}
