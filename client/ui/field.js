import { h, cx } from './dom.js';
import { Icon } from './icons.js';

/**
 * A text or number input. Number inputs lose their spinners; the wheel nudges them (see canvas.js).
 * `icon` puts a muted icon inside the start of the field (Input({ icon: 'search' })); the call then
 * returns the wrapper, and the input is the child before the clear button.
 * A search input (type: 'search') gets its own Clear button at the end, shown while there is text, instead of the browser's.
 */
export function Input({ type = 'text', className, icon, ...attrs } = {}) {
  const input = h('input', { ...attrs, type, class: cx('ui-input', className) });
  if (!icon) return input;
  if (type !== 'search') return h('span', { class: 'ui-input-wrap' }, Icon(icon), input);
  const clear = h('button', { type: 'button', class: 'ui-input-clear', tabindex: '-1', 'aria-label': 'Clear search', dataset: { tooltip: 'Clear' } }, Icon('close'));
  // The pointer must not take focus from the field: pressing Clear keeps typing where it was.
  clear.addEventListener('pointerdown', event => event.preventDefault());
  clear.addEventListener('click', () => { input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); input.focus(); });
  return h('span', { class: 'ui-input-wrap' }, Icon(icon), input, clear);
}

/** A muted label beside a control: Field({ label: 'W' }, Input({ id: 'width', type: 'number' })). */
export function Field({ label, className, ...attrs } = {}, ...control) {
  return h('label', { ...attrs, class: cx('ui-field', className) }, label ?? null, ...control);
}
