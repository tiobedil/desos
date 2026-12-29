// Two tabs of a component frame's panel: "Uses" (the components it is built from) and "Used in" (the pages it is on), read
// from the source by the dev server (src/component-usage.js). A row goes to that frame on this board, adding it first when
// the board has none, and a chip at the top of the canvas goes back. A published copy has no server: nothing is shown.
import { h, Icon, Button, Input } from './ui/index.js';

const FILTER_FROM = 9;
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/**
 *   const usage = createUsage({ components, pages, present: () => Set of source ids on the board, go: sourceId => {}, open: url => {} })
 *   const lists = usage.lists(componentId)   lists.tabs go into its DialPanel, then lists.bind(panel)
 *   usage.render()                           after frames were added or removed
 */
export function createUsage({ components, pages, present, go, open }) {
  let data = null, state = 'idle', checked = 0, made = 0;
  const bound = new Map(); // panel -> draw
  const names = new Map(components.map(component => [component.id, component.title]));
  const pageById = new Map(pages.map(page => [page.id, page]));

  async function load() {
    if (state === 'loading' || state === 'none') return;
    const first = !data;
    state = 'loading'; checked = Date.now();
    try {
      const response = await fetch('/desos/api/components/usage', { cache: 'no-store' });
      if (response.status === 404 && first) { state = 'none'; render(); return; }
      if (!response.ok) throw new Error();
      data = await response.json(); state = 'ready';
    } catch { state = first ? 'failed' : 'ready'; }
    render();
  }
  // The source changes while you work: read it again on coming back to the canvas.
  const again = () => { if (document.visibilityState === 'visible' && bound.size && Date.now() - checked > 3000) load(); };
  window.addEventListener('focus', again);
  document.addEventListener('visibilitychange', again);

  function rows(id) {
    const uses = (data.uses[id] ?? []).filter(other => names.has(other))
      .map(other => ({ sourceId: `component:${other}`, title: names.get(other), icon: 'component', url: `/desos/component.html?component=${encodeURIComponent(other)}` }))
      .sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' }));
    const on = (data.pages[id] ?? []).map(other => pageById.get(other)).filter(Boolean)
      .map(page => ({ sourceId: page.id, title: page.title, icon: 'window', url: page.src }));
    return { uses, used: on };
  }

  function row(item, board) {
    const here = board.has(item.sourceId);
    const main = h('button', { type: 'button', class: 'cu-go', dataset: { tooltip: here ? 'Go to it on this board' : 'Add it to this board' } },
      Icon(item.icon, { className: 'cu-kind' }), h('span', { class: 'cu-name' }, item.title), Icon(here ? 'fit-selection' : 'plus', { className: 'cu-mark' }));
    main.addEventListener('click', () => go(item.sourceId));
    const tab = Button({ variant: 'ghost', tone: 'muted', size: 'sm', icon: 'external-link', iconOnly: true, label: `Open ${item.title} in a new tab`, tooltip: 'Open in new tab', className: 'cu-open' });
    tab.addEventListener('click', () => open(item.url));
    return h('li', { class: 'cu-row', dataset: { here: here ? 'true' : 'false' } }, main, tab);
  }

  function lists(id) {
    let panel = null;
    const groups = [['uses', 'Uses', 'No other component.'], ['used', 'Used in', 'Not found on any page.']].map(([key, label, nothing]) => {
      const searchWrap = Input({ id: `cu-search-${++made}`, icon: 'search', type: 'search', placeholder: 'Filter', 'aria-label': `Filter ${label}`, autocomplete: 'off', spellcheck: false });
      const search = searchWrap.querySelector('input'), list = h('ul', { class: 'cu-list' }), note = h('p', { class: 'cu-note' }), unknown = h('p', { class: 'cu-note cu-unknown' });
      search.addEventListener('input', () => draw(present()));
      search.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (search.value) { search.value = ''; draw(present()); } else search.blur(); } });
      searchWrap.hidden = unknown.hidden = true;
      return { key, label, nothing, searchWrap, search, list, note, unknown, el: h('div', { class: 'cu', dataset: { component: id, list: key } }, searchWrap, list, note, unknown) };
    });
    let drawn = '';
    function draw(board) {
      panel.showTabs(state !== 'none');
      if (!data || data.error) {
        const message = data?.error === 'no-typescript' ? 'Install TypeScript in this project to see what this uses and where it is used.'
          : state === 'failed' ? 'The source could not be read. Coming back to this tab tries again.' : 'Reading the source…';
        for (const group of groups) { group.note.hidden = false; group.note.textContent = message; panel.setTabCount(group.key, null); }
        return;
      }
      const all = rows(id);
      const signature = JSON.stringify([data.unmapped, ...groups.map(group => [group.search.value, ...all[group.key].map(item => [item.sourceId, item.title, board.has(item.sourceId)])])]);
      if (signature === drawn) return;
      drawn = signature;
      // Never let a page whose source is unknown read as "does not use it".
      const lost = data.unmapped.map(page => pageById.get(page)?.title ?? page);
      for (const group of groups) {
        const query = group.search.value.trim().toLowerCase(), shown = all[group.key].filter(item => item.title.toLowerCase().includes(query));
        panel.setTabCount(group.key, all[group.key].length);
        group.searchWrap.hidden = all[group.key].length < FILTER_FROM;
        group.list.hidden = !shown.length;
        group.list.replaceChildren(...shown.map(item => row(item, board)));
        group.note.hidden = Boolean(shown.length);
        group.note.textContent = query ? 'Nothing matches.' : group.nothing;
        group.unknown.hidden = group.key !== 'used' || !lost.length || Boolean(query);
        group.unknown.title = lost.join('\n');
        group.unknown.textContent = `${plural(lost.length, 'page has', 'pages have')} no known source file and ${lost.length === 1 ? 'is' : 'are'} not counted. Give ${lost.length === 1 ? 'it' : 'them'} a source in pages.js.`;
      }
    }
    return {
      tabs: groups.map(group => ({ id: group.key, label: group.label, content: group.el })),
      bind(to) {
        panel = to;
        bound.set(panel, draw);
        // Its frame is still being made: drawn once it is on the board.
        render();
        if (state === 'idle') load();
      },
    };
  }

  // Coalesced: the canvas asks on every change, a drag included.
  let queued = 0;
  function render() {
    queued ||= requestAnimationFrame(() => {
      queued = 0;
      const board = present();
      for (const [panel, draw] of bound) if (panel.isConnected) draw(board); else bound.delete(panel);
    });
  }
  return { lists, render };
}
