// A board is the canvas state the browser already keeps (version 1), wrapped so a file can be told
// apart from any other JSON. A canvas file is a list of such boards with the folders they sit in.
// Nothing here touches the DOM. It runs in the browser and in the dev server, which keeps boards in the project.
//
// Words: a board was called a "page" before 2.0 (and a "layout" before that). A "page" is now one of the project's own web
// pages (dev/canvas/pages.js); a page put on a board is a "frame".
export const FORMAT = 'desos-board';
// Files saved while boards were called pages, and layouts downloaded from the old Save dialog, are still read.
export const PAGE_FORMAT = 'desos-page';
export const LEGACY_FORMAT = 'desos-layout';
// Files written before the package was renamed to desos carry the old format names; they are still read, and the next save writes the new ones.
const BEFORE_RENAME = { board: 'tio-canvas-board', page: 'tio-canvas-page', layout: 'tio-canvas-layout', file: 'tio-canvas-file', meta: 'tio-canvas-canvas' };
const BOARD_FORMATS = [FORMAT, PAGE_FORMAT, LEGACY_FORMAT, BEFORE_RENAME.board, BEFORE_RENAME.page, BEFORE_RENAME.layout];
export const CANVAS_FORMAT = 'desos-file';
const CANVAS_FORMATS = [CANVAS_FORMAT, BEFORE_RENAME.file];
// The small file in a canvas's folder that holds its name.
export const CANVAS_FORMAT_META = 'desos-canvas';
export const CANVAS_FORMATS_META = [CANVAS_FORMAT_META, BEFORE_RENAME.meta];
// The canvas ignores a stored state at this size or larger, so a bigger file could never load.
export const MAX_STATE_LENGTH = 1000000;
export const MAX_NAME_LENGTH = 100;
// A board kept in the project is named by this id; the file is `${id}.json`. New boards get `bd-`; `pg-` ids belong to boards
// made while they were called pages, `lay-` ids to boards that were layouts. An id never changes.
export const BOARD_ID = /^(?:bd|pg|lay)-[0-9a-f]{8}$/;
// A canvas kept in the project is a folder named by this slug.
export const CANVAS_ID = /^[a-z0-9][a-z0-9-]{0,59}$/;
// Where the camera is and how wide the Layers panel is belong to one person, not to a
// board: a file shared in the project leaves them out so nobody moves anyone else's view.
const PERSONAL = ['camera', 'layersWidth', 'layersCollapsed', 'layerFolds', 'layersSplit'];

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export const portableState = state => Object.fromEntries(Object.entries(state).filter(([key, value]) => !PERSONAL.includes(key) && value !== undefined));

/** A board's or canvas's name as it is kept: one line, no control characters, trimmed. Empty when it is not usable. */
export const cleanName = value => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH) : '';

/**
 * The file Export gives for a whole canvas: every board with the folder it sits in, the folders (empty ones too) and the custom
 * order of each folder. `boards` is a list of { id, name, folder, createdAt, createdBy, state }.
 */
export const canvasFile = ({ name, boards, folders = [], order = {} }, savedAt = new Date()) =>
  JSON.stringify({ format: CANVAS_FORMAT, version: 2, savedAt: savedAt.toISOString(), name, folders, order, boards: boards.map(({ id, name, folder = '', createdAt, createdBy = '', state }) => ({ id, name, folder, createdAt, createdBy, state: portableState(state) })) }, null, 2) + '\n';

/** The file kept in the project. Key order is fixed so the same board always gives the same text. */
export const projectBoardFile = ({ id, name, createdAt, createdBy, state }) =>
  JSON.stringify({ format: FORMAT, version: 1, id, name, createdAt, createdBy, state: portableState(state) }, null, 2) + '\n';

const stamp = date => {
  const pad = number => String(number).padStart(2, '0');
  return `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()}-${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
};

/** The file name Export gives, from the canvas's name: desos-<name>-<day>-<time>.json. */
export const canvasFileName = (name, date = new Date()) => `desos-${String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'canvas'}-${stamp(date)}.json`;

/** The name offered for a new board. */
export const defaultBoardName = (number = 1) => `Board ${number}`;

/** What the state must be for the canvas to load it. Returns an error in words, or null. */
export function stateProblem(state) {
  if (!isObject(state) || state.version !== 1) return 'This board was saved by a version of the canvas that cannot be loaded here.';
  for (const name of ['arrows', 'decisions', 'texts', 'sections', 'instances', 'removedSources', 'order', 'objectOrder'])
    if (state[name] !== undefined && !Array.isArray(state[name])) return 'This board file is damaged and cannot be loaded.';
  if (state.sectionParents !== undefined && !isObject(state.sectionParents)) return 'This board file is damaged and cannot be loaded.';
  if (state.screens !== undefined && !isObject(state.screens)) return 'This board file is damaged and cannot be loaded.';
  if (JSON.stringify(state).length >= MAX_STATE_LENGTH) return 'This board is too large to load.';
  return null;
}

/**
 * Read a board file's text. Returns { state } to load, or { error } in words for the person.
 * A board kept in the project also gives its { id, name, createdAt, createdBy }. A layout file saved before boards existed is read as a board.
 */
export function parseBoardFile(text) {
  let file;
  try { file = JSON.parse(text); } catch { return { error: 'This file could not be read. It may not be a JSON file, or it may not be a board saved from this canvas.' }; }
  if (!isObject(file) || !BOARD_FORMATS.includes(file.format)) return { error: 'This file could not be loaded. It may not be a board file, or its contents may not match a board saved from this canvas.' };
  const problem = stateProblem(file.state);
  if (problem) return { error: problem };
  const result = { state: file.state };
  if (typeof file.id === 'string') Object.assign(result, { id: file.id, name: cleanName(file.name), createdAt: file.createdAt, createdBy: typeof file.createdBy === 'string' ? file.createdBy : '' });
  return result;
}

/**
 * Read a canvas file's text (what Export gives). Returns { name, boards, folders, order } or { error } in words.
 * A single board file or an old layout file is accepted too: it becomes a canvas with that one board.
 */
export function parseCanvasFile(text) {
  let file;
  try { file = JSON.parse(text); } catch { return { error: 'This file could not be read. It may not be a JSON file, or it may not be a canvas saved from this canvas tool.' }; }
  if (isObject(file) && BOARD_FORMATS.includes(file.format)) {
    const problem = stateProblem(file.state);
    if (problem) return { error: problem };
    return { name: cleanName(file.name) || 'Imported', boards: [{ name: cleanName(file.name) || defaultBoardName(), folder: '', createdAt: typeof file.createdAt === 'string' ? file.createdAt : undefined, state: file.state }], folders: [], order: {} };
  }
  // A canvas file from before 2.0 lists its boards as `pages`.
  const listed = isObject(file) ? (Array.isArray(file.boards) ? file.boards : file.pages) : null;
  if (!isObject(file) || !CANVAS_FORMATS.includes(file.format) || !Array.isArray(listed)) return { error: 'This file could not be loaded. It may not be a canvas file saved from this canvas tool.' };
  if (!listed.length) return { error: 'This canvas file has no boards.' };
  if (listed.length > 500) return { error: 'This canvas file has too many boards.' };
  const boards = [];
  for (const [index, board] of listed.entries()) {
    if (!isObject(board)) return { error: `Board ${index + 1} of this file is damaged.` };
    const problem = stateProblem(board.state);
    if (problem) return { error: `Board ${index + 1} of this file: ${problem}` };
    boards.push({ id: typeof board.id === 'string' && BOARD_ID.test(board.id) ? board.id : undefined, name: cleanName(board.name) || defaultBoardName(index + 1), folder: typeof board.folder === 'string' ? board.folder : '', createdAt: typeof board.createdAt === 'string' ? board.createdAt : undefined, createdBy: typeof board.createdBy === 'string' ? board.createdBy : '', state: board.state });
  }
  return { name: cleanName(file.name) || 'Imported', boards, folders: Array.isArray(file.folders) ? file.folders.filter(item => typeof item === 'string') : [], order: isObject(file.order) ? file.order : {} };
}
