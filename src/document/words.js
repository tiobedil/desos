// The words of tio-canvas, and the names they replaced. Read this before you trust an old note, an old prompt or your own memory.
//
//   canvas   a file you open from the home screen: a folder in the project (dev/canvas/canvases/<id>/) holding boards.
//   board    one sheet of a canvas (like a page in Figma), with its frames, texts, sections and arrows; one file each in
//            dev/canvas/canvases/<id>/boards/. Before 2.0 a board was called a "page" (and `pages/`, `page.*`, `--page`).
//   page     one of the project's own web pages, listed in dev/canvas/pages.js: a production page or a prototype page.
//            Before 2.0 a page was called a "frame" (dev/canvas/frames.js, `frames`). A page's states are pages too.
//   state    one page shown in one state (empty, filled, an error, signed in), from a recipe in dev/canvas/states/<page>/.
//   frame    a page (or a state, or a component) put on a board: the box with a header and options. Only that is a frame.
//
// So "frame.add" puts a page on a board, "board.*" works on the boards of a canvas, and "pageFolder.*" sorts the pages
// into folders (the Page Manager on the home screen). A page is never deleted or moved between production and prototype
// by a command: that is an edit of dev/canvas/pages.js by an agent.
import { DocumentError } from "./format.js";

/** Commands that were renamed in 2.0, old name to new. A call by an old name is refused with the new one, never run. */
export const RENAMED_COMMANDS = Object.freeze({
  "page.list": "board.list", "page.create": "board.create", "page.duplicate": "board.duplicate", "page.rename": "board.rename",
  "page.move": "board.move", "page.delete": "board.delete", "page.order": "board.order", "page.undo": "board.undo",
  "page.redo": "board.redo", "page.clear": "board.clear",
  "folder.create": "boardFolder.create", "folder.rename": "boardFolder.rename", "folder.move": "boardFolder.move", "folder.delete": "boardFolder.delete",
});

export const BOARD_WAS_PAGE = "Boards were called pages before tio-canvas 2.0; a \"page\" is now one of the project's own web pages (dev/canvas/pages.js).";

/** The refusal for a command that does not exist, naming its new name when it was renamed. */
export function unknownCommand(name, where = "`tio-canvas schema`") {
  const renamed = RENAMED_COMMANDS[name];
  if (renamed) return new DocumentError(`"${name}" is now "${renamed}". ${BOARD_WAS_PAGE} Run ${where} to see every command.`);
  return new DocumentError(`There is no command "${name}". ${where} lists them.`);
}

/** Refuses the old way of naming a board: `page` in the options (`--page` on the command line). */
export function refuseOldBoardOption(options) {
  if (options?.page !== undefined && options.page !== null) throw new DocumentError(`"page" (--page) named a board; it is now "board" (--board). ${BOARD_WAS_PAGE}`);
}

/** The words in one paragraph, for an agent reading a tool's description. */
export const WORDS = "Words: a canvas holds boards; a board is one sheet of it (called a \"page\" before 2.0). A page is one of the project's own web pages, production or prototype, listed in dev/canvas/pages.js (called a \"frame\" before 2.0), and a state is a page in one state. A frame is a page, state or component put on a board.";
