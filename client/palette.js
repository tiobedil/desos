// The colours a section and an arrow can take. The ids are what a canvas file keeps (`color` on a section or an
// arrow; neutral is the default and is never written). How each one looks is in tokens.css (`[data-tone="blue"]`).
// A decision is always the neutral colour.
export const TONES = [
  { id: 'neutral', label: 'Neutral' },
  { id: 'blue', label: 'Blue' },
  { id: 'indigo', label: 'Indigo' },
  { id: 'rose', label: 'Rose' },
  { id: 'orange', label: 'Orange' },
  { id: 'amber', label: 'Amber' },
  { id: 'lime', label: 'Lime' },
  { id: 'teal', label: 'Teal' },
];
export const TONE_IDS = TONES.map(tone => tone.id);
export const DEFAULT_TONE = 'neutral';

/** The colour a value names, or neutral when it names none. */
export const toneOf = value => (TONE_IDS.includes(value) ? value : DEFAULT_TONE);

/** `{ color }` for an object that keeps a colour, `{}` for neutral: the file only keeps what differs from the default. */
export const keptColor = value => (toneOf(value) === DEFAULT_TONE ? {} : { color: value });
