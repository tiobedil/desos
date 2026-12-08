// A saved layout is the canvas state the browser already keeps (version 1), wrapped
// so a file can be told apart from any other JSON. Nothing here touches the page.
// It runs in the browser and in the dev server, which keeps layouts in the project.
export const FORMAT = 'tio-canvas-layout';
// The canvas ignores a stored state at this size or larger, so a bigger file could never load.
export const MAX_STATE_LENGTH = 1000000;
export const MAX_NAME_LENGTH = 100;
// A layout kept in the project is named by this id; the file is `${id}.json`.
export const LAYOUT_ID = /^lay-[0-9a-f]{8}$/;
// Where the camera is and how wide the Layers panel is belong to one person, not to a
// layout: a file shared in the project leaves them out so nobody moves anyone else's view.
const PERSONAL = ['camera', 'layersWidth', 'layersCollapsed', 'layerFolds'];

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export const portableState = state => Object.fromEntries(Object.entries(state).filter(([key, value]) => !PERSONAL.includes(key) && value !== undefined));

/** A layout's name as it is kept: one line, no control characters, trimmed. Empty when it is not usable. */
export const cleanName = value => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH) : '';

/** The file the Download button gives: the whole state, camera included. */
export const layoutFile = (state, savedAt = new Date()) =>
  JSON.stringify({ format: FORMAT, version: 1, savedAt: savedAt.toISOString(), state }, null, 2);

/** The file kept in the project. Key order is fixed so the same layout always gives the same text. */
export const projectLayoutFile = ({ id, name, createdAt, createdBy, state }) =>
  JSON.stringify({ format: FORMAT, version: 1, id, name, createdAt, createdBy, state: portableState(state) }, null, 2) + '\n';

export const layoutFileName = (date = new Date()) => {
  const pad = number => String(number).padStart(2, '0');
  const day = [pad(date.getDate()), pad(date.getMonth() + 1), date.getFullYear()].join('-');
  const time = [pad(date.getHours()), pad(date.getMinutes()), pad(date.getSeconds())].join('-');
  return `tio-canvas-layout-${day}-${time}.json`;
};

/** The default name offered when saving: the time, as in the file name. */
export const defaultLayoutName = (date = new Date()) => {
  const pad = number => String(number).padStart(2, '0');
  return `Layout ${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

/** What the state must be for the canvas to load it. Returns an error in words, or null. */
export function stateProblem(state) {
  if (!isObject(state) || state.version !== 1) return 'This layout was saved by a version of the canvas that cannot be loaded here.';
  for (const name of ['arrows', 'decisions', 'texts', 'sections', 'instances', 'removedSources', 'order', 'objectOrder'])
    if (state[name] !== undefined && !Array.isArray(state[name])) return 'This layout file is damaged and cannot be loaded.';
  if (state.sectionParents !== undefined && !isObject(state.sectionParents)) return 'This layout file is damaged and cannot be loaded.';
  if (state.screens !== undefined && !isObject(state.screens)) return 'This layout file is damaged and cannot be loaded.';
  if (JSON.stringify(state).length >= MAX_STATE_LENGTH) return 'This layout is too large to load.';
  return null;
}

/**
 * Read a file's text. Returns { state } to load, or { error } in words for the person.
 * A layout kept in the project also gives its { id, name, createdAt, createdBy }.
 */
export function parseLayoutFile(text) {
  let file;
  try { file = JSON.parse(text); } catch { return { error: 'This file could not be read. It may not be a JSON file, or it may not be a layout saved from this canvas.' }; }
  if (!isObject(file) || file.format !== FORMAT) return { error: 'This file could not be loaded. It may not be a layout JSON file, or its contents may not match a layout saved from this canvas.' };
  const problem = stateProblem(file.state);
  if (problem) return { error: problem };
  const result = { state: file.state };
  if (typeof file.id === 'string') Object.assign(result, { id: file.id, name: cleanName(file.name), createdAt: file.createdAt, createdBy: typeof file.createdBy === 'string' ? file.createdBy : '' });
  return result;
}
