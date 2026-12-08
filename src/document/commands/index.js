import screens from "./screens.js";
import objects from "./objects.js";
import sections from "./sections.js";
import texts from "./texts.js";
import arrows from "./arrows.js";
import layouts from "./layouts.js";

/** Every command that works on the document itself, in the order `schema` lists them. */
export const documentCommands = [...screens, ...objects, ...sections, ...texts, ...arrows, ...layouts];
export const commandByName = new Map(documentCommands.map(spec => [spec.name, spec]));
