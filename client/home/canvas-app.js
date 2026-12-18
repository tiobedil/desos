// The Canvas app of the home screen: every canvas of the project (a canvas is a folder of board files, see src/canvases.js),
// in folders of their own (kept in canvases/.folders.json). Open, open in a new tab, rename, duplicate, export, delete, make
// and import canvases; opening one goes to the editor at /desos/?canvas=<id>, and the browser's Back comes back here.
import { call, ApiError, API, UNAVAILABLE, editorUrl, openEditorInNewTab } from '../canvas-api.js';
import { h, Button, Dialog, DialogBody, DialogFooter, Input, Field, openDialog } from '../ui/index.js';
import { canvasFileName, cleanName } from '../board-file.js';
import { platform } from '../platform.js';
import { emptyTree, cleanTree } from '../folder-tree.js';
import { FileBrowser } from './files.js';
import { NO_RESULTS } from '../ui/spotlight-model.js';

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** "2 hours ago", "yesterday", "12 Dec 2026". */
export function ago(ms, now = Date.now()) {
  if (!ms) return '';
  const seconds = Math.round((now - ms) / 1000);
  const units = [['year', 31536000], ['month', 2592000], ['day', 86400], ['hour', 3600], ['minute', 60]];
  if (seconds < 45) return 'just now';
  for (const [unit, size] of units) if (seconds >= size) return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(-Math.floor(seconds / size), unit);
  return 'just now';
}

export function CanvasApp({ say, storageKey, run }) {
  let canvases = [], tree = emptyTree(), connected = true, loaded = false, folder = 'dev/canvas/canvases';

  async function load() {
    try {
      const data = await call('GET', `${API}/canvases`);
      canvases = data.canvases; tree = data.tree ? cleanTree(data.tree) : emptyTree(); folder = data.folder || folder; connected = true;
    } catch (error) {
      if (!(error instanceof ApiError) || !error.unavailable) throw error;
      // A published copy: the canvases it was published with, to open only.
      connected = false; tree = emptyTree();
      try { const response = await fetch('canvases/index.json', { cache: 'no-store' }); canvases = response.ok ? (await response.json()).canvases : []; } catch { canvases = []; }
    }
    loaded = true;
  }

  // ---- New canvas, Rename, Delete ----
  const nameInput = Input({ id: 'canvas-name', maxlength: 100, autocomplete: 'off', spellcheck: false });
  const nameError = h('p', { class: 'fm-error', role: 'alert', hidden: true });
  const nameSave = Button({ id: 'canvas-name-save', variant: 'primary', type: 'submit', form: 'canvas-name-form', dataset: { align: 'end' } }, 'Create');
  const nameDialog = Dialog({ id: 'canvas-name-dialog', title: 'New canvas', size: 'fit', returnFocus: () => document.querySelector('#canvas-app .fm-list') },
    DialogBody({ padded: true }, h('form', { id: 'canvas-name-form', class: 'fm-name-form', novalidate: true }, Field({ label: 'Name' }, nameInput), nameError)),
    DialogFooter({}, Button({ id: 'canvas-name-cancel', onClick: () => nameDialog.close() }, 'Cancel'), nameSave));
  const sureText = h('p', { id: 'canvas-delete-text' });
  const sureDialog = Dialog({ id: 'canvas-delete-dialog', title: 'Delete canvas?', size: 'fit', returnFocus: () => document.querySelector('#canvas-app .fm-list') },
    DialogBody({ padded: true }, sureText),
    DialogFooter({}, Button({ id: 'canvas-delete-keep', onClick: () => sureDialog.close() }, 'Keep it'), Button({ id: 'canvas-delete-confirm', variant: 'primary', tone: 'danger', dataset: { align: 'end' } }, 'Delete canvas')));
  const fileInput = h('input', { id: 'canvas-file', type: 'file', accept: '.json,application/json', hidden: true, 'aria-hidden': 'true', tabindex: '-1' });
  document.body.append(nameDialog, sureDialog, fileInput);

  let naming = null;
  function askName() {
    naming = { folder: browser.place.folder };
    nameInput.value = ''; nameError.hidden = true;
    openDialog(nameDialog); nameInput.focus(); nameInput.select();
  }
  nameInput.addEventListener('input', () => { nameError.hidden = true; });
  nameDialog.querySelector('#canvas-name-form').addEventListener('submit', async event => {
    event.preventDefault();
    const name = cleanName(nameInput.value);
    if (!name) { nameError.textContent = 'Give the canvas a name.'; nameError.hidden = false; nameInput.focus(); return; }
    nameSave.disabled = true;
    try {
      const [made] = (await run([{ command: 'canvas.create', name, ...(naming.folder ? { folder: naming.folder } : {}) }])).results;
      nameDialog.close(); location.assign(editorUrl(made.id));
    } catch (error) { nameError.textContent = error.message; nameError.hidden = false; }
    finally { nameSave.disabled = false; }
  });
  // ---- Undo, Redo of what is done to canvases (folders are undone by the file browser itself) ----
  const CHANGED = 'This canvas changed since then (someone or an agent changed it), so this step cannot be undone or redone. Nothing was changed.';
  /** Refuses unless the canvas is there with that name (or, with name null, is not there at all). */
  async function expect(id, name) {
    await load();
    const canvas = canvases.find(item => item.id === id);
    if (name === null ? canvas : canvas?.name !== name) throw new Error(CHANGED);
  }
  /** A canvas deleted (into the trash): Undo brings it back, Redo deletes it again. `gone` is what canvas.delete answered. */
  function rememberDelete(label, gone, name) {
    let kept = gone;
    browser.remember({
      label,
      undo: async () => { await expect(kept.id, null); await run([{ command: 'canvas.restore', restore: kept.restore, folder: kept.folder }]); },
      redo: async () => { await expect(kept.id, name); kept = (await run([{ command: 'canvas.delete', id: kept.id }])).results[0]; },
    });
  }
  /** A canvas made (a copy, an import): Undo deletes it into the trash, Redo brings it back. */
  function rememberMade(label, made) {
    let kept = null;
    browser.remember({
      label,
      undo: async () => { await expect(made.id, made.name); kept = (await run([{ command: 'canvas.delete', id: made.id }])).results[0]; },
      redo: async () => { await expect(made.id, null); await run([{ command: 'canvas.restore', restore: kept.restore, folder: kept.folder }]); },
    });
  }

  let doomed = null;
  sureDialog.querySelector('#canvas-delete-confirm').addEventListener('click', async () => {
    const item = doomed; sureDialog.close();
    try {
      const [gone] = (await run([{ command: 'canvas.delete', id: item.id }])).results;
      rememberDelete('the delete', gone, item.name);
      await browser.refresh(); say(`Deleted “${item.name}”.`);
    } catch (error) { say(error.message, { error: true }); }
  });
  function download(text, name) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = h('a', { href: url, download: name });
    document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const act = async (work, done) => { try { const text = await work(); await browser.refresh(); if (done) say(typeof done === 'function' ? done(text) : done); } catch (error) { say(error.message, { error: true }); } };

  const newCanvas = Button({ id: 'canvas-app-new', variant: 'ghost', icon: 'plus', label: 'New canvas', tooltip: true });
  const importButton = Button({ id: 'canvas-app-import', variant: 'ghost', icon: 'upload', label: 'Import canvas file', tooltip: true });
  newCanvas.dataset.tooltipDisabled = importButton.dataset.tooltipDisabled = UNAVAILABLE;
  newCanvas.addEventListener('click', () => askName());
  importButton.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0]; fileInput.value = '';
    if (!file) return;
    if (file.size > 20e6) { say('This file is too large to be a canvas file.', { error: true }); return; }
    try {
      const [made] = (await run([{ command: 'canvas.import', text: await file.text(), ...(browser.place.folder ? { folder: browser.place.folder } : {}) }])).results;
      rememberMade('the import', made);
      await browser.refresh(); say(`Imported “${made.name}”.`);
    } catch (error) { say(error.message, { error: true }); }
  });

  const source = {
    start: { space: 'canvases', folder: '' },
    load,
    editable: () => connected,
    has: space => space === 'canvases',
    tree: () => tree,
    topName: () => 'Library',
    items: () => canvases.map(item => ({ id: item.id, title: item.name, icon: 'canvas', meta: [plural(item.boards, 'board'), item.changed ? ago(item.changed) : ''].filter(Boolean).join(' · '), canvas: item })),
    crumbs(place) {
      // The top is the Library, so the path never reads like the window's own title (Canvas).
      const out = [{ label: 'Library', place: { space: 'canvases', folder: '' } }];
      let path = '';
      for (const part of place.folder ? place.folder.split('/') : []) { path = path ? `${path}/${part}` : part; out.push({ label: part, place: { space: 'canvases', folder: path } }); }
      return out;
    },
    scope: () => ({ group: 'canvasFolder', args: {} }),
    actionsFirst: [importButton],
    actions: [newCanvas],
    open(entry, place, { newTab } = {}) {
      if (newTab) openEditorInNewTab(editorUrl(entry.item.id));
      else location.assign(editorUrl(entry.item.id));
      return null;
    },
    // The name is typed in place (the file browser draws the field); the canvas is renamed once it is accepted.
    rename(entry, { edit }) {
      if (!connected) return;
      edit(entry, {
        value: entry.item.canvas.name,
        check: name => cleanName(name) ? '' : 'Give the canvas a name.',
        save: async name => {
          const id = entry.item.id, old = entry.item.canvas.name, now = cleanName(name);
          try {
            await run([{ command: 'canvas.rename', id, name: now }]);
            browser.remember({
              label: 'the rename',
              undo: async () => { await expect(id, now); await run([{ command: 'canvas.rename', id, name: old }]); },
              redo: async () => { await expect(id, old); await run([{ command: 'canvas.rename', id, name: now }]); },
            });
            await browser.refresh(); say(`Renamed to “${now}”.`);
          } catch (error) { say(error.message, { error: true }); }
        },
      });
    },
    itemMenu(entries) {
      if (entries.length !== 1) return connected ? [] : [];
      const item = entries[0].item.canvas;
      return [
        { id: 'open', label: 'Open', icon: 'open', run: () => source.open(entries[0], null) },
        { id: 'open-tab', label: 'Open in new tab', icon: 'external-link', run: () => source.open(entries[0], null, { newTab: true }) },
        ...(connected ? [
          { id: 'rename-canvas', label: 'Rename', icon: 'edit', run: () => browser.rename(entries[0]) },
          { id: 'duplicate', label: 'Duplicate', icon: 'duplicate', run: () => act(async () => { const [copy] = (await run([{ command: 'canvas.duplicate', id: item.id }])).results; rememberMade('the duplicate', copy); return copy; }, copy => `Made “${copy.name}”.`) },
          { id: 'export', label: 'Export', icon: 'download', run: () => act(async () => { download(JSON.stringify(await call('GET', `${API}/canvases/${encodeURIComponent(item.id)}/export`), null, 2) + '\n', canvasFileName(item.name)); }, `Exported “${item.name}”.`) },
          { id: 'delete-canvas', label: 'Delete', icon: 'trash', danger: true, run: () => {
            doomed = item;
            sureText.textContent = `“${item.name}” and all ${plural(item.boards, 'board')} in it will be deleted from the project. Undo (${platform() === 'mac' ? 'Command-Z' : 'Ctrl+Z'}) brings it back.`;
            openDialog(sureDialog); sureDialog.querySelector('#canvas-delete-keep').focus({ preventScroll: true });
          } },
        ] : []),
      ];
    },
    emptyMenu: () => connected ? [{ id: 'new-canvas', label: 'New canvas', icon: 'plus', run: () => askName('new') }, { id: 'import', label: 'Import canvas file', icon: 'upload', run: () => fileInput.click() }] : [],
    notice: () => connected ? null : `${UNAVAILABLE} This copy only shows the canvases that were published with it.`,
    empty(place, query) {
      if (!loaded) return h('p', {}, 'Loading…');
      if (query.trim()) return [h('strong', {}, NO_RESULTS.title), h('p', {}, NO_RESULTS.text)];
      if (place.folder) return [h('strong', {}, 'This folder is empty'), h('p', {}, 'Drag canvases here, or right-click a canvas and choose Move to.')];
      return [h('strong', {}, 'No canvas yet'),
        h('p', {}, `A canvas is a folder of board files in your project (${folder}), so it travels with your code and shows up in git. Make one to start, or import a canvas file you were sent.`),
        ...(connected ? [h('div', { class: 'fm-empty-actions' }, Button({ variant: 'primary', icon: 'plus', onClick: () => askName('new') }, 'New canvas'), Button({ icon: 'upload', onClick: () => fileInput.click() }, 'Import canvas file'))] : [])];
    },
    version: async () => {
      if (!connected) return 'static';
      const data = await call('GET', `${API}/canvases`);
      return JSON.stringify([data.canvases, data.tree]);
    },
  };
  const browser = FileBrowser({ id: 'canvas-app', label: 'Library', source, run, say, viewKey: `${storageKey}:canvas-app-view`, defaultView: 'list' });
  const close = browser.close;
  browser.close = () => { close(); nameDialog.remove(); sureDialog.remove(); fileInput.remove(); };
  return browser;
}
