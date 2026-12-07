// A saved layout is the canvas state the browser already keeps (version 1), wrapped
// so a file can be told apart from any other JSON. Nothing here touches the page.
export const FORMAT = 'tio-canvas-layout';
// The canvas ignores a stored state at this size or larger, so a bigger file could never load.
export const MAX_STATE_LENGTH = 1000000;

export const layoutFile = (state, savedAt = new Date()) =>
  JSON.stringify({ format: FORMAT, version: 1, savedAt: savedAt.toISOString(), state }, null, 2);

export const layoutFileName = (date = new Date()) => {
  const pad = number => String(number).padStart(2, '0');
  const day = [pad(date.getDate()), pad(date.getMonth() + 1), date.getFullYear()].join('-');
  const time = [pad(date.getHours()), pad(date.getMinutes()), pad(date.getSeconds())].join('-');
  return `tio-canvas-layout-${day}-${time}.json`;
};

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Read a file's text. Returns { state } to load, or { error } in words for the person. */
export function parseLayoutFile(text) {
  let file;
  try { file = JSON.parse(text); } catch { return { error: 'This file is not valid JSON, so it cannot be a saved layout.' }; }
  if (!isObject(file) || file.format !== FORMAT) return { error: 'This file is not a layout saved from this canvas.' };
  const state = file.state;
  if (!isObject(state) || state.version !== 1) return { error: 'This layout was saved by a version of the canvas that cannot be loaded here.' };
  for (const name of ['arrows', 'texts', 'instances', 'removedSources', 'order', 'objectOrder'])
    if (state[name] !== undefined && !Array.isArray(state[name])) return { error: 'This layout file is damaged and cannot be loaded.' };
  if (state.screens !== undefined && !isObject(state.screens)) return { error: 'This layout file is damaged and cannot be loaded.' };
  if (JSON.stringify(state).length >= MAX_STATE_LENGTH) return { error: 'This layout is too large to load.' };
  return { state };
}
