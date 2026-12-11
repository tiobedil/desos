import frames from "./frames.js";
import objects from "./objects.js";
import sections from "./sections.js";
import texts from "./texts.js";
import arrows from "./arrows.js";
import boards from "./boards.js";
import canvases from "./canvases.js";

/** Every command that works on the document itself, in the order `schema` lists them. */
export const documentCommands = [...frames, ...objects, ...sections, ...texts, ...arrows, ...boards, ...canvases];
export const commandByName = new Map(documentCommands.map(spec => [spec.name, spec]));
