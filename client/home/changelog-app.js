// The Product change log app of the home screen: what changed in the product the project builds, as one list, newest day first,
// each change written once with the pages and states it touched. It is read only: only an agent writes it (desos skill
// product-changelog). The window's title bar narrows the list to some days, some words or one page; a page or state chip does the
// same, and "+N" opens everything a change touched. What this person has not seen since the window was last closed has its title
// in the accent colour. Which changes show, and in what order, is product-changelog-model.js.
import { call, ApiError, API } from '../canvas-api.js';
import { h, Icon, Button, Input, SelectField, Menu, menuKeys, CopyButton } from '../ui/index.js';
import { NO_RESULTS } from '../ui/spotlight-model.js';
import { DateRange } from './date-range.js';
import { byDay, chipPlan, filterChanges, highlight, holds, inOrder, isState, localToday, longDay, pageOf, pageOrder, shortDay, textPlaces, unseenIds } from '../product-changelog-model.js';

const TYPES = { new: 'New', improved: 'Improved', fixed: 'Fixed', faster: 'Faster' };
/** How many changes are drawn at first, and added each time the end of the list comes into view: a long log opens at once. */
const ROWS_PER_STEP = 100;
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** What the person pastes into their agent to fill the log from the git history (the procedure itself is the skill's). */
export const fillPrompt = behind => `Write the product change log of this project from its git history${behind ? ` (${behind} commits are not in it yet)` : ''}.

1. Run npx desos skill product-changelog and follow it step by step. It is mandatory.
2. Work in batches with productChangelog.commits, productChangelog.add and productChangelog.review until productChangelog.list shows behind: 0. Do not stop halfway.
3. Write only what a user of the product would notice, from the user's side: a short title and a sentence of detail. Write each change once, with all the pages and states it touched ("all" only when it touched every page), on the day of its commit.
4. Do not edit dev/canvas/product-changelog.json by hand.
5. When it is done, tell me how many changes you wrote, on which pages, and anything you were unsure of.`;

export function ChangelogApp({ storageKey }) {
  // ---- What is shown ----
  let changes = [], names = {}, order = [], pages = [], behind = 0;
  let query = '', page = '', range = null;
  let shown = [], fresh = new Set(), drawn = 0;   // what the list is made of, and how many of it are on it
  let loaded = false, connected = true, failed = '', version = null, timer = 0;

  // ---- What this person has seen: { day, ids }, kept in this browser when the window closes ----
  // Read when the window opens and kept while it is open, so the marks do not vanish under the reader. A first visit marks
  // nothing; what an agent writes while that first window is open is new.
  const seenKey = `${storageKey}:product-changelog-seen`;
  let seen = null, firstVisit = false;
  try { const value = JSON.parse(localStorage.getItem(seenKey)); if (Array.isArray(value?.ids)) seen = value; } catch { /* a courtesy only */ }
  const keepSeen = () => {
    if (!loaded || failed || !connected) return;
    try { localStorage.setItem(seenKey, JSON.stringify({ day: localToday(), ids: changes.map(change => change.id) })); } catch { /* private mode: nothing is kept */ }
  };

  // ---- The window's title bar: days, words, page ----
  const picker = DateRange({ id: 'cl-log', onChange: value => { range = value; narrow(); } });
  const searchWrap = Input({ type: 'search', icon: 'search', placeholder: 'Search changes', 'aria-label': 'Search changes', autocomplete: 'off', spellcheck: false });
  const search = searchWrap.querySelector('input');
  const pageField = SelectField({ id: 'cl-page', label: 'Page', options: [{ value: '', label: 'All pages' }] });
  const toolbar = h('div', { class: 'cl-toolbar' }, picker.el, searchWrap, pageField);

  // ---- The window's body: one thing that scrolls ----
  const notice = h('div', { class: 'fm-notice cl-notice', role: 'status', hidden: true });
  const lede = h('p', { class: 'ui-callout cl-lede', hidden: true });
  const list = h('div', { class: 'cl-list' });
  const empty = h('div', { class: 'cl-empty', role: 'status', hidden: true });
  const sentinel = h('div', { class: 'cl-sentinel', 'aria-hidden': 'true' });
  const el = h('div', { class: 'cl', tabIndex: -1 }, notice, lede, list, empty, sentinel);

  // ---- "+N": everything a change touched, pages then states ----
  const card = Menu({ popover: 'manual', label: 'Where this change shows', className: 'cl-more' });
  document.body.append(card);
  const touched = new WeakMap();   // the "+N" button -> the ids of its change
  let cardFor = null, cardTimer = 0;
  const stay = () => clearTimeout(cardTimer);
  const later = (action, ms) => { stay(); cardTimer = setTimeout(action, ms); };
  function closeCard() {
    stay();
    cardFor?.setAttribute('aria-expanded', 'false');
    cardFor = null;
    if (card.matches(':popover-open')) card.hidePopover();
  }
  function openCard(button) {
    stay();
    if (cardFor === button) return;
    cardFor?.setAttribute('aria-expanded', 'false');
    cardFor = button;
    const ids = touched.get(button);
    const groups = [['Pages', ids.filter(id => !isState(id))], ['States', ids.filter(isState)]].filter(([, mine]) => mine.length);
    card.replaceChildren(...groups.map(([label, mine]) => h('div', { class: 'cl-more-group', role: 'group', 'aria-label': label },
      h('div', { class: 'cl-more-head', 'aria-hidden': 'true' }, h('span', {}, label), h('span', {}, String(mine.length))),
      ...mine.map(id => h('button', { type: 'button', role: 'menuitem', class: 'cl-more-item', dataset: { page: pageOf(id) } },
        ...(isState(id) ? [Icon('state')] : []), h('span', {}, ...marked(nameOf(id))))))));
    if (!card.matches(':popover-open')) card.showPopover();
    button.setAttribute('aria-expanded', 'true');
    // Under the chip, its right edge on the chip's; above it when only that side holds it all. Never over the chip: when
    // neither side is tall enough, it takes the taller one and scrolls.
    card.style.maxHeight = '';
    card.scrollTop = 0;
    const at = button.getBoundingClientRect(), width = card.offsetWidth, height = card.offsetHeight;
    const below = innerHeight - at.bottom - 14, above = at.top - 14;
    const under = height <= below || (height > above && below >= above);
    card.style.maxHeight = `${under ? below : above}px`;
    card.style.left = `${Math.max(8, Math.min(at.right - width, innerWidth - width - 8))}px`;
    card.style.top = `${under ? at.bottom + 6 : at.top - 6 - Math.min(height, above)}px`;
  }
  // Focus that leaves both the chip and the card closes it.
  const focusLeft = event => { if (!card.contains(event.relatedTarget) && event.relatedTarget !== cardFor) later(closeCard, 160); };
  card.addEventListener('pointerenter', stay);
  card.addEventListener('pointerleave', () => later(closeCard, 160));
  card.addEventListener('focusin', stay);
  card.addEventListener('focusout', focusLeft);
  card.addEventListener('click', event => { const item = event.target.closest('.cl-more-item'); if (item) { closeCard(); showPage(item.dataset.page); } });
  menuKeys(card, {
    onEscape: () => { const button = cardFor; closeCard(); button?.focus(); },
    onTab: event => { event.preventDefault(); const button = cardFor; closeCard(); button?.focus(); },
  });

  // ---- Drawing ----
  const nameOf = id => names[id] ?? id;
  const marked = text => highlight(text, textPlaces(text, query)).map(part => part.mark ? h('mark', { class: 'cl-mark' }, part.text) : part.text);

  function pagesNode(change) {
    if (!change.pages?.length) return h('span', { class: 'cl-pages' }, h('span', { class: 'cl-chip', dataset: { all: '' } }, 'All pages'));
    const { ids, shown } = chipPlan(inOrder(change.pages, order), query, names);
    const chips = ids.slice(0, shown).map(id => h('button', { type: 'button', class: 'cl-chip', dataset: { page: pageOf(id), tooltip: `Show only ${nameOf(pageOf(id))}` } },
      ...(isState(id) ? [Icon('state')] : []), h('span', {}, ...marked(nameOf(id)))));
    const hidden = ids.slice(shown);
    if (hidden.length) {
      const count = `+${hidden.length}`;
      const more = h('button', { type: 'button', class: 'cl-chip cl-more-button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': `${hidden.length} more. All: ${ids.map(nameOf).join(', ')}`, dataset: { tooltip: '' } },
        query && hidden.some(id => holds(nameOf(id), query)) ? h('mark', { class: 'cl-mark' }, count) : count);
      touched.set(more, ids);
      more.addEventListener('pointerenter', () => later(() => openCard(more), 80));
      more.addEventListener('pointerleave', () => later(closeCard, 160));
      more.addEventListener('blur', focusLeft);
      // A press opens it at once; from the keyboard (Enter or Space) the focus goes into it. Focus alone does not open it,
      // so it stays closed when Escape brings the focus back.
      more.addEventListener('click', event => { openCard(more); if (event.detail === 0) card.querySelector('.cl-more-item')?.focus(); });
      chips.push(more);
    }
    return h('span', { class: 'cl-pages' }, ...chips);
  }

  function row(change, fresh) {
    return h('li', { class: 'cl-row', dataset: { id: change.id, ...(fresh ? { fresh: '' } : {}) } },
      h('span', { class: 'cl-type', dataset: { type: change.type } }, TYPES[change.type]),
      h('div', { class: 'cl-text' },
        h('h4', fresh ? { title: 'New since your last visit' } : {}, ...marked(change.title), ...(fresh ? [h('span', { class: 'cl-hidden' }, ' (new)')] : [])),
        ...(change.detail ? [h('p', {}, ...marked(change.detail))] : [])),
      pagesNode(change));
  }

  const message = (title, text, action) => [...(title ? [h('strong', {}, title)] : []), h('p', {}, text), ...(action ? [action] : [])];
  /** Puts the next changes on the list, under their day; those there already are left as they are. */
  function addRows(count) {
    for (const change of shown.slice(drawn, drawn + count)) {
      let section = list.lastElementChild;
      if (section?.dataset.day !== change.day) {
        section = h('section', { class: 'cl-day', dataset: { day: change.day } }, h('h3', {}, h('time', { dateTime: change.day }, longDay(change.day))), h('ul', {}));
        list.append(section);
      }
      section.lastElementChild.append(row(change, fresh.has(change.id)));
    }
    drawn = Math.min(shown.length, drawn + count);
    sentinel.hidden = drawn >= shown.length;
    watch();
  }
  /** Draws it all again, with as many changes on it as `count` asks. */
  function draw(count = ROWS_PER_STEP) {
    closeCard();
    shown = filterChanges(changes, { query, page, range, names }); fresh = unseenIds(changes, seen);
    notice.hidden = !behind;
    if (behind) notice.replaceChildren(h('span', { class: 'fm-notice-text' }, `${plural(behind, 'commit')} ${behind === 1 ? 'is' : 'are'} not in the change log yet. Ask your agent to write them in.`), CopyButton('Copy prompt', fillPrompt(behind)));
    lede.hidden = !loaded || firstVisit || !seen || !changes.length;
    if (!lede.hidden) {
      lede.dataset.variant = fresh.size ? 'accent' : 'neutral';
      lede.replaceChildren(...(fresh.size ? [h('strong', {}, plural(fresh.size, 'new change')), ` since your last visit on ${shortDay(seen.day)}.`] : [`Nothing new since your last visit on ${shortDay(seen.day)}.`]));
    }
    empty.hidden = Boolean(shown.length);
    if (!shown.length) {
      empty.replaceChildren(...(!loaded ? message('', 'Loading…')
        : !connected ? message('', 'The change log is read from your project through its dev server. Open this from localhost to see it.')
        : failed ? message('The change log could not be read', failed)
        : !changes.length ? message('No changes yet', 'Only an agent writes the change log: it runs `desos skill product-changelog` and records what changed from your commits.')
        : message(NO_RESULTS.title, 'Try other words, days or a page.', Button({ onClick: reset }, 'Show everything'))));
    }
    list.replaceChildren(); drawn = 0;
    addRows(count);
  }
  // The end of the list: when it comes into view and there are more changes, they are added.
  let observer = null;
  function watch() {
    observer?.disconnect();
    if (sentinel.hidden || !el.isConnected) return;
    observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) addRows(ROWS_PER_STEP); }, { root: el, rootMargin: '0px 0px 240px 0px' });
    observer.observe(sentinel);
  }
  /** What is looked for changed: start again at the top of the list. */
  function narrow() { draw(); el.scrollTop = 0; }
  function setPage(id) { page = id; pageField.select.value = id; pageField.sync(); }
  function showPage(id) { setPage(id); narrow(); }
  function reset() { query = ''; search.value = ''; range = null; picker.set(null); setPage(''); narrow(); }
  function drawPages() {
    const removed = [...new Set(changes.flatMap(change => (change.pages ?? []).map(pageOf)))].filter(id => !pages.some(item => item.id === id));
    const options = [{ value: '', label: 'All pages' },
      ...inOrder(pages.map(item => item.id), order).map(id => ({ value: id, label: nameOf(id) })),
      ...removed.map(id => ({ value: id, label: `${nameOf(id)} (deleted)` }))];
    pageField.select.replaceChildren(...options.map(option => h('option', { value: option.value }, option.label)));
    setPage(options.some(option => option.value === page) ? page : '');
  }

  // ---- Loading ----
  async function refresh() {
    try {
      const found = await call('GET', `${API}/product-changelog`);
      const at = el.scrollTop;
      connected = true; failed = '';
      pages = found.pages;
      order = pageOrder(found.pages, found.states, found.trees);
      // The names of today's pages and states; the log keeps the names of those that were removed.
      const titles = new Map(found.pages.map(item => [item.id, item.title]));
      names = { ...found.log.names, ...Object.fromEntries(titles), ...Object.fromEntries(found.states.map(state => [`${state.page}/${state.name}`, `${titles.get(state.page) ?? state.page} / ${state.title ?? state.name}`])) };
      changes = found.log.days.flatMap(entry => entry.changes.map(change => ({ ...change, day: entry.day, pages: change.pages ?? [] })));
      behind = found.log.behind ?? 0;
      version ??= found.version;
      if (!loaded && !seen) { firstVisit = true; seen = { day: localToday(), ids: changes.map(change => change.id) }; }
      loaded = true;
      drawPages(); draw(Math.max(ROWS_PER_STEP, drawn));
      el.scrollTop = at;
    } catch (error) {
      // A published copy has no change log to read: it comes from the project's own file, through its dev server.
      if (error instanceof ApiError && error.unavailable) connected = false; else failed = error.message;
      changes = []; behind = 0; loaded = true;
      draw();
    }
    // With nothing written there is nothing to narrow.
    search.disabled = !changes.length; picker.disable(!changes.length); pageField.trigger.disabled = !changes.length;
    picker.setDays(changes);
  }
  // The window looks again every few seconds while it is open, so what an agent just wrote shows without closing it.
  async function look() {
    if (document.hidden || !connected) return;
    try {
      const next = (await call('GET', `${API}/product-changelog/version`)).version;
      if (next !== version) { version = next; await refresh(); }
    } catch { /* the next look tries again */ }
  }

  // ---- What the person does ----
  el.addEventListener('click', event => { const chip = event.target.closest('.cl-chip[data-page]'); if (chip) showPage(chip.dataset.page); });
  // The chip moves away when the list scrolls or the window moves, so the card goes; scrolling inside the card does not close it.
  el.addEventListener('scroll', closeCard, { passive: true });
  const onMove = event => { if (event.target.contains(el)) { picker.hide(); closeCard(); } };
  document.addEventListener('windowmove', onMove);
  addEventListener('pagehide', keepSeen);
  pageField.select.addEventListener('change', () => { page = pageField.select.value; narrow(); });
  search.addEventListener('input', () => { query = search.value.trim(); narrow(); });
  search.addEventListener('keydown', event => { if (event.key === 'Escape' && search.value) { event.preventDefault(); event.stopPropagation(); search.value = ''; query = ''; narrow(); } });
  // Command-F searches this log (the window's own field, not the browser's find).
  const onKey = event => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f' && !search.disabled) { event.preventDefault(); search.focus(); search.select(); } };
  el.addEventListener('keydown', onKey);
  toolbar.addEventListener('keydown', onKey);

  draw();
  timer = setInterval(look, 4000);
  return {
    el, toolbar,
    focus() { el.focus({ preventScroll: true }); },
    refresh,
    close() {
      keepSeen();
      clearInterval(timer); observer?.disconnect(); closeCard(); card.remove(); pageField.menu.remove(); picker.close();
      removeEventListener('pagehide', keepSeen); document.removeEventListener('windowmove', onMove);
    },
  };
}
