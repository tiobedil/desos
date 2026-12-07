// Text cut short in the middle: "Quarterly planning review" in a narrow cell becomes "Quarterly…review".
// The start and the end of a name are the parts that tell names apart, so they are the parts kept.
// CSS can only cut at the end, so the text is measured and cut here.

/**
 * The text shortened to fit, as { head, tail }: the text is head + "…" + tail, or the whole text when it fits.
 * `width(text)` measures a string.  `room` is the width to fit in.
 */
export function middleParts(text, width, room) {
  if (width(text) <= room) return { head: text, tail: '' };
  const length = [...text].length, chars = [...text];
  const build = kept => ({ head: chars.slice(0, Math.ceil(kept / 2)).join(''), tail: chars.slice(length - Math.floor(kept / 2)).join('') });
  const fits = kept => { const { head, tail } = build(kept); return width(`${head}…${tail}`) <= room; };
  // The most characters kept that still fit; the ellipsis alone when none do.
  let low = 0, high = length - 1;
  while (low < high) { const mid = Math.ceil((low + high) / 2); if (fits(mid)) low = mid; else high = mid - 1; }
  return { ...build(low), ellipsis: true };
}

/** Measures text in the font an element draws it in. One canvas serves every call. */
let context = null;
export function measurer(element) {
  context ??= document.createElement('canvas').getContext('2d');
  const style = getComputedStyle(element);
  context.font = style.font || `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  return text => context.measureText(text).width;
}
