// How the canvas and its file keep in step, in a headless browser against a throwaway project: node tests/sync-browser.mjs
// Needs Chrome, Chromium or the Playwright cache. Starts its own small server on a free port and stops it again.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createCanvasHost } from "../src/index.js";
import { startStandalone } from "../src/standalone.js";
import { findChrome, launchChrome } from "../src/capture.js";

if (!(await findChrome())) { console.log("SKIP sync in a browser: no Chrome or Chromium on this computer"); process.exit(0); }
const root = await mkdtemp(path.join(tmpdir(), "tio-sync-"));
await mkdir(path.join(root, "dev/canvas"), { recursive: true });
await writeFile(path.join(root, "dev/canvas/screens.js"), "export const screens = [{ id: 'home', kind: 'production', title: 'Home', src: '/', x: 0, y: 0, width: 800, height: 600, preset: 'custom' }];\n");
const host = createCanvasHost({ root });
const server = await startStandalone(host);
let chrome;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const own = { "x-tio-canvas": "1", "content-type": "application/json" };
const api = async (method, url, body) => {
  const response = await fetch(`${server.url}/canvas/api${url}`, { method, headers: own, body: body === undefined ? undefined : JSON.stringify(body) });
  return response.status === 204 ? null : response.json();
};
try {
  const canvas = await api("POST", "/canvases", { name: "Sync" });
  const boardId = (await api("GET", `/canvases/${canvas.id}`)).boards[0].id;
  const boardUrl = `/canvases/${canvas.id}/boards/${boardId}`;
  const editor = `${server.url}/canvas/?canvas=${canvas.id}&board=${boardId}`;
  chrome = await launchChrome();
  const { send } = chrome;
  const evaluate = async expression => {
    const answer = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text);
    return answer.result.value;
  };
  const until = async (what, test, ms = 6000) => { const stop = Date.now() + ms; while (Date.now() < stop) { if (await test().catch(() => false)) return Date.now(); await sleep(20); } throw new Error(`Timed out: ${what}`); };
  const open = async () => { await send("Page.navigate", { url: editor }); await until("the canvas is ready", () => evaluate("document.body.hasAttribute('data-ready')")); };
  const key = (type, params) => send("Input.dispatchKeyEvent", { type, ...params });
  /** A real edit in the canvas: the text tool (T), a click, the words, then Escape. */
  const typeText = async (words, x, y) => {
    await key("keyDown", { key: "t", code: "KeyT", text: "t", windowsVirtualKeyCode: 84 }); await key("keyUp", { key: "t", code: "KeyT", windowsVirtualKeyCode: 84 });
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
    await sleep(100);
    await send("Input.insertText", { text: words });
    await key("keyDown", { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await key("keyUp", { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  };
  const onDisk = async () => (await api("GET", boardUrl)).state;
  await open();
  const marker = `m${Date.now()}`;
  await evaluate(`window.${marker} = true; 1`);
  const texts = async () => (await onDisk()).texts.map(text => htmlText(text.html)).sort();
  const htmlText = html => html.replace(/<[^>]*>/g, "");
  const doOutside = async command => { const answer = await api("POST", `${boardUrl}/commands`, { commands: [command] }); assert.ok(!answer.error, JSON.stringify(answer)); };
  const reloaded = () => until("the tab shows the file again", async () => !(await evaluate(`window.${marker} === true`)) && await evaluate("document.body.hasAttribute('data-ready')"));
  const tabTexts = () => evaluate("import('/canvas/document-sync.js').then(module => JSON.parse(localStorage.getItem(module.boardKey)).texts.map(text => text.html.replace(/<[^>]*>/g, '')).sort())");

  // ---- The file changes from outside (an agent, git): the tab shows it within a moment, not at the next look ----
  const wrote = Date.now();
  await doOutside({ command: "text.create", x: 40, y: 40, text: "From outside" });
  const lag = (await reloaded()) - wrote;
  console.log(`file to canvas: ${lag} ms (reload included)`);
  assert.ok(lag < 2500, "a change from outside shows quickly");
  assert.deepEqual(await tabTexts(), ["From outside"]);

  // ---- The tab changes while the file changed too: both are kept, nothing is skipped ----
  await evaluate(`window.${marker} = true; 1`);
  // The tab has a change of its own waiting to be sent (text typed in the canvas); the file changes from outside before it goes.
  await typeText("Mine", 700, 300);
  await doOutside({ command: "text.create", x: 400, y: 40, text: "Second outside" });
  await until("the file holds both", async () => (await texts()).join() === "From outside,Mine,Second outside");
  await reloaded();
  assert.deepEqual(await tabTexts(), ["From outside", "Mine", "Second outside"], "and the tab shows the merge");
  console.log("both sides kept after a conflict");

  // ---- A change that could not be sent is tried again ----
  await evaluate(`window.${marker} = true; 1`);
  await evaluate("window.realFetch = window.fetch; window.fetch = () => Promise.reject(new TypeError('offline')); 1");
  await typeText("Offline edit", 700, 450);
  await sleep(1500);
  assert.ok(!(await texts()).includes("Offline edit"), "nothing could be sent yet");
  await evaluate("window.fetch = window.realFetch; 1");
  await until("the file gets it once the server is back", async () => (await texts()).includes("Offline edit"), 4000);
  console.log("a change that failed to send is sent again");

  // ---- A change still waiting when the tab goes away is sent anyway ----
  await open(); await sleep(500);
  await typeText("Last second", 300, 520);
  await sleep(260);
  await send("Page.navigate", { url: "about:blank" });
  await until("the file has the last-second change", async () => (await texts()).includes("Last second"), 3000);
  console.log("a waiting change is sent when the tab goes away");
  console.log("PASS sync in a browser");
} finally {
  await chrome?.stop();
  await server.stop();
  await rm(root, { recursive: true, force: true });
}
