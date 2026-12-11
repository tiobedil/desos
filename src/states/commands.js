// What an agent does with states: `tio-canvas state <action>` and the MCP tools state_<action>. There is no button for any
// of this on the canvas, on purpose: which states a frame has, and whether a prototype's states move to production,
// is decided by an agent following the skill (`tio-canvas skill states`). Placing a state frame on a board is a
// frame.add like any other (its source is "state:<frame>/<name>").
import path from "node:path";
import { readFile, stat, writeFile as write } from "node:fs/promises";
import { resolveProject, loadProject } from "../project.js";
import { createCanvasDocument } from "../document/index.js";
import { DocumentError } from "../document/format.js";
import { BoardError } from "../boards.js";
import { STATE_NAME, RecipeError, stateId, parseStateId, bootUrl } from "./recipe.js";
import { listStates, loadRecipe, readRecipeFile, recipeFile, recipeTemplate, writeRecipe, removeRecipe, moveStates } from "./store.js";
import { stateSource } from "../../client/registry.js";

const wrap = async work => {
  try { return await work(); }
  catch (error) { if (error instanceof RecipeError) throw new DocumentError(error.message); if (error instanceof BoardError) throw new DocumentError(error.message); throw error; }
};

async function open(options) {
  const project = resolveProject(options);
  const loaded = await loadProject(project, { scan: false });
  return { project, loaded, frameOf: id => loaded.screens.find(screen => screen.id === id) };
}

/** Every placed frame of these states, on every board of every canvas: [{ canvas, board, ref, source }]. */
async function placed(project, loaded, ids) {
  const doc = createCanvasDocument(project, loaded), found = [];
  for (const { id: canvasId } of await doc.canvases.list().catch(() => [])) {
    const canvas = await doc.canvases.open(canvasId);
    for (const board of (await canvas.boards.list()).boards) {
      const { state } = await canvas.boards.read(board.id);
      for (const instance of state?.instances ?? []) if (ids.includes(instance?.sourceId)) found.push({ canvas: canvasId, board: board.id, ref: `frame:${instance.id}`, source: instance.sourceId });
    }
  }
  return found;
}

/** Points the placed frames of one frame's states at another frame's (promote), on every board. Returns how many changed. */
async function repoint(project, loaded, from, to, names) {
  const doc = createCanvasDocument(project, loaded), map = new Map(names.map(name => [stateId(from, name), stateId(to, name)]));
  let count = 0;
  for (const { id: canvasId } of await doc.canvases.list().catch(() => [])) {
    const canvas = await doc.canvases.open(canvasId);
    for (const board of (await canvas.boards.list()).boards) {
      const { state, hash } = await canvas.boards.read(board.id);
      if (!Array.isArray(state?.instances) || !state.instances.some(instance => map.has(instance?.sourceId))) continue;
      const next = { ...state, instances: state.instances.map(instance => map.has(instance?.sourceId) ? (count++, { ...instance, sourceId: map.get(instance.sourceId) }) : instance) };
      await canvas.boards.writeState(board.id, next, { base: hash });
    }
  }
  return count;
}

/** Runs states in a headless browser against the dev server at `base`; [{ id, ok, error?, ms }]. */
async function runInBrowser(base, states, frameOf) {
  const { launchChrome } = await import("../capture.js");
  const origin = new URL(base);
  try { await fetch(origin, { signal: AbortSignal.timeout(3000) }); }
  catch { throw new DocumentError(`Nothing answers at ${origin.origin}. Start the project's dev server (with the state preload) and pass its address as --base.`); }
  let chrome;
  try { chrome = await launchChrome(); }
  catch (error) { throw new DocumentError(`Running states needs Chrome, Chromium or Edge (set CHROME_BIN, or install one with \`npx playwright install chromium\`). ${error?.message ?? ""}`.trim()); }
  const results = [];
  try {
    for (const state of states) {
      const source = stateSource(state, frameOf(state.frame));
      await chrome.send("Emulation.setDeviceMetricsOverride", { width: source.width, height: source.height, deviceScaleFactor: 1, mobile: false });
      const url = bootUrl({ protocol: origin.protocol, port: origin.port, instance: `check-${state.frame}-${state.name}`, state: state.id });
      const started = Date.now();
      await chrome.send("Page.navigate", { url });
      let result = null;
      while (!result && Date.now() - started < 30000) {
        await new Promise(resolve => setTimeout(resolve, 150));
        const value = await chrome.send("Runtime.evaluate", { expression: "JSON.stringify(window.__tioCanvasState ?? null)", returnByValue: true }).catch(() => null);
        const parsed = value?.result?.value ? JSON.parse(value.result.value) : null;
        if (parsed) result = parsed;
      }
      results.push({ id: state.id, ok: result?.ok === true, ...(result?.ok === true ? {} : { error: result?.error ?? "The state was not reached in 30 seconds." }), ms: Date.now() - started });
    }
  } finally { await chrome.stop(); }
  return results;
}

const frameArgs = {
  frame: { type: "string", required: true, description: "the id of a frame in frames.js (production or prototype)" },
  name: { type: "string", required: true, description: "the state's name: lowercase letters, digits and dashes, like wrong-password" },
};

export const stateActions = [
  {
    name: "list",
    summary: "Lists the states of the project: their frame, title, recipe file, whether the recipe can be read, and where they are placed on the canvases.",
    args: {},
    async run(options) {
      const { project, loaded } = await open(options);
      const all = await listStates(project);
      const where = await placed(project, loaded, all.map(state => state.id));
      return { folder: path.relative(project.root, project.statesDir), states: all.map(({ recipe, ...state }) => ({ ...state, frameKind: loaded.screens.find(screen => screen.id === state.frame)?.kind ?? "missing", placed: where.filter(item => item.source === state.id).map(({ source, ...item }) => item) })) };
    },
  },
  {
    name: "add",
    summary: "Makes a new state of a frame: writes its recipe file (from `source`, the text of the recipe module, or a template to fill in) and checks it. It is then in the Add frames panel, nested under its frame; frame.add with source \"state:<frame>/<name>\" places it.",
    args: { ...frameArgs, title: { type: "string", description: "what the state frame is called on the canvas, like \"Wrong password\" (needed without source)" },
      start: { type: "string", description: "the path the state starts on; the frame's own page when left out" },
      source: { type: "string", description: "the whole recipe module (export default { ... }); the command line also takes --from <file>" },
      replace: { type: "boolean", description: "overwrite a state that already has this name" } },
    async run(options, args) {
      const { project, frameOf } = await open(options);
      const frame = frameOf(args.frame);
      if (!frame) throw new DocumentError(`There is no frame "${args.frame}" in ${path.relative(project.root, project.configFile)}. States belong to a frame of the project.`);
      if (!STATE_NAME.test(args.name ?? "")) throw new DocumentError("A state name uses lowercase letters, digits and dashes, like wrong-password.");
      const file = recipeFile(project, args.frame, args.name);
      if (!args.replace && await stat(file).then(() => true, () => false)) throw new DocumentError(`"${args.frame}/${args.name}" exists (${path.relative(project.root, file)}). Edit that file, or pass replace.`);
      if (args.source === undefined && !args.title) throw new DocumentError("Give the state a title (what the canvas calls it), or the whole recipe as source.");
      const text = args.source ?? recipeTemplate({ title: args.title, start: args.start ?? frame.src, frameTitle: frame.title });
      const previous = await readFile(file, "utf8").catch(() => null);
      await writeRecipe(project, args.frame, args.name, text);
      try {
        const recipe = await readRecipeFile(file, project.root);
        return { id: stateId(args.frame, args.name), title: recipe.title, file: path.relative(project.root, file), steps: recipe.steps.length, mocks: recipe.mocks.length,
          next: args.source === undefined ? "Fill in cookies, localStorage, mocks and steps in the file, then run `tio-canvas state check --base <dev server>`." : "Run `tio-canvas state check --base <dev server>` to see it reach its state." };
      } catch (error) {
        // A recipe that cannot be read is not kept: the folder never holds a broken state.
        if (previous === null) await removeRecipe(project, args.frame, args.name); else await write(file, previous);
        throw new DocumentError(`The recipe was not kept. ${error.message}`);
      }
    },
  },
  {
    name: "remove",
    summary: "Deletes a state's recipe. Its frames on the canvases stay where they are as removed frames (shown faded) until the state comes back or they are deleted.",
    args: { ...frameArgs },
    async run(options, args) {
      const { project, loaded } = await open(options);
      await loadRecipe(project, args.frame, args.name).catch(error => { if (!(error instanceof RecipeError) || /There is no state/.test(error.message)) throw error; });
      const where = await placed(project, loaded, [stateId(args.frame, args.name)]);
      const file = await removeRecipe(project, args.frame, args.name);
      return { removed: stateId(args.frame, args.name), file: path.relative(project.root, file), placed: where.map(({ source, ...item }) => item) };
    },
  },
  {
    name: "promote",
    summary: "Moves every state of a prototype frame to the production frame its code was merged into, and points the placed state frames on every canvas board at the production states. Do it only after the prototype's code is in the production page.",
    args: { from: { type: "string", required: true, description: "the prototype frame whose states move" }, to: { type: "string", required: true, description: "the production frame that now has the prototype's code" } },
    async run(options, args) {
      const { project, loaded, frameOf } = await open(options);
      const from = frameOf(args.from), to = frameOf(args.to);
      if (!from) throw new DocumentError(`There is no frame "${args.from}".`);
      if (!to) throw new DocumentError(`There is no frame "${args.to}".`);
      if (from.kind !== "prototype") throw new DocumentError(`"${args.from}" is a ${from.kind} frame. Only a prototype's states are promoted.`);
      if (to.kind !== "production") throw new DocumentError(`"${args.to}" is a ${to.kind} frame. States are promoted to a production frame.`);
      const names = await moveStates(project, args.from, args.to);
      const repointed = await repoint(project, loaded, args.from, args.to, names);
      return { moved: names.map(name => stateId(args.to, name)), repointed, next: "Run `tio-canvas state check --base <dev server>`: the steps now run on the production page." };
    },
  },
  {
    name: "check",
    summary: "Checks recipes. Without base it reads every recipe (or the ones named) and reports what is wrong. With base (the running dev server) it also opens each state in a headless browser, runs its steps and reports whether it reached its state.",
    args: { state: { type: "string", description: "one state, \"<frame>/<name>\"; all of them when left out" }, base: { type: "string", description: "the address of the running dev server, such as http://localhost:3000" } },
    async run(options, args) {
      const { project, frameOf } = await open(options);
      let all = await listStates(project);
      if (args.state) {
        const wanted = parseStateId(args.state.startsWith("state:") ? args.state : `state:${args.state}`);
        all = all.filter(state => wanted && state.frame === wanted.frame && state.name === wanted.name);
        if (!all.length) throw new DocumentError(`There is no state "${args.state}".`);
      }
      const results = all.map(state => state.error ? { id: state.id, ok: false, error: state.error } : !frameOf(state.frame) ? { id: state.id, ok: false, error: `Its frame "${state.frame}" is not in frames.js.` } : { id: state.id, ok: true });
      if (args.base) {
        const runnable = all.filter((state, index) => results[index].ok);
        for (const run of await runInBrowser(args.base, runnable, frameOf)) Object.assign(results.find(item => item.id === run.id), run);
      }
      return { ok: results.every(item => item.ok), ran: Boolean(args.base), states: results };
    },
  },
];

/** Runs one state action, turning a recipe problem into a DocumentError (what the command line and MCP report). */
export const runStateAction = (name, options, args = {}) => wrap(async () => {
  const action = stateActions.find(item => item.name === name);
  if (!action) throw new DocumentError(`There is no state action "${name}". They are: ${stateActions.map(item => item.name).join(", ")}.`);
  for (const [arg, rule] of Object.entries(action.args)) if (rule.required && (args[arg] === undefined || args[arg] === "")) throw new DocumentError(`state ${name} needs ${arg}.`);
  for (const arg of Object.keys(args)) if (!Object.hasOwn(action.args, arg)) throw new DocumentError(`state ${name} has no argument "${arg}". It takes: ${Object.keys(action.args).join(", ") || "nothing"}.`);
  return action.run(options, args);
});

