// Runs this repository's demo states (dev/canvas/states) in a headless browser against its own dev server, started here
// on a free port and stopped again: node tests/states-browser.mjs. Needs Chrome, Chromium or the Playwright cache.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { findChrome } from "../src/capture.js";
import { runStateAction } from "../src/states/commands.js";

if (!(await findChrome())) { console.log("SKIP states in a browser: no Chrome or Chromium on this computer"); process.exit(0); }
const port = await new Promise(resolve => { const server = createServer().listen(0, () => { const { port } = server.address(); server.close(() => resolve(port)); }); });
const root = fileURLToPath(new URL("..", import.meta.url));
const server = spawn(process.execPath, ["dev/serve.mjs"], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: "ignore" });
try {
  for (let tries = 0; ; tries++) {
    try { await fetch(`http://localhost:${port}/canvas/`, { signal: AbortSignal.timeout(3000) }); break; }
    catch { if (tries > 50) throw new Error("The dev server did not start."); await new Promise(resolve => setTimeout(resolve, 200)); }
  }
  const result = await runStateAction("check", { root }, { base: `http://localhost:${port}` });
  for (const state of result.states) assert.ok(state.ok, `${state.id}: ${state.error}`);
  assert.ok(result.states.some(state => state.id === "state:login/signed-in"), "a flow over two pages is among them");
  console.log(`PASS states in a browser: ${result.states.map(state => `${state.id} ${state.ms} ms`).join(", ")}`);
} finally { server.kill(); }
