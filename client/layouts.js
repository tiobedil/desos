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
    const more = Button({ variant: 'ghost', icon: 'dots-row', label: `More actions for ${item.name}`, tooltip: 'More', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onClick: () => openMenu(more, li, item) });
    li.append(open, h('div', { class: 'layout-actions' }, more));
    return li;
  }
  // The drawer's own toast: a message, and an Undo button when there is something to undo.
  const toastText = $('#layouts-toast-text'), undoButton = $('#layouts-toast-undo');
  let undo = null;
  watchToast({ toast: $('#layouts-toast'), text: toastText, close: $('#layouts-toast-close'), onHide() { undo = null; undoButton.hidden = true; } });
  function say(message, onUndo) { undo = onUndo ?? null; undoButton.hidden = !undo; toastText.textContent = message; }
  undoButton.addEventListener('click', () => { const run = undo; toastText.textContent = ''; run?.(); });
  // One menu serves every row: Rename and Delete for the row it was opened from. Delete opens a small
  // confirmation under the menu. Both are popover="manual", so nothing closes them but the rules here:
  // a press outside the confirmation closes only the confirmation; a press outside the menu closes the
  // menu; Escape closes the topmost one. Neither ever closes the drawer.
  const menu = $('#layout-menu'), sure = $('#layout-confirm'), deleteItem = $('#layout-delete');
  let target = null;
  const isShown = element => element.matches(':popover-open');
  function place(element, anchor, align, gap = 4) {
    const box = anchor.getBoundingClientRect(), width = element.offsetWidth, height = element.offsetHeight, inset = 8;
    const left = align === 'end' ? box.right - width : box.left;
    element.style.left = `${Math.max(inset, Math.min(left, innerWidth - width - inset))}px`;
    element.style.top = `${box.bottom + gap + height > innerHeight - inset ? Math.max(inset, box.top - gap - height) : box.bottom + gap}px`;
    element.style.transformOrigin = `${align === 'end' ? 'top right' : 'top left'}`;
  }
  function openMenu(button, li, item) {
    if (isShown(menu) && target?.button === button) { closeMenu(); return; }
    closeMenu();
    target = { button, li, item };
    button.setAttribute('aria-expanded', 'true');
    menu.showPopover();
    place(menu, button, 'end');
    menu.focus({ preventScroll: true });
  }
  function openSure() {
    $('#layout-confirm-text').textContent = 'Delete this layout?';
    sure.showPopover();
    place(sure, menu, 'end', 8);
    deleteItem.setAttribute('aria-expanded', 'true');
    $('#layout-confirm-keep').focus({ preventScroll: true });
  }
  // `refocus`: where focus goes. The menu's Delete item after the confirmation closes alone.
  function closeSure(refocus = true) {
    if (!isShown(sure)) return;
    sure.hidePopover(); deleteItem.setAttribute('aria-expanded', 'false');
    if (refocus && isShown(menu)) deleteItem.focus({ preventScroll: true });
  }
  function closeMenu(refocus = false) {
    closeSure(false);
    if (!isShown(menu)) return;
    menu.hidePopover();
    target?.button.setAttribute('aria-expanded', 'false');
    if (refocus && target?.button.isConnected) target.button.focus({ preventScroll: true });
  }
  menuKeys(menu);
  sure.addEventListener('keydown', event => event.stopPropagation());
  let swallow = false;
  document.addEventListener('pointerdown', event => {
    if (!isShown(menu) || sure.contains(event.target) || menu.contains(event.target)) return;
    if (isShown(sure)) { closeSure(); swallow = true; return; }
    // The row's own three-dots button toggles in its click handler; another row's opens its own menu.
    const dots = event.target.closest('.layout-actions .ui-button');
    if (dots && target?.button.contains(event.target)) return;
    closeMenu();
    // Any other press only closes the menu: it must not also reach the drawer's backdrop and close that.
    if (!dots) swallow = true;
  }, true);
  document.addEventListener('click', event => { if (swallow) { swallow = false; event.stopPropagation(); event.preventDefault(); } }, true);
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !isShown(menu)) return;
    event.preventDefault(); event.stopPropagation();
    if (isShown(sure)) closeSure(); else closeMenu(true);
  }, true);
  drawer.addEventListener('cancel', event => { if (isShown(menu)) event.preventDefault(); });
  drawer.addEventListener('close', () => closeMenu());
  menu.addEventListener('click', event => {
    const choice = event.target.closest('#layout-rename,#layout-delete');
    if (!choice || !target) return;
    if (choice.id === 'layout-delete') { if (isShown(sure)) closeSure(); else openSure(); return; }
    const { li, item } = target; closeMenu(); beginRename(li, item);
  });
  $('#layout-confirm-keep').addEventListener('click', () => closeSure());
  $('#layout-confirm-delete').addEventListener('click', () => { const { item } = target; closeMenu(); deleteLayout(item); });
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
  async function deleteLayout(item) {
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
