// The Component Manager app of the home screen: the project's components by group (the groups of the Components tab of Add
// pages), sorted into folders. It is the Page Manager for components, with the same rules: folders are names kept in
// dev/canvas/component-folders.json, a component never changes, never moves to another group and is never deleted here.
import { call, ApiError, API } from '../canvas-api.js';
import { h } from '../ui/index.js';
import { emptyTree, cleanTree } from '../folder-tree.js';
import { FileBrowser } from './files.js';
import { NO_RESULTS } from '../ui/spotlight-model.js';

export function ComponentManager({ say, storageKey, run }) {
  let components = [], trees = {}, groups = [], connected = true, loaded = false, version = null, config = 'dev/canvas/pages.js';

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
      groups = [...new Set(components.map(item => item.group))];
      if (!listing) trees = project.componentFolders ?? {};
    }
    if (listing) { trees = listing.trees; version = listing.version; }
    loaded = true;
  }

  const source = {
    // The groups are known once loaded, so where the window starts is read then.
    get start() { return { space: groups[0] ?? '', folder: '' }; },
    get spaces() { return groups.map(group => ({ id: group, label: group, icon: 'package' })); },
    load,
    editable: () => connected,
    has: space => groups.includes(space),
    tree: space => trees[space] ? cleanTree(trees[space]) : emptyTree(),
    topName: space => space || 'Components',
    items: space => components.filter(item => item.group === space).map(item => ({ id: item.id, title: item.title, meta: item.module.replace(/^(\.\.?\/)+/, ''), icon: 'component', component: item })),
    crumbs(place) {
      const out = [{ label: place.space || 'Components', place: { space: place.space, folder: '' } }];
      let path = '';
      for (const part of place.folder ? place.folder.split('/') : []) { path = path ? `${path}/${part}` : part; out.push({ label: part, place: { space: place.space, folder: path } }); }
      return out;
    },
    scope: space => ({ group: 'componentFolder', args: { in: space } }),
    refuseSpace: () => 'A component stays in its own group here. The group comes from its source.',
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
  // What is dragged here stays in its group on screen; a host may group differently from the command (see componentFolder.put).
  const asShown = commands => run(commands.map(entry => entry.command === 'componentFolder.put' ? { ...entry, shown: true } : entry));
  const browser = FileBrowser({ id: 'component-manager', label: 'Component Manager', source, run: asShown, say, viewKey: `${storageKey}:component-manager-view` });
  return browser;
}
