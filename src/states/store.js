// The states of a project, as files: `<states folder>/<frame id>/<state name>.mjs`, one recipe each, and
// `<states folder>/_shared/` for fixtures (realistic data several recipes import). The states folder sits beside the
// frames file (dev/canvas/states/) unless the project names another. Only agents write here, with `tio-canvas state`.
import path from "node:path";
import { mkdir, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { build } from "esbuild";
import { normalizeRecipe, RecipeError, STATE_NAME, RECIPE_EXTENSION, stateId } from "./recipe.js";

const FRAME_FOLDER = /^[a-z0-9][a-z0-9-]*$/;

/**
 * A recipe file, read afresh: bundled with what it imports (so a changed fixture counts at once) and run.
 * Returns the checked recipe, or throws a RecipeError naming the file.
 */
export async function readRecipeFile(file, root = path.dirname(file)) {
  const where = path.relative(root, file) || file;
  let code;
  try {
    const result = await build({ entryPoints: [file], bundle: true, write: false, format: "esm", platform: "neutral", logLevel: "silent", outdir: "out" });
    code = result.outputFiles[0].text;
  } catch (error) {
    const first = error?.errors?.[0];
    throw new RecipeError(`${where}: ${first ? `${first.text}${first.location ? ` (line ${first.location.line})` : ""}` : error?.message ?? error}`);
  }
  let module;
  try { module = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`); }
  catch (error) { throw new RecipeError(`${where}: ${error?.message ?? error}`); }
  return normalizeRecipe(module.default, where);
}

export const recipeFile = (project, frame, name) => path.join(project.statesDir, frame, `${name}${RECIPE_EXTENSION}`);

/**
 * Every state of the project: [{ id, frame, name, file, title, description?, preset?, recipe }] or, for a recipe that
 * cannot be read, [{ id, frame, name, file, error }]. Sorted by frame, then name. A project without the folder has none.
 */
export async function listStates(project) {
  let folders;
  try { folders = await readdir(project.statesDir, { withFileTypes: true }); } catch { return []; }
  const files = [];
  for (const folder of folders.filter(item => item.isDirectory() && FRAME_FOLDER.test(item.name)).sort((a, b) => a.name.localeCompare(b.name))) {
    const names = (await readdir(path.join(project.statesDir, folder.name))).filter(file => file.endsWith(RECIPE_EXTENSION) && STATE_NAME.test(file.slice(0, -RECIPE_EXTENSION.length))).sort();
    for (const file of names) files.push({ frame: folder.name, name: file.slice(0, -RECIPE_EXTENSION.length), full: path.join(project.statesDir, folder.name, file) });
  }
  // Read side by side: each is a small bundle of its own.
  const found = await Promise.all(files.map(async ({ frame, name, full }) => {
    const base = { id: stateId(frame, name), frame, name, file: path.relative(project.root, full) };
    try {
      const recipe = await readRecipeFile(full, project.root);
      return { ...base, title: recipe.title, ...(recipe.description ? { description: recipe.description } : {}), ...(recipe.preset ? { preset: recipe.preset } : {}), recipe };
    } catch (error) { return { ...base, error: error instanceof RecipeError ? error.message : String(error?.message ?? error) }; }
  }));
  return found;
}

/** One state's recipe, or a RecipeError when there is none or it cannot be read. */
export async function loadRecipe(project, frame, name) {
  if (!FRAME_FOLDER.test(frame ?? "") || !STATE_NAME.test(name ?? "")) throw new RecipeError(`There is no state "${frame}/${name}".`);
  const file = recipeFile(project, frame, name);
  try { await stat(file); } catch { throw new RecipeError(`There is no state "${frame}/${name}" (${path.relative(project.root, file)}).`); }
  return readRecipeFile(file, project.root);
}

/** The starting text of a new recipe: valid as it stands, to be filled in by the agent. */
export function recipeTemplate({ title, start, frameTitle }) {
  return `// State of the frame "${frameTitle}". Shown on the canvas as its own frame: the real page, put into this state.
// \`tio-canvas skill states\` explains every field. Check it with \`tio-canvas state check\`.
export default {
  title: ${JSON.stringify(title)},
  start: ${JSON.stringify(start)},
  // What the browser holds before the page opens (signed in or out, say).
  cookies: {},
  localStorage: {},
  // What the servers answer: realistic data, from the browser and from the dev server alike.
  mocks: [],
  // What a person does on the page to get here, found by visible labels and texts.
  steps: [],
};
`;
}

export async function writeRecipe(project, frame, name, text) {
  if (!FRAME_FOLDER.test(frame) || !STATE_NAME.test(name)) throw new RecipeError("A state name uses lowercase letters, digits and dashes.");
  const file = recipeFile(project, frame, name);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, text);
  return file;
}

export async function removeRecipe(project, frame, name) {
  const file = recipeFile(project, frame, name);
  await rm(file);
  // The frame's folder goes once it holds no state.
  const left = await readdir(path.dirname(file)).catch(() => []);
  if (!left.length) await rm(path.dirname(file), { recursive: true, force: true });
  return file;
}

/** Moves every state of one frame to another (promote): refuses a name the target already has. Returns the names moved. */
export async function moveStates(project, from, to) {
  const source = path.join(project.statesDir, from), target = path.join(project.statesDir, to);
  const files = (await readdir(source).catch(() => [])).filter(file => file.endsWith(RECIPE_EXTENSION));
  if (!files.length) throw new RecipeError(`The frame "${from}" has no states.`);
  await mkdir(target, { recursive: true });
  const taken = new Set(await readdir(target));
  const clash = files.filter(file => taken.has(file));
  if (clash.length) throw new RecipeError(`"${to}" already has ${clash.map(file => file.slice(0, -RECIPE_EXTENSION.length)).join(", ")}. Rename or remove those first.`);
  for (const file of files) await rename(path.join(source, file), path.join(target, file));
  const rest = await readdir(source).catch(() => []);
  if (!rest.length) await rm(source, { recursive: true, force: true });
  return files.map(file => file.slice(0, -RECIPE_EXTENSION.length));
}
