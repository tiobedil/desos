// Saving a layout and loading one back: the Save dialog, the Load drawer, and the
// request that replaces the canvas. Layouts are kept in the project (the dev server
// writes them, see src/layouts.js) or travel as a downloaded file.
import { h, Button, openDialog, menuKeys } from './ui/index.js';
import { watchToast } from './toast.js';
import { layoutFile, layoutFileName, parseLayoutFile, cleanName, defaultLayoutName } from './layout-file.js';

const BASE = '/canvas/api/layouts';
const UNAVAILABLE = 'Saving into the project needs the canvas to run from your dev server, opened as localhost.';

class ApiError extends Error {
  constructor(message, { unavailable = false } = {}) { super(message); this.unavailable = unavailable; }
}

// The dev server answers in JSON. Anything else (a static site, a 404 page) means there is no server to save to.
async function call(method, url, body) {
  let response;
  try {
    response = await fetch(url, { method, cache: 'no-store', headers: { 'x-tio-canvas': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch { throw new ApiError('The dev server could not be reached.', { unavailable: true }); }
  if (response.status === 204) return null;
  if (!(response.headers.get('content-type') ?? '').includes('json')) throw new ApiError(UNAVAILABLE, { unavailable: true });
  const data = await response.json();
  if (!response.ok) throw new ApiError(data?.error ?? 'The layout could not be kept.', { unavailable: response.status === 403 });
  return data;
}

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const when = iso => { const date = new Date(iso); return Number.isNaN(+date) ? '' : date.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); };
const metaOf = item => [item.createdBy, when(item.createdAt), plural(item.screens, 'screen'), item.texts ? plural(item.texts, 'text') : '', item.arrows ? plural(item.arrows, 'arrow') : ''].filter(Boolean).join(' · ');

/**
 * getState()    the canvas state to keep
 * hasContent()  whether there is anything on the canvas to lose
 * apply(state)  replaces the canvas with a state (the page reloads); throws, with words, when it cannot
 * status(text)  a short message for the person
 */
export function createLayouts({ getState, hasContent, apply, status }) {
  const $ = selector => document.querySelector(selector);
  const saveDialog = $('#save-layout-dialog'), nameInput = $('#save-layout-name'), saveError = $('#save-layout-error');
  const projectButton = $('#save-layout-project'), downloadButton = $('#save-layout-download');
  const drawer = $('#layouts-drawer'), search = $('#layouts-search'), list = $('#layouts-list'), note = $('#layouts-note'), fileInput = $('#load-layout-file');
  const confirm = $('#load-layout-dialog');

  // ---- The dev server ----
  let available = null, folder = 'the layouts folder', items = [], unreadable = [], loading = false, lastFailure = '';
  async function fetchList() {
    try {
      const data = await call('GET', BASE);
      available = true; items = data.layouts; unreadable = data.unreadable ?? []; folder = data.folder || folder; lastFailure = '';
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      available = error.unavailable ? false : available; lastFailure = error.message; items = []; unreadable = [];
    }
    return available;
  }

  // ---- Save ----
  let afterSave = null;
  function syncSaveDialog() {
    projectButton.disabled = available === false;
    projectButton.dataset.tooltipDisabled = UNAVAILABLE;
    $('#save-layout-hint').textContent = available === false
      ? 'Download file gives you a JSON file you can load again or share.'
      : `Save to project keeps it in ${folder}, so anyone on this branch can load it once you commit it. Download file gives you a JSON file instead.`;
  }
  const showSaveError = text => { saveError.textContent = text; saveError.hidden = !text; };
  function openSave(onSaved = null) {
    afterSave = onSaved;
    showSaveError('');
    nameInput.value = defaultLayoutName();
    syncSaveDialog();
    openDialog(saveDialog);
    nameInput.focus(); nameInput.select();
    fetchList().then(syncSaveDialog);
  }
  $('#save-layout-cancel').onclick = () => saveDialog.close();
  function download() {
    const url = URL.createObjectURL(new Blob([layoutFile(getState())], { type: 'application/json' }));
    const link = h('a', { href: url, download: layoutFileName() });
    document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  downloadButton.onclick = () => { download(); saveDialog.close(); status('Layout downloaded.'); afterSave?.(); };
  $('#save-layout-form').onsubmit = async event => {
    event.preventDefault();
    if (projectButton.disabled) return;
    const name = cleanName(nameInput.value);
    if (!name) { showSaveError('Give the layout a name.'); nameInput.focus(); return; }
    showSaveError(''); projectButton.disabled = true;
    try {
      await call('POST', BASE, { name, state: getState() });
      saveDialog.close(); status(`Saved “${name}” to the project.`); afterSave?.();
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (error.unavailable) available = false;
      showSaveError(error.message);
    } finally { syncSaveDialog(); }
  };
  nameInput.addEventListener('input', () => showSaveError(''));

  // ---- Replacing the canvas ----
  let pending = null;
  function showConfirm({ text, error = false }) {
    $('#load-layout-text').textContent = text;
    const cancel = $('#load-layout-cancel'); cancel.textContent = error ? 'Close' : 'Cancel';
    if (error) cancel.dataset.align = 'end'; else delete cancel.dataset.align;
    for (const id of ['#load-layout-save', '#load-layout-replace']) $(id).hidden = error;
    const first = $('#load-layout-save'); first.disabled = false; first.textContent = 'Save current layout first';
    if (!confirm.open) openDialog(confirm);
  }
  const run = state => { try { apply(state); } catch (error) { showConfirm({ text: error.message, error: true }); } };
  /** Load a state. An empty canvas takes it at once; one with content asks first. */
  function request(state, label) {
    if (!hasContent()) { run(state); return; }
    pending = state;
    showConfirm({ text: `Loading ${label} replaces everything on this canvas. Anything you have not saved is lost.` });
  }
  $('#load-layout-cancel').onclick = () => confirm.close();
  confirm.addEventListener('close', () => { pending = null; });
  $('#load-layout-save').onclick = () => openSave(() => { const first = $('#load-layout-save'); first.disabled = true; first.textContent = 'Saved'; });
  $('#load-layout-replace').onclick = () => { if (pending) run(pending); };

  // ---- Upload ----
  $('#layouts-upload').onclick = () => fileInput.click();
  fileInput.onchange = async () => {
    const file = fileInput.files[0]; fileInput.value = '';
    if (!file) return;
    const result = file.size > 5e6 ? { error: 'This file is too large to be a saved layout.' } : parseLayoutFile(await file.text());
    if (result.error) { pending = null; showConfirm({ text: result.error, error: true }); return; }
    request(result.state, `“${file.name}”`);
  };

  // ---- The drawer ----
  const setNote = text => { note.textContent = text; note.hidden = !text; };
  function noteFor(shown) {
    const parts = [];
    if (loading) parts.push('Loading layouts…');
    else if (available === false) parts.push(`${lastFailure || UNAVAILABLE} You can still upload a file.`);
    else if (lastFailure) parts.push(lastFailure);
    else if (!items.length) parts.push('No layouts are saved in the project yet. Choose Save, then Save to project, to add one.');
    else if (!shown.length) parts.push(`No layout matches “${search.value.trim()}”.`);
    if (unreadable.length) parts.push(`${plural(unreadable.length, 'file')} in the folder could not be read (${unreadable.join(', ')}). A merge may have broken ${unreadable.length === 1 ? 'it' : 'them'}.`);
    setNote(parts.join(' '));
  }
  function render() {
    closeMenu();
    const query = search.value.trim().toLowerCase();
    const shown = items.filter(item => !query || `${item.name} ${item.createdBy}`.toLowerCase().includes(query));
    list.replaceChildren(...shown.map(row));
    noteFor(shown);
  }
  // A row is the layout's name and details as one button, then Rename and Delete.
  function row(item) {
    const li = h('li', { class: 'layout-row', dataset: { id: item.id } });
    const open = h('button', { type: 'button', class: 'layout-open', 'aria-label': `Load ${item.name}` },
      h('span', { class: 'layout-name' }, item.name), h('span', { class: 'layout-meta' }, metaOf(item)));
    open.onclick = () => loadFromProject(item);
    const more = Button({ variant: 'ghost', icon: 'dots-row', label: `More actions for ${item.name}`, tooltip: 'More', 'aria-haspopup': 'menu', onClick: () => openMenu(more, li, item) });
    li.append(open, h('div', { class: 'layout-actions' }, more));
    return li;
  }
  // The drawer's own toast: a message, and an Undo button when there is something to undo.
  const toastText = $('#layouts-toast-text'), undoButton = $('#layouts-toast-undo');
  let undo = null;
  watchToast({ toast: $('#layouts-toast'), text: toastText, close: $('#layouts-toast-close'), onHide() { undo = null; undoButton.hidden = true; } });
  function say(message, onUndo) { undo = onUndo ?? null; undoButton.hidden = !undo; toastText.textContent = message; }
  undoButton.addEventListener('click', () => { const run = undo; toastText.textContent = ''; run?.(); });
  // One menu serves every row: Rename and Delete for the row it was opened from.
  const menu = $('#layout-menu');
  let target = null, chose = false;
  function openMenu(button, li, item) {
    target = { button, li, item }; chose = false;
    menu.showPopover();
    const box = button.getBoundingClientRect(), width = menu.offsetWidth, height = menu.offsetHeight, gap = 4, inset = 8;
    menu.style.left = `${Math.max(inset, Math.min(box.right - width, innerWidth - width - inset))}px`;
    menu.style.top = `${box.bottom + gap + height > innerHeight - inset ? Math.max(inset, box.top - gap - height) : box.bottom + gap}px`;
    menu.focus({ preventScroll: true });
  }
  function closeMenu() { if (menu.matches(':popover-open')) menu.hidePopover(); }
  menu.addEventListener('toggle', event => {
    if (event.newState === 'closed' && !chose && target?.button.isConnected) target.button.focus({ preventScroll: true });
  });
  menuKeys(menu);
  menu.addEventListener('click', event => {
    const choice = event.target.closest('#layout-rename,#layout-delete');
    if (!choice || !target) return;
    const { li, item } = target; chose = true; menu.hidePopover();
    if (choice.id === 'layout-rename') beginRename(li, item); else askDelete(li, item);
  });
  const failed = error => { if (!(error instanceof ApiError)) throw error; if (error.unavailable) available = false; lastFailure = error.message; };
  async function refresh() { loading = !items.length; render(); await fetchList(); loading = false; render(); }
  async function loadFromProject(item) {
    try {
      const layout = await call('GET', `${BASE}/${item.id}`);
      const result = parseLayoutFile(JSON.stringify({ format: 'tio-canvas-layout', state: layout.state }));
      if (result.error) { showConfirm({ text: result.error, error: true }); return; }
      request(result.state, `“${item.name}”`);
    } catch (error) { failed(error); render(); }
  }
  function beginRename(li, item) {
    const input = h('input', { class: 'ui-input layout-rename', value: item.name, maxlength: 100, 'aria-label': `New name for ${item.name}`, autocomplete: 'off', spellcheck: false });
    let done = false;
    const finish = async save => {
      if (done) return; done = true;
      const name = cleanName(input.value);
      if (!save || !name || name === item.name) { render(); return; }
      input.disabled = true;
      try { await call('PATCH', `${BASE}/${item.id}`, { name }); await fetchList(); } catch (error) { failed(error); }
      render();
    };
    input.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.key === 'Enter') { event.preventDefault(); finish(true); }
      else if (event.key === 'Escape') { event.preventDefault(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
    li.querySelector('.layout-open').replaceWith(input);
    li.querySelector('.layout-actions').hidden = true;
    input.focus(); input.select();
  }
  function askDelete(li, item) {
    const actions = li.querySelector('.layout-actions');
    const keep = Button({ size: 'sm', onClick: render }, 'Keep');
    const remove = Button({ size: 'sm', variant: 'primary', onClick: async () => {
      remove.disabled = keep.disabled = true;
      try {
        // Kept whole, so Undo can put the very same file back.
        const whole = await call('GET', `${BASE}/${item.id}`);
        await call('DELETE', `${BASE}/${item.id}`); await fetchList();
        say(`Deleted “${item.name}”.`, async () => {
          try { await call('PUT', `${BASE}/${item.id}`, whole); await fetchList(); say(`Restored “${item.name}”.`); } catch (error) { failed(error); say(lastFailure); }
          render();
        });
      } catch (error) { failed(error); }
      render();
    } }, 'Delete');
    actions.replaceChildren(h('span', { class: 'layout-ask' }, 'Delete this layout?'), keep, remove);
    keep.focus();
  }
  function openLoad() {
    toastText.textContent = '';
    search.value = '';
    openDialog(drawer);
    refresh();
  }
  search.addEventListener('input', render);
  search.addEventListener('keydown', event => { if (event.key === 'Escape' && search.value) { event.stopPropagation(); event.preventDefault(); search.value = ''; render(); } });

  return { openSave, openLoad };
}
