// Running commands. A batch is all or nothing: every command runs on a copy of the document, and only when
// every one succeeded is the result kept, so a mistake in the fifth command leaves the canvas as it was.
import { DocumentError } from "./format.js";
import { createModel, toState, syncOrder } from "./model.js";
import { find, keysOfKind, nameOf, rectOf, resolveRef, refreshArrows, headedRect } from "./objects.js";
import { commandByName } from "./commands/index.js";
import { checkArgs } from "./commands/define.js";

const KINDS = ["screen", "text", "section", "arrow", "decision"];

function contextFor(model, named, options) {
  const ctx = {
    model, zoom: options.zoom ?? 1, named, layouts: options.layouts, history: options.history, skipHistory: false,
    // The canvas as it was when the batch started: what undo and redo compare the file against.
    currentState: () => options.current,
    // The model is swapped in place (layout.load, document.clear), so what already holds it keeps seeing the new canvas.
    replaceModel(next) { for (const name of Object.keys(model)) delete model[name]; Object.assign(model, next); },
    ref: (ref, kinds = KINDS) => resolveRef(model, ref, { kinds, named }),
    refs(list, kinds = KINDS) { const keys = [...new Set(list.map(ref => this.ref(ref, kinds)))]; if (!keys.length) throw new DocumentError("No objects were named."); return keys; },
    object: key => find(model, key),
  };
  return ctx;
}

/**
 * Runs commands on a state. `commands` is a list of `{ command: "screen.add", ...args, as?: "name" }`; a later command may
 * name an earlier result with `$name`. Returns `{ state, results, changed }`; throws a DocumentError saying which command failed.
 */
export async function runCommands(state, project, commands, options = {}) {
  if (!Array.isArray(commands) || !commands.length) throw new DocumentError("Give at least one command.");
  const model = createModel(state, project), before = JSON.stringify(toState(model)), named = {}, results = [];
  const ctx = contextFor(model, named, { ...options, current: state ?? toState(createModel(null, project)) });
  for (const [index, entry] of commands.entries()) {
    const label = `Command ${index + 1}${entry?.command ? ` (${entry.command})` : ""}`;
    try {
      if (!entry || typeof entry.command !== "string") throw new DocumentError('Each command is an object with a "command" name.');
      const spec = commandByName.get(entry.command);
      if (!spec) throw new DocumentError(`There is no command "${entry.command}". \`schema\` lists them.`);
      const { command: _, as, ...given } = entry;
      const result = await spec.run(ctx, checkArgs(spec, given)) ?? {};
      refreshArrows(model); syncOrder(model);
      if (as) { if (!result.ref) throw new DocumentError(`"as" names what a command makes, and ${entry.command} makes no object.`); named[as] = result.ref; }
      results.push({ command: entry.command, ...(as ? { as } : {}), ...result });
    } catch (error) {
      if (error instanceof DocumentError) { error.message = `${label}: ${error.message}`; error.index = index; }
      throw error;
    }
  }
  const next = toState(model);
  return { state: next, results, changed: JSON.stringify(next) !== before, model, skipHistory: ctx.skipHistory };
}

export { createModel, toState, rectOf, nameOf, keysOfKind, headedRect };
