// The Page Manager app of the home screen: the project's pages (dev/canvas/pages.js), Production and Prototypes, sorted into
// folders, and each page's states. Folders are names kept in dev/canvas/page-folders.json; a page or a state never changes.
// Nothing here deletes a page or moves it between Production and Prototypes: only an edit of pages.js does that.
import { call, ApiError, API } from '../canvas-api.js';
import { h } from '../ui/index.js';
import { bootUrl } from '../state/names.js';
import { emptyTree, cleanTree, folderOf } from '../folder-tree.js';
import { FileBrowser } from './files.js';
import { NO_RESULTS } from '../ui/spotlight-model.js';

const SPACES = [{ id: 'production', label: 'Production', icon: 'global' }, { id: 'prototype', label: 'Prototypes', icon: 'flask' }];
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

export function PageManager({ say, storageKey, run }) {
  let data = { pages: [], states: [], trees: {}, warnings: [], config: 'dev/canvas/pages.js' }, connected = true, loaded = false;
  const pageOf = space => space.startsWith('states:') ? data.pages.find(page => page.id === space.slice('states:'.length)) : null;
  const statesOf = id => data.states.filter(state => state.page === id);
  const treeNamed = name => data.trees[name] ? cleanTree(data.trees[name]) : emptyTree();

  async function load() {
    try { data = await call('GET', `${API}/pages`); connected = true; }
    catch (error) {
      if (!(error instanceof ApiError) || !error.unavailable) throw error;
      // A published copy: the pages it was built with, to look at only.
      connected = false;
      const project = await import('../project.js');
      data = { pages: project.pages ?? project.screens ?? [], states: project.states ?? [], trees: project.pageFolders ?? {}, warnings: [], config: 'dev/canvas/pages.js' };
      data.pages = data.pages.map(page => ({ ...page, thumbnail: `/desos/thumbnails/${encodeURIComponent(page.id)}.webp` }));
    }
    loaded = true;
  }

  const source = {
    start: { space: 'production', folder: '' },
    spaces: SPACES,
    load,
    editable: () => connected,
    has: space => SPACES.some(item => item.id === space) || Boolean(pageOf(space)),
    spaceOf: space => pageOf(space)?.kind ?? space,
    tree: treeNamed,
    topName: space => pageOf(space)?.title ?? SPACES.find(item => item.id === space)?.label ?? 'Top level',
    items(space) {
      const page = pageOf(space);
      if (page) return statesOf(page.id).map(state => ({ id: state.id, key: state.name, title: state.title, meta: state.error ? 'Its recipe has a problem' : state.description ?? 'State', icon: 'state', thumbnail: state.thumbnail ?? `/desos/thumbnails/${encodeURIComponent(`state-${state.page}--${state.name}`)}.webp`, state }));
      return data.pages.filter(item => item.kind === space).map(item => {
        const count = statesOf(item.id).length;
        return { id: item.id, title: item.title, meta: item.src, icon: 'document', thumbnail: item.thumbnail, page: item,
          ...(count ? { badge: { icon: 'state', text: String(count), tooltip: `${plural(count, 'state')}: double-click to see them` } } : {}) };
      });
    },
    /** In a list a page with states unfolds: its states, in their own folders, show right below it (to open, not to change). */
    children(item) {
      if (!item.page || !statesOf(item.id).length) return null;
      const space = `states:${item.id}`;
      return { space, tree: treeNamed(space), items: source.items(space) };
    },
    /** Production / Auth / Login / Error: in a page's states, the path to the page comes first. */
    crumbs(place) {
      const page = pageOf(place.space);
      const kind = page ? page.kind : place.space;
      const top = SPACES.find(item => item.id === kind) ?? SPACES[0];
      const out = [{ label: top.label, place: { space: kind, folder: '' } }];
      const add = (space, folder) => { let path = ''; for (const part of folder ? folder.split('/') : []) { path = path ? `${path}/${part}` : part; out.push({ label: part, place: { space, folder: path } }); } };
      if (page) {
        add(kind, folderOf(treeNamed(kind), page.id));
        out.push({ label: page.title, place: { space: place.space, folder: '' } });
      }
      add(place.space, place.folder);
      return out;
    },
    scope: space => ({ group: 'pageFolder', args: { in: space } }),
    refuseSpace: (from, to) => !from.startsWith('states:') && !to.startsWith('states:') ? 'A page never moves between Production and Prototypes here. That is an edit of pages.js.' : 'States stay with their own page.',
    open(entry, place, { newTab } = {}) {
      const item = entry.item;
      if (item.state) {
        // A state opens on a host of its own, set up by its recipe, like a state frame on a board.
        window.open(bootUrl({ protocol: location.protocol, port: location.port, instance: `home-${item.state.page}-${item.state.name}`, state: item.id, canvasOrigin: location.origin }), '_blank', 'noopener');
        return null;
      }
      if (statesOf(item.id).length && !newTab) return { space: `states:${item.id}`, folder: '' };
      window.open(new URL(item.page.src, location.origin).href, '_blank', 'noopener');
      return null;
    },
    itemMenu(entries) {
      if (entries.length !== 1) return [];
      const [entry] = entries, item = entry.item;
      if (item.state) return [{ id: 'open-state', label: 'Open in new tab', icon: 'external-link', run: () => source.open(entry) }];
      const withStates = statesOf(item.id).length > 0;
      return [
        ...(withStates ? [{ id: 'open-states', label: 'Show states', icon: 'state', run: () => browser.go({ space: `states:${item.id}`, folder: '' }) }] : []),
        { id: 'open-page', label: 'Open page in new tab', icon: 'external-link', run: () => window.open(new URL(item.page.src, location.origin).href, '_blank', 'noopener') },
      ];
    },
    notice() {
      const notes = [];
      if (!connected) notes.push('This copy only shows the pages it was published with. Folders change from your dev server, opened as localhost.');
      notes.push(...(data.warnings ?? []).map(text => text.replace(/^desos: /, '')));
      return notes.join(' ') || null;
    },
    empty(place, query) {
      if (!loaded) return h('p', {}, 'Loading…');
      if (query.trim()) return [h('strong', {}, NO_RESULTS.title), h('p', {}, NO_RESULTS.text)];
      const page = pageOf(place.space);
      if (page) return [h('strong', {}, 'This folder is empty'), h('p', {}, 'Drag states onto a folder, or use Move to.')];
      if (place.folder) return [h('strong', {}, 'This folder is empty'), h('p', {}, 'Drag pages here, or right-click a page and choose Move to.')];
      return [h('strong', {}, place.space === 'prototype' ? 'No prototypes yet' : 'No pages yet'),
        h('p', {}, `Pages are listed in ${data.config} with kind: '${place.space}'. An agent adds them with desos; they show here and in the Add pages panel of every canvas.`)];
    },
    version: async () => connected ? (await call('GET', `${API}/pages/version`)).version : 'static',
  };
  const browser = FileBrowser({ id: 'page-manager', label: 'Page Manager', source, run, say, viewKey: `${storageKey}:page-manager-view` });
  return browser;
}
