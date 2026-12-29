// The Properties, Uses and Used in tabs of a component frame, in a headless browser against a throwaway project:
// node tests/component-panel-browser.mjs [--shots <folder>]. Starts its own server on a free port and stops it again.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvasHost } from "../src/index.js";
import { startStandalone } from "../src/standalone.js";
import { findChrome, launchChrome } from "../src/capture.js";

if (!(await findChrome())) { console.log("SKIP the component panel in a browser: no Chrome or Chromium on this computer"); process.exit(0); }
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const root = await mkdtemp(path.join(tmpdir(), "desos-panel-"));
const file = async (name, text) => { await mkdir(path.dirname(path.join(root, name)), { recursive: true }); await writeFile(path.join(root, name), text); };
await mkdir(path.join(root, "node_modules"));
await symlink(path.dirname(fileURLToPath(import.meta.resolve("typescript/package.json"))), path.join(root, "node_modules/typescript"), "dir");
const names = ["Icon", "Button", "Field", "Card", "Badge", "Chip", "Divider", "Link", "Note", "Title"];
await file("src/ui.js", `export function Icon() { const n = document.createElement("i"); n.textContent = "*"; return n; }
export function Button() { const n = document.createElement("button"); n.append(Icon(), "Save"); return n; }
export function Field() { const n = document.createElement("label"); n.textContent = "Name "; n.append(Button()); return n; }
${names.slice(3).map(name => `export function ${name}() { const n = document.createElement("div"); n.textContent = "${name}"; return n; }`).join("\n")}
export function Kit() { const n = document.createElement("div"); n.append(${names.map(name => `${name}()`).join(", ")}); return n; }\n`);
await file("src/home.js", `import { Kit, Field } from "./ui.js";\ndocument.body.append(Kit(), Field());\n`);
const part = name => `{ id: '${name.toLowerCase()}', title: '${name}', group: 'Parts', module: '../../src/ui.js', export: '${name}', framework: 'dom', width: 720, height: 560 }`;
await file("dev/canvas/pages.js", `export const pages = [
  { id: 'home', kind: 'production', title: 'Home', src: '/home.html', source: '../../src/home.js', x: 0, y: 0, width: 800, height: 600, preset: 'custom' },
  { id: 'lost', kind: 'production', title: 'Lost page', src: '/lost', x: 0, y: 0, width: 800, height: 600, preset: 'custom' },
];
export const componentDirs = ['nothing'];
export const components = [${[...names, "Kit"].map(part).join(", ").replace("id: 'field',", "id: 'field', controls: { hint: 'Type here', required: false },")}];\n`);

const host = createCanvasHost({ root });
const server = await startStandalone(host);
let chrome;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const api = async (method, url, body) => {
  const response = await fetch(`${server.url}/desos/api${url}`, { method, headers: { "x-desos": "1", "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return response.status === 204 ? null : response.json();
};
try {
  const canvas = await api("POST", "/canvases", { name: "Panel test" });
  const boardId = (await api("GET", `/canvases/${canvas.id}`)).boards[0].id;
  await api("POST", `/canvases/${canvas.id}/boards/${boardId}/commands`, { commands: [{ command: "frame.add", source: "component:field" }] });
  chrome = await launchChrome();
  const { send } = chrome;
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: "window.__errors = []; addEventListener('error', e => window.__errors.push(String(e.message))); addEventListener('unhandledrejection', e => window.__errors.push(String(e.reason?.stack ?? e.reason)));" });
  const evaluate = async expression => {
    const answer = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text);
    return answer.result.value;
  };
  const until = async (what, test, ms = 8000) => {
    const stop = Date.now() + ms;
    while (Date.now() < stop) { if (await test().catch(() => false)) return; await sleep(30); }
    throw new Error(`Timed out: ${what}. Page errors: ${JSON.stringify(await evaluate("window.__errors").catch(() => null))}`);
  };
  const shot = async name => { if (!shots) return; const { data } = await send("Page.captureScreenshot", { format: "png" }); await mkdir(shots, { recursive: true }); await writeFile(path.join(shots, `${name}.png`), Buffer.from(data, "base64")); };
  // A real press at the middle of the element: what a person does.
  const click = async selector => {
    const at = await evaluate(`(() => { const el = ${selector}; el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, hit = document.elementFromPoint(x, y); return { x, y, ok: el === hit || el.contains(hit) }; })()`);
    assert.ok(at.ok, `${selector} can be pressed`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 });
  };
  // The panel of the first frame of a component, and one of its lists.
  const panel = id => `document.querySelector('.cu[data-component="${id}"]')?.closest('.ui-dial-panel')`;
  const list = (id, key) => `document.querySelector('.cu[data-component="${id}"][data-list="${key}"]')`;
  const tabs = id => evaluate(`[...${panel(id)}.querySelectorAll('[role=tab]')].map(t => t.textContent + (t.getAttribute('aria-selected') === 'true' ? ' *' : ''))`);
  const tab = (id, key) => `${panel(id)}.querySelector('[role=tab][data-value="${key}"]')`;
  const listed = (id, key) => evaluate(`[...${list(id, key)}.querySelectorAll('.cu-row')].map(row => row.querySelector('.cu-name').textContent + (row.dataset.here === 'true' ? ' (here)' : ''))`);
  const inView = id => evaluate(`[...${panel(id)}.querySelectorAll('.ui-dial-pane')].filter(p => p.getClientRects().length).map(p => p.dataset.tab).join()`);
  const full = () => evaluate("document.querySelector('.screen[data-fullscreen] .screen-title')?.textContent ?? null");
  const frames = () => evaluate("[...document.querySelectorAll('.screen')].map(s => s.querySelector('.screen-title').textContent)");
  const chosen = () => evaluate("[...document.querySelectorAll('.screen[data-selected] .screen-title')].map(t => t.textContent).join()");
  const chip = () => evaluate("document.querySelector('#jump-back').hidden ? null : document.querySelector('#jump-back').textContent");

  await send("Page.navigate", { url: `${server.url}/desos/?canvas=${canvas.id}&board=${boardId}` });
  await until("the canvas is ready", () => evaluate("document.body.hasAttribute('data-ready')"));
  await until("the lists are read", async () => (await tabs("field")).join() === "Properties *,Uses 1,Used in 1");
  assert.equal(await inView("field"), "properties");
  // The dials and their Reset belong to the Properties tab.
  const dials = () => evaluate(`[${panel("field")}.querySelectorAll('.ui-dial-row').length, ${panel("field")}.querySelector('[aria-label="Reset Field"]').getClientRects().length]`);
  assert.deepEqual(await dials(), [2, 1]);
  // Fit all, so the panel is on screen to press.
  await evaluate("document.querySelector('#fit').click()"); await sleep(500);
  assert.deepEqual(await evaluate(`[...${panel("field")}.querySelectorAll('.ui-dial-tab-count')].map(b => b.textContent)`), ["1", "1"], "each count is a badge");
  await shot("panel-properties");
  await click(tab("field", "uses"));
  assert.equal(await inView("field"), "uses");
  assert.equal((await dials())[1], 0, "no Reset on a list");
  assert.deepEqual(await listed("field", "uses"), ["Button"]);
  assert.equal(await evaluate(`${list("field", "uses")}.querySelector('input').closest('.ui-input-wrap').hidden`), true, "a short list has no filter");
  await shot("panel-uses");
  // Arrow keys walk the tabs.
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
  assert.equal(await inView("field"), "used");
  assert.deepEqual(await listed("field", "used"), ["Home"]);
  assert.match(await evaluate(`${list("field", "used")}.querySelector('.cu-unknown').textContent`), /1 page has no known source file/);
  await click(tab("field", "uses"));

  await click(`${list("field", "uses")}.querySelector('.cu-go')`);
  await until("the component is added and chosen", async () => (await chosen()) === "Button");
  assert.deepEqual(await frames(), ["Field", "Button"]);
  assert.equal(await chip(), "Back to Field");
  await until("its own lists", async () => (await tabs("button")).join() === "Properties,Uses 1 *,Used in 1");
  assert.deepEqual(await listed("button", "uses"), ["Icon"]);
  await sleep(500);
  await shot("panel-after-jump");
  await click("document.querySelector('#jump-back')");
  await until("back on the first frame", async () => (await chosen()) === "Field");
  assert.equal(await chip(), null);
  await sleep(500);
  assert.equal(await inView("field"), "uses", "back on the tab you left");
  assert.deepEqual(await listed("field", "uses"), ["Button (here)"]);

  // Fullscreen: the tabs are there, and going somewhere stays in fullscreen.
  await evaluate(`${panel("field")}.closest('.screen').querySelector('[aria-label="Open Field fullscreen"]').click()`);
  await until("Field fills the screen", async () => (await full()) === "Field");
  await sleep(400);
  assert.deepEqual(await tabs("field"), ["Properties", "Uses 1 *", "Used in 1"]);
  await shot("fullscreen-uses");
  await click(`${list("field", "uses")}.querySelector('.cu-go')`);
  await until("Button takes its place", async () => (await full()) === "Button");
  assert.deepEqual(await frames(), ["Field", "Button"], "going again adds nothing");
  assert.equal(await chip(), "Back to Field");
  await sleep(400);
  await click(tab("button", "used"));
  await click(`${list("button", "used")}.querySelector('.cu-go')`);
  await until("the page is added and fills the screen", async () => (await full()) === "Home");
  assert.equal(await chip(), "Back to Button");
  await sleep(400);
  await shot("fullscreen-page");
  await click("document.querySelector('#jump-back')");
  await until("back to Button, still fullscreen", async () => (await full()) === "Button");
  assert.equal(await inView("button"), "used");
  await evaluate("document.querySelector('#fullscreen-back').click()");
  await until("back on the canvas", async () => (await full()) === null);
  assert.equal(await chosen(), "Button");
  await sleep(500);
  await shot("canvas-after-fullscreen");
  const boxes = await evaluate(`(() => { const r = el => el.getBoundingClientRect(), chip = r(document.querySelector('#jump-back')); return [...document.querySelectorAll('nav, #layers, #canvas-toast:not([hidden])')].map(r).filter(o => o.width && o.left < chip.right && o.right > chip.left && o.top < chip.bottom && o.bottom > chip.top).length; })()`);
  assert.equal(boxes, 0, "the chip covers no toolbar");

  // Undo takes away what a row added.
  await evaluate("document.querySelector('#undo').click()");
  await until("the page is gone again", async () => (await frames()).length === 2);

  // A long list gets a filter.
  await api("POST", `/canvases/${canvas.id}/boards/${boardId}/commands`, { commands: [{ command: "frame.add", source: "component:kit" }] });
  await until("the frame an agent added shows", async () => (await frames()).includes("Kit"));
  await until("its lists", async () => (await tabs("kit"))[1] === "Uses 10");
  await evaluate(`${tab("kit", "uses")}.click()`);
  // The widest the row gets: two and three digits still fit the panel.
  assert.equal(await evaluate(`(() => { const p = ${panel("kit")}; p.setTabCount('uses', 128); p.setTabCount('used', 133); const row = p.querySelector('.ui-segmented'); return [row, ...row.children].every(el => el.scrollWidth <= el.clientWidth) && row.scrollWidth <= row.parentElement.clientWidth; })()`), true);
  await shot("panel-wide-counts");
  assert.equal(await evaluate(`${list("kit", "uses")}.querySelector('input').closest('.ui-input-wrap').hidden`), false);
  await evaluate(`(() => { const input = ${list("kit", "uses")}.querySelector('input'); input.value = 'butt'; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  assert.deepEqual(await listed("kit", "uses"), ["Button (here)"]);

  // The Add pages panel and what rides the pointer: icons, no pictures.
  await evaluate("document.querySelector('#add').click()");
  await evaluate("document.querySelector('[data-tab=\"components\"]').click()");
  // Components sit in folders, folded at first: unfold each to reach them.
  await evaluate("[...document.querySelectorAll('#add-pages-list .ui-spotlight-folder[aria-expanded=false]')].forEach(row => row.click())");
  assert.deepEqual(await evaluate("[...new Set([...document.querySelectorAll('#add-pages-list .ui-spotlight-row:not([data-folder]) .ui-spotlight-icon .ui-icon')].map(i => i.dataset.icon))]"), ["component"]);
  await evaluate("document.querySelector('#add-pages-list .ui-spotlight-row:not([data-folder])').click()");
  assert.deepEqual(await evaluate("[document.querySelector('.place-ghost .ui-icon')?.dataset.icon, document.querySelectorAll('.place-ghost img, #add-pages img').length]"), ["component", 0]);
  assert.deepEqual(await evaluate("window.__errors"), [], "no page threw");
  console.log("PASS the component panel in a browser: tabs, uses, used in, unknown pages, go there, back, fullscreen, undo, filter, icons");
} finally {
  await chrome?.stop();
  await server.stop();
  await rm(root, { recursive: true, force: true });
}
