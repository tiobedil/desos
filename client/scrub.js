// Scrubbing number fields: hold Option/Alt, press on a number field and drag. Up raises the
// value, down lowers it, one step per pixel (ten with Shift too), within the field's min and
// max. Each step is sent as the input and change events a typed value would send. A text
// field holding a number (the zoom field, "80%") keeps what follows the number.
const FIELDS = 'input[type="number"], input[inputmode="decimal"], input[inputmode="numeric"]';

export function enableScrub(root = document) {
  let scrub = null;
  root.addEventListener('pointerdown', event => {
    const input = event.target instanceof Element ? event.target.closest(FIELDS) : null;
    if (!input || !event.altKey || event.button !== 0 || input.disabled || input.readOnly) return;
    const match = input.value.trim().match(/^(-?\d+(?:\.\d+)?)(.*)$/);
    const start = match ? Number(match[1]) : Number(input.min) || 0;
    event.preventDefault();event.stopPropagation();
    scrub = { input, pointer: event.pointerId, y: event.clientY, start, suffix: match?.[2] ?? '', last: start };
    input.setPointerCapture?.(event.pointerId);
    document.body.toggleAttribute('data-scrubbing', true);
  }, true);
  root.addEventListener('pointermove', event => {
    if (!scrub || event.pointerId !== scrub.pointer) return;
    const { input } = scrub, step = Number(input.step) > 0 ? Number(input.step) : 1;
    const min = input.min === '' ? -Infinity : Number(input.min), max = input.max === '' ? Infinity : Number(input.max);
    const next = Math.min(max, Math.max(min, scrub.start + Math.round(scrub.y - event.clientY) * step * (event.shiftKey ? 10 : 1)));
    if (next === scrub.last) return;
    scrub.last = next;input.value = `${next}${scrub.suffix}`;
    input.dispatchEvent(new Event('input', { bubbles: true }));input.dispatchEvent(new Event('change', { bubbles: true }));
  }, true);
  const end = event => {
    if (!scrub || event.pointerId !== scrub.pointer) return;
    scrub.input.releasePointerCapture?.(event.pointerId);scrub = null;document.body.removeAttribute('data-scrubbing');
  };
  root.addEventListener('pointerup', end, true);root.addEventListener('pointercancel', end, true);
}
