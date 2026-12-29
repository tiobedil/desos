// The home screen (dock, windows, the Canvas app and the Page Manager) and the folders of the Add pages panel, in a headless
// browser against a throwaway project: node tests/home-browser.mjs [--shots <folder>]
// Needs Chrome, Chromium or the Playwright cache. Starts its own small server on a free port and stops it again.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import path from "node:path";
import { createCanvasHost } from "../src/index.js";
import { startStandalone } from "../src/standalone.js";
import { findChrome, launchChrome } from "../src/capture.js";

if (!(await findChrome())) { console.log("SKIP the home screen in a browser: no Chrome or Chromium on this computer"); process.exit(0); }
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const root = await mkdtemp(path.join(tmpdir(), "desos-home-"));
await mkdir(path.join(root, "dev/canvas/states/login"), { recursive: true });
const page = (id, kind, title) => `{ id: '${id}', kind: '${kind}', title: '${title}', src: '/${id}.html', ${id === "home" ? "source: '../../src/home.js', " : ""}x: 0, y: 0, width: 800, height: 600, preset: 'custom' }`;
const part = (id, name, group) => `{ id: '${id}', title: '${name}', group: '${group}', module: '../../src/ui.js', export: '${name}', framework: 'dom', width: 640, height: 480 }`;
await writeFile(path.join(root, "dev/canvas/pages.js"), `export const pages = [
  ${page("home", "production", "Home")}, ${page("login", "production", "Login")}, ${page("signup", "production", "Sign up")}, ${page("reset", "production", "Reset password")},
  ${page("lab", "prototype", "Lab")}, ${page("onboarding-a", "prototype", "Onboarding A")}, ${page("onboarding-b", "prototype", "Onboarding B")},
];
export const componentDirs = ['nothing'];
export const components = [
  ${part("button", "Button", "Actions")}, ${part("icon", "Icon", "Actions")}, ${part("field", "Field", "Forms")},
];\n`);
// The project's own TypeScript reads its source; this repository's stands in.
await mkdir(path.join(root, "node_modules"));
await symlink(path.dirname(fileURLToPath(import.meta.resolve("typescript/package.json"))), path.join(root, "node_modules/typescript"), "dir");
await mkdir(path.join(root, "src"));
await writeFile(path.join(root, "src/ui.js"), `export function Icon() { const n = document.createElement("i"); n.textContent = "*"; return n; }
export function Button() { const n = document.createElement("button"); n.append(Icon(), "Save"); return n; }
export function Field() { const n = document.createElement("label"); n.textContent = "Name"; n.append(Button()); return n; }\n`);
await writeFile(path.join(root, "src/home.js"), `import { Field } from "./ui.js";\ndocument.body.append(Field());\n`);
for (const name of ["empty", "wrong-password", "locked"]) await writeFile(path.join(root, `dev/canvas/states/login/${name}.mjs`), `export default { title: ${JSON.stringify(name.replace("-", " ").replace(/^./, letter => letter.toUpperCase()))}, start: "/login.html" };\n`);
await writeFile(path.join(root, "dev/canvas/states/login/../../../../login.html"), "<!doctype html><title>Login</title><h1>Login</h1>");
const host = createCanvasHost({ root });
const server = await startStandalone(host);
let chrome;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const own = { "x-desos": "1", "content-type": "application/json" };
const api = async (method, url, body) => {
  const response = await fetch(`${server.url}/desos/api${url}`, { method, headers: own, body: body === undefined ? undefined : JSON.stringify(body) });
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
  // Windows only fade while the tests click on them, so they stay where they are; one test below turns the full animation on.
  const motion = value => send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value }] });
  await motion("reduce");
  // Any error a page throws fails the test at the next check.
  await send("Page.addScriptToEvaluateOnNewDocument", { source: "window.__errors = []; addEventListener('error', e => window.__errors.push(String(e.message))); addEventListener('unhandledrejection', e => window.__errors.push(String(e.reason?.stack ?? e.reason)));" });
  const evaluate = async expression => {
    const answer = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text);
    return answer.result.value;
  };
  const until = async (what, test, ms = 6000) => {
    const stop = Date.now() + ms;
    while (Date.now() < stop) { if (await test().catch(() => false)) return; await sleep(20); }
    throw new Error(`Timed out: ${what}. Page errors: ${JSON.stringify(await evaluate("window.__errors").catch(() => null))}. Notice: ${JSON.stringify(await evaluate("document.querySelector('.os-toast')?.textContent").catch(() => null))}`);
  };
  const key = async (name, code, keyCode, modifiers = 0) => { await send("Input.dispatchKeyEvent", { type: "keyDown", key: name, code, windowsVirtualKeyCode: keyCode, modifiers, ...(name === "Enter" ? { text: "\r" } : {}) }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code, windowsVirtualKeyCode: keyCode, modifiers }); };
  const shot = async name => { if (!shots) return; const { data } = await send("Page.captureScreenshot", { format: "png" }); await mkdir(shots, { recursive: true }); await writeFile(path.join(shots, `${name}.png`), Buffer.from(data, "base64")); };
  const type = async text => send("Input.insertText", { text });

  // ---- The Add pages panel: page folders unfold in place ----
  await send("Page.navigate", { url: `${server.url}/desos/?canvas=${canvas.id}&board=${boardId}` });
  await until("the canvas is ready", () => evaluate("document.body.hasAttribute('data-ready')"));
  assert.equal(await evaluate("document.title"), "desOS - Home test", "an open canvas names the tab desOS - and its name");
  const rows = () => evaluate(`[...document.querySelectorAll('#add-pages-list .ui-spotlight-row')].map(row => '  '.repeat(Number(row.dataset.depth ?? 0)) + (row.dataset.folder ? row.querySelector('.ui-spotlight-title').textContent + '/' + (row.getAttribute('aria-expanded') === 'true' ? '-' : '+') : row.querySelector('.ui-spotlight-title').textContent) + (row.querySelector('.ui-spotlight-path:not([hidden])') ? ' @' + row.querySelector('.ui-spotlight-path').textContent : ''))`);
  await key("k", "KeyK", 75, 4);
  await until("the panel opens", () => evaluate("document.querySelector('#add-pages').matches(':popover-open')"));
  assert.deepEqual(await rows(), ["Auth/+", "Home", "Lab", "Onboarding A", "Onboarding B"], "folders start folded, before the pages");
  await evaluate("document.querySelector('#add-pages-list .ui-spotlight-folder').click()");
  assert.deepEqual(await rows(), ["Auth/-", "  Recovery/+", "  Login", "  Sign up", "Home", "Lab", "Onboarding A", "Onboarding B"], "a click unfolds a folder in place");
  const folderLook = await evaluate(`(() => { const box = document.querySelector('#add-pages-list .ui-spotlight-folder-icon'), icon = box.querySelector('.ui-icon'), page = getComputedStyle(document.querySelector('#add-pages-list .ui-spotlight-icon:not(.ui-spotlight-folder-icon)') ?? box); const c = getComputedStyle(box); return { fill: icon.dataset.icon, box: c.boxShadow, background: c.backgroundColor, border: c.borderTopWidth, color: c.color }; })()`);
  assert.deepEqual([folderLook.fill, folderLook.box, folderLook.background, folderLook.border], ["folder-fill", "none", "rgba(0, 0, 0, 0)", "0px"], `a folder in the panel is the file manager's solid folder with no box: ${JSON.stringify(folderLook)}`);
  await shot("spotlight-folders");
  // The Components tab: the same folders as the Component Manager, with no heading over them.
  await evaluate("document.querySelector('#add-pages [data-tab=components]').click()");
  assert.deepEqual(await rows(), ["Actions/+", "Forms/+"], "the component groups are folders");
  assert.equal(await evaluate("document.querySelectorAll('#add-pages-list .ui-spotlight-heading').length"), 0);
  await evaluate("document.querySelector('#add-pages-list .ui-spotlight-folder').click()");
  assert.deepEqual(await rows(), ["Actions/-", "  Button", "  Icon", "Forms/+"]);
  await shot("spotlight-components");
  await evaluate("document.querySelector('#add-pages [data-tab=pages]').click()");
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

  // ---- The home screen: a desktop, a dock, no window at load ----
  await send("Page.navigate", { url: `${server.url}/desos/` });
  await until("the home screen is ready", () => evaluate("document.body.hasAttribute('data-ready')"));
  const box = selector => evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return r ? { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) } : null; })()`);
  assert.equal(await evaluate("document.querySelectorAll('.os-window').length"), 0, "no window is open at load");

  // The wallpaper follows a resize with a transform at once (no gap, no waiting), then is drawn again at its own dot size.
  const wallpaper = () => evaluate(`(() => { const c = document.querySelector('.os-wallpaper'), r = c.getBoundingClientRect(); return { covers: r.left <= 0.5 && r.top <= 0.5 && r.right >= innerWidth - 0.5 && r.bottom >= innerHeight - 0.5, scale: Number((c.style.transform.match(/scale\\(([^)]+)\\)/) ?? [])[1]), drawn: c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(v => v !== 0) }; })()`);
  await until("the wallpaper is drawn", async () => (await wallpaper()).drawn);
  assert.deepEqual(await wallpaper(), { covers: true, scale: 1, drawn: true }, "drawn at its own size at load");
  for (const [width, height] of [[1000, 900], [1800, 700], [1440, 900]]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    await until(`the wallpaper covers ${width}x${height} at once`, async () => (await wallpaper()).covers);
    await until(`the wallpaper is drawn again at ${width}x${height}`, async () => { const now = await wallpaper(); return now.covers && now.scale === 1 && now.drawn; });
  }
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.os-dock-app')].map(b => b.getAttribute('aria-label'))"), ["Canvas", "Page Manager", "Component Manager", "Product change log", "Settings"], "the dock has the five apps");
  await shot("home-empty");
  const dockLook = await evaluate(`(() => { const dock = getComputedStyle(document.querySelector('.os-dock')), app = document.querySelector('.os-dock-app'), icon = getComputedStyle(app); const bar = document.querySelector('.os-dock-dot').getBoundingClientRect();
    return { size: app.getBoundingClientRect().width, padding: dock.paddingTop, gap: dock.columnGap, dockRadius: dock.borderTopLeftRadius, iconRadius: icon.borderTopLeftRadius, bar: [bar.width, bar.height], wallpaper: Boolean(document.querySelector('.os-wallpaper')) }; })()`);
  assert.deepEqual(dockLook, { size: 40, padding: "10px", gap: "10px", dockRadius: "20px", iconRadius: "10px", bar: [12, 4], wallpaper: true }, "dock: 40 px icons, 10 px padding and gap, corners 10 inside 20, a 12 × 4 bar");
  const click = async (x, y, { count = 1, modifiers = 0, button = "left" } = {}) => {
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, modifiers });
    for (let i = 1; i <= count; i++) {
      await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button, clickCount: i, modifiers });
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button, clickCount: i, modifiers });
    }
  };
  const center = async selector => { const b = await box(selector); assert.ok(b, `${selector} is on screen`); return [b.x + b.width / 2, b.y + b.height / 2]; };
  await click(...await center("#os-dock-canvas"));
  await until("the Canvas window opens", () => evaluate("Boolean(document.querySelector('#os-window-canvas .fm-entry'))"));
  await click(...await center("#os-dock-pages"));
  await until("the Page Manager opens", () => evaluate("Boolean(document.querySelector('#os-window-pages .fm-entry'))"));
  assert.equal(await evaluate("document.title"), "desOS", "the home screen is only desOS, whatever windows are open");
  await sleep(300);
  await shot("home-two-windows");
  const front = () => evaluate("document.querySelector('.os-window[data-focused]')?.dataset.app ?? null");
  assert.equal(await front(), "pages", "the last opened is in front");
  const canvasFrame = await box("#os-window-canvas"), pagesFrame = await box("#os-window-pages");
  assert.deepEqual([pagesFrame.x - canvasFrame.x, pagesFrame.y - canvasFrame.y], [32, 32], "the second window opens a step down and right");
  assert.deepEqual([canvasFrame.width, canvasFrame.height], [900, 600], "a window opens at 900 × 600");
  console.log("windows:", JSON.stringify({ canvas: canvasFrame, pages: pagesFrame }));
  const drag = async (from, to, { steps = 8, modifiers = 0 } = {}) => {
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: from[0], y: from[1], modifiers });
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x: from[0], y: from[1], button: "left", clickCount: 1, modifiers });
    for (let i = 1; i <= steps; i++) await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: from[0] + (to[0] - from[0]) * i / steps, y: from[1] + (to[1] - from[1]) * i / steps, button: "left", buttons: 1, modifiers });
    await sleep(60);
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: to[0], y: to[1], button: "left", clickCount: 1, modifiers });
  };

  // The first press on the window behind only brings it forward: the entry under it is not chosen.
  const canvasEntry = await center("#os-window-canvas .fm-entry");
  const behind = await box("#os-window-canvas .fm-entry");
  // A part of the Canvas window that the Page Manager does not cover: its left edge.
  await click(canvasFrame.x + 20, canvasFrame.y + 300);
  assert.equal(await front(), "canvas", "a press on the window behind brings it to the front");
  assert.equal(await evaluate("document.querySelectorAll('#os-window-canvas .fm-entry[aria-selected=\"true\"]').length"), 0, "and does nothing else");
  await click(canvasEntry[0], canvasEntry[1]);
  assert.equal(await evaluate("document.querySelectorAll('#os-window-canvas .fm-entry[aria-selected=\"true\"]').length"), 1, "once in front, a click chooses");
  assert.ok(behind.width > 0);
  // Clicking the dock icon of an open app only brings its window forward.
  await click(...await center("#os-dock-pages"));
  assert.equal(await front(), "pages");
  assert.equal(await evaluate("document.querySelectorAll('.os-window').length"), 2, "no second window");
  // Move by the title bar, resize by the corner; both are kept for the next visit.
  const title = await box("#os-window-pages .os-title");
  await drag([title.x + title.width / 2, title.y + title.height / 2], [title.x + title.width / 2 - 100, title.y + title.height / 2 + 40]);
  const moved = await box("#os-window-pages");
  assert.deepEqual([moved.x - pagesFrame.x, moved.y - pagesFrame.y, moved.width, moved.height], [-100, 40, pagesFrame.width, pagesFrame.height], "the title bar moves the window");
  await drag([moved.x + moved.width - 2, moved.y + moved.height - 2], [moved.x + moved.width - 202, moved.y + moved.height - 102]);
  const resized = await box("#os-window-pages");
  assert.deepEqual([resized.x, resized.y, resized.width, resized.height], [moved.x, moved.y, moved.width - 200, moved.height - 100], "the corner resizes it, the far edges stay");
  await drag([resized.x + resized.width - 2, resized.y + resized.height - 2], [resized.x + 100, resized.y + 100]);
  const smallest = await box("#os-window-pages");
  assert.deepEqual([smallest.width, smallest.height], [560, 360], "never smaller than the minimum");
  await drag([smallest.x + smallest.width - 2, smallest.y + smallest.height - 2], [resized.x + resized.width - 2, resized.y + resized.height - 2]);
  console.log("moved and resized:", JSON.stringify(await box("#os-window-pages")));
  await shot("home-moved");
  // Close: the other window comes forward.
  await click(...await center("#os-window-pages .os-close"));
  await until("the close button closes it", () => evaluate("document.querySelectorAll('.os-window:not([data-closing])').length === 1 && document.querySelectorAll('.os-window').length === 1"));
  assert.equal(await front(), "canvas", "and the other comes forward");
  await send("Page.reload", {});
  await until("the home screen is ready again", () => evaluate("document.body.hasAttribute('data-ready')"));
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.os-window')].map(w => w.dataset.app)"), ["canvas"], "a reload opens again what was open, and only that");
  await click(...await center("#os-dock-pages"));
  await until("the Page Manager opens", () => evaluate("Boolean(document.querySelector('#os-window-pages .fm-entry'))"));
  assert.deepEqual(await box("#os-window-pages"), resized, "it opens where it was left, at the size it was left");
  // Both open, Page Manager in front: a reload keeps both, in the same places, the same one in front.
  const placesBefore = { canvas: await box("#os-window-canvas"), pages: await box("#os-window-pages") };
  await send("Page.reload", {});
  await until("the home screen is ready again", () => evaluate("document.body.hasAttribute('data-ready') && document.querySelectorAll('.os-window').length === 2 && Boolean(document.querySelector('#os-window-pages .os-crumb'))"));
  assert.deepEqual({ canvas: await box("#os-window-canvas"), pages: await box("#os-window-pages") }, placesBefore, "a reload keeps every open window where it was");
  assert.equal(await front(), "pages", "and the same one in front");
  // The whole title bar moves the window, its buttons and fields too; a click on them still works.
  const crumbBox = await box("#os-window-pages .os-crumb");
  const fieldBox = await box("#os-window-pages input[type=search]");
  const startAt = await box("#os-window-pages");
  await drag([crumbBox.x + 10, crumbBox.y + crumbBox.height / 2], [crumbBox.x + 70, crumbBox.y + crumbBox.height / 2 + 30]);
  assert.deepEqual([(await box("#os-window-pages")).x - startAt.x, (await box("#os-window-pages")).y - startAt.y], [60, 30], "a drag from a crumb moves the window");
  const fieldNow = await box("#os-window-pages input[type=search]");
  await drag([fieldNow.x + 20, fieldNow.y + fieldNow.height / 2], [fieldNow.x - 40, fieldNow.y + fieldNow.height / 2 - 30]);
  assert.deepEqual([(await box("#os-window-pages")).x - startAt.x, (await box("#os-window-pages")).y - startAt.y], [0, 0], "and from the search field");
  assert.ok(fieldBox.width > 0);
  const newFolderButton = await box("#os-window-pages .fm-new-folder");
  await drag([newFolderButton.x + 8, newFolderButton.y + 8], [newFolderButton.x + 8, newFolderButton.y + 48]);
  assert.equal(await evaluate("document.querySelectorAll('#os-window-pages .fm-rename').length"), 0, "a drag from a button moves, it does not press it");
  assert.equal((await box("#os-window-pages")).y - startAt.y, 40, "from a button too");
  await drag([newFolderButton.x + 8, newFolderButton.y + 48], [newFolderButton.x + 8, newFolderButton.y + 8]);
  await click(...await center("#os-window-pages .fm-search, #os-window-pages input[type=search]"));
  assert.equal(await evaluate("document.activeElement?.type"), "search", "a click on the field still types in it");
  console.log("windows: open empty, first press only focuses, move, resize, minimum, close, remembered after a reload");

  // Snap: dragged until the pointer touches the left edge, a guide shows the half, and letting go snaps the window there.
  const before = await box("#os-window-pages");
  const bar = await box("#os-window-pages .os-title");
  const grab = [bar.x + bar.width / 2, bar.y + bar.height / 2];
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: grab[0], y: grab[1] });
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: grab[0], y: grab[1], button: "left", clickCount: 1 });
  for (const x of [grab[0] - 100, 200, 40, 0]) await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y: grab[1], button: "left", buttons: 1 });
  assert.deepEqual(await box(".os-snap-guide"), { x: 8, y: 8, width: 708, height: await evaluate("innerHeight - document.querySelector('.os-dock').offsetHeight - 24 - 8") }, "the guide shows the left half");
  await shot("home-snap-guide");
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 0, y: grab[1], button: "left", clickCount: 1 });
  const snapped = await box("#os-window-pages");
  assert.deepEqual(snapped, await box(".os-snap-guide").then(() => evaluate("(() => { const r = document.querySelector('#os-window-pages').getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }; })()")));
  assert.deepEqual([snapped.x, snapped.y, snapped.width], [8, 8, 708], "snapped to the left half");
  assert.equal(await evaluate("document.querySelector('.os-snap-guide').hidden"), true, "the guide goes away");
  const dockTop = await evaluate("Math.round(document.querySelector('.os-dock').getBoundingClientRect().top)");
  assert.ok(snapped.y + snapped.height <= dockTop, "a snapped window never covers the dock");
  // Pulled away, it takes back its old size.
  const top = await box("#os-window-pages .os-title");
  await drag([top.x + top.width / 2, top.y + top.height / 2], [700, 300]);
  const unsnapped = await box("#os-window-pages");
  assert.deepEqual([unsnapped.width, unsnapped.height], [before.width, before.height], "pulled away, it is its old size again");
  // The right edge snaps to the right half.
  const top2 = await box("#os-window-pages .os-title");
  await drag([top2.x + top2.width / 2, top2.y + top2.height / 2], [1439, 300]);
  assert.deepEqual((await box("#os-window-pages")).x, 1440 - 8 - 708, "snapped to the right half");
  // Full screen: the green button, then again to come back; a double click on the title bar does the same.
  await click(...await center("#os-window-pages .os-zoom"));
  const full = await box("#os-window-pages");
  assert.deepEqual([full.x, full.y, full.width], [0, 0, 1440], "full screen fills the screen, no margin");
  assert.ok(full.y + full.height <= dockTop, "and leaves the dock free");
  await shot("home-full");
  await click(...await center("#os-window-pages .os-zoom"));
  assert.deepEqual((await box("#os-window-pages")).x, 1440 - 8 - 708, "the green button again brings back the snapped half");
  const title3 = await box("#os-window-pages .os-title");
  await click(title3.x + title3.width / 2, title3.y + title3.height / 2, { count: 2 });
  assert.equal((await box("#os-window-pages")).width, 1440, "a double click on the title bar fills the screen");
  await send("Page.reload", {});
  await until("the home screen is ready again", () => evaluate("document.body.hasAttribute('data-ready')"));
  await click(...await center("#os-dock-pages"));
  await until("the Page Manager opens", () => evaluate("Boolean(document.querySelector('#os-window-pages .fm-entry'))"));
  assert.equal((await box("#os-window-pages")).width, 1440, "full screen is remembered");
  // A double click leaves full screen back to the half it was snapped to, also after the reload.
  const title4 = await box("#os-window-pages .os-title");
  await click(title4.x + title4.width / 2, title4.y + title4.height / 2, { count: 2 });
  assert.deepEqual([(await box("#os-window-pages")).x, (await box("#os-window-pages")).width], [1440 - 8 - 708, 708], "leaving full screen snaps it back to its half");
  await click(...await center("#os-window-pages .os-zoom"));
  await click(...await center("#os-window-pages .os-zoom"));
  assert.equal((await box("#os-window-pages")).width, 708, "the green button does the same");
  // Back to an ordinary window for what follows.
  const title5 = await box("#os-window-pages .os-title");
  await drag([title5.x + title5.width / 2, title5.y + title5.height / 2], [700, 300]);
  console.log("snap: guide, left and right halves, old size when pulled away; full screen by button and double click, remembered");

  // ---- The Page Manager ----
  const W = "#os-window-pages";
  const names = () => evaluate(`[...document.querySelectorAll('${W} .fm-entry')].map(e => (e.dataset.kind === 'folder' ? e.querySelector('.fm-name').textContent + '/' : e.querySelector('.fm-name').textContent) + (e.querySelector('.fm-badge') ? '[' + e.querySelector('.fm-badge').textContent + ']' : ''))`);
  const crumbs = () => evaluate(`[...document.querySelectorAll('${W} .os-crumb')].map(c => c.textContent)`);
  const entry = async name => center(`${W} .fm-entry[aria-label="${name}"]`);
  const pagesOnDisk = async () => (await api("GET", "/pages")).trees;
  assert.deepEqual(await names(), ["Auth/", "Home"], "Production at the top: folders first");
  await click(...await entry("Folder Auth"), { count: 2 });
  await until("the folder opens", async () => (await crumbs()).join("/") === "Production/Auth");
  assert.deepEqual(await names(), ["Recovery/", "Login[3]", "Sign up"], "inside a folder; a page with states shows how many");
  await click(...await entry("Login"), { count: 2 });
  await until("the states open", async () => (await crumbs()).join("/") === "Production/Auth/Login");
  assert.deepEqual(await names(), ["Error/", "Empty"], "a page's states, with their own folders");
  await click(...await entry("Folder Error"), { count: 2 });
  await until("the state folder opens", async () => (await crumbs()).join("/") === "Production/Auth/Login/Error");
  assert.deepEqual(await names(), ["Locked", "Wrong password"]);
  await shot("page-manager-states");
  // Back, Forward, and a crumb.
  await click(...await center(`${W} .fm-nav[aria-label="Back"]`));
  assert.deepEqual(await crumbs(), ["Production", "Auth", "Login"], "Back goes one step back");
  await click(...await center(`${W} .fm-nav[aria-label="Forward"]`));
  assert.deepEqual(await crumbs(), ["Production", "Auth", "Login", "Error"], "Forward goes forward again");
  await click(...await center(`${W} .os-crumb`));
  assert.deepEqual(await names(), ["Auth/", "Home"], "a crumb goes there");
  // Search: a folder name brings its contents, each result says where it is.
  await click(...await center(`${W} input[type="search"]`));
  await type("auth");
  await until("the search runs", async () => (await names()).length === 5);
  assert.deepEqual(await names(), ["Auth/", "Recovery/", "Reset password", "Login[3]", "Sign up"]);
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('${W} .fm-where')].map(e => e.textContent)`), ["Auth", "Auth / Recovery", "Auth", "Auth"], "each result says which folder it is in");
  await shot("page-manager-search");
  await key("Escape", "Escape", 27);
  await until("the search clears", async () => (await names()).length === 2);
  // New folder, from the toolbar: the folder is made at once and its name is open to type over (no dialog); the file an agent reads has it.
  await click(...await center(`${W} .fm-new-folder`));
  await until("the new folder's name is a field with focus", () => evaluate("document.activeElement?.classList.contains('fm-rename') && document.activeElement.value === 'New folder'"));
  assert.ok((await pagesOnDisk()).production.folders.includes("New folder"), "made before it is named");
  assert.equal(await evaluate("document.querySelectorAll('dialog[open]').length"), 0, "no dialog");
  await shot("page-manager-new-folder-name");
  await type("Marketing");
  await key("Enter", "Enter", 13);
  await until("the folder is renamed", async () => (await names()).includes("Marketing/"));
  // Drag select: a box from bare space, up and to the left, chooses what it touches; the box goes away when the mouse is released.
  const area = await box(`${W} .fm-content`);
  const total = (await names()).length;
  await drag([area.x + area.width - 24, area.y + area.height - 24], [area.x + 24, area.y + 24], { steps: 12 });
  assert.equal(await evaluate(`document.querySelectorAll('${W} .fm-entry[aria-selected="true"]').length`), total, "the box chose everything it touched");
  assert.equal(await evaluate(`document.querySelectorAll('${W} .fm-marquee').length`), 0, "the box is gone after the release");
  await click(area.x + area.width - 24, area.y + area.height - 24);
  assert.equal(await evaluate(`document.querySelectorAll('${W} .fm-entry[aria-selected="true"]').length`), 0, "a press on bare space chooses nothing");
  const firstTile = await box(`${W} .fm-entry`);
  await drag([area.x + area.width - 24, area.y + area.height - 24], [firstTile.x + firstTile.width - 6, firstTile.y + firstTile.height - 6], { steps: 12 });
  assert.equal(await evaluate(`document.querySelectorAll('${W} .fm-entry[aria-selected="true"]').length`) > 0, true, "a small box chooses what it touches");
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('${W} .fm-entry[data-active]') ?? document.querySelector('${W} .fm-entry')).boxShadow`), "none", "a drag select shows no focus ring");
  await key("ArrowRight", "ArrowRight", 39);
  assert.notEqual(await evaluate(`getComputedStyle(document.querySelector('${W} .fm-entry[data-active]')).boxShadow`), "none", "an arrow key shows it");
  await click(area.x + area.width - 24, area.y + area.height - 24);
  assert.ok((await pagesOnDisk()).production.folders.includes("Marketing") && !(await pagesOnDisk()).production.folders.includes("New folder"), "kept in page-folders.json");
  // Drag Home onto Marketing: it goes in.
  await drag(await entry("Home"), await entry("Folder Marketing"));
  await until("the page moves into the folder", async () => !(await names()).includes("Home"));
  assert.equal((await pagesOnDisk()).production.place.home, "Marketing", "the move is kept");
  await key("z", "KeyZ", 90, 4);
  await until("Command+Z right after the drag takes it back", async () => (await names()).includes("Home") && (await pagesOnDisk()).production.place.home === undefined);
  await key("z", "KeyZ", 90, 4 | 8);
  await until("and Command+Shift+Z does it again", async () => !(await names()).includes("Home") && (await pagesOnDisk()).production.place.home === "Marketing");
  // Drag a page onto Prototypes in the sidebar: refused, with words.
  await click(...await entry("Folder Marketing"), { count: 2 });
  await until("in Marketing", async () => (await names()).join() === "Home");
  await drag(await entry("Home"), await center(`${W} .fm-space[data-space="prototype"]`));
  await until("the refusal shows", () => evaluate("!document.querySelector('.os-toast').hidden && document.querySelector('.os-toast').textContent.includes('never moves between Production and Prototypes')"));
  assert.equal((await pagesOnDisk()).production.place.home, "Marketing", "nothing moved");
  // Drag onto the top crumb: back to the top.
  await drag(await entry("Home"), await center(`${W} .os-crumb`));
  await until("the page is at the top again", async () => (await pagesOnDisk()).production.place.home === undefined);
  await click(...await center(`${W} .os-crumb`));
  // Right-click, Move to: Sign up into Marketing.
  await click(...await entry("Folder Auth"), { count: 2 });
  await until("in Auth", async () => (await crumbs()).join("/") === "Production/Auth");
  await click(...await entry("Sign up"), { button: "right" });
  await until("the menu opens", () => evaluate("document.querySelector('#page-manager-menu').matches(':popover-open')"));
  assert.deepEqual(await evaluate("[...document.querySelectorAll('#page-manager-menu [data-action]')].map(b => b.textContent)"), ["Open page in new tab", "Move to…"], "a page has no Delete and no Rename");
  await click(...await center('#page-manager-menu [data-action="move"]'));
  await until("Move to opens", () => evaluate("document.querySelector('#page-manager-move-dialog').open"));
  await click(...await center('#page-manager-move-dialog .fm-move-option[data-path="Marketing"]'));
  await click(...await center("#page-manager-move-save"));
  await until("Sign up moved", async () => (await pagesOnDisk()).production.place.signup === "Marketing");
  await until("the window shows it moved", async () => !(await names()).includes("Sign up"));
  // A new order by a drag between two entries.
  assert.deepEqual(await names(), ["Recovery/", "Login[3]"]);
  const recovery = await box(`${W} .fm-entry[aria-label="Folder Recovery"]`);
  await drag(await entry("Login"), [recovery.x + 6, recovery.y + recovery.height / 2]);
  await until("the order changes", async () => (await names()).join() === "Login[3],Recovery/");
  assert.deepEqual((await pagesOnDisk()).production.order.Auth, ["login", "Recovery/"], "the order is kept for everyone");
  // Delete a folder: what it held moves up, no page is deleted.
  await click(...await center(`${W} .os-crumb`));
  await click(...await entry("Folder Marketing"), { button: "right" });
  await until("the menu opens", () => evaluate("document.querySelector('#page-manager-menu').matches(':popover-open')"));
  await click(...await center('#page-manager-menu [data-action="delete-folder"]'));
  await until("the folder is gone", async () => !(await names()).includes("Marketing/"));
  assert.ok((await names()).includes("Sign up"), "its page moved up");
  assert.equal((await api("GET", "/pages")).pages.length, 7, "every page is still there");
  // Command+Z brings the folder back with what it held; Command+Shift+Z deletes it again. It works with the focus anywhere,
  // even on the page itself (after a menu, a drag or a click on the wallpaper): the window in front takes it.
  const toast = () => evaluate("document.querySelector('.os-toast').hidden ? '' : document.querySelector('.os-toast').textContent");
  await evaluate("document.activeElement?.blur(); document.activeElement === document.body");
  await key("z", "KeyZ", 90, 4);
  await until("Undo brings the folder back", async () => (await names()).includes("Marketing/") && !(await names()).includes("Sign up"));
  assert.equal((await pagesOnDisk()).production.place.signup, "Marketing", "with what it held, on disk");
  assert.equal(await toast(), "Undid the folder delete.");
  await key("z", "KeyZ", 90, 4 | 8);
  await until("Redo deletes it again", async () => !(await names()).includes("Marketing/") && (await names()).includes("Sign up"));
  await key("z", "KeyZ", 90, 4);
  await until("and Undo again", async () => (await names()).includes("Marketing/"));
  // Changed by an agent in between: Redo is refused and nothing is written over.
  await run([{ command: "pageFolder.create", in: "production", path: "Agent" }]);
  await key("z", "KeyZ", 90, 4 | 8);
  await until("the redo is refused", async () => (await toast()).includes("changed since then"));
  assert.ok((await pagesOnDisk()).production.folders.includes("Agent") && (await pagesOnDisk()).production.folders.includes("Marketing"), "the agent's folder stays, nothing changed");
  await key("z", "KeyZ", 90, 4);
  await until("no older step is tried", async () => (await toast()) === "Nothing to undo.");
  await run([{ command: "pageFolder.delete", in: "production", path: "Agent" }, { command: "pageFolder.delete", in: "production", path: "Marketing" }]);
  await until("back as it was", async () => !(await names()).includes("Marketing/") && !(await names()).includes("Agent/"));
  // Keys: the arrows walk the files, Enter opens a folder, Command+[ goes back.
  await evaluate(`document.querySelector('${W} .fm-list').focus()`);
  await key("ArrowRight", "ArrowRight", 39);
  assert.equal(await evaluate(`document.querySelector('${W} .fm-entry[data-active]')?.getAttribute('aria-label')`), "Folder Auth", "the first arrow picks the first file");
  await key("Enter", "Enter", 13);
  await until("Enter opens the folder", async () => (await crumbs()).join("/") === "Production/Auth");
  await key("[", "BracketLeft", 219, 4);
  await until("Command+[ goes back", async () => (await crumbs()).join("/") === "Production");
  // A page without states opens the real page in a new tab; one with states opens them.
  await evaluate("window.__opened = []; window.open = (url) => { window.__opened.push(url); return null; }; 1");
  await click(...await entry("Home"), { count: 2 });
  await until("the page opens in a new tab", async () => (await evaluate("window.__opened")).length === 1);
  assert.equal(await evaluate("window.__opened[0]"), await evaluate("location.origin + '/home.html'"), "the page's own address, on the host the canvas runs on");
  // Icons keep their size when the window narrows: the grid wraps and the list scrolls.
  const tile = (await box(`${W} .fm-entry`)).width;
  const winBox = await box(W);
  await drag([winBox.x + winBox.width - 2, winBox.y + winBox.height - 2], [winBox.x + 600, winBox.y + 400]);
  assert.equal((await box(`${W} .fm-entry`)).width, tile, "a tile is the same size in a smaller window");
  // The picture sits the same distance from the tile's top, left and right, and the two corners curve together.
  const gaps = await evaluate(`(() => { const e = document.querySelector('${W} .fm-entry[data-kind="item"], ${W} .fm-entry'); const p = e.querySelector('.fm-icon'); const a = e.getBoundingClientRect(), b = p.getBoundingClientRect(); return { top: b.top - a.top, left: b.left - a.left, right: a.right - b.right, outer: parseFloat(getComputedStyle(e).borderTopLeftRadius), inner: parseFloat(getComputedStyle(p).borderTopLeftRadius) }; })()`);
  assert.ok(gaps.top === gaps.left && gaps.left === gaps.right, `equal space on top, left and right: ${JSON.stringify(gaps)}`);
  assert.equal(gaps.outer, gaps.inner + gaps.left, `the tile's corner is the picture's corner plus the space: ${JSON.stringify(gaps)}`);
  await drag([winBox.x + 598, winBox.y + 398], [winBox.x + winBox.width - 2, winBox.y + winBox.height - 2]);
  assert.equal(await evaluate(`[...document.querySelectorAll('${W} .fm-entry img')].every(img => img.draggable === false)`), true, "no picture is dragged by the browser");
  // A search that finds nothing says so in the same words as every search, without the query.
  await click(...await center(`${W} input[type="search"]`));
  await type("zzzz");
  await until("nothing found", () => evaluate(`!document.querySelector('${W} .fm-empty').hidden`));
  assert.equal(await evaluate(`document.querySelector('${W} .fm-empty').textContent`), "No resultsTry a different search.");
  await key("Escape", "Escape", 27);
  // After going somewhere from the sidebar, no focus ring is left on the path.
  await click(...await center(`${W} .fm-space[data-space="prototype"]`));
  await key("ArrowRight", "ArrowRight", 39);
  assert.equal(await evaluate("Boolean(document.activeElement.closest('.os-crumbs, .fm-sidebar, .fm-toolbar'))"), false, "the list has focus, not the path");
  await click(...await center(`${W} .fm-space[data-space="production"]`));
  // List view.
  await click(...await center(`${W} .fm-view-option[data-value="list"]`));
  assert.equal(await evaluate(`document.querySelector('${W} .fm').dataset.view`), "list");
  await run([{ command: "pageFolder.put", in: "production", items: ["login"], folder: "" }]);
  await until("Login is at the top", async () => (await names()).includes("Login[3]"), 5000);
  const metaLefts = await evaluate(`[...document.querySelectorAll('${W} .fm-entry[data-kind="item"] .fm-meta')].map(m => Math.round(m.getBoundingClientRect().left))`);
  assert.ok(metaLefts.length >= 3 && new Set(metaLefts).size === 1, `the columns line up with and without states: ${metaLefts}`);
  await shot("page-manager-list-aligned");
  await run([{ command: "pageFolder.put", in: "production", items: ["login"], folder: "Auth" }]);
  await shot("page-manager-list");
  // An agent's change shows by itself.
  await run([{ command: "pageFolder.create", in: "production", path: "From an agent" }]);
  await until("the agent's folder shows", async () => (await names()).includes("From an agent/"), 5000);
  // In the list a page with states unfolds, like a folder: its states follow it, in their own folders, to look at and open.
  const loginFold = `${W} .fm-entry[aria-label="Login"] .fm-twisty`;
  if (!(await names()).includes("Login[3]")) await click(...await center(`${W} .fm-entry[aria-label="Folder Auth"] .fm-twisty`));
  await until("Login shows inside Auth", async () => (await names()).includes("Login[3]"));
  assert.equal(await evaluate(`document.querySelector('${loginFold}').dataset.fold`), "closed", "a page with states has a fold arrow, folded to begin with");
  assert.equal(await evaluate(`document.querySelector('${W} .fm-entry[aria-label="Home"] .fm-twisty')?.dataset.fold ?? null`), null, "a page without states has none");
  await click(...await center(loginFold));
  await until("the states unfold", async () => (await names()).includes("Empty"));
  const listed = await names();
  assert.deepEqual(listed.slice(listed.indexOf("Login[3]"), listed.indexOf("Login[3]") + 3), ["Login[3]", "Error/", "Empty"], "its states follow it, in their own folders");
  assert.equal(await evaluate(`document.querySelector('${loginFold}').dataset.fold`), "open");
  assert.equal(await evaluate(`document.querySelector('${W} .fm-entry[aria-label="Login"]').getAttribute('aria-expanded')`), "true");
  assert.equal(await evaluate(`document.querySelectorAll('${W} .fm-entry[aria-selected="true"]').length`), 0, "the arrow chooses nothing");
  await shot("page-manager-states-unfolded");
  const stateRow = `${W} .fm-entry[aria-label="Empty"]`, pageLeft = await box(`${W} .fm-entry[aria-label="Login"] .fm-twisty`);
  assert.ok((await box(`${stateRow} .fm-twisty`)).x - pageLeft.x >= 16, "a state sits further in than its page");
  assert.equal(await evaluate(`document.querySelector('${stateRow}').hasAttribute('data-readonly')`), true, "states are only for looking and opening here");
  await click(...await center(stateRow));
  await drag(await center(stateRow), await entry("Folder Auth"));
  assert.equal((await pagesOnDisk())["states:login"]?.place?.empty ?? null, null, "a state is not dragged out of its page");
  await click(...await center(stateRow), { count: 2 });
  await until("a state opens in a new tab", async () => (await evaluate("window.__opened")).length === 2);
  assert.ok((await evaluate("window.__opened[1]")).includes("state"), "on the host of its own");
  await click(...await center(`${W} .fm-entry[aria-label="Login"]`));
  await key("ArrowLeft", "ArrowLeft", 37);
  await until("Left folds the page", async () => !(await names()).includes("Empty"));
  await key("ArrowRight", "ArrowRight", 39);
  await until("Right unfolds it", async () => (await names()).includes("Empty"));
  // A folder of states unfolds in place too, on its own.
  await click(...await center(`${W} .fm-entry[aria-label="Folder Error"] .fm-twisty`));
  await until("the state folder unfolds", async () => (await names()).includes("Locked"));
  assert.deepEqual((await names()).filter(name => ["Error/", "Locked", "Wrong password", "Empty"].includes(name)), ["Error/", "Locked", "Wrong password", "Empty"], "its states are in it, further in");
  await click(...await center(`${W} .fm-entry[aria-label="Folder Error"] .fm-twisty`));
  await until("the state folder folds", async () => !(await names()).includes("Locked"));
  await click(...await center(loginFold));
  await until("it folds again", async () => !(await names()).includes("Empty"));
  // A page is dragged out of an unfolded folder: onto the empty space below the list, or between two rows of the top level.
  assert.equal((await pagesOnDisk()).production.place.login, "Auth", "Login starts inside Auth");
  const below = await box(`${W} .fm-content`);
  await drag(await entry("Login"), [below.x + below.width / 2, below.y + below.height - 20]);
  await until("Login leaves Auth for the top level", async () => (await pagesOnDisk()).production.place.login === undefined);
  assert.equal(await evaluate(`document.querySelector('${W} .fm-entry[aria-label="Login"] .fm-twisty').dataset.depth`), "0", "and shows at the top level of the list");
  await run([{ command: "pageFolder.put", in: "production", items: ["login"], folder: "Auth" }]);
  await until("Login is back in Auth", async () => (await pagesOnDisk()).production.place.login === "Auth");
  await until("and the list shows it there", () => evaluate(`document.querySelector('${W} .fm-entry[aria-label="Login"] .fm-twisty')?.dataset.depth === "1"`));
  const homeRow = await box(`${W} .fm-entry[aria-label="Home"]`);
  await drag(await entry("Login"), [homeRow.x + homeRow.width / 2, homeRow.y + 4]);
  await until("Login leaves Auth and sits above Home", async () => (await pagesOnDisk()).production.place.login === undefined && (await pagesOnDisk()).production.order[""]?.indexOf("login") === (await pagesOnDisk()).production.order[""]?.indexOf("home") - 1);
  await run([{ command: "pageFolder.put", in: "production", items: ["login"], folder: "Auth" }]);
  await until("Login is back in Auth again", async () => (await pagesOnDisk()).production.place.login === "Auth");
  await until("and the list shows it there", () => evaluate(`document.querySelector('${W} .fm-entry[aria-label="Login"] .fm-twisty')?.dataset.depth === "1"`));
  // The line is always there and has levels, like Layers and Boards: below a page's unfolded states, the pointer's place from left to right
  // picks the folder the drop lands in (Auth, or the top level).
  await click(...await center(loginFold));
  await until("Login's states unfold", async () => (await names()).includes("Empty"));
  const hold = async (from, to, test) => {
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: from[0], y: from[1] });
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x: from[0], y: from[1], button: "left", clickCount: 1 });
    for (let i = 1; i <= 8; i++) await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: from[0] + (to[0] - from[0]) * i / 8, y: from[1] + (to[1] - from[1]) * i / 8, button: "left", buttons: 1 });
    await sleep(60);
    const seen = await test();
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: to[0], y: to[1], button: "left", clickCount: 1 });
    return seen;
  };
  const lineAt = () => evaluate(`(() => { const l = document.querySelector('${W} .fm-drop-line'); if (l.hidden) return null; const r = l.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top) }; })()`);
  const stateBox = await box(`${W} .fm-entry[aria-label="Empty"]`), lastBox = await box(`${W} .fm-entry:last-child`);
  const authLeft = (await box(`${W} .fm-entry[aria-label="Folder Auth"] .fm-twisty`)).x;
  // Over the states of the page: one gap, after the page (the states belong to it).
  await until("the list shows Home inside Auth to begin with", () => evaluate(`document.querySelector('${W} .fm-entry[aria-label="Home"] .fm-twisty')?.dataset.depth === "0"`));
  const inAuth = await hold(await entry("Home"), [authLeft + 3 * 20 + 6, stateBox.y + stateBox.height / 2], async () => { await shot('page-manager-drop-level-inside'); return lineAt(); });
  assert.ok(inAuth, "the line shows over the states of a page");
  await until("Home goes to the end of Auth", async () => (await pagesOnDisk()).production.place.home === "Auth");
  await until("and the list shows it there", () => evaluate(`document.querySelector('${W} .fm-entry[aria-label="Home"] .fm-twisty')?.dataset.depth === "1"`));
  await run([{ command: "pageFolder.put", in: "production", items: ["home"], folder: "" }]);
  await until("Home is back at the top", async () => (await pagesOnDisk()).production.place.home === undefined);
  await until("and the list shows it there", () => evaluate(`document.querySelector('${W} .fm-entry[aria-label="Home"] .fm-twisty')?.dataset.depth === "0"`));
  const stateBox2 = await box(`${W} .fm-entry[aria-label="Empty"]`);
  const outside = await hold(await entry("Home"), [authLeft + 2, stateBox2.y + stateBox2.height / 2], async () => { await shot('page-manager-drop-level-outside'); return lineAt(); });
  assert.ok(outside && outside.left < inAuth.left, `further left, the line is at a lower level: ${JSON.stringify({ outside, inAuth })}`);
  await sleep(300);
  assert.equal((await pagesOnDisk()).production.place.home, undefined, "dropped at the top level, Home stays out of Auth");
  const topOrder = (await pagesOnDisk()).production.order[""];
  assert.ok(topOrder.indexOf("home") > topOrder.indexOf("Auth/") && topOrder.indexOf("home") < topOrder.indexOf("From an agent/"), `right after Auth: ${topOrder}`);
  assert.ok(lastBox && stateBox);
  // A folder dragged to the very bottom shows the line too.
  const bottom = await box(`${W} .fm-content`);
  const folderLine = await hold(await entry("Folder From an agent"), [authLeft + 4, bottom.y + bottom.height - 20], async () => { await shot('page-manager-drop-level-bottom'); return lineAt(); });
  assert.ok(folderLine, "a folder dragged below the last row shows the line");
  await sleep(300);
  await click(...await center(loginFold));
  await until("Login folds", async () => !(await names()).includes("Empty"));
  // New folder with a search typed: the search ends and the folder shows at once, with its name open to type over.
  await click(...await center(`${W} input[type="search"]`));
  await type("login");
  await until("the search runs", async () => (await names()).length < 4);
  await click(...await center(`${W} .fm-new-folder`));
  await until("the new folder's name is a field with focus", () => evaluate("document.activeElement?.classList.contains('fm-rename')"));
  assert.equal(await evaluate(`document.querySelector('${W} input[type="search"]').value`), "", "the search ended first");
  assert.equal(await evaluate(`Boolean(document.querySelector('${W} .fm-entry[data-id="folder:New folder"]'))`), true, "the folder is in the list at once");
  await key("Escape", "Escape", 27);
  await run([{ command: "pageFolder.delete", in: "production", path: "New folder" }]);
  await until("the new folder is gone again", async () => !(await names()).includes("New folder/"), 5000);
  console.log("Page Manager: folders, states, Back and Forward, search with paths, new folder, drag in, refused kind change, Move to, order, delete folder, list, live changes, undo and redo");

  // ---- The Component Manager: the Page Manager, for components ----
  const M = "#os-window-components";
  const partNames = () => evaluate(`[...document.querySelectorAll('${M} .fm-entry')].map(e => e.querySelector('.fm-name').textContent + (e.dataset.kind === 'folder' ? '/' : ''))`);
  await click(...await center("#os-dock-components"));
  await until("the Component Manager opens", async () => (await partNames()).join() === "Actions/,Forms/");
  assert.equal(await evaluate(`document.querySelectorAll('${M} .fm-sidebar, ${M} .fm-space').length`), 0, "no sidebar: the groups are folders");
  await shot("component-manager");
  const openFolder = async name => { await click(...await center(`${M} .fm-entry[aria-label="Folder ${name}"]`), { count: 2 }); };
  await openFolder("Actions");
  await until("inside a group folder", async () => (await partNames()).join() === "Button,Icon");
  const partLook = await evaluate(`(() => { const e = document.querySelector('${M} .fm-entry .fm-icon'), c = getComputedStyle(e); return [e.querySelector('.ui-icon').dataset.icon, c.boxShadow, c.backgroundColor, document.querySelectorAll('.fm-thumb, .fm-entry img').length]; })()`);
  assert.deepEqual(partLook, ["component", "none", "rgba(0, 0, 0, 0)", 0], "a component is just its icon: no box and no picture");
  await click(...await center(`${M} .fm-new-folder`));
  await until("a folder is being named", () => evaluate(`Boolean(document.querySelector('${M} .fm-rename'))`));
  await type("Basics"); await key("Enter", "Enter", 13);
  await until("the folder is there", async () => (await partNames()).includes("Basics/"));
  await drag(await center(`${M} .fm-entry[aria-label="Button"]`), await center(`${M} .fm-entry[aria-label="Folder Basics"]`));
  await until("the component went into the folder", async () => (await partNames()).join() === "Basics/,Icon");
  const keptParts = async () => JSON.parse(await readFile(path.join(root, "dev/canvas/component-folders.json"), "utf8")).trees.components;
  assert.deepEqual((await keptParts()).place, { button: "Actions/Basics" });
  await key("z", "KeyZ", 90, 4);
  await until("undo brings it out", async () => (await partNames()).includes("Button"));
  await key("z", "KeyZ", 90, 12);
  await until("redo puts it back", async () => !(await partNames()).includes("Button"));
  // Across groups: back to the top, and Field into Actions.
  await click(...await center(`${M} .os-crumb`));
  await until("the top", async () => (await partNames()).join() === "Actions/,Forms/");
  await openFolder("Forms");
  await until("the other group folder", async () => (await partNames()).join() === "Field");
  await drag(await center(`${M} .fm-entry[aria-label="Field"]`), await center(`${M} .os-crumb`));
  await until("Field left Forms", async () => (await partNames()).join() === "");
  await click(...await center(`${M} .os-crumb`));
  await until("Field is at the top; the emptied folder stays", async () => (await partNames()).join() === "Actions/,Forms/,Field");
  await click(...await center(`${M} input[type=search]`));
  await type("basics");
  await until("a folder name brings what it holds", async () => (await partNames()).join() === "Basics/,Button");
  await key("Escape", "Escape", 27);
  await click(...await center(`${M} .os-close`));
  console.log("Component Manager: group folders without a sidebar, icons only, new folder, drag in and across groups, undo and redo, search");

  // ---- The Canvas app ----
  const C = "#os-window-canvas";
  const canvasNames = () => evaluate(`[...document.querySelectorAll('${C} .fm-entry')].map(e => e.querySelector('.fm-name').textContent + (e.dataset.kind === 'folder' ? '/' : ''))`);
  const canvasEntry2 = async name => center(`${C} .fm-entry[aria-label="${name}"]`);
  await click(...await center("#os-dock-canvas"));
  await until("the Canvas window opens", async () => (await canvasNames()).includes("Home test"));
  assert.equal(await front(), "canvas");
  // A folder, a new canvas made inside it, a canvas dragged into it.
  await click(...await center(`${C} .fm-new-folder`));
  await until("the new folder's name is a field with focus", () => evaluate("document.activeElement?.classList.contains('fm-rename') && document.activeElement.value === 'New folder'"));
  await type("Clients");
  await key("Enter", "Enter", 13);
  await until("the folder is made", async () => (await canvasNames()).includes("Clients/"));
  await drag(await canvasEntry2("Home test"), await canvasEntry2("Folder Clients"));
  await until("the canvas moves into the folder", async () => (await api("GET", "/canvases")).tree.place[canvas.id] === "Clients");
  await until("the list shows only the folder", async () => (await canvasNames()).join() === "Clients/");
  // In the list, a folder unfolds with its arrow only: its rows appear further in, the folder is not chosen, and the arrow turns.
  const fold = `${C} .fm-entry[aria-label="Folder Clients"] .fm-twisty`;
  assert.equal(await evaluate(`document.querySelector('${fold}').dataset.fold`), "closed");
  assert.equal(await evaluate(`document.querySelector('${fold} .ui-icon').dataset.icon`), "chevron-down", "folded: the arrow points down");
  await click(...await center(fold));
  await until("the folder unfolds", async () => (await canvasNames()).join() === "Clients/,Home test");
  assert.equal(await evaluate(`document.querySelector('${fold} .ui-icon').dataset.icon`), "chevron-up", "unfolded: the arrow points up");
  assert.equal(await evaluate(`document.querySelectorAll('${C} .fm-entry[aria-selected="true"]').length`), 0, "the arrow does not choose the folder");
  const inner = await evaluate(`(() => { const rows = [...document.querySelectorAll('${C} .fm-entry')]; return rows.map(row => row.querySelector('.fm-twisty').getBoundingClientRect().left); })()`);
  assert.ok(inner[1] - inner[0] >= 16, "a row inside a folder sits further in");
  assert.equal(await evaluate(`document.querySelectorAll('${C} .fm-twisty').length`), 2, "every row has its place for the arrow");
  const metaLefts2 = await evaluate(`[...document.querySelectorAll('${C} .fm-entry .fm-meta')].map(m => Math.round(m.getBoundingClientRect().left))`);
  assert.ok(metaLefts2.length === 2 && new Set(metaLefts2).size === 1, `the columns line up at every level: ${metaLefts2}`);
  await shot("canvas-app-unfolded");
  await click(...await center(fold));
  await until("the folder folds", async () => (await canvasNames()).join() === "Clients/");
  await click(...await canvasEntry2("Folder Clients"), { count: 2 });
  await until("inside Clients", async () => (await canvasNames()).join() === "Home test");
  await click(...await canvasEntry2("Home test"), { button: "right" });
  await until("the menu opens", () => evaluate("document.querySelector('#canvas-app-menu').matches(':popover-open')"));
  assert.deepEqual(await evaluate("[...document.querySelectorAll('#canvas-app-menu [data-action]')].map(b => b.textContent)"), ["Open", "Open in new tab", "Rename", "Duplicate", "Export", "Delete", "Move to…"]);
  await click(...await center('#canvas-app-menu [data-action="duplicate"]'));
  await until("the copy is made in the same folder", async () => (await canvasNames()).length === 2);
  assert.deepEqual((await canvasNames()).sort(), ["Home test", "Home test copy"]);
  const listing = await api("GET", "/canvases");
  assert.equal(listing.tree.place[listing.canvases.find(item => item.name === "Home test copy").id], "Clients", "a copy stays in the folder");
  await shot("canvas-app");
  // Rename in place, no dialog: Escape puts the old name back, Enter saves the new one.
  await click(...await canvasEntry2("Home test copy"), { button: "right" });
  await until("the menu opens", () => evaluate("document.querySelector('#canvas-app-menu').matches(':popover-open')"));
  await click(...await center('#canvas-app-menu [data-action="rename-canvas"]'));
  await until("the name is a field with focus", () => evaluate("document.activeElement?.classList.contains('fm-rename') && document.activeElement.value === 'Home test copy'"));
  assert.equal(await evaluate("document.querySelectorAll('dialog[open]').length"), 0, "no dialog");
  await type("Nope");
  await key("Escape", "Escape", 27);
  await until("the field is gone", async () => (await canvasNames()).includes("Home test copy") && await evaluate("!document.querySelector('.fm-rename')"));
  assert.equal(await evaluate("document.querySelector('#canvas-app').contains(document.activeElement) && document.activeElement.classList.contains('fm-list')"), true, "the list has focus again");
  await click(...await canvasEntry2("Home test copy"));
  await key("F2", "F2", 113);
  await until("F2 opens the field", () => evaluate("document.activeElement?.classList.contains('fm-rename')"));
  await evaluate("document.activeElement.select()");
  await type("Renamed copy");
  await key("Enter", "Enter", 13);
  await until("the canvas is renamed", async () => (await canvasNames()).includes("Renamed copy"));
  assert.ok((await api("GET", "/canvases")).canvases.some(item => item.name === "Renamed copy"), "kept on disk");
  // Delete the copy, with a question first.
  await click(...await canvasEntry2("Renamed copy"), { button: "right" });
  await until("the menu opens", () => evaluate("document.querySelector('#canvas-app-menu').matches(':popover-open')"));
  await click(...await center('#canvas-app-menu [data-action="delete-canvas"]'));
  await until("it asks first", () => evaluate("document.querySelector('#canvas-delete-dialog').open"));
  await click(...await center("#canvas-delete-confirm"));
  await until("the copy is deleted", async () => (await canvasNames()).join() === "Home test");
  // Undo brings the deleted canvas back in its folder, then the old name; Redo does both again.
  await evaluate("document.activeElement?.blur(); 1");
  await key("z", "KeyZ", 90, 4);
  await until("Undo brings the canvas back", async () => (await canvasNames()).includes("Renamed copy"));
  assert.equal((await api("GET", "/canvases")).tree.place[(await api("GET", "/canvases")).canvases.find(item => item.name === "Renamed copy").id], "Clients", "in its folder");
  await key("z", "KeyZ", 90, 4);
  await until("and its old name", async () => (await canvasNames()).includes("Home test copy"));
  await key("z", "KeyZ", 90, 4 | 8);
  await until("Redo renames it", async () => (await canvasNames()).includes("Renamed copy"));
  await key("z", "KeyZ", 90, 4 | 8);
  await until("and deletes it again", async () => (await canvasNames()).join() === "Home test");
  assert.equal((await api("GET", "/canvases")).canvases.length, 1, "deleted on disk");
  // Double-click opens the canvas; the browser's Back comes home.
  await click(...await canvasEntry2("Home test"), { count: 2 });
  await until("the canvas opens", () => evaluate("location.search.includes('canvas=') && document.body.hasAttribute('data-ready')"));
  await send("Runtime.evaluate", { expression: "history.back()" });
  await until("back home", () => evaluate("!location.search.includes('canvas=') && document.body.hasAttribute('data-ready') && Boolean(document.querySelector('.os-dock'))"));
  console.log("Canvas app: folders, drag in, menu, duplicate keeps the folder, delete asks, undo and redo, double-click opens, Back comes home");
  // The Settings app: pages on the left, the chosen one on the right; no view switch, New folder or count.
  const S = "#os-window-settings";
  await click(...await center("#os-dock-settings"));
  await until("the Settings window opens", () => evaluate(`Boolean(document.querySelector('${S} .fm-space'))`));
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('${S} .fm-space')].map(b => b.textContent)`), ["General", "Change log", "Install in a project"]);
  assert.deepEqual(await evaluate(`({ view: Boolean(document.querySelector('${S} .fm-view')), folder: Boolean(document.querySelector('${S} .fm-new-folder')), status: Boolean(document.querySelector('${S} .fm-status')), search: Boolean(document.querySelector('${S} input[type=search]')), nav: document.querySelectorAll('${S} .fm-nav').length })`), { view: false, folder: false, status: false, search: true, nav: 2 });
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('${S} .os-crumb')].map(b => b.textContent)`), ["General"]);
  assert.equal(await evaluate(`document.querySelector('${S} .fm-space[data-current]').textContent`), "General");
  assert.ok((await evaluate(`[...document.querySelectorAll('${S} h3, ${S} h2')].map(e => e.textContent)`)).join().includes("Theme mode"), "Theme mode is in General");
  assert.ok((await evaluate(`document.querySelector('${S} .fm-content').textContent`)).includes("Sideways scroll zooms"), "and Tio's preference");
  // The list you are on is marked like the open board in the Layers panel: the selected colour and the inset edge, in the regular weight.
  assert.deepEqual(await evaluate(`(() => { const style = getComputedStyle(document.querySelector('${S} .fm-space[data-current]')); const row = getComputedStyle(document.querySelector('${S} .fm-space:not([data-current])')); return [style.fontWeight, style.backgroundColor !== row.backgroundColor, style.boxShadow !== 'none']; })()`), ["400", true, true]);
  await click(...await center(`${S} #setting-dark-mode`));
  await until("dark mode is on", () => evaluate("document.documentElement.hasAttribute('data-dark') && localStorage.getItem('canvas:theme') === 'dark'"));
  await shot("settings-general-dark");
  await click(...await center(`${S} #setting-dark-mode`));
  await until("light mode is back", () => evaluate("!document.documentElement.hasAttribute('data-dark') && localStorage.getItem('canvas:theme') === 'light'"));
  await click(...await center(`${S} .fm-space[data-page="changelog"]`));
  await until("the change log shows", () => evaluate(`Boolean(document.querySelector('${S} .changelog-entry'))`));
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('${S} .os-crumb')].map(b => b.textContent)`), ["Change log"]);
  await shot("settings-changelog");
  await click(...await center(`${S} .fm-space[data-page="install"]`));
  await until("the install guide shows", () => evaluate(`Boolean(document.querySelector('${S} .install-steps'))`));
  await click(...await center(`${S} .fm-nav[aria-label="Back"]`));
  await until("Back returns to the change log", () => evaluate(`document.querySelector('${S} .fm-space[data-current]').textContent === 'Change log'`));
  await click(...await center(`${S} input[type=search]`));
  await type("zoom");
  await until("the search narrows the list", () => evaluate(`[...document.querySelectorAll('${S} .fm-space')].map(b => b.textContent).join() === 'General'`));
  await key("Escape", "Escape", 27);
  await until("the search clears", () => evaluate(`document.querySelectorAll('${S} .fm-space').length === 3`));
  await type("zzzz");
  await until("a search that finds nothing says so", () => evaluate(`document.querySelector('${S} .settings-app-none')?.textContent === 'No resultsTry a different search.'`));
  // Windows appear and disappear: they grow out of their dock icon and shrink back into it.
  await motion("no-preference");
  await click(...await center(`${S} .os-close`));
  assert.equal(await evaluate("document.querySelector('.os-window[data-closing]')?.dataset.animating"), "out", "a closing window plays its animation first");
  await until("it is gone when the animation ends", () => evaluate("!document.querySelector('.os-window[data-closing]') && !document.querySelector('#os-window-settings')"));
  await click(...await center("#os-dock-settings"));
  assert.deepEqual(await evaluate("(() => { const w = document.querySelector('#os-window-settings'); return [w.dataset.animating, getComputedStyle(w).animationName, w.style.transformOrigin !== '']; })()"), ["in", "os-window-in", true], "an opening window grows out of its dock icon");
  await until("the animation ends", () => evaluate("!document.querySelector('#os-window-settings').dataset.animating"));
  await motion("reduce");
  console.log("Settings: General (theme mode, preference), Change log, Install, Back, search, dark mode kept");
  assert.deepEqual(await evaluate("window.__errors"), [], "no page threw");
  // Desktop only: a phone-sized window gets the device notice over the home screen.
  await send("Emulation.setDeviceMetricsOverride", { width: 420, height: 800, deviceScaleFactor: 1, mobile: false });
  await until("the device notice shows", () => evaluate("document.documentElement.hasAttribute('data-device-blocked') && document.querySelector('#device-gate').matches(':popover-open')"));
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await until("and goes away again", () => evaluate("!document.documentElement.hasAttribute('data-device-blocked')"));
  console.log("PASS the home screen in a browser");
} finally {
  await chrome?.stop();
  await server.stop();
  await rm(root, { recursive: true, force: true });
}
