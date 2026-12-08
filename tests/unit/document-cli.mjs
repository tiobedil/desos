import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { main, parseArgs, commandsFrom } from "../../src/cli.js";
import { createTools, handle } from "../../src/mcp.js";
import { regionFor, cameraFor } from "../../src/render.js";

const dir = await mkdtemp(path.join(tmpdir(), "tio-cli-"));
try {
  await mkdir(path.join(dir, "dev/canvas"), { recursive: true });
  await writeFile(path.join(dir, "dev/canvas/screens.js"), `export const screens = [{ id: "home", kind: "production", title: "Home", src: "/home.html", x: 160, y: 160, width: 1440, height: 900, preset: "laptop" }];
export const components = [{ id: "card", title: "Card", module: "./card.js", controls: { title: "Hi", wide: false } }];`);
  const common = ["--root", dir, "--no-scan"];
  const run = async (...argv) => {
    let out = "", err = "";
    const code = await main([...argv, ...common], { out: text => { out += text; }, err: text => { err += text; }, stdin: async () => stdin });
    return { code, out, err, json: out.trim().startsWith("{") || out.trim().startsWith("[") ? JSON.parse(out) : null, errJson: err.trim().startsWith("{") ? JSON.parse(err) : null };
  };
  let stdin = "";

  // ---- Reading the words ----
  assert.deepEqual(parseArgs(["do", "screen.add", "--source", "home", "--x=5", "--dry-run", "--y", "-3"]), { positional: ["do", "screen.add"], flags: { source: "home", x: "5", "dry-run": true, y: "-3" } });
  const given = await commandsFrom({ positional: ["screen.add"], flags: { source: "123", x: "10", as: "n" } });
  assert.deepEqual(given, [{ command: "screen.add", source: "123", x: 10, as: "n" }], "a number is a number only where the command wants one");
  assert.deepEqual((await commandsFrom({ positional: ["object.delete"], flags: { refs: "a,b" } }))[0].refs, ["a", "b"], "a list can be comma separated");
  assert.deepEqual((await commandsFrom({ positional: ["object.delete"], flags: { refs: '["a","b"]' } }))[0].refs, ["a", "b"], "or JSON");
  assert.equal((await commandsFrom({ positional: ["text.create"], flags: { bold: true, text: "x", x: "1", y: "2" } }))[0].bold, true);
  assert.deepEqual(await commandsFrom({ positional: ['{"command":"x"}'], flags: {} }), [{ command: "x" }], "one command as JSON");
  await assert.rejects(() => commandsFrom({ positional: ["screen.add"], flags: { x: "abc" } }), /--x must be a number/);
  await assert.rejects(() => commandsFrom({ positional: ["screen.add"], flags: { zzz: "1" } }), /no argument "zzz"/);
  await assert.rejects(() => commandsFrom({ positional: ["nope"], flags: {} }), /no command "nope"/);
  await assert.rejects(() => commandsFrom({ positional: ["screen.add", "stray"], flags: {} }), /Unexpected "stray"/);

  // ---- The commands, from the first word to the file ----
  const empty = await run("describe");
  assert.equal(empty.code, 0, empty.err); assert.equal(empty.json.counts.screens, 0, "no file yet: an empty canvas");
  const sources = await run("sources");
  assert.deepEqual(sources.json.map(item => [item.id, item.type]), [["home", "page"], ["component:card", "component"]]);
  const schema = await run("schema");
  assert.ok(schema.json.length > 30 && schema.json.every(item => item.summary && item.args)); 
  assert.equal((await run("schema", "screen.add")).json.name, "screen.add"); assert.ok((await run("schema", "arrow")).json.length >= 3, "a group");
  assert.equal((await run("schema", "nope")).code, 1);

  const dry = await run("do", "screen.add", "--source", "home", "--x", "200", "--y", "300", "--dry-run");
  assert.equal(dry.json.written, false); assert.equal(dry.json.changed, true); assert.equal((await run("describe")).json.counts.screens, 0, "a dry run writes nothing");
  const added = await run("do", "screen.add", "--source", "home", "--x", "200", "--y", "300", "--as", "a");
  assert.equal(added.code, 0); assert.equal(added.json.written, true); assert.equal(added.json.results[0].as, "a");
  const file = JSON.parse(await readFile(path.join(dir, "dev/canvas/canvas.json"), "utf8"));
  assert.equal(file.format, "tio-canvas-document"); assert.equal(Object.keys(file.state.screens).length, 1, "the canvas file is written beside the config");
  stdin = JSON.stringify([{ command: "screen.add", source: "card", x: 2000, y: 300, as: "c", props: { wide: true } }, { command: "arrow.create", from: { ref: "Home" }, to: { ref: "$c" } }]);
  const batch = await run("do", "-");
  assert.equal(batch.code, 0); assert.equal(batch.json.results.length, 2);
  const after = (await run("describe")).json;
  assert.deepEqual([after.counts.screens, after.counts.arrows], [2, 1]); assert.equal(after.screens[1].props.wide, true);
  const nothing = await run("do", "object.move", "--refs", "Home", "--dx", "0");
  assert.deepEqual([nothing.json.changed, nothing.json.note], [false, "Nothing changed."]);

  const bad = await run("do", '[{"command":"text.create","x":1,"y":1,"text":"fine"},{"command":"screen.add","source":"nope"}]');
  assert.equal(bad.code, 1); assert.match(bad.errJson.error, /Command 2 \(screen.add\)/); assert.equal(bad.errJson.command, 2);
  assert.equal((await run("describe")).json.counts.texts, 0, "a batch that fails changes nothing");
  assert.equal((await run("do", "bogus")).code, 1);
  assert.equal((await run("do")).code, 1);
  const help = await run("help"); assert.match(help.out, /tio-canvas describe/); assert.equal(help.code, 0);
  assert.equal((await run("unknown")).code, 1);

  // undo through the command line
  assert.equal((await run("do", "text.create", "--x", "5", "--y", "5", "--text", "later")).code, 0);
  assert.equal((await run("do", "document.undo")).code, 0);
  assert.equal((await run("describe")).json.counts.texts, 0, "undo through the command line");
  assert.equal((await run("do", "document.redo")).code, 0);
  assert.equal((await run("describe")).json.counts.texts, 1);

  // ---- MCP ----
  const options = { root: dir, scan: false };
  const tools = createTools(options);
  assert.deepEqual(tools.map(tool => tool.name), ["canvas_describe", "canvas_sources", "canvas_schema", "canvas_do", "canvas_screenshot"]);
  assert.ok(tools.find(tool => tool.name === "canvas_do").description.includes("screen.add:"), "the commands are listed where an agent reads the tool");
  const call = (id, name, args) => handle({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } }, tools);
  const init = await handle({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }, tools);
  assert.equal(init.result.serverInfo.name, "tio-canvas"); assert.deepEqual(Object.keys(init.result.capabilities), ["tools"]);
  assert.equal(await handle({ jsonrpc: "2.0", method: "notifications/initialized" }, tools), null, "a notification gets no answer");
  assert.equal((await handle({ jsonrpc: "2.0", id: 2, method: "tools/list" }, tools)).result.tools.length, 5);
  const described = await call(3, "canvas_describe", {});
  assert.equal(JSON.parse(described.result.content[0].text).counts.screens, 2);
  const made = await call(4, "canvas_do", { commands: [{ command: "text.create", x: 9, y: 9, text: "from mcp" }] });
  assert.equal(JSON.parse(made.result.content[0].text).written, true);
  const wrong = await call(5, "canvas_do", { commands: [{ command: "nope" }] });
  assert.equal(wrong.result.isError, true); assert.match(wrong.result.content[0].text, /no command "nope"/);
  assert.equal((await call(6, "canvas_schema", { command: "text.create" })).result.isError, undefined);
  assert.equal((await handle({ jsonrpc: "2.0", id: 7, method: "nothing" }, tools)).error.code, -32601);
  assert.equal((await call(8, "unknown_tool", {})).error.code, -32602);

  // ---- Where the picture looks ----
  const region = regionFor({ screens: [{ ref: "a", x: 100, y: 200, width: 400, height: 300 }], texts: [], sections: [], decisions: [] }, {});
  assert.deepEqual(region, { x: 100, y: 140, width: 400, height: 360 }, "everything, with room for a header above");
  const camera = cameraFor({ x: 10000, y: 10000, width: 2000, height: 1000 }, { width: 1000, height: 600 }, 0);
  assert.equal(camera.scale, 0.5); assert.deepEqual([10000 * 0.5 + camera.x, 10000 * 0.5 + camera.y], [0, 50], "the region is in the middle of the picture");
  assert.equal(cameraFor({ x: 0, y: 0, width: 100, height: 100 }, { width: 1000, height: 600 }).x <= 0, true, "the camera never goes past the canvas's top left");
} finally { await rm(dir, { recursive: true, force: true }); }
console.log("PASS cli and mcp: reading arguments, describe, sources, schema, do (dry run, batch, stdin, errors, undo), MCP tools, picture framing");
