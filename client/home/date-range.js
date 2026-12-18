// The date field of a change log: a button that says which days are shown and opens a month calendar under it. A click on a day
// chooses it alone, a click on a second day makes the range between them, and a day with a dot has something in the change log.
// Days after today and days before the first one that has changes cannot be chosen, and neither can the months outside them.
// DateRange({ onChange }) returns { el, set(range), setDays(days), disable(off), close() }. The logic (ranges, months) is in product-changelog-model.js.
import { h, Icon, Button, Menu } from '../ui/index.js';
import { rangeLabel, rangeFull, pickDay, addDays, addMonths, monthStart, monthLabel, monthGrid, clampDay, localToday } from '../product-changelog-model.js';

const WEEK = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

export function DateRange({ id, onChange }) {
  let range = null, withChanges = new Set(), month = null, focusDay = null;

  const text = h('span', { class: 'cl-range-text' }, rangeLabel(null));
  const trigger = h('button', { type: 'button', class: 'ui-input cl-range-button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-label': 'Choose days' }, text);
  const clear = h('button', { type: 'button', class: 'ui-input-clear', hidden: true, 'aria-label': 'Show all days', dataset: { tooltip: 'All days' } }, Icon('close'));
  trigger.dataset.tooltip = rangeFull(null);
  const el = h('span', { class: 'ui-input-wrap cl-range' }, Icon('calendar'), trigger, clear);

  const previous = Button({ variant: 'ghost', icon: 'chevron-left', label: 'Previous month', tooltip: true, className: 'cl-month-step' });
  const next = Button({ variant: 'ghost', icon: 'chevron-right', label: 'Next month', tooltip: true, className: 'cl-month-step' });
  const title = h('strong', { class: 'cl-month-title', 'aria-live': 'polite' });
  const grid = h('div', { class: 'cl-grid', role: 'grid' });
  const legend = h('p', { class: 'cl-legend' }, h('span', { class: 'cl-dot', 'aria-hidden': 'true' }), 'Has changes');
  const all = Button({ size: 'xs' }, 'All days');
  const popover = Menu({ id: `${id}-calendar`, label: 'Choose days', className: 'cl-calendar' },
    h('div', { class: 'cl-month' }, previous, title, next), grid, h('div', { class: 'cl-calendar-foot' }, legend, all));
  popover.setAttribute('role', 'dialog');
  document.body.append(popover);

  const inside = day => range && day >= range.from && day <= range.to;
  // The days that can be chosen: from the first day that has changes to today.
  const bounds = () => ({ min: [...withChanges].sort()[0] ?? localToday(), max: localToday() });
  const allowed = day => { const { min, max } = bounds(); return day >= min && day <= max; };
  function draw() {
    const { min, max } = bounds();
    title.textContent = monthLabel(month);
    previous.disabled = monthStart(month) <= monthStart(min);
    next.disabled = monthStart(month) >= monthStart(max);
    const head = h('div', { class: 'cl-week cl-week-head', role: 'row' }, ...WEEK.map(name => h('span', { role: 'columnheader' }, name)));
    const inMonth = month.slice(0, 7);
    const target = focusDay && focusDay.startsWith(inMonth) ? focusDay : null;
    const first = [target, range?.from, ...[...withChanges].sort().reverse()].find(day => day && day.startsWith(inMonth) && allowed(day))
      ?? monthGrid(month).flat().find(day => day && allowed(day));
    grid.replaceChildren(head, ...monthGrid(month).map(week => h('div', { class: 'cl-week', role: 'row' }, ...week.map((day, column) => {
      if (!day) return h('span', { class: 'cl-blank', role: 'gridcell' });
      const edge = range && (day === range.from || day === range.to);
      // A day of the range joins the day beside it in the same row, so the range reads as one band; where it does not, that side is rounded.
      const joinLeft = Boolean(inside(day) && week[column - 1] && inside(week[column - 1]) && !(day === range.from));
      const joinRight = Boolean(inside(day) && week[column + 1] && inside(week[column + 1]) && !(day === range.to));
      const enabled = allowed(day);
      return h('button', {
        type: 'button', role: 'gridcell', class: 'cl-cell', disabled: !enabled, tabIndex: day === first ? 0 : -1,
        'aria-label': `${Number(day.slice(8))} ${monthLabel(day)}${withChanges.has(day) ? ', has changes' : ''}`, 'aria-selected': String(Boolean(inside(day))),
        dataset: { day, ...(withChanges.has(day) ? { changes: '' } : {}), ...(inside(day) ? { inside: '' } : {}), ...(edge ? { edge: '' } : {}), ...(joinLeft ? { joinLeft: '' } : {}), ...(joinRight ? { joinRight: '' } : {}) },
      }, h('span', {}, String(Number(day.slice(8)))), h('i', { class: 'cl-dot', 'aria-hidden': 'true' }));
    }))));
    if (focusDay) { grid.querySelector(`[data-day="${focusDay}"]:not(:disabled)`)?.focus({ preventScroll: true }); focusDay = null; }
  }
  function sync() {
    text.textContent = rangeLabel(range);
    // The field can be too narrow for a range: the tooltip always says it in full.
    trigger.dataset.tooltip = rangeFull(range);
    clear.hidden = !range;
    el.dataset.set = String(Boolean(range));
    all.disabled = !range;
  }
  function choose(next) { range = next; sync(); if (popover.matches(':popover-open')) draw(); onChange(range); }

  function open() {
    const { min, max } = bounds();
    month = monthStart(clampDay(range?.from ?? [...withChanges].sort().at(-1) ?? max, min, max));
    draw();
    const box = el.getBoundingClientRect();
    Object.assign(popover.style, { left: `${Math.max(8, Math.min(box.left, innerWidth - 8 - 260))}px`, top: `${box.bottom + 6}px` });
    popover.showPopover();
    // Under the field, or above it when there is no room below (a window low on the screen).
    const room = popover.getBoundingClientRect();
    if (room.bottom > innerHeight - 8) popover.style.top = `${Math.max(8, Math.min(box.top - 6 - room.height, innerHeight - 8 - room.height))}px`;
    trigger.setAttribute('aria-expanded', 'true');
    (grid.querySelector('[tabindex="0"]') ?? previous).focus({ preventScroll: true });
  }
  // A press on the field while the calendar is open first light-dismisses it (so it fades out), and the click that follows must not open it again.
  let wasOpen = false;
  trigger.addEventListener('pointerdown', () => { wasOpen = popover.matches(':popover-open'); });
  trigger.addEventListener('click', () => {
    if (popover.matches(':popover-open')) popover.hidePopover();
    else if (!wasOpen) open();
    wasOpen = false;
  });
  popover.addEventListener('toggle', event => { if (event.newState === 'closed') { trigger.setAttribute('aria-expanded', 'false'); } });
  clear.addEventListener('click', () => { choose(null); });
  all.addEventListener('click', () => choose(null));
  previous.addEventListener('click', () => { if (!previous.disabled) { month = addMonths(month, -1); draw(); } });
  next.addEventListener('click', () => { if (!next.disabled) { month = addMonths(month, 1); draw(); } });
  grid.addEventListener('click', event => { const cell = event.target.closest('.cl-cell:not(:disabled)'); if (cell) choose(pickDay(range, cell.dataset.day)); });
  // Arrows move by a day or a week, Page Up and Page Down by a month, Home and End to the first and last day of the month; Enter chooses.
  grid.addEventListener('keydown', event => {
    const cell = event.target.closest('.cl-cell');
    if (!cell) return;
    const day = cell.dataset.day;
    const by = { ArrowLeft: addDays(day, -1), ArrowRight: addDays(day, 1), ArrowUp: addDays(day, -7), ArrowDown: addDays(day, 7), PageUp: addMonths(day, -1).slice(0, 8) + day.slice(8), PageDown: addMonths(day, 1).slice(0, 8) + day.slice(8), Home: monthStart(day), End: addDays(addMonths(day, 1), -1) }[event.key];
    if (!by) return;
    event.preventDefault(); event.stopPropagation();
    const { min, max } = bounds();
    focusDay = clampDay(by, min, max); month = monthStart(focusDay); draw();
  });
  sync();
  return {
    el,
    set(next) { range = next; sync(); },
    setDays(days) { withChanges = new Set(days.map(entry => entry.day)); if (popover.matches(':popover-open')) draw(); },
    // Nothing to choose from (no days written yet): the field is off.
    disable(off) { trigger.disabled = off; if (off && popover.matches(':popover-open')) popover.hidePopover(); },
    hide() { if (popover.matches(':popover-open')) popover.hidePopover(); },
    // Closing the window lets the calendar fade out before it goes.
    close() {
      if (!popover.matches(':popover-open')) { popover.remove(); return; }
      popover.addEventListener('transitionend', () => popover.remove(), { once: true });
      popover.hidePopover();
      setTimeout(() => popover.remove(), 400);
    },
  };
}
