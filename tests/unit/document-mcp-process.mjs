// The MCP server as a client really starts it: `tio-canvas mcp` as a child process, spoken to over stdin and stdout.
// Nothing is started by hand; the client does it. This is also what `claude mcp add tio-canvas -- npx tio-canvas mcp` runs.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const dir = await mkdtemp(path.join(tmpdir(), "tio-mcp-"));
await mkdir(path.join(dir, "dev/canvas"), { recursive: true });
await writeFile(path.join(dir, "dev/canvas/pages.js"), `export const pages = [{ id: "home", kind: "production", title: "Home", src: "/", x: 160, y: 160, width: 1440, height: 900, preset: "laptop" }];`);
const child = spawn(process.execPath, [fileURLToPath(new URL("../../bin/tio-canvas.mjs", import.meta.url)), "mcp", "--root", dir, "--no-scan"], { stdio: ["pipe", "pipe", "pipe"] });
const watchdog = setTimeout(() => { child.kill("SIGKILL"); console.error("FAIL: the MCP server did not answer in time"); process.exit(1); }, 30000);
let stderr = "", done = false; child.on("exit", code => { if (code && !done) { console.error(`FAIL: the MCP server exited with ${code}: ${stderr}`); process.exit(1); } });
child.stderr.on("data", chunk => { stderr += chunk; });
const waiting = new Map(); let id = 0;
createInterface({ input: child.stdout }).on("line", line => { const message = JSON.parse(line); waiting.get(message.id)?.(message); });
const ask = (method, params) => new Promise(resolve => { const mine = ++id; waiting.set(mine, resolve); child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: mine, method, params })}\n`); });
const tell = (method, params) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`);
const call = async (name, args) => { const reply = await ask("tools/call", { name, arguments: args }); return { error: reply.error, isError: reply.result?.isError, text: reply.result?.content?.[0]?.text, content: reply.result?.content }; };

try {
  const init = await ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  assert.equal(init.result.serverInfo.name, "tio-canvas");
  tell("notifications/initialized");
  const list = await ask("tools/list");
  assert.deepEqual(list.result.tools.map(tool => tool.name), ["canvas_describe", "canvas_sources", "canvas_schema", "canvas_do", "canvas_screenshot", "state_skill", "state_list", "state_add", "state_remove", "state_promote", "state_check"]);
  for (const tool of list.result.tools) assert.equal(tool.inputSchema.type, "object", `${tool.name} has an input schema`);

  const nothing = await call("canvas_describe", {});
  assert.equal(nothing.isError, true); assert.match(nothing.text, /no canvas yet/, "with no canvas it says what to do");
  assert.equal(JSON.parse((await call("canvas_do", { commands: [{ command: "canvas.create", name: "Main" }] })).text).results[0].id, "main", "an agent can make the first canvas");
  assert.equal(JSON.parse((await call("canvas_describe", {})).text).counts.frames, 0);
  assert.equal(JSON.parse((await call("canvas_sources", {})).text)[0].id, "home");
  const done = await call("canvas_do", { commands: [{ command: "frame.add", source: "home", as: "a" }, { command: "text.create", text: "Hello from MCP", near: "$a" }, { command: "section.wrap", refs: ["$a"], title: "Flow" }] });
  const result = JSON.parse(done.text);
  assert.equal(result.written, true); assert.equal(result.results.length, 3);
  const seen = JSON.parse((await call("canvas_describe", {})).text);
  assert.deepEqual([seen.counts.frames, seen.counts.texts, seen.counts.sections], [1, 1, 1]);
  const boardFiles = await readdir(path.join(dir, "dev/canvas/canvases/main/boards"));
  const file = JSON.parse(await readFile(path.join(dir, "dev/canvas/canvases/main/boards", boardFiles.find(name => name.endsWith(".json"))), "utf8"));
  assert.equal(file.format, "tio-canvas-board", "the agent's work is in a board file of the project");
  const bad = await call("canvas_do", { commands: [{ command: "frame.add", source: "nope" }] });
  assert.equal(bad.isError, true); assert.match(bad.text, /no page, state or component "nope"/);
  assert.equal(JSON.parse((await call("canvas_do", { commands: [{ command: "object.delete", refs: ["Home"] }], dryRun: true })).text).written, false);
  assert.equal(JSON.parse((await call("canvas_schema", { command: "arrow" })).text).length >= 3, true);
  const shot = await call("canvas_screenshot", { width: 900, height: 600 });
  if (shot.isError) assert.match(shot.text, /Chrome|Chromium|browser/i, "without a browser the message says what to install");
  else assert.ok(shot.content.some(part => part.type === "image" && part.data.length > 1000), "a picture comes back");
  assert.equal(stderr.trim(), "", `nothing but the protocol on stdout; stderr said: ${stderr}`);
} finally { done = true; clearTimeout(watchdog); child.stdin.end(); child.kill(); await rm(dir, { recursive: true, force: true }); }
console.log("PASS mcp process: initialize, tools/list, describe, sources, do (batch, dry run, error), schema, screenshot, all over stdio");
