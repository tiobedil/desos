// The words changed in 2.0 (a board was a "page", a page was a "frame"): an agent that uses an old name is told the new one,
// and a project that still has the old config keeps working, with a warning to rename it.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { main } from "../../src/cli.js";
import { createTools, handle } from "../../src/mcp.js";
import { resolveProject, loadProject } from "../../src/project.js";
import { RENAMED_COMMANDS, WORDS } from "../../src/document/words.js";
import { commandByName } from "../../src/document/commands/index.js";

const dir = await mkdtemp(path.join(tmpdir(), "tio-words-"));
const page = id => `{ id: "${id}", kind: "production", title: "Home", src: "/", x: 0, y: 0, width: 800, height: 600, preset: "custom" }`;
const run = async (...argv) => {
  let out = "", err = "";
  const code = await main([...argv, "--root", dir, "--no-scan"], { out: text => { out += text; }, err: text => { err += text; } });
  return { code, out, err: err ? JSON.parse(err) : null };
};
try {
  await mkdir(path.join(dir, "dev/canvas"), { recursive: true });
  await writeFile(path.join(dir, "dev/canvas/pages.js"), `export const pages = [${page("home")}];\n`);

  // Every old name points at a command that exists, and no new command took an old name.
  for (const [old, now] of Object.entries(RENAMED_COMMANDS)) {
    assert.ok(commandByName.has(now), `${now} exists`);
    assert.ok(!commandByName.has(old), `${old} is not a command any more`);
  }
  const old = await run("do", "page.create", "--name", "x");
  assert.equal(old.code, 1);
  assert.match(old.err.error, /"page\.create" is now "board\.create"/, "an old command name says the new one");
  assert.match(old.err.error, /web pages/, "and what a page is now");
  assert.match((await run("do", '[{"command":"folder.create","name":"a"}]')).err.error, /"folder\.create" is now "boardFolder\.create"/, "in JSON too");
  assert.match((await run("schema", "page.move")).err.error, /now "board\.move"/, "schema says it as well");
  assert.match((await run("describe", "--page", "Board 1")).err.error, /--board/, "--page names a board, so it is refused with the new flag");
  assert.equal((await run("describe", "--board", "Board 1")).code, 1, "a canvas has to exist first");
  assert.equal((await run("do", "canvas.create", "--name", "Main")).code, 0);
  assert.equal((await run("describe", "--board", "Board 1")).code, 0, "--board works");
  const help = await run("help");
  assert.match(help.out, /board +one sheet of a canvas/, "help explains the words");
  assert.match(help.out, /page +one of the project's own web pages/);

  // MCP: the words are in the tool descriptions, and the old option is refused.
  const tools = createTools({ root: dir, scan: false });
  assert.ok(tools.find(tool => tool.name === "canvas_describe").description.startsWith(WORDS));
  const called = await handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "canvas_describe", arguments: { page: "Board 1" } } }, tools);
  assert.equal(called.result.isError, true);
  assert.match(called.result.content[0].text, /now "board"/);

  // A project from before 2.0: frames.js exporting `frames` still loads, with a warning for each old name.
  const legacy = await mkdtemp(path.join(tmpdir(), "tio-words-legacy-"));
  await mkdir(path.join(legacy, "dev/canvas"), { recursive: true });
  await writeFile(path.join(legacy, "dev/canvas/frames.js"), `export const frames = [${page("home")}];\n`);
  const warned = [], warn = console.warn;
  console.warn = text => warned.push(text);
  try {
    const project = resolveProject({ root: legacy });
    assert.equal(path.basename(project.configFile), "frames.js", "frames.js is read when there is no pages.js");
    const loaded = await loadProject(project, { scan: false });
    assert.deepEqual(loaded.screens.map(item => item.id), ["home"], "its pages load");
    assert.equal(loaded.warnings.length, 2);
    assert.match(loaded.warnings[0], /rename it to dev\/canvas\/pages\.js/);
    assert.match(loaded.warnings[1], /exports "frames": rename it to "pages"/);
    assert.equal(warned.length, 2, "said once on stderr");
    await loadProject(project, { scan: false });
    assert.equal(warned.length, 2, "and not again on the next read");
    const fresh = await loadProject(resolveProject({ root: dir }), { scan: false });
    assert.deepEqual(fresh.warnings, [], "pages.js exporting pages has nothing to warn about");
  } finally {
    console.warn = warn;
    await rm(legacy, { recursive: true, force: true });
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
console.log("PASS words: old command names and --page say the new ones, help and MCP explain the words, old config still loads with a warning");
