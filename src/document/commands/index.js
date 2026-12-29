import frames from "./frames.js";
import objects from "./objects.js";
import sections from "./sections.js";
import texts from "./texts.js";
import arrows from "./arrows.js";
import boards from "./boards.js";
import canvases from "./canvases.js";
import folders from "./folders.js";
import components from "./components.js";
import productChangelog from "./productChangelog.js";

/** Every command that works on the document itself, in the order `schema` lists them. */
export const documentCommands = [...frames, ...objects, ...sections, ...texts, ...arrows, ...boards, ...canvases, ...folders, ...components, ...productChangelog];
export const commandByName = new Map(documentCommands.map(spec => [spec.name, spec]));

/** The groups whose commands work on the project, not on one board: they run before any canvas exists. */
export const PROJECT_GROUPS = new Set(["canvas", "canvasFolder", "pageFolder", "component", "componentFolder", "productChangelog"]);
