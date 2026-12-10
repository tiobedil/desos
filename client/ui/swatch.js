import { h, cx } from './dom.js';

/**
 * One colour of the palette (client/palette.js) as a round button, for a menu of colours.
 *   Swatch({ tone: 'blue', label: 'Blue' })                   one disc in the colour (an arrow)
 *   Swatch({ tone: 'blue', label: 'Blue', split: true })      a disc split in two: the top is a header's colour, the bottom the area's (a section)
 * It is a menu radio: `aria-checked` marks the colour in use. The name is only for assistive technology; the disc is the colour.
 */
export function Swatch({ tone, label, split, className, dataset, ...attrs } = {}) {
  return h('button', {
    ...attrs, type: 'button', class: cx('ui-swatch', className), role: 'menuitemradio', 'aria-checked': 'false', 'aria-label': label,
    dataset: { tint: tone, split, ...dataset },
  }, h('span', { class: 'ui-swatch-dot', 'aria-hidden': 'true' }));
}
