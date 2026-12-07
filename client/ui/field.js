import { h, cx } from './dom.js';
import { Icon } from './icons.js';

/**
 * A text or number input. Number inputs lose their spinners; the wheel nudges them (see canvas.js).
 * `icon` puts a muted icon inside the start of the field (Input({ icon: 'search' })); the call then
 * returns the wrapper, and the input is its last child.
 */
export function Input({ type = 'text', className, icon, ...attrs } = {}) {
  const input = h('input', { ...attrs, type, class: cx('ui-input', className) });
  return icon ? h('span', { class: 'ui-input-wrap' }, Icon(icon), input) : input;
}

/** A muted label beside a control: Field({ label: 'W' }, Input({ id: 'width', type: 'number' })). */
export function Field({ label, className, ...attrs } = {}, ...control) {
  return h('label', { ...attrs, class: cx('ui-field', className) }, label ?? null, ...control);
}
