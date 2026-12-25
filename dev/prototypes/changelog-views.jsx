// Prototype: the Product change log as one timeline, so what changed is read without opening anything, in the home screen's own
// window (home/windows.js). It reads one flat list of changes, each written once with the pages it touched (the proposed shape),
// not a copy per page:
//   { id, day, type, title, detail, pages: [] }   a page id or "<page>/<state>"; none = the whole product
// Real data is read from dev/site/changelog-data.local.json when it is there (kept out of git); else the sample below.
// Not part of the published package.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createPortal } from 'react-dom';
import { DialRoot, useDialKit } from 'dialkit';
import 'dialkit/styles.css';
import './changelog-views.css';
import { h, Icon, Input, SelectField, CopyButton } from '../../client/ui/index.js';
import '../../client/tooltip.js';
import { createDesktop } from '../../client/home/windows.js';
import { fillPrompt } from '../../client/home/changelog-app.js';
import { DateRange } from '../../client/home/date-range.js';
import { daysInRange, textPlaces, highlight } from '../../client/product-changelog-model.js';

const TYPES = [['new', 'New'], ['improved', 'Improved'], ['fixed', 'Fixed'], ['faster', 'Faster']];
const LABEL = Object.fromEntries(TYPES);

// ---- Sample data: what a new user of desOS might have ----
const SAMPLE = {
  pages: { home: 'Home', pricing: 'Pricing', login: 'Sign in', checkout: 'Checkout', account: 'Account', search: 'Search' },
  changes: [
    ['2026-12-23', 'new', 'Pay in two parts', 'Checkout can split a payment between a card and a bank transfer.', ['checkout']],
    ['2026-12-23', 'fixed', 'Prices no longer jump', 'The plan prices stay still while the page loads.', ['pricing']],
    ['2026-12-21', 'faster', 'Search opens at once', 'Results show as you type, even with thousands of items.', ['search']],
    ['2026-12-18', 'improved', 'Calmer notices', 'Success and error messages share one quiet style with a close button.', []],
    ['2026-12-18', 'new', 'Stay signed in', 'Sign in remembers you for a month.', ['login', 'account']],
    ['2026-12-14', 'improved', 'Works on tablets', 'The side menu folds to icons and tables drop their least important columns.', []],
    ['2026-12-10', 'fixed', 'Dates show the right day', 'A date near midnight no longer shows a day early.', ['account', 'checkout']],
  ].map(([day, type, title, detail, pages], i) => ({ id: `s${i}`, day, type, title, detail, pages })),
  states: { 'login/wrong-password': 'Sign in · Wrong password', 'checkout/empty': 'Checkout · Empty cart', 'search/no-results': 'Search · No results' },
  example: { id: 'example-wide', day: '2026-12-24', type: 'improved', title: 'Buttons are easier to hit (example)', detail: 'Made up to show a change on many pages: every button is a little taller.',
    pages: ['home', 'pricing', 'login', 'checkout', 'account', 'search', 'login/wrong-password', 'checkout/empty', 'search/no-results'] },
};
// The content that breaks a layout: a very long title, a change on every page, long page names, a long sentence.
const WORST = {
  states: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`p${i}/s`, `Financial report and reconciliation ${i} · A state with a long name that will not fit`])),
  pages: Object.fromEntries(Array.from({ length: 18 }, (_, i) => [`p${i}`, i % 3 ? `Page ${i}` : `Financial report and reconciliation ${i}`])),
  changes: Array.from({ length: 30 }, (_, i) => ({
    id: `w${i}`, day: `2026-12-${String(23 - Math.floor(i / 4)).padStart(2, '0')}`, type: TYPES[i % 4][0],
    title: i % 5 === 0 ? 'A very long title that somebody wrote because they could not decide what mattered most in this change' : `Change number ${i}`,
    detail: 'A long explanation of what changed, why it changed, who will notice it and what they should do differently from now on when they use the product.',
    pages: i % 6 === 0 ? [...Array.from({ length: 18 }, (_, n) => `p${n}`), ...Array.from({ length: 12 }, (_, n) => `p${n}/s`)] : i % 6 === 1 ? [] : [`p${i % 18}`],
  })),
};

const DAY = { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' };
const SHORT = { day: 'numeric', month: 'short', timeZone: 'UTC' };
const format = (day, options = DAY) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', options);
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const byDay = changes => [...changes.reduce((days, change) => days.set(change.day, [...(days.get(change.day) ?? []), change]), new Map())];
// Each field on its own, so a match is always somewhere it can be marked.
const has = (text, query) => String(text).toLowerCase().includes(query.toLowerCase());
const matches = (change, query, names) => !query || [change.title, change.detail, ...change.pages.map(id => names[id])].some(text => has(text, query));

// ---- "New for you": what this person has not seen ----
// Kept in this browser: { day, ids }, the changes there were when the window was last closed. A change whose id is not in it
// is new. Ids, not days: the log only has days, so a change written later the same day would be missed. No record yet (the
// first visit) marks nothing. Read when the window opens and kept while it is open; written when it closes.
const SEEN = 'desos:prototype:changelog-seen';
const today = () => new Date().toLocaleDateString('sv');
const markSeen = changes => ({ day: today(), ids: changes.map(change => change.id) });
const readSeen = () => { try { const value = JSON.parse(localStorage.getItem(SEEN)); return Array.isArray(value?.ids) ? value : null; } catch { return null; } };
const writeSeen = value => { try { localStorage.setItem(SEEN, JSON.stringify(value)); } catch { /* private mode: nothing is kept */ } };
/** The record a preview starts with; 'this browser' is the real one. */
const startSeen = (visit, changes) => visit === 'this browser' ? readSeen()
  : visit === '4 new' ? { day: '2026-12-17', ids: changes.slice(3).map(change => change.id) }
  : visit === 'nothing new' ? { day: '2026-12-18', ids: changes.map(change => change.id) }
  : null;

// ---- Pieces ----
const TypeTag = ({ type }) => <span className="cv-type" data-type={type}>{LABEL[type]}</span>;

/** A node made by the canvas's own components (client/ui), held by React: made again when `deps` change, removed with React's. */
function Dom({ make, deps = [], className }) {
  const holder = useRef(null);
  useEffect(() => {
    const [node, clean] = [make()].flat();
    holder.current.append(node);
    return () => { node.remove(); clean?.(); };
  }, deps);
  return <span className={className} ref={holder} />;
}

/** The canvas's own select, kept in step with `value`; its menu lives on the body, so it goes with it. */
function PageSelect({ pages, value, onChange }) {
  const field = useRef(null), change = useRef(onChange);
  change.current = onChange;
  useEffect(() => { field.current.select.value = value; field.current.sync(); }, [value, pages]);
  return <Dom className="cv-slot" deps={[pages]} make={() => {
    const made = SelectField({ id: 'cv-page', label: 'Page', options: [{ value: '', label: 'All pages' }, ...Object.entries(pages).map(([id, name]) => ({ value: id, label: name }))] });
    made.select.addEventListener('change', () => change.current(made.select.value));
    field.current = made;
    return [made, () => made.menu.remove()];
  }} />;
}

/** The home screen's search field, with its icon and Clear button. */
function Search({ value, onChange }) {
  const input = useRef(null), change = useRef(onChange);
  change.current = onChange;
  useEffect(() => { if (input.current.value !== value) input.current.value = value; }, [value]);
  return <Dom className="cv-slot" make={() => {
    const wrap = Input({ type: 'search', icon: 'search', placeholder: 'Search changes', 'aria-label': 'Search changes' });
    input.current = wrap.querySelector('input');
    input.current.addEventListener('input', () => change.current(input.current.value));
    return wrap;
  }} />;
}

/** A text with the searched words marked, the way the Product change log marks them. */
function Marked({ text, query }) {
  const places = textPlaces(text, query);
  return places.length ? highlight(text, places).map((part, index) => part.mark ? <mark className="cl-mark" key={index}>{part.text}</mark> : part.text) : text;
}

const isState = id => id.includes('/');
const pageOf = id => id.split('/')[0];

/** One page or state as a chip; a press shows only that page's changes. A state has the canvas's state icon. */
function Chip({ id, names, onPage, query }) {
  return <button type="button" className="cv-chip" onClick={() => onPage(pageOf(id))} title={`Show only ${names[pageOf(id)]}`}>
    {isState(id) && <Dom className="cv-slot" make={() => Icon('state')} />}<span><Marked text={names[id]} query={query} /></span>
  </button>;
}

/**
 * "+7" for the chips that did not fit, and behind it every page and state of the change, the ones already shown too, so
 * the list is read in one place: pages, then states. The card opens as the pointer arrives (or on focus or a press) and stays
 * while the pointer is in it, so one of them can be chosen.
 */
function More({ ids, shown, names, onPage, query }) {
  const [open, setOpen] = useState(false);
  const button = useRef(null), card = useRef(null), timer = useRef(0);
  const later = (value, ms) => { clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(value), ms); };
  const stay = () => clearTimeout(timer.current);
  useEffect(() => () => clearTimeout(timer.current), []);
  useLayoutEffect(() => {
    if (!open) return;
    const node = card.current;
    node.showPopover();
    // Under the chip, its right edge on the chip's; above it when only that side holds it all. Never over the chip: when
    // neither side is tall enough, it takes the taller one and scrolls.
    node.style.maxHeight = '';
    const at = button.current.getBoundingClientRect(), width = node.offsetWidth, height = node.offsetHeight;
    const below = innerHeight - at.bottom - 14, above = at.top - 14;
    const under = height <= below || (height > above && below >= above);
    node.style.maxHeight = `${under ? below : above}px`;
    node.style.left = `${Math.max(8, Math.min(at.right - width, innerWidth - width - 8))}px`;
    node.style.top = `${under ? at.bottom + 6 : at.top - 6 - Math.min(height, above)}px`;
    // The chip moves away when the list scrolls, so the card goes; scrolling inside the card does not.
    const away = event => { if (!node.contains(event.target)) setOpen(false); };
    const key = event => { if (event.key === 'Escape') { setOpen(false); button.current.focus(); } };
    addEventListener('scroll', away, true); addEventListener('keydown', key);
    return () => { removeEventListener('scroll', away, true); removeEventListener('keydown', key); };
  }, [open]);
  const groups = [['Pages', ids.filter(id => !isState(id))], ['States', ids.filter(isState)]].filter(([, list]) => list.length);
  const hidden = ids.slice(shown), hit = query && hidden.some(id => has(names[id], query));
  return <>
    <button type="button" className="cv-chip" ref={button} aria-expanded={open} aria-label={`${hidden.length} more. All: ${ids.map(id => names[id]).join(', ')}`}
      onPointerEnter={() => later(true, 80)} onPointerLeave={() => later(false, 160)} onFocus={() => later(true, 0)} onBlur={() => later(false, 160)} onClick={() => { stay(); setOpen(true); }}>
      {hit ? <mark className="cl-mark">+{hidden.length}</mark> : `+${hidden.length}`}
    </button>
    {open && createPortal(<div className="ui-panel ui-menu cv-more" popover="manual" ref={card} onPointerEnter={stay} onPointerLeave={() => later(false, 160)} onFocus={stay} onBlur={() => later(false, 160)}>
      {groups.map(([label, list]) => <section key={label}>
        <h5>{label}<span>{list.length}</span></h5>
        {list.map(id => <button type="button" key={id} className="cv-more-item" onClick={() => { setOpen(false); onPage(pageOf(id)); }}>
          {isState(id) && <Dom className="cv-slot" make={() => Icon('state')} />}<span><Marked text={names[id]} query={query} /></span>
        </button>)}
      </section>)}
    </div>, document.body)}
  </>;
}

/** The pages and states a change touched. A few by name; the rest behind "+7". What was searched for comes first, so it is seen. */
function Pages({ change, names, onPage, query, max = 3 }) {
  if (!change.pages.length) return <span className="cv-pages"><span className="cv-chip" data-all="">All pages</span></span>;
  const pages = query ? [...change.pages].sort((a, b) => has(names[b], query) - has(names[a], query)) : change.pages;
  // One left over is shown as itself: "+1" would take the same room and say less.
  const shown = pages.length > max + 1 ? max : pages.length;
  return <span className="cv-pages">
    {pages.slice(0, shown).map(id => <Chip key={id} id={id} names={names} onPage={onPage} query={query} />)}
    {pages.length > shown && <More ids={pages} shown={shown} names={names} onPage={onPage} query={query} />}
  </span>;
}

function Row({ change, names, onPage, details, fresh, query }) {
  return <li className="cv-row" data-fresh={fresh || undefined}>
    <TypeTag type={change.type} />
    <div className="cv-text">
      {/* New for you: the title is in the brand colour, and says so to a screen reader, which cannot see colour. */}
      <h4 title={fresh ? 'New since your last visit' : undefined}><Marked text={change.title} query={query} />{fresh && <span className="cv-hidden"> (new)</span>}</h4>
      {/* A match in a hidden detail shows the detail: otherwise nothing says why the change is listed. */}
      {(details || (query && has(change.detail, query))) && <p><Marked text={change.detail} query={query} /></p>}
    </div>
    <Pages change={change} names={names} onPage={onPage} query={query} />
  </li>;
}

function Days({ changes, names, onPage, details, fresh, query }) {
  return byDay(changes).map(([day, items]) => <section className="cv-day" key={day}>
    <h3><time dateTime={day}>{format(day)}</time></h3>
    <ul>{items.map(change => <Row key={change.id} change={change} names={names} onPage={onPage} details={details} fresh={fresh.has(change.id)} query={query} />)}</ul>
  </section>);
}

const Empty = ({ title, children, onReset }) => <div className="cv-empty">
  <strong>{title}</strong><p>{children}</p>
  {onReset && <button type="button" className="cv-chip" onClick={onReset}>Show everything</button>}
</div>;

/** The Product change log's own date field and calendar: one day or a range, with a dot on the days that have changes. */
function DateFilter({ changes, value, onChange }) {
  const picker = useRef(null), change = useRef(onChange);
  change.current = onChange;
  const field = <Dom className="cv-slot" make={() => {
    picker.current = DateRange({ id: 'cv-days', onChange: range => change.current(range) });
    return [picker.current.el, () => picker.current.close()];
  }} />;
  useEffect(() => { picker.current.setDays(changes); picker.current.disable(!changes.length); }, [changes]);
  useEffect(() => { picker.current.set(value); }, [value]);
  return field;
}

// ---- What the window holds: days, search and page in its title bar, one list under it that scrolls to its edge ----
function Timeline({ data, seen, details, behind, toolbar, body }) {
  const [query, setQuery] = useState(''), [page, setPage] = useState(''), [range, setRange] = useState(null);
  const needle = query.trim();
  const names = useMemo(() => ({ ...data.pages, ...data.states }), [data.pages, data.states]);
  // A page's changes are its own and its states'.
  const shown = daysInRange(data.changes, range).filter(change => (!page || change.pages.some(id => pageOf(id) === page)) && matches(change, needle, names));
  const fresh = new Set(seen ? data.changes.filter(change => !seen.ids.includes(change.id)).map(change => change.id) : []);
  return <>
    {createPortal(<div className="cv-toolbar">
      <DateFilter changes={data.changes} value={range} onChange={setRange} />
      <Search value={query} onChange={setQuery} />
      <PageSelect pages={data.pages} value={page} onChange={setPage} />
    </div>, toolbar)}
    {createPortal(<div className="cv-scroll">
      {/* The Product change log's own notice for commits no agent has written in yet, as it is today. */}
      {behind > 0 && <div className="fm-notice cv-notice" role="status">
        <span className="fm-notice-text">{plural(behind, 'commit')} {behind === 1 ? 'is' : 'are'} not in the change log yet. Ask your agent to write them in.</span>
        <Dom className="cv-slot" deps={[behind]} make={() => CopyButton('Copy prompt', fillPrompt(behind))} />
      </div>}
      {/* The canvas's own callout: tinted when there is something new, quiet grey when not, none on the first visit. */}
      {seen && !seen.firstVisit && data.changes.length > 0 && <p className="ui-callout cv-lede" data-variant={fresh.size ? 'accent' : 'neutral'}>
        {fresh.size ? <><strong>{plural(fresh.size, 'new change')}</strong> since your last visit on {format(seen.day, SHORT)}.</> : `Nothing new since your last visit on ${format(seen.day, SHORT)}.`}
      </p>}
      {!data.changes.length ? <Empty title="No changes yet">Changes show here after your agent writes them.</Empty>
        : shown.length ? <Days changes={shown} names={names} onPage={setPage} details={details} fresh={fresh} query={needle} />
        : <Empty title="No change matches" onReset={() => { setQuery(''); setPage(''); setRange(null); }}>Try other words, days or a page.</Empty>}
    </div>, body)}
  </>;
}

// ---- The home screen's desktop with this one app: its window, and its dock icon to open it again ----
function openDesktop({ onOpen, onClose }) {
  const layer = h('div', { class: 'os-windows' });
  const icon = h('button', { type: 'button', class: 'os-dock-app', 'aria-label': 'Product change log', 'data-tooltip': 'Product change log' },
    h('span', { class: 'os-dock-icon', dataset: { app: 'changelog' } }, Icon('changelog')), h('span', { class: 'os-dock-dot', 'aria-hidden': 'true' }));
  // The count on the icon: how many changes this person has not seen.
  const badge = h('span', { class: 'cv-badge', hidden: true, 'aria-hidden': 'true' });
  icon.append(badge);
  const dock = h('nav', { class: 'os-dock', 'aria-label': 'Apps' }, icon);
  document.body.append(h('main', { class: 'os-desktop' }, layer, dock));
  const desktop = createDesktop({
    layer, storageKey: 'desos:prototype:changelog-views',
    room: () => ({ width: innerWidth, height: innerHeight, margin: 24, bottom: dock.offsetHeight + 24 }),
    apps: [{ id: 'changelog', title: 'Product change log', icon: 'changelog', mount(win) { onOpen({ toolbar: win.toolbar, body: win.body }); return { close: onClose }; } }],
    onChange: ({ open }) => icon.toggleAttribute('data-running', open.includes('changelog')),
  });
  icon.addEventListener('click', () => desktop.open('changelog'));
  // The window starts closed, as on the home screen: the count is what says there is something to open it for.
  return count => {
    badge.hidden = !count;
    badge.textContent = count > 99 ? '99+' : String(count || '');
    const label = count ? `Product change log, ${plural(count, 'new change')}` : 'Product change log';
    icon.setAttribute('aria-label', label);
    icon.dataset.tooltip = label;
  };
}

function App() {
  const [real, setReal] = useState(undefined);
  useEffect(() => { fetch('/changelog-data.local.json').then(response => response.ok ? response.json() : null).catch(() => null).then(setReal); }, []);
  // ?data=, ?visit=, ?behind= and ?theme= set where the panel starts, so one case can be linked to.
  const asked = new URLSearchParams(location.search);
  const actions = useRef(null);
  const values = useDialKit('Change log views', {
    data: { type: 'select', options: ['project', 'sample', 'worst case', 'empty'], default: asked.get('data') ?? 'project' },
    visit: { type: 'select', options: ['4 new', 'first visit', 'nothing new', 'this browser'], default: asked.get('visit') ?? '4 new' },
    agentAddsAChange: { type: 'action', label: 'Agent adds a change' },
    forgetMyVisits: { type: 'action', label: 'Forget my visits' },
    commitsNotLogged: { type: 'select', options: ['3', '1', '0'], default: asked.get('behind') ?? '3' },
    manyPagesExample: asked.get('example') !== 'off',
    badgeNumber: { type: 'select', options: ['real', '1', '12', '128'], default: asked.get('badge') ?? 'real' },
    details: true,
    theme: { type: 'select', options: ['light', 'dark'], default: asked.get('theme') ?? 'light' },
  }, { id: 'change-log-views', onAction: path => actions.current?.(path) });
  useEffect(() => { document.documentElement.toggleAttribute('data-dark', values.theme === 'dark'); }, [values.theme]);

  const base = useMemo(() => values.data === 'empty' ? { pages: SAMPLE.pages, changes: [] } : values.data === 'worst case' ? WORST : values.data === 'sample' ? SAMPLE : real ?? SAMPLE, [values.data, real]);
  const [added, setAdded] = useState([]);
  const example = values.manyPagesExample && values.data !== 'empty' ? base.example : null;
  const data = useMemo(() => ({ pages: base.pages, states: base.states, changes: [...added, ...(example ? [example] : []), ...base.changes] }), [base, added, example]);

  // The window, a new one (`opened`) each time it is opened.
  const [slots, setSlots] = useState(null), [opened, setOpened] = useState(0), [shown, setShown] = useState(false), isOpen = useRef(false);
  const setBadge = useRef(null);
  const closing = useRef(null), closedSeen = useRef(undefined);
  useEffect(() => { closedSeen.current = undefined; setAdded([]); }, [values.visit, base]);
  // Read when the window opens, and kept while it is open: the marks do not vanish under the reader.
  const seen = useMemo(() => closedSeen.current ?? startSeen(values.visit, base.changes), [values.visit, base, opened]);
  closing.current = () => {
    isOpen.current = false;
    setShown(false);
    closedSeen.current = markSeen(data.changes);
    if (values.visit === 'this browser') writeSeen(closedSeen.current);
  };
  // A first visit has no record yet; what arrives while the window is open is still new.
  const first = useMemo(() => seen ? null : { ids: base.changes.map(change => change.id) }, [seen, base]);
  actions.current = path => {
    if (path === 'agentAddsAChange') setAdded(list => [{ id: `added-${Date.now()}`, day: today(), type: 'new', title: `A change the agent just wrote (${list.length + 1})`, detail: 'It is new for you until you close the window.', pages: [] }, ...list]);
    if (path === 'forgetMyVisits') { setAdded([]); try { localStorage.removeItem(SEEN); } catch { /* nothing to forget */ } closedSeen.current = undefined; setOpened(count => count + 1); }
  };
  useEffect(() => {
    setBadge.current = openDesktop({ onOpen: next => { isOpen.current = true; setShown(true); setSlots(next); setOpened(count => count + 1); }, onClose: () => closing.current() });
    // Leaving the page closes the window too.
    addEventListener('pagehide', () => { if (isOpen.current) closing.current(); });
  }, []);

  // Looking at the list clears the count; the titles stay coloured until the window closes.
  const last = closedSeen.current ?? seen;
  const unseen = shown || real === undefined || !last ? 0
    : values.badgeNumber === 'real' ? data.changes.filter(change => !last.ids.includes(change.id)).length : Number(values.badgeNumber);
  useEffect(() => { setBadge.current?.(unseen); });

  return <>
    {/* A new window or other data starts over: no filter is carried across. */}
    {slots && real !== undefined && <Timeline key={`${opened}:${values.data}`} data={data} seen={seen ?? (first && { ...first, firstVisit: true })} details={values.details} behind={Number(values.commitsNotLogged)} {...slots} />}
    <DialRoot theme={values.theme} defaultOpen={false} />
  </>;
}
createRoot(document.body.appendChild(document.createElement('div'))).render(<App />);
