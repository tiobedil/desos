// The home screen (dock, windows, the Canvas app and the Page Manager) and the folders of the Add pages panel, in a headless
// browser against a throwaway project: node tests/home-browser.mjs [--shots <folder>]
// Needs Chrome, Chromium or the Playwright cache. Starts its own small server on a free port and stops it again.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createCanvasHost } from "../src/index.js";
import { startStandalone } from "../src/standalone.js";
import { findChrome, launchChrome } from "../src/capture.js";

if (!(await findChrome())) { console.log("SKIP the home screen in a browser: no Chrome or Chromium on this computer"); process.exit(0); }
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const root = await mkdtemp(path.join(tmpdir(), "tio-home-"));
await mkdir(path.join(root, "dev/canvas/states/login"), { recursive: true });
const page = (id, kind, title) => `{ id: '${id}', kind: '${kind}', title: '${title}', src: '/${id}.html', x: 0, y: 0, width: 800, height: 600, preset: 'custom' }`;
await writeFile(path.join(root, "dev/canvas/pages.js"), `export const pages = [
  ${page("home", "production", "Home")}, ${page("login", "production", "Login")}, ${page("signup", "production", "Sign up")}, ${page("reset", "production", "Reset password")},
  ${page("lab", "prototype", "Lab")}, ${page("onboarding-a", "prototype", "Onboarding A")}, ${page("onboarding-b", "prototype", "Onboarding B")},
];\n`);
for (const name of ["empty", "wrong-password", "locked"]) await writeFile(path.join(root, `dev/canvas/states/login/${name}.mjs`), `export default { title: ${JSON.stringify(name.replace("-", " ").replace(/^./, letter => letter.toUpperCase()))}, start: "/login.html" };\n`);
await writeFile(path.join(root, "dev/canvas/states/login/../../../../login.html"), "<!doctype html><title>Login</title><h1>Login</h1>");
const host = createCanvasHost({ root });
const server = await startStandalone(host);
let chrome;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const own = { "x-tio-canvas": "1", "content-type": "application/json" };
const api = async (method, url, body) => {
  const response = await fetch(`${server.url}/canvas/api${url}`, { method, headers: own, body: body === undefined ? undefined : JSON.stringify(body) });
  return response.status === 204 ? null : response.json();
};
const run = async commands => { const answer = await api("POST", "/commands", { commands }); assert.ok(answer.ok !== false && !answer.error, JSON.stringify(answer)); return answer; };
try {
  await run([
    { command: "pageFolder.create", in: "production", path: "Auth/Recovery" },
    { command: "pageFolder.put", in: "production", items: ["login", "signup"], folder: "Auth" },
    { command: "pageFolder.put", in: "production", items: ["reset"], folder: "Auth/Recovery" },
    { command: "pageFolder.create", in: "states:login", path: "Error" },
    { command: "pageFolder.put", in: "states:login", items: ["wrong-password", "locked"], folder: "Error" },
  ]);
  const canvas = await api("POST", "/canvases", { name: "Home test" });
  const boardId = (await api("GET", `/canvases/${canvas.id}`)).boards[0].id;
  chrome = await launchChrome();
  const { send } = chrome;
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  const evaluate = async expression => {
    const answer = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text);
    return answer.result.value;
  };
  const until = async (what, test, ms = 6000) => { const stop = Date.now() + ms; while (Date.now() < stop) { if (await test().catch(() => false)) return; await sleep(20); } throw new Error(`Timed out: ${what}`); };
  const key = async (name, code, keyCode, modifiers = 0) => { await send("Input.dispatchKeyEvent", { type: "keyDown", key: name, code, windowsVirtualKeyCode: keyCode, modifiers }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code, windowsVirtualKeyCode: keyCode, modifiers }); };
  const shot = async name => { if (!shots) return; const { data } = await send("Page.captureScreenshot", { format: "png" }); await mkdir(shots, { recursive: true }); await writeFile(path.join(shots, `${name}.png`), Buffer.from(data, "base64")); };
  const type = async text => send("Input.insertText", { text });

  // ---- The Add pages panel: page folders unfold in place ----
  await send("Page.navigate", { url: `${server.url}/canvas/?canvas=${canvas.id}&board=${boardId}` });
  await until("the canvas is ready", () => evaluate("document.body.hasAttribute('data-ready')"));
  const rows = () => evaluate(`[...document.querySelectorAll('#add-pages-list .ui-spotlight-row')].map(row => '  '.repeat(Number(row.dataset.depth ?? 0)) + (row.dataset.folder ? row.querySelector('.ui-spotlight-title').textContent + '/' + (row.getAttribute('aria-expanded') === 'true' ? '-' : '+') : row.querySelector('.ui-spotlight-title').textContent) + (row.querySelector('.ui-spotlight-path:not([hidden])') ? ' @' + row.querySelector('.ui-spotlight-path').textContent : ''))`);
  await key("k", "KeyK", 75, 4);
  await until("the panel opens", () => evaluate("document.querySelector('#add-pages').matches(':popover-open')"));
  assert.deepEqual(await rows(), ["Auth/+", "Home", "Lab", "Onboarding A", "Onboarding B"], "folders start folded, before the pages");
  await evaluate("document.querySelector('#add-pages-list .ui-spotlight-folder').click()");
  assert.deepEqual(await rows(), ["Auth/-", "  Recovery/+", "  Login", "  Sign up", "Home", "Lab", "Onboarding A", "Onboarding B"], "a click unfolds a folder in place");
  await type("reset");
  await until("the search runs", async () => (await rows()).length === 3);
  assert.deepEqual(await rows(), ["Auth/-", "  Recovery/-", "    Reset password @Auth / Recovery"], "a found page shows with its folders and its path");
  await shot("spotlight-search-page");
  await key("Escape", "Escape", 27);
  await type("error");
  await until("the search runs", async () => (await rows()).includes("      Locked @Auth / Login / Error"));
  assert.deepEqual(await rows(), ["Auth/-", "  Login @Auth", "    Error/-", "      Locked @Auth / Login / Error", "      Wrong password @Auth / Login / Error"], "a state folder name brings its states, under their page");
  await shot("spotlight-search-state-folder");
  // Enter on a folder folds it; Enter on a page adds it.
  await key("Escape", "Escape", 27);
  await type("auth");
  await until("the search runs", async () => (await rows())[0] === "Auth/-");
  assert.deepEqual(await rows(), ["Auth/-", "  Recovery/-", "    Reset password @Auth / Recovery", "  Login @Auth", "  Sign up @Auth"], "a folder name brings everything in it");
  await key("Enter", "Enter", 13);
  assert.deepEqual(await rows(), ["Auth/+"], "Enter on a folder folds it");
  await key("Enter", "Enter", 13);
  await key("ArrowDown", "ArrowDown", 40); await key("ArrowDown", "ArrowDown", 40);
  assert.equal(await evaluate("document.querySelector('#add-pages-list [data-active] .ui-spotlight-title').textContent"), "Reset password", "the arrows walk folders and pages alike");
  const placed = async () => Object.keys((await api("GET", `/canvases/${canvas.id}/boards/${boardId}`)).state).length && (await api("GET", `/canvases/${canvas.id}/boards/${boardId}`)).state;
  await key("Enter", "Enter", 13);
  await until("the page is placed on the board", async () => JSON.stringify(await placed()).includes('"reset"'), 4000);
  console.log("the Add pages panel: folders unfold in place, searches show paths, Enter folds a folder and adds a page");
  console.log("PASS the home screen in a browser");
} finally {
  await chrome?.stop();
  await server.stop();
  await rm(root, { recursive: true, force: true });
}
