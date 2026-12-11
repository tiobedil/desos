// Search mode of the left panel. Everything under the panel's title bar is replaced by a search field (with a button that closes it) and what
// the field finds: a layer's name matches the way a name does in the Add panel (letters in order, skipped letters allowed, the matched
// span coloured). Clicking a result, or Enter on the one the arrow keys are on (the first when they have not been used), selects the layer and fits it in the view.
//
//   const search = createLayerSearch({ root, items: () => [{ id, title, icon, place? }], onChoose: id => void, enabled: () => boolean, onClose })
//   search.open()  search.close()  search.toggle()  search.active
//
// Command (or Ctrl) + F opens it; Escape closes it, and so does collapsing the panel (its title bar stays visible while searching). The sections slide out to the left while the search slides in from the
// right (and the reverse on closing), each fading, over MOTION_MS with the canvas's snap curve. The field keeps its text between uses.
import { h, Icon, setIcon } from './ui/index.js';
import { matchRange, NO_RESULTS } from './ui/spotlight-model.js';
import { marked } from './ui/spotlight.js';

const MOTION_MS = 240, SHIFT = 28, EASE = 'cubic-bezier(0.23, 1, 0.32, 1)';

export function createLayerSearch({ root, items, onChoose, enabled = () => true, onClose, onOpen }) {
  const main = root.querySelector('.layers-sections'), view = root.querySelector('#layers-search'), input = root.querySelector('#layers-search-input');
  const list = root.querySelector('#layers-search-list'), empty = root.querySelector('.layers-search-empty'), close = root.querySelector('#layers-search-close');
  const rows = new Map();
  // `active` is where the keyboard is: null until an arrow key (or Home/End) puts it on a row, and only that row is highlighted. A hover is the
  // row's own :hover and never moves it, so the arrows carry on from where they last were, however the pointer moved.
  let opened = false, shown = [], active = null, motion = [], serial = 0;

  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  function highlight(id, scroll = false) {
    active = id;
    for (const [key, row] of rows) row.toggleAttribute('data-active', key === id);
    if (id && rows.has(id)) { input.setAttribute('aria-activedescendant', rows.get(id).id); if (scroll) rows.get(id).scrollIntoView({ block: 'nearest' }); }
    else input.removeAttribute('aria-activedescendant');
  }

  function say(title, text) { empty.replaceChildren(h('strong', {}, title), h('p', {}, text)); }

  /** What the field finds now. A blank field shows the empty state, not every layer. */
  function render() {
    const query = input.value, found = [];
    if (query.trim()) for (const item of items()) { const range = matchRange(item.title, query); if (range) found.push({ item, range }); }
    shown = found.map(({ item }) => item.id);
    // Frames are not numbered, so two with one name tell apart by the section they are in: that shows only where a name repeats.
    const repeats = new Map();for (const { item } of found) repeats.set(item.title, (repeats.get(item.title) ?? 0) + 1);
    const keep = new Set(shown);
    for (const [id, row] of rows) if (!keep.has(id)) { row.remove(); rows.delete(id); }
    list.replaceChildren(...found.map(({ item, range }) => {
      let row = rows.get(item.id);
      if (!row) {
        row = h('li', { id: `layers-search-option-${serial++}`, role: 'option', class: 'ui-row layer-row layers-search-row', dataset: { id: item.id } },
          Icon(item.icon), h('span', { class: 'layer-label' }), h('span', { class: 'layers-search-place' }));
        rows.set(item.id, row);
      }
      if (row.dataset.icon !== item.icon) { setIcon(row.querySelector('svg'), item.icon); row.dataset.icon = item.icon; }
      row.querySelector('.layer-label').replaceChildren(...marked(item.title, range));
      const place = row.querySelector('.layers-search-place'), where = repeats.get(item.title) > 1 && item.place ? `in ${item.place}` : '';place.textContent = where;place.hidden = !where;
      return row;
    }));
    list.hidden = !found.length;
    // A blank field shows nothing. Only a query that finds nothing says so.
    if (!found.length && query.trim()) say(NO_RESULTS.title, NO_RESULTS.text);
    else empty.replaceChildren();
    empty.hidden = !!found.length || !query.trim();
    root.toggleAttribute('data-search-found', found.length > 0);
    highlight(shown.includes(active) ? active : null);
  }

  /** The panel's content and the search trade places: one leaves to the left, the other arrives from the right (or the reverse). */
  function slide(toSearch) {
    for (const animation of motion) animation.cancel();
    motion = [];
    if (reduced()) return;
    const shownState = { visibility: 'visible' };
    const play = (element, from, to) => element.animate([{ ...from, ...shownState }, { ...to, ...shownState }], { duration: MOTION_MS, easing: EASE });
    motion.push(
      play(main, toSearch ? { opacity: 1, transform: 'translateX(0)' } : { opacity: 0, transform: `translateX(${-SHIFT}px)` }, toSearch ? { opacity: 0, transform: `translateX(${-SHIFT}px)` } : { opacity: 1, transform: 'translateX(0)' }),
      play(view, toSearch ? { opacity: 0, transform: `translateX(${SHIFT}px)` } : { opacity: 1, transform: 'translateX(0)' }, toSearch ? { opacity: 1, transform: 'translateX(0)' } : { opacity: 0, transform: `translateX(${SHIFT}px)` }),
    );
  }

  function open() {
    if (opened || !enabled()) return;
    // A collapsed panel opens first: search takes the whole panel, which a title bar alone cannot show.
    if (root.hasAttribute('data-collapsed')) root.querySelector('#layers-toggle').click();
    opened = true;
    onOpen?.();
    render();
    root.toggleAttribute('data-searching', true);main.inert = true;view.inert = false;
    slide(true);
    input.focus({ preventScroll: true });input.select();
  }

  function closeSearch({ instant = false } = {}) {
    if (!opened) return;
    opened = false;
    root.removeAttribute('data-searching');main.inert = false;view.inert = true;
    if (instant) { for (const animation of motion) animation.cancel();motion = []; } else slide(false);
    onClose?.();
  }

  function choose(id) {
    if (id) onChoose(id);
  }

  input.addEventListener('input', () => { active = null;render(); list.scrollTop = 0; });
  input.addEventListener('keydown', event => {
    const { key } = event;
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      if (!shown.length) return;
      const at = shown.indexOf(active), down = key === 'ArrowDown';
      highlight(shown[at < 0 ? (down ? 0 : shown.length - 1) : (at + (down ? 1 : -1) + shown.length) % shown.length], true);
    } else if (key === 'Home' || key === 'End') {
      if (event.metaKey || event.ctrlKey || event.shiftKey || !shown.length) return;
      event.preventDefault();highlight(shown[key === 'Home' ? 0 : shown.length - 1], true);
    } else if (key === 'Enter') {
      // With no row chosen by the arrows yet, Enter takes the first result.
      event.preventDefault();choose(active ?? shown[0]);
    }
  });
  // The field keeps focus: a press on a result must not take it.
  list.addEventListener('pointerdown', event => event.preventDefault());
  list.addEventListener('click', event => choose(event.target.closest?.('.layers-search-row')?.dataset.id));
  close.addEventListener('click', () => closeSearch());
  // The title bar stays in search mode: its button that collapses the panel ends the search with it, with no slide of its own.
  root.querySelector('#layers-toggle').addEventListener('click', () => closeSearch({ instant: true }));

  // Escape closes the search, whatever has focus in the panel; Command (Ctrl) + F opens it.
  window.addEventListener('keydown', event => {
    if (opened && event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open], .ui-spotlight:popover-open')) { event.preventDefault();event.stopImmediatePropagation();closeSearch();return; }
    if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f') {
      if (document.querySelector('.ui-spotlight:popover-open')) return;
      event.preventDefault();
      if (opened) { input.focus({ preventScroll: true });input.select(); } else open();
    }
  }, true);

  return { open, close: closeSearch, toggle: () => opened ? closeSearch() : open(), get active() { return opened; }, refresh() { if (opened) render(); } };
}
