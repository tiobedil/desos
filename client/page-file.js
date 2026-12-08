// A page is the canvas state the browser already keeps (version 1), wrapped so a file can be told
// apart from any other JSON. A canvas file is a list of such pages with the folders they sit in.
// Nothing here touches the page. It runs in the browser and in the dev server, which keeps pages in the project.
export const FORMAT = 'tio-canvas-page';
// Files saved before pages were called pages, and layouts downloaded from the old Save dialog, are still read.
export const LEGACY_FORMAT = 'tio-canvas-layout';
export const CANVAS_FORMAT = 'tio-canvas-file';
// The small file in a canvas's folder that holds its name.
export const CANVAS_FORMAT_META = 'tio-canvas-canvas';
// The canvas ignores a stored state at this size or larger, so a bigger file could never load.
export const MAX_STATE_LENGTH = 1000000;
export const MAX_NAME_LENGTH = 100;
// A page kept in the project is named by this id; the file is `${id}.json`. `lay-` ids belong to pages that were layouts.
export const PAGE_ID = /^(?:pg|lay)-[0-9a-f]{8}$/;
// A canvas kept in the project is a folder named by this slug.
export const CANVAS_ID = /^[a-z0-9][a-z0-9-]{0,59}$/;
// Where the camera is and how wide the Layers panel is belong to one person, not to a
// page: a file shared in the project leaves them out so nobody moves anyone else's view.
const PERSONAL = ['camera', 'layersWidth', 'layersCollapsed', 'layerFolds', 'layersSplit'];

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export const portableState = state => Object.fromEntries(Object.entries(state).filter(([key, value]) => !PERSONAL.includes(key) && value !== undefined));

/** A page's or canvas's name as it is kept: one line, no control characters, trimmed. Empty when it is not usable. */
export const cleanName = value => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH) : '';

/**
 * The file Export gives for a whole canvas: every page with the folder it sits in, the folders (empty ones too) and the custom
 * order of each folder. `pages` is a list of { id, name, folder, createdAt, createdBy, state }.
 */
export const canvasFile = ({ name, pages, folders = [], order = {} }, savedAt = new Date()) =>
  JSON.stringify({ format: CANVAS_FORMAT, version: 1, savedAt: savedAt.toISOString(), name, folders, order, pages: pages.map(({ id, name, folder = '', createdAt, createdBy = '', state }) => ({ id, name, folder, createdAt, createdBy, state: portableState(state) })) }, null, 2) + '\n';

/** The file kept in the project. Key order is fixed so the same page always gives the same text. */
export const projectPageFile = ({ id, name, createdAt, createdBy, state }) =>
  JSON.stringify({ format: FORMAT, version: 1, id, name, createdAt, createdBy, state: portableState(state) }, null, 2) + '\n';

const stamp = date => {
  const pad = number => String(number).padStart(2, '0');
  return `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()}-${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
};

/** The file name Export gives, from the canvas's name: tio-canvas-<name>-<day>-<time>.json. */
export const canvasFileName = (name, date = new Date()) => `tio-canvas-${String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'canvas'}-${stamp(date)}.json`;

/** The name offered for a new page. */
export const defaultPageName = (number = 1) => `Page ${number}`;

/** What the state must be for the canvas to load it. Returns an error in words, or null. */
export function stateProblem(state) {
  if (!isObject(state) || state.version !== 1) return 'This page was saved by a version of the canvas that cannot be loaded here.';
  for (const name of ['arrows', 'decisions', 'texts', 'sections', 'instances', 'removedSources', 'order', 'objectOrder'])
    if (state[name] !== undefined && !Array.isArray(state[name])) return 'This page file is damaged and cannot be loaded.';
  if (state.sectionParents !== undefined && !isObject(state.sectionParents)) return 'This page file is damaged and cannot be loaded.';
  if (state.screens !== undefined && !isObject(state.screens)) return 'This page file is damaged and cannot be loaded.';
  if (JSON.stringify(state).length >= MAX_STATE_LENGTH) return 'This page is too large to load.';
  return null;
}

/**
 * Read a page file's text. Returns { state } to load, or { error } in words for the person.
 * A page kept in the project also gives its { id, name, createdAt, createdBy }. A layout file saved before pages existed is read as a page.
 */
export function parsePageFile(text) {
  let file;
  try { file = JSON.parse(text); } catch { return { error: 'This file could not be read. It may not be a JSON file, or it may not be a page saved from this canvas.' }; }
  if (!isObject(file) || (file.format !== FORMAT && file.format !== LEGACY_FORMAT)) return { error: 'This file could not be loaded. It may not be a page file, or its contents may not match a page saved from this canvas.' };
  const problem = stateProblem(file.state);
  if (problem) return { error: problem };
  const result = { state: file.state };
  if (typeof file.id === 'string') Object.assign(result, { id: file.id, name: cleanName(file.name), createdAt: file.createdAt, createdBy: typeof file.createdBy === 'string' ? file.createdBy : '' });
  return result;
}

/**
 * Read a canvas file's text (what Export gives). Returns { name, pages, folders, order } or { error } in words.
 * A single page file or an old layout file is accepted too: it becomes a canvas with that one page.
 */
export function parseCanvasFile(text) {
  let file;
  try { file = JSON.parse(text); } catch { return { error: 'This file could not be read. It may not be a JSON file, or it may not be a canvas saved from this canvas tool.' }; }
  if (isObject(file) && (file.format === FORMAT || file.format === LEGACY_FORMAT)) {
    const problem = stateProblem(file.state);
    if (problem) return { error: problem };
    return { name: cleanName(file.name) || 'Imported', pages: [{ name: cleanName(file.name) || defaultPageName(), folder: '', createdAt: typeof file.createdAt === 'string' ? file.createdAt : undefined, state: file.state }], folders: [], order: {} };
  }
  if (!isObject(file) || file.format !== CANVAS_FORMAT || !Array.isArray(file.pages)) return { error: 'This file could not be loaded. It may not be a canvas file saved from this canvas tool.' };
  if (!file.pages.length) return { error: 'This canvas file has no pages.' };
  if (file.pages.length > 500) return { error: 'This canvas file has too many pages.' };
  const pages = [];
  for (const [index, page] of file.pages.entries()) {
    if (!isObject(page)) return { error: `Page ${index + 1} of this file is damaged.` };
    const problem = stateProblem(page.state);
    if (problem) return { error: `Page ${index + 1} of this file: ${problem}` };
    pages.push({ id: typeof page.id === 'string' && PAGE_ID.test(page.id) ? page.id : undefined, name: cleanName(page.name) || defaultPageName(index + 1), folder: typeof page.folder === 'string' ? page.folder : '', createdAt: typeof page.createdAt === 'string' ? page.createdAt : undefined, createdBy: typeof page.createdBy === 'string' ? page.createdBy : '', state: page.state });
  }
  return { name: cleanName(file.name) || 'Imported', pages, folders: Array.isArray(file.folders) ? file.folders.filter(item => typeof item === 'string') : [], order: isObject(file.order) ? file.order : {} };
}
