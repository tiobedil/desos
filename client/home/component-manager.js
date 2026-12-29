// The Component Manager app of the home screen: the project's components in folders. It is the Page Manager for components,
// with one tree (client/component-tree.js) kept in dev/canvas/component-folders.json: a component starts in the folder named
// after its group, and is never deleted here. The Components tab of Add pages shows the same folders.
import { call, ApiError, API } from '../canvas-api.js';
import { h } from '../ui/index.js';
import { componentTree, cleanStored, storedKey } from '../component-tree.js';
import { FileBrowser } from './files.js';
import { NO_RESULTS } from '../ui/spotlight-model.js';

const SPACE = 'components';

export function ComponentManager({ say, storageKey, run }) {
  let components = [], stored = cleanStored(null), tree = componentTree(stored, components), connected = true, loaded = false, version = null, config = 'dev/canvas/pages.js';
  async function load() {
    let listing = null;
    try { listing = await call('GET', `${API}/components`); connected = true; }
    catch (error) {
      if (!(error instanceof ApiError) || !error.unavailable) throw error;
      // A published copy: the components it was built with, to look at only.
      connected = false;
    }
    // The components come from project.js, as the canvas reads them (a host may add its own groups there); read again when they change.
    if (!loaded || listing?.version !== version) {
      const project = await import(`../project.js?components=${listing?.version ?? 'static'}`);
      components = [...(project.components ?? []), ...(project.autoComponents ?? [])].map(item => ({ ...item, group: item.group ?? 'Components' }));
      if (!listing) stored = cleanStored(project.componentFolders);
    }
    if (listing) { stored = cleanStored(listing.tree); version = listing.version; }
    tree = componentTree(stored, components);
    loaded = true;
  }

  const source = {
    start: { space: SPACE, folder: '' },
    load,
    editable: () => connected,
    has: space => space === SPACE,
    tree: () => tree,
    snapshot: () => stored,
    snapshotKey: storedKey,
    topName: () => 'Components',
    items: () => components.map(item => ({ id: item.id, title: item.title, meta: item.module.replace(/^(\.\.?\/)+/, ''), icon: 'component', component: item })),
    crumbs(place) {
      const out = [{ label: 'Components', place: { space: SPACE, folder: '' } }];
      let path = '';
      for (const part of place.folder ? place.folder.split('/') : []) { path = path ? `${path}/${part}` : part; out.push({ label: part, place: { space: SPACE, folder: path } }); }
      return out;
    },
    scope: () => ({ group: 'componentFolder', args: {} }),
    open(entry) {
      // A component opens alone, drawn with its default props, like its frame on a board.
      window.open(`/desos/component.html?component=${encodeURIComponent(entry.item.id)}`, '_blank', 'noopener');
      return null;
    },
    itemMenu: entries => entries.length === 1 ? [{ id: 'open-component', label: 'Open component in new tab', icon: 'external-link', run: () => source.open(entries[0]) }] : [],
    notice: () => connected ? null : 'This copy only shows the components it was published with. Folders change from your dev server, opened as localhost.',
    empty(place, query) {
      if (!loaded) return h('p', {}, 'Reading the components…');
      if (query.trim()) return [h('strong', {}, NO_RESULTS.title), h('p', {}, NO_RESULTS.text)];
      if (place.folder) return [h('strong', {}, 'This folder is empty'), h('p', {}, 'Drag components here, or right-click a component and choose Move to.')];
      return [h('strong', {}, 'No components yet'),
        h('p', {}, `Components are found in your component folders, or listed in ${config}. They show here and in the Components tab of every canvas.`)];
    },
    version: async () => connected ? (await call('GET', `${API}/components/version`)).version : 'static',
  };
  // A host may group components its own way (in project.js), so a change says which group each is shown in.
  const asShown = commands => {
    const groups = Object.fromEntries(components.map(item => [item.id, item.group]));
    return run(commands.map(entry => entry.command === 'componentFolder.set' ? entry : { ...entry, groups }));
  };
  const browser = FileBrowser({ id: 'component-manager', label: 'Component Manager', source, run: asShown, say, viewKey: `${storageKey}:component-manager-view` });
  return browser;
}
