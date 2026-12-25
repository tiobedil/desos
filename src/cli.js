// The command line: `desos <command>`. Everything an agent or a person can do on the canvas, from a terminal,
// with nothing running: the commands read and write the canvas file of the project (src/document).
import { readFile } from "node:fs/promises";
import { openCanvas, DocumentError, documentCommands } from "./document/index.js";
import { describeCommand } from "./document/commands/define.js";
import { unknownCommand, refuseOldBoardOption, RENAMED_COMMANDS } from "./document/words.js";

const USAGE = `desos: work on the canvases of this project. Nothing has to be running.

Words (they changed in 2.0, so read them before trusting an older note):
  canvas   a file you open from the home screen, holding boards
  board    one sheet of a canvas, like a page in Figma (called a "page" before 2.0)
  page     one of the project's own web pages, listed in dev/canvas/pages.js, production or prototype (a "frame" before 2.0)
  state    a page shown in one state, from a recipe in dev/canvas/states/<page>/
  frame    a page, state or component put on a board (only that is a frame)

  desos describe                 what is on a board of a canvas, as JSON (every object has a "ref"), and the board list
  desos sources                  the pages, states and components that can be put on it as frames
  desos schema [command]         every command with its arguments (or one)
  desos do <command> [--arg value ...]
  desos do '<json>'              a command or a list of commands, all or nothing; "-" reads stdin, --file reads a file
  desos screenshot [--out file] [--base http://localhost:3000]
                                      a picture of the canvas (needs Chrome, Chromium or Edge; --base draws the real pages)
  desos mcp                      serve the canvas to an AI agent over MCP (stdio)
  desos thumbnails ...           make the pictures of pages and components
  desos state <action> ...       the states of the pages (agents only; read \`desos skill states\` first):
      state list                      every state, its recipe file and where it is placed
      state add <page> <name> --title "Wrong password" [--start /login] [--from recipe.mjs] [--replace]
      state remove <page> <name>
      state promote <prototype page> <production page>
      state check [<page>/<name>] [--base http://localhost:3000]
  desos skill states [--install] the skill for working with states (--install points .agents/skills and .claude/skills at it)
  desos skill product-changelog [--install]
                                 the skill for the product change log: fill it from the git history, keep it current (agents only)

Every command that changes what is on a board works on one board: --canvas and --board name it (by id or by name). Left out,
the only canvas is used, and its first board. canvas.* and board.* commands make, rename, move and delete canvases and boards;
canvasFolder.* sorts canvases into folders and pageFolder.* sorts pages and states into folders (the home screen's Canvas and
Page Manager). productChangelog.* writes and reads what changed in the product, by day, with the pages and states each change touched (the home screen's
Product change log; read \`desos skill product-changelog\` first). No command deletes a page or moves it between production and prototype: that is an edit of pages.js.

Options: --canvas <id|name>  --board <id|name>  --root <dir>  --config <file>  --canvases <dir>  --dry-run  --zoom <n>  --no-scan
Examples:
  desos do canvas.list
  desos do frame.add --source home --x 200 --y 300 --canvas main --board "Board 1"
  desos do '[{"command":"frame.add","source":"home","as":"a"},{"command":"section.wrap","refs":["$a"]}]'
`;

/** Splits argv into positional words and --flags (`--name value`, `--name=value`, or a bare `--name` for true). */
export function parseArgs(argv) {
  const positional = [], flags = {};
  for (let i = 0; i < argv.length; i++) {
    const word = argv[i];
    if (word === "-" ) positional.push(word);
    else if (word.startsWith("--")) {
      const [name, inline] = word.slice(2).split(/=(.*)/s, 2);
      if (inline !== undefined) flags[name] = inline;
      else if (argv[i + 1] !== undefined && (!argv[i + 1].startsWith("--") || /^--\d/.test(argv[i + 1]))) flags[name] = argv[++i];
      else flags[name] = true;
    } else positional.push(word);
  }
  return { positional, flags };
}

const OPTION_NAMES = new Set(["root", "config", "canvases", "canvas", "board", "thumbnails", "dry-run", "zoom", "no-scan", "file", "out", "help", "pretty", "states"]);

/** A flag's text as the command's argument needs it. */
function coerce(spec, name, raw) {
  const rule = spec.args[name];
  if (!rule) throw new DocumentError(`${spec.name} has no argument "${name}". It takes: ${Object.keys(spec.args).join(", ") || "nothing"}.`);
  if (raw === true) return rule.type === "boolean" ? true : (() => { throw new DocumentError(`--${name} needs a value.`); })();
  switch (rule.type) {
    case "integer": case "number": { const number = Number(raw); if (raw === "" || Number.isNaN(number)) throw new DocumentError(`--${name} must be a number.`); return number; }
    case "boolean": if (raw === "true" || raw === "false") return raw === "true"; throw new DocumentError(`--${name} must be true or false.`);
    case "refs": try { const value = JSON.parse(raw); if (Array.isArray(value)) return value; } catch { /* a comma list */ } return raw.split(",").map(item => item.trim()).filter(Boolean);
    case "object": case "array": try { return JSON.parse(raw); } catch { throw new DocumentError(`--${name} must be JSON.`); }
    default: return raw;
  }
}

/** The commands a `do` asks for: JSON (from the word, stdin or a file), or one command written as flags. */
export async function commandsFrom({ positional, flags }, readStdin) {
  const [first, ...rest] = positional;
  let json = null;
  if (flags.file) json = await readFile(flags.file, "utf8");
  else if (first === "-") json = await readStdin();
  else if (first && /^\s*[[{]/.test(first)) json = first;
  if (json !== null) {
    let value;
    try { value = JSON.parse(json); } catch { throw new DocumentError("That is not valid JSON."); }
    return Array.isArray(value) ? value : [value];
  }
  if (!first) throw new DocumentError("Say which command to run, or give JSON. `desos schema` lists the commands.");
  const spec = documentCommands.find(item => item.name === first);
  if (!spec) throw unknownCommand(first);
  if (rest.length) throw new DocumentError(`Unexpected "${rest[0]}": arguments are written --name value.`);
  const entry = { command: first };
  for (const [name, raw] of Object.entries(flags)) {
    if (OPTION_NAMES.has(name)) continue;
    entry[name === "as" ? "as" : name] = name === "as" ? raw : coerce(spec, name, raw);
  }
  return [entry];
}

const canvasOptions = flags => ({
  root: flags.root ? String(flags.root) : undefined, config: flags.config ? String(flags.config) : undefined, canvases: flags.canvases ? String(flags.canvases) : undefined,
  thumbnails: flags.thumbnails ? String(flags.thumbnails) : undefined, states: flags.states ? String(flags.states) : undefined, scan: flags["no-scan"] ? false : true,
});
/** Where a command works: the canvas and the board named by --canvas and --board (by id or name). */
const placeOptions = flags => (refuseOldBoardOption(flags), { canvas: flags.canvas ? String(flags.canvas) : undefined, board: flags.board ? String(flags.board) : undefined });

/**
 * Runs the command line. `io` = { out(text), err(text), stdin() } so tests can drive it. Returns the exit code.
 */
export async function main(argv, io = {}) {
  const out = io.out ?? (text => process.stdout.write(text)), err = io.err ?? (text => process.stderr.write(text));
  const readStdin = io.stdin ?? (async () => { const chunks = []; for await (const chunk of process.stdin) chunks.push(chunk); return Buffer.concat(chunks).toString("utf8"); });
  const { positional, flags } = parseArgs(argv);
  const [command, ...rest] = positional;
  const print = value => out(`${JSON.stringify(value, null, 2)}\n`);
  if (!command || command === "help" || flags.help) { out(USAGE); return command || flags.help ? 0 : 1; }
  try {
    if (command === "schema") {
      const all = documentCommands.map(describeCommand), wanted = rest[0];
      const found = wanted ? all.filter(item => item.name === wanted || item.name.startsWith(`${wanted}.`)) : all;
      if (!found.length) throw RENAMED_COMMANDS[wanted] ? unknownCommand(wanted) : new DocumentError(`There is no command "${wanted}".`);
      print(wanted && found.length === 1 ? found[0] : found);
      return 0;
    }
    if (command === "describe") { const canvas = await openCanvas(canvasOptions(flags)); print(await canvas.describe({ ...placeOptions(flags), zoom: flags.zoom ? Number(flags.zoom) : undefined })); return 0; }
    if (command === "sources") { const canvas = await openCanvas(canvasOptions(flags)); print(await canvas.sources(placeOptions(flags))); return 0; }
    if (command === "do") {
      const commands = await commandsFrom({ positional: rest, flags }, readStdin), canvas = await openCanvas(canvasOptions(flags));
      const result = await canvas.apply(commands, { ...placeOptions(flags), dryRun: flags["dry-run"] === true, zoom: flags.zoom ? Number(flags.zoom) : undefined });
      print({ ok: true, ...result, ...(result.written ? {} : { note: flags["dry-run"] ? "Dry run: nothing was written." : "Nothing changed." }) });
      return 0;
    }
    if (command === "screenshot") { const { screenshotCommand } = await import("./render.js"); return await screenshotCommand({ flags, options: canvasOptions(flags), print, err }); }
    if (command === "mcp") { const { serveMcp } = await import("./mcp.js"); await serveMcp(canvasOptions(flags)); return 0; }
    if (command === "thumbnails") { process.argv.splice(2, 1); await import("./thumbnails.js"); return 0; }
    if (command === "state") {
      const { stateArgs } = await import("./states/cli.js"), { runStateAction } = await import("./states/commands.js");
      const [action, ...words] = rest, result = await runStateAction(action, canvasOptions(flags), await stateArgs(action, words, flags));
      print({ ok: result.ok ?? true, ...result });
      return result.ok === false ? 1 : 0;
    }
    if (command === "skill") {
      const { skillCommand } = await import("./states/cli.js");
      return await skillCommand(rest, flags, { out, root: flags.root ? String(flags.root) : process.cwd() });
    }
    err(`There is no command "${command}".\n\n${USAGE}`);
    return 1;
  } catch (error) {
    if (error instanceof DocumentError) { err(`${JSON.stringify({ ok: false, error: error.message, ...(error.index !== undefined ? { command: error.index + 1 } : {}) }, null, 2)}\n`); return 1; }
    err(`${JSON.stringify({ ok: false, error: error?.message ?? String(error) }, null, 2)}\n`);
    return 1;
  }
}
