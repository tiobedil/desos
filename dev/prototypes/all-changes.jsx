// Prototype for the Product change log: "All changes" with many pages, many states and many days, so the accordions, the
// spacing, the date field and the search can be judged with real quantities. The window is the real ChangelogApp; only the
// dev server's answers are made up here (the fetch below), so nothing is read from or written to the project.
// Not part of the published package.
import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit } from 'dialkit';
import 'dialkit/styles.css';
import { h, Icon } from '../../client/ui/index.js';
import { ChangelogApp } from '../../client/home/changelog-app.js';
import { allChanges } from '../../src/product-changelog-all.js';
import { parseScope, pageScope, stateScope } from '../../src/product-changelog-scope.js';

// ---- Made-up project: pages, states, and a long history ----
const PAGES = [
  ['home', 'Home', 'production'], ['login', 'Sign in', 'production'], ['pricing', 'Pricing', 'production'], ['checkout', 'Checkout', 'production'],
  ['dashboard', 'Dashboard', 'production'], ['settings', 'Settings', 'production'], ['profile', 'Profile', 'production'], ['search', 'Search', 'production'],
  ['onboarding', 'Onboarding', 'prototype'], ['chat', 'Chat', 'prototype'],
].map(([id, title, kind]) => ({ id, title, kind }));
const STATES = {
  login: ['Empty', 'Filled', 'Wrong password', 'Signed in'], checkout: ['Empty cart', 'Card declined', 'Success'], dashboard: ['Loading', 'Empty', 'Error'],
  settings: ['Saved', 'Error'], search: ['No results', 'Many results'], onboarding: ['Step one', 'Step two', 'Done'],
};
const states = Object.entries(STATES).flatMap(([page, titles]) => titles.map(title => ({ id: stateScope(page, title.toLowerCase().replace(/\W+/g, '-')), page, name: title.toLowerCase().replace(/\W+/g, '-'), title })));
const SENTENCES = {
  new: ['A saved view remembers your filters.', 'You can drag a row to put it where you want.', 'A shortcut opens the quick menu.', 'Pasting a link now fills in its title.', 'A new tab shows what you did last.'],
  improved: ['The header is calmer and easier to read.', 'Buttons are easier to hit on a phone.', 'Long names now wrap instead of being cut.', 'Errors say what to do next.', 'The list keeps your place when you come back.'],
  fixed: ['The page no longer jumps while it loads.', 'Pressing Enter twice no longer sends it twice.', 'The date no longer shows a day early.', 'Dark mode keeps its colours after a reload.'],
  faster: ['The list opens at once, even with thousands of rows.', 'Images load as you scroll to them.'],
};

function seeded(seed) { let a = seed; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const random = seeded(2026);
const pick = list => list[Math.floor(random() * list.length)];
const dayOf = back => { const d = new Date(Date.UTC(2026, 11, 20)); d.setUTCDate(d.getUTCDate() - back); return d.toISOString().slice(0, 10); };

const scopes = {};
let counter = 0;
const write = (scope, day, type, text, id, title) => {
  const body = scopes[scope] ??= { ...(title ? { title } : {}), entries: {} };
  (body.entries[day] ??= []).push({ id, type, text });
};
for (let back = 0; back < 75; back++) {
  if (random() < 0.35) continue;
  const day = dayOf(back);
  for (let n = 0, count = 1 + Math.floor(random() * 4); n < count; n++) {
    const type = pick(Object.keys(SENTENCES)), text = pick(SENTENCES[type]), id = `c${counter++}`;
    const kind = random();
    if (kind < 0.12) write('global', day, type, text, id);
    else if (kind < 0.45) {
      // One change that touched several pages: written into each of them.
      const wide = [...PAGES].sort(() => random() - 0.5).slice(0, 2 + Math.floor(random() * 4));
      for (const page of wide) write(pageScope(page.id), day, type, text, id);
    } else if (kind < 0.75) {
      const withStates = Object.keys(STATES), page = pick(withStates), named = states.filter(state => state.page === page);
      for (const state of [...named].sort(() => random() - 0.5).slice(0, 1 + Math.floor(random() * 3))) write(state.id, day, type, text, id);
      if (random() < 0.5) write(pageScope(page), day, type, text, id);
    } else write(pageScope(pick(PAGES).id), day, type, text, id);
  }
}
write(pageScope('old-pricing'), dayOf(60), 'improved', 'The old plans page showed prices more clearly.', 'old1', 'Old pricing');
write(stateScope('old-pricing', 'annual'), dayOf(58), 'new', 'Pick yearly billing to save two months.', 'old2', 'Old pricing / Annual');

const data = { format: 'desos-product-changelog', reviewedThrough: null, scopes };
const trees = { production: { folders: ['Account', 'Shop'], place: { login: 'Account', profile: 'Account', settings: 'Account', pricing: 'Shop', checkout: 'Shop' }, order: {} } };
const rowOf = (scope, title, kind) => {
  const entries = data.scopes[scope]?.entries ?? {}, days = Object.keys(entries).sort();
  return { scope, title, kind, changes: Object.values(entries).reduce((sum, items) => sum + items.length, 0), days: days.length, latest: days.at(-1) ?? null };
};
const log = { reviewedThrough: null, behind: 0, scopes: [rowOf('global', 'Global', 'global'),
  ...PAGES.flatMap(page => [rowOf(pageScope(page.id), page.title, 'page'), ...states.filter(state => state.page === page.id).map(state => rowOf(stateScope(state.page, state.name), `${page.title} / ${state.title}`, 'state'))]),
  ...Object.keys(data.scopes).filter(scope => parseScope(scope) && !PAGES.some(page => scope === pageScope(page.id)) && !states.some(state => state.id === scope) && scope !== 'global').map(scope => rowOf(scope, data.scopes[scope].title, 'deleted'))] };

// The dev server's answers to the Product change log, made up.
const answer = body => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
const realFetch = window.fetch.bind(window);
window.fetch = (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input.url, location.href);
  if (!url.pathname.startsWith('/desos/api/product-changelog')) return realFetch(input, init);
  const rest = url.pathname.slice('/desos/api/product-changelog'.length);
  if (rest === '/version') return Promise.resolve(answer({ version: 'prototype' }));
  if (rest === '/all') {
    const get = name => url.searchParams.get(name) || undefined;
    return new Promise(resolve => setTimeout(() => resolve(answer(allChanges(data, { pages: PAGES, states, trees, query: get('query'), from: get('from'), to: get('to'), before: get('before'), limit: Number(get('limit')) || 10 }))), 120));
  }
  return Promise.resolve(answer({ pages: PAGES.map(page => ({ ...page, src: `/${page.id}.html` })), states, trees, warnings: [], log, version: 'prototype' }));
};

// ---- The window ----
const app = ChangelogApp({ say: () => {}, storageKey: 'desos:prototype:all-changes', run: async () => ({ results: [] }), openLog: () => {} });
const win = h('div', { class: 'os-window', dataset: { focused: '' } },
  h('header', { class: 'os-titlebar' }, h('span', { class: 'os-title-icon', 'aria-hidden': 'true' }, h('span', { class: 'os-dock-icon', dataset: { app: 'changelog' } }, Icon('changelog'))),
    h('span', { class: 'os-title' }, 'Product change log'), h('div', { class: 'os-toolbar' }, app.toolbar)),
  h('div', { class: 'os-body' }, app.el));
const stage = h('div', { id: 'stage' }, win);
document.body.prepend(stage);
app.refresh();

function Controls() {
  const { theme } = useDialKit('All changes', { theme: { type: 'select', options: ['light', 'dark'], default: 'light' } });
  useEffect(() => { document.documentElement.toggleAttribute('data-dark', theme === 'dark'); }, [theme]);
  return <DialRoot theme={theme} />;
}
createRoot(document.body.appendChild(document.createElement('div'))).render(<Controls />);
