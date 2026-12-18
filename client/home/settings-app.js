// The Settings app of the home screen: a list of settings on the left (General, Change log, Install in a project) and the one
// you chose on the right. It looks like the other apps' windows (Back and Forward, the path; a search tops the list it narrows), minus
// what only a list of files needs: no view switch, no New folder, no count at the bottom. The same pages are in the canvas's More menu.
import { h, Icon, Button, Section, Input, Switch } from '../ui/index.js';
import { NO_RESULTS } from '../ui/spotlight-model.js';
import { createHistory } from './files-model.js';
import { renderSettings } from '../settings.js';
import { renderChangelog, RELEASES_URL } from '../changelog.js';
import { renderInstallGuide } from '../install-guide.js';
import { renderUpdate, renderUpdateMessage } from '../update-guide.js';
import { currentVersion, latestVersion, updateAvailable, checkForUpdate, onUpdateChange } from './update-state.js';

// Words that find a page besides its name.
const PAGES = [
  { id: 'general', label: 'General', icon: 'gear', words: 'theme mode appearance dark light preference tio sideways scroll zoom' },
  { id: 'changelog', label: 'Change log', icon: 'sparkles', words: 'changelog releases version new improved fixed faster' },
  { id: 'install', label: 'Install in a project', icon: 'package', words: 'setup npm node agent prompt terminal' },
  // Reached from the version row at the bottom of the list, not listed in it.
  { id: 'update', label: 'Update', icon: 'package', words: '', hidden: true },
];

export function SettingsApp({ storageKey }) {
  let page = 'general', query = '';
  const history = createHistory(page);

  // ---- The toolbar (in the window's title bar) ----
  const back = Button({ variant: 'ghost', icon: 'arrow-left', label: 'Back', tooltip: true, shortcut: 'mod+[', className: 'fm-nav' });
  const forward = Button({ variant: 'ghost', icon: 'arrow-right', label: 'Forward', tooltip: true, shortcut: 'mod+]', className: 'fm-nav' });
  const crumbs = h('ol', { class: 'os-crumbs', 'aria-label': 'Where you are' });
  const searchWrap = Input({ id: 'settings-app-search', icon: 'search', type: 'search', placeholder: 'Search', 'aria-label': 'Search Settings', autocomplete: 'off', spellcheck: false });
  const search = searchWrap.querySelector('input');
  const toolbar = h('div', { class: 'fm-toolbar' }, h('div', { class: 'fm-history' }, back, forward), crumbs);

  // ---- The list and the page ----
  // The search is the first thing in the list it narrows.
  const pages = h('div', { class: 'settings-app-pages' });
  // The version row, always at the bottom of the list: the version in use, and a button that checks for a newer one (it turns into Update when there is one).
  const versionLabel = h('span', { class: 'settings-app-version-label' }, `v${currentVersion}`);
  const updateButton = Button({ className: 'settings-app-update' }, 'Check for update');
  const versionRow = h('div', { class: 'settings-app-version' }, versionLabel, updateButton);
  const sidebar = h('nav', { class: 'fm-sidebar', 'aria-label': 'Settings' }, searchWrap, pages, versionRow);
  const content = h('div', { class: 'fm-content settings-app-content' });
  const el = h('div', { class: 'fm', id: 'settings-app', dataset: { sidebar: 'true' } }, sidebar, h('div', { class: 'fm-main' }, content));

  // The theme is the canvas's own (kept under the project's key, and under the key the first paint reads).
  let fade = 0;
  function setDark(dark) {
    const root = document.documentElement;
    root.setAttribute('data-theming', ''); clearTimeout(fade); fade = setTimeout(() => root.removeAttribute('data-theming'), 300);
    root.toggleAttribute('data-dark', dark);
    try { localStorage.setItem(`${storageKey}:theme`, dark ? 'dark' : 'light'); localStorage.setItem('canvas:theme', dark ? 'dark' : 'light'); } catch { /* it still applies until the page closes */ }
  }

  function general(body) {
    const dark = Switch({ id: 'setting-dark-mode', label: 'Dark mode', checked: document.documentElement.hasAttribute('data-dark'), 'aria-describedby': 'setting-dark-mode-text' });
    dark.addEventListener('change', event => setDark(event.detail));
    body.append(Section({ title: 'Theme mode', titleId: 'settings-theme', 'aria-labelledby': 'settings-theme' },
      h('div', { class: 'settings-row' },
        h('div', { class: 'settings-copy' }, h('strong', {}, 'Dark mode'), h('p', { id: 'setting-dark-mode-text' }, 'Darker colours for the home screen and every canvas.')),
        dark)));
    const rest = h('div', { class: 'settings-app-rest' });
    renderSettings(rest);
    body.append(...rest.children);
  }
  const drawers = {
    general,
    changelog(body) {
      renderChangelog(body);
      body.append(h('p', { class: 'settings-app-foot' }, 'Older releases are on GitHub. ', Button({ as: 'a', size: 'xs', href: RELEASES_URL, target: '_blank', rel: 'noopener noreferrer' }, 'View all releases')));
    },
    install(body) { renderInstallGuide(body); },
    update(body) {
      const draw = (failed = false) => {
        body.replaceChildren();
        if (failed) renderUpdateMessage(body, { title: 'Could not check for updates', text: 'Check your internet connection and try again.', action: { label: 'Try again', run: run } });
        else if (updateAvailable()) renderUpdate(body, { current: currentVersion, latest: latestVersion() });
        else renderUpdateMessage(body, { title: 'No updates available', text: `You have the latest version, v${currentVersion}.` });
      };
      async function run() {
        body.replaceChildren();
        renderUpdateMessage(body, { title: 'Checking for updates…', text: 'This takes a moment.' });
        try { await checkForUpdate(); if (body.isConnected) draw(); } catch { if (body.isConnected) draw(true); }
      }
      if (updateAvailable()) draw(); else run();
    },
  };

  const matches = entry => !query.trim() || `${entry.label} ${entry.words}`.toLowerCase().includes(query.trim().toLowerCase());
  // The path and the list on the left: drawn again when the page or the search changes. The page itself only when the page does.
  function drawList() {
    back.disabled = !history.canBack; forward.disabled = !history.canForward;
    const current = PAGES.find(entry => entry.id === page);
    // The path starts at the page itself: each setting is its own place, with nothing above it.
    crumbs.replaceChildren(h('li', {}, h('button', { type: 'button', class: 'os-crumb', dataset: { page }, 'aria-current': 'location' }, current.label)));
    const shown = PAGES.filter(entry => !entry.hidden && matches(entry));
    pages.replaceChildren(...(shown.length
      ? shown.map(entry => h('button', { type: 'button', class: 'fm-space', dataset: { page: entry.id, ...(entry.id === page ? { current: '' } : {}) }, 'aria-current': entry.id === page ? 'page' : 'false' }, Icon(entry.icon), h('span', {}, entry.label)))
      : [h('div', { class: 'settings-app-none', role: 'status' }, h('strong', {}, NO_RESULTS.title), h('p', {}, NO_RESULTS.text))]));
  }
  function render() {
    drawList();
    content.replaceChildren();
    content.scrollTop = 0;
    drawers[page](content);
  }
  function go(next, { record = true } = {}) {
    if (record && !history.go(next)) return;
    const focused = pages.contains(document.activeElement) || crumbs.contains(document.activeElement);
    page = next;
    render();
    if (focused) pages.querySelector('[aria-current="page"]')?.focus({ preventScroll: true });
  }

  function showUpdate() {
    const on = updateAvailable();
    updateButton.textContent = on ? 'Update' : 'Check for update';
    updateButton.dataset.variant = on ? 'accent' : 'secondary';
    versionRow.dataset.update = String(on);
  }
  updateButton.addEventListener('click', () => { if (page === 'update') render(); else go('update'); });
  const stopWatching = onUpdateChange(showUpdate);
  showUpdate();
  back.addEventListener('click', () => { const next = history.back(); if (next) go(next, { record: false }); });
  forward.addEventListener('click', () => { const next = history.forward(); if (next) go(next, { record: false }); });
  crumbs.addEventListener('click', event => { const crumb = event.target.closest('[data-page]'); if (crumb) go(crumb.dataset.page); });
  pages.addEventListener('click', event => { const entry = event.target.closest('.fm-space'); if (entry) go(entry.dataset.page); });
  search.addEventListener('input', () => { query = search.value; drawList(); });
  search.addEventListener('keydown', event => {
    if (event.key === 'Escape' && search.value) { event.preventDefault(); event.stopPropagation(); search.value = ''; query = ''; drawList(); }
  });
  function onKey(event) {
    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.key.toLowerCase() === 'f') { event.preventDefault(); search.focus(); search.select(); }
    else if (mod && event.key === '[') { event.preventDefault(); back.click(); }
    else if (mod && event.key === ']') { event.preventDefault(); forward.click(); }
  }
  el.addEventListener('keydown', onKey);
  toolbar.addEventListener('keydown', onKey);

  render();
  return {
    el, toolbar,
    focus() { (pages.querySelector('[aria-current="page"]') ?? search).focus({ preventScroll: true }); },
    refresh: async () => {},
    render,
    close() { stopWatching(); },
    get page() { return page; },
    go,
  };
}
