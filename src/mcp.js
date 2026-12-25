// The canvas as an MCP server (Model Context Protocol, over stdio), so an AI agent in Claude Code, Cursor, Codex and
// the like can read and change the canvas with nothing running but this process. It is a thin layer over
// src/document: the same commands, the same file.
//
//   claude mcp add desos -- npx desos mcp
import { openCanvas, DocumentError, documentCommands } from "./document/index.js";
import { describeCommand } from "./document/commands/define.js";
import { unknownCommand, RENAMED_COMMANDS, WORDS } from "./document/words.js";
import { createInterface } from "node:readline";
import { readFile } from "node:fs/promises";
import { stateActions, runStateAction } from "./states/commands.js";
import { SKILLS } from "./states/cli.js";

const PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const text = value => ({ content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] });
const failure = message => ({ isError: true, content: [{ type: "text", text: message }] });

/** The tools the server offers. Exported so a test can call them without a connection. */
export function createTools(options) {
  let opened;
  const canvas = () => (opened ??= openCanvas(options).catch(error => { opened = undefined; throw error; }));
  const summary = documentCommands.map(spec => `${spec.name}: ${spec.summary}`).join("\n");
  const place = {
    canvas: { type: "string", description: "which canvas, by id or name; left out, the project's only canvas (canvas.list lists them)" },
    board: { type: "string", description: "which board of it, by id or name; left out, its first board (board.list lists them)" },
  };
  const zoom = { type: "number", description: "the zoom to measure header strips at (default 1); only matters for wrapping and fitting sections" };
  return [
    {
      name: "canvas_describe",
      description: WORDS + " Reads what is on a board of a canvas: every frame, text, section, arrow and decision with its ref, place and size (canvas pixels), the section holding it, and the Layers order, plus the canvas's board list. Read this before changing anything, and after, to check the result.",
      inputSchema: { type: "object", properties: { ...place, zoom } },
      run: async args => (await canvas()).describe({ canvas: args.canvas, board: args.board, page: args.page, zoom: args.zoom }),
    },
    {
      name: "canvas_sources",
      description: "Lists the pages (the project's own web pages, production and prototype), their states and the components that can be put on a board of the canvas as frames (frame.add takes their id), with the props a component has and how many are on the board now.",
      inputSchema: { type: "object", properties: { ...place } },
      run: async args => (await canvas()).sources({ canvas: args.canvas, board: args.board, page: args.page }),
    },
    {
      name: "canvas_schema",
      description: "Prints the full arguments of a command (or of every command): what each argument is, which values are allowed, and what a person does on the canvas to get the same result.",
      inputSchema: { type: "object", properties: { command: { type: "string", description: "a command name such as frame.add, or a group such as arrow" } } },
      run: async args => {
        const all = documentCommands.map(describeCommand), found = args.command ? all.filter(item => item.name === args.command || item.name.startsWith(`${args.command}.`)) : all;
        if (!found.length) throw RENAMED_COMMANDS[args.command] ? unknownCommand(args.command, "canvas_schema") : new DocumentError(`There is no command "${args.command}".`);
        return found.length === 1 && args.command ? found[0] : found;
      },
    },
    {
      name: "canvas_do",
      description: `${WORDS} Runs commands on one board of a canvas, saved in the project's board file; whoever has that board open sees the change at once. canvas.* and board.* commands make, rename, move and delete canvases and boards. A batch is all or nothing. Each command is { "command": "<name>", ...arguments, "as": "<name>" }; "as" names what the command made so a later command can write "$name" for it. Objects are named by their ref (frame:<id>, text:<id>, section:<id>, arrow:<id>, decision:<id>), by id, or by title when only one has it. Sizes and places are canvas pixels (the canvas is 80000 by 45000).\n\nCommands:\n${summary}\n\nCall canvas_schema for the arguments of a command.`,
      inputSchema: {
        type: "object", required: ["commands"],
        properties: {
          commands: { type: "array", items: { type: "object", required: ["command"], properties: { command: { type: "string", enum: documentCommands.map(spec => spec.name) }, as: { type: "string" } }, additionalProperties: true }, description: "the commands, run in order" },
          dryRun: { type: "boolean", description: "run them and report, without keeping the result" }, ...place, zoom,
        },
      },
      run: async args => (await canvas()).apply(args.commands, { canvas: args.canvas, board: args.board, page: args.page, dryRun: args.dryRun === true, zoom: args.zoom }),
    },
    {
      name: "canvas_screenshot",
      description: "Takes a picture of a board of the canvas (or of some objects, or a region) and returns it as an image, so you can see the result. Starts what it needs and stops it again. Boards are drawn only when the project's config says how to start its dev server (devServer); components, text, sections and arrows are always drawn. Needs a Chromium on this computer.",
      inputSchema: { type: "object", properties: {
        ...place,
        refs: { type: "array", items: { type: "string" }, description: "show just these objects (their refs)" },
        region: { type: "object", description: "or this part of the canvas: { x, y, width, height } in canvas pixels", properties: { x: { type: "number" }, y: { type: "number" }, width: { type: "number" }, height: { type: "number" } } },
        width: { type: "integer", description: "picture width in pixels (default 1600)" }, height: { type: "integer", description: "picture height (default 1000)" },
        scale: { type: "number", description: "zoom of the picture; by default as large as fits" },
        base: { type: "string", description: "the address of a dev server that is already running, such as http://localhost:3000" },
      } },
      image: true,
      run: async args => { const { renderCanvas } = await import("./render.js"); return renderCanvas(options, args); },
    },
    // States of pages (src/states): only agents make them, following the skill, which state_skill prints.
    {
      name: "state_skill",
      description: "Prints the skill for the states of pages (a page shown in one state: empty, filled, an error, signed in or out, put on a board as a frame). Mandatory: read it and follow it before any other state_ tool, and before changing a page that has states.",
      inputSchema: { type: "object", properties: {} },
      run: async () => readFile(SKILLS.states, "utf8"),
    },
    {
      name: "product_changelog_skill",
      description: "Prints the skill for the product change log (what changed in the product the project builds, by day, with the pages and states each change touched). Mandatory: read it and follow it before filling the log from git history, and after any change to the product that a user would notice. The commands are productChangelog.* run with canvas_do.",
      inputSchema: { type: "object", properties: {} },
      run: async () => readFile(SKILLS["product-changelog"], "utf8"),
    },
    ...stateActions.map(action => ({
      name: `state_${action.name}`,
      description: `${action.summary} Follow the skill (state_skill).`,
      inputSchema: { type: "object", required: Object.entries(action.args).filter(([, rule]) => rule.required).map(([name]) => name),
        properties: Object.fromEntries(Object.entries(action.args).map(([name, rule]) => [name, { type: rule.type, description: rule.description }])) },
      run: args => runStateAction(action.name, options, args),
    })),
  ];
}

/** Answers one JSON-RPC message. Returns the response object, or null for a notification. */
export async function handle(message, tools) {
  const { id, method, params } = message;
  const reply = result => id === undefined ? null : { jsonrpc: "2.0", id, result };
  const error = (code, text) => id === undefined ? null : { jsonrpc: "2.0", id, error: { code, message: text } };
  if (method === "initialize") return reply({ protocolVersion: PROTOCOLS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOLS[0], capabilities: { tools: {} }, serverInfo: { name: "desos", version: JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).version } });
  if (method === "ping") return reply({});
  if (method === "tools/list") return reply({ tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
  if (method === "tools/call") {
    const tool = tools.find(item => item.name === params?.name);
    if (!tool) return error(-32602, `Unknown tool ${params?.name}`);
    try {
      const value = await tool.run(params.arguments ?? {});
      if (tool.image) {
        const { png, path, ...rest } = value;
        return reply({ content: [{ type: "image", data: png.toString("base64"), mimeType: "image/png" }, { type: "text", text: JSON.stringify({ path, ...rest }, null, 2) }] });
      }
      return reply(text(value));
    } catch (problem) {
      return reply(failure(problem instanceof DocumentError ? problem.message : `Something went wrong: ${problem?.message ?? problem}`));
    }
  }
  if (id === undefined) return null;
  return error(-32601, `Method not found: ${method}`);
}

/** Serves MCP on stdin and stdout until stdin closes. */
export async function serveMcp(options) {
  const tools = createTools(options);
  const lines = createInterface({ input: process.stdin });
  const pending = new Set();
  for await (const line of lines) {
    if (!line.trim()) continue;
    let message;
    try { message = JSON.parse(line); } catch { process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })}\n`); continue; }
    const work = handle(message, tools).then(response => { if (response) process.stdout.write(`${JSON.stringify(response)}\n`); }).finally(() => pending.delete(work));
    pending.add(work);
  }
  await Promise.all(pending);
}
