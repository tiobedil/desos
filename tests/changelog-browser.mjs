// The Product change log app and a canvas opened in a new tab, in a headless browser against a throwaway project:
// node tests/changelog-browser.mjs [--shots <folder>]
// Needs Chrome, Chromium or the Playwright cache. Starts its own small server on a free port and stops it again.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { createCanvasHost } from "../src/index.js";
import { startStandalone } from "../src/standalone.js";
import { openCanvas } from "../src/document/index.js";
import { findChrome, launchChrome } from "../src/capture.js";

if (!(await findChrome())) { console.log("SKIP the product change log in a browser: no Chrome or Chromium on this computer"); process.exit(0); }
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const root = await mkdtemp(path.join(tmpdir(), "desos-changelog-"));
await mkdir(path.join(root, "dev/canvas/states/login"), { recursive: true });
const page = (id, kind, title) => `{ id: '${id}', kind: '${kind}', title: '${title}', src: '/${id}.html', x: 0, y: 0, width: 800, height: 600, preset: 'custom' }`;
await writeFile(path.join(root, "dev/canvas/pages.js"), `export const pages = [${page("home", "production", "Home")}, ${page("login", "production", "Login")}, ${page("quiet", "production", "Quiet")}, ${page("extra", "production", "Extra")}, ${page("idle", "production", "Idle")}, ${page("lab", "prototype", "Lab")}];\n`);
await writeFile(path.join(root, "dev/canvas/page-folders.json"), JSON.stringify({ format: "desos-page-folders", version: 1, trees: { production: { folders: ["Busy", "Hush", "Busy/Deep"], place: { extra: "Busy/Deep", idle: "Hush" }, order: {} } } }));
await writeFile(path.join(root, "dev/canvas/states/login/empty.mjs"), "export default { title: 'Empty', steps: [] };\n");
await writeFile(path.join(root, "dev/canvas/states/login/filled.mjs"), "export default { title: 'Filled', steps: [] };\n");
const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: root, stdio: "pipe" });
git("init", "-q"); git("add", "-A"); git("commit", "-qm", "first");

// What an agent writes, straight into the project's file (the browser only reads it).
const doc = await openCanvas({ root, scan: false });
const add = async (pages, type, title, day, extra = {}) => (await doc.apply([{ command: "productChangelog.add", pages, type, title, day, ...extra }])).results[0];
await add(["all"], "improved", "Everything loads faster", "2026-12-17", { detail: "Every page opens sooner." });
await add(["home", "login"], "new", "Stay signed in", "2026-12-17", { detail: "Sign in now remembers you." });
await add(["home"], "fixed", "The sign in button stays put", "2026-12-10");
await add(["home", "login", "quiet", "extra", "idle", "login/empty", "login/filled"], "improved", "Buttons are easier to hit", "2026-12-12");
await add(["page:gone"], "improved", "The old page looked better", "2026-10-01", { pageName: "Old pricing" });
// Twenty older days of six, so that the list (a hundred changes at first) has more to draw as its end comes into view.
for (let n = 1; n <= 120; n++) await add(["lab"], "improved", `Older lab change ${n}`, `2026-09-${String(Math.ceil(n / 6)).padStart(2, "0")}`);

const server = await startStandalone(createCanvasHost({ root }));
let chrome;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const own = { "x-desos": "1", "content-type": "application/json" };
const api = async (method, url, body) => (await fetch(`${server.url}/desos/api${url}`, { method, headers: own, body: body === undefined ? undefined : JSON.stringify(body) }));
try {
  // Writing is for agents: the canvas's own commands route refuses it.
  const refused = await api("POST", "/commands", { commands: [{ command: "productChangelog.add", scopes: ["home"], type: "new", text: "x" }] });
  assert.equal(refused.status, 403, "the browser cannot write the product change log");
  const canvas = await (await api("POST", "/canvases", { name: "Tab test" })).json();

  chrome = await launchChrome();
  const { send } = chrome;
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: "window.__errors = []; addEventListener('error', e => window.__errors.push(String(e.message))); addEventListener('unhandledrejection', e => window.__errors.push(String(e.reason?.message ?? e.reason)));" });
  const evaluate = async expression => {
    const answer = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text);
    return answer.result.value;
  };
  const until = async (what, test, ms = 6000) => {
    const stop = Date.now() + ms;
    while (Date.now() < stop) { if (await test().catch(() => false)) return; await sleep(20); }
    throw new Error(`Timed out: ${what}. Page errors: ${JSON.stringify(await evaluate("window.__errors").catch(() => null))}. Windows: ${JSON.stringify(await evaluate("[...document.querySelectorAll('.os-window:not([data-closing])')].map(w => w.id + ': ' + w.querySelector('.os-body').textContent.slice(0, 160))").catch(() => null))}`);
  };
  const key = async (name, code, keyCode, modifiers = 0) => { await send("Input.dispatchKeyEvent", { type: "keyDown", key: name, code, windowsVirtualKeyCode: keyCode, modifiers, ...(name === "Enter" ? { text: "\r" } : {}) }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code, windowsVirtualKeyCode: keyCode, modifiers }); };
  const type = text => send("Input.insertText", { text });
  const shot = async name => { if (!shots) return; const { data } = await send("Page.captureScreenshot", { format: "png" }); await mkdir(shots, { recursive: true }); await writeFile(path.join(shots, `${name}.png`), Buffer.from(data, "base64")); };
  const box = selector => evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return r ? { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) } : null; })()`);
  const center = async selector => { const b = await box(selector); assert.ok(b, `${selector} is on screen`); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const click = async (x, y, { count = 1, button = "left" } = {}) => {
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    for (let i = 1; i <= count; i++) { await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button, clickCount: i }); await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button, clickCount: i }); }
  };

  // ---- A canvas opened in a new tab has no Back: the editor is the only entry of that tab ----
  await send("Page.navigate", { url: `${server.url}/desos/?canvas=${canvas.id}` });
  await until("the editor is ready", () => evaluate("document.body.hasAttribute('data-ready') && location.search.includes('canvas=')"));
  const history = await send("Page.getNavigationHistory");
  history.entries = history.entries.filter(entry => entry.url !== "about:blank");
  assert.equal(history.entries.length, 1, "the new tab has one history entry, so Back has nowhere to go");
  console.log("a canvas in a new tab has no Back");

  // ---- The app: the dock, one list ----
  await send("Page.navigate", { url: `${server.url}/desos/` });
  await until("the home screen is ready", () => evaluate("document.body.hasAttribute('data-ready')"));
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.os-dock-app')].map(b => b.getAttribute('aria-label'))"), ["Canvas", "Page Manager", "Component Manager", "Product change log", "Settings"], "the app sits right of the managers");
  const tone = await evaluate("getComputedStyle(document.querySelector('.os-dock-icon[data-app=changelog]')).getPropertyValue('--tone').trim()");
  assert.match(tone, /^oklch\(0\.62 0\.15 160\)$|var\(--os-emerald\)/, `the icon is emerald: ${tone}`);
  const W = "#os-window-changelog";
  const openApp = async () => { await click(...await center("#os-dock-changelog")); await until("the list loads", () => evaluate(`document.querySelectorAll('${W} .cl-row').length > 0`)); await sleep(150); };
  const closeApp = async () => { await evaluate(`document.querySelector('${W} .os-close').click()`); await until("the window closes", () => evaluate(`!document.querySelector('${W}')`)); };
  const rows = () => evaluate(`[...document.querySelectorAll('${W} .cl-row')].map(r => r.querySelector('h4').firstChild.textContent + (r.hasAttribute('data-fresh') ? ' *' : ''))`);
  const titles = () => evaluate(`[...document.querySelectorAll('${W} .cl-row h4')].map(h => h.textContent.replace(' (new)', ''))`);
  const lede = () => evaluate(`(() => { const p = document.querySelector('${W} .cl-lede'); return p.hidden ? null : p.textContent; })()`);
  const days = () => evaluate(`[...document.querySelectorAll('${W} .cl-day')].map(d => d.dataset.day)`);
  const setSearch = text => evaluate(`(() => { const input = document.querySelector('${W} input[type=search]'); input.value = ${JSON.stringify(text)}; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);

  const count_ = () => evaluate("(() => { const b = document.querySelector('#os-dock-changelog .os-dock-new'); return b.hidden ? null : b.textContent; })()");
  await sleep(500);
  assert.equal(await count_(), null, "no count the first time");
  await openApp();
  assert.equal(await evaluate("document.querySelector('#os-dock-changelog').hasAttribute('data-running')"), true, "the dock icon shows the app is open");
  assert.deepEqual((await days()).slice(0, 4), ["2026-12-17", "2026-12-12", "2026-12-10", "2026-10-01"], "newest day first");
  const count = () => evaluate(`document.querySelectorAll('${W} .cl-row').length`);
  assert.equal(await count(), 100, "a hundred changes are drawn at first");
  assert.equal(await evaluate(`document.querySelector('${W} .cl-day h3').textContent`), "Thursday, 17 December 2026");
  assert.deepEqual((await titles()).slice(0, 2), ["Stay signed in", "Everything loads faster"], "the last written first inside a day; each change once");
  assert.equal(await evaluate(`document.querySelector('${W} .cl-row p').textContent`), "Sign in now remembers you.");
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('${W} .cl-row')].slice(0, 2).map(r => [r.querySelector('.cl-type').textContent, ...[...r.querySelectorAll('.cl-chip')].map(c => c.textContent)])`), [["New", "Home", "Login"], ["Improved", "All pages"]]);
  assert.equal(await lede(), null, "a first visit marks nothing");
  assert.match(await evaluate(`document.querySelector('${W} .cl-notice .fm-notice-text').textContent`), /1 commit is not in the change log yet/);
  await evaluate(`window.__copied = null; navigator.clipboard.writeText = async text => { window.__copied = text; }; 1`);
  await evaluate(`document.querySelector('${W} .cl-notice button').click()`);
  assert.match(await evaluate("window.__copied"), /npx desos skill product-changelog/);
  await shot("changelog");
  // The end of the list draws the rest.
  await evaluate(`document.querySelector('${W} .cl').scrollTop = 1e6`);
  await until("the rest is added", async () => (await count()) === 125);
  assert.deepEqual([(await days()).length, new Set(await days()).size], [24, 24], "a day that was cut in two stays one day");
  // The day stays at the top while its changes scroll under it, also in a day the browser skipped while it was out of view.
  await evaluate(`(() => { const l = document.querySelector('${W} .cl'), day = l.querySelector('.cl-day[data-day="2026-09-10"]'); day.scrollIntoView(); })()`);
  await sleep(200);
  await evaluate(`document.querySelector('${W} .cl').scrollTop += 120`);
  await sleep(200);
  assert.deepEqual(await evaluate(`(() => { const l = document.querySelector('${W} .cl').getBoundingClientRect(), day = document.querySelector('${W} .cl-day[data-day="2026-09-10"]'), h = day.querySelector('h3').getBoundingClientRect(); return [day.getBoundingClientRect().top < l.top, Math.round(h.top - l.top)]; })()`), [true, 0], "the day heading sticks");
  await shot("changelog-sticky");
  await evaluate(`document.querySelector('${W} .cl').scrollTop = 0`);
  console.log("one list: newest first, each change once, more changes as the end is reached");

  // ---- "+N": everything a change touched ----
  const M = `${W} .cl-more-button`, card = () => evaluate(`(() => { const c = document.querySelector('.cl-more'); if (!c.matches(':popover-open')) return null; const r = c.getBoundingClientRect(); return { heads: [...c.querySelectorAll('.cl-more-head')].map(h => h.textContent), items: [...c.querySelectorAll('.cl-more-item')].map(i => i.textContent), inside: r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth }; })()`);
  assert.equal(await evaluate(`document.querySelector('${M}').textContent`), "+4", "three by name, the rest counted");
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: (await center(M))[0], y: (await center(M))[1] });
  await until("pointing at +N opens the card", async () => (await card()) !== null);
  assert.deepEqual(await card(), { heads: ["Pages5", "States2"], items: ["Extra", "Idle", "Home", "Login", "Quiet", "Login / Empty", "Login / Filled"], inside: true }, "every page and state, the shown ones too, in the Page Manager's order");
  await shot("changelog-more");
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
  await until("it closes when the pointer leaves", async () => (await card()) === null);
  // From the keyboard: Enter opens it with the focus inside, arrows move, Escape comes back.
  await evaluate(`document.querySelector('${M}').focus()`);
  await key("Enter", "Enter", 13);
  await until("Enter opens it", () => evaluate("document.activeElement.classList.contains('cl-more-item')"));
  await key("ArrowDown", "ArrowDown", 40);
  assert.equal(await evaluate("document.activeElement.textContent"), "Idle");
  await key("Escape", "Escape", 27);
  assert.equal(await card(), null);
  assert.equal(await evaluate("document.activeElement.classList.contains('cl-more-button')"), true, "focus goes back to the chip");
  await evaluate("document.activeElement.blur()");
  await click(...await center(M));
  await until("a press opens it", async () => (await card()) !== null);
  await click(...await center(".cl-more-group + .cl-more-group .cl-more-item"));
  const pageName = () => evaluate(`document.querySelector('${W} .ui-select [data-field-label]').textContent`);
  assert.equal(await pageName(), "Login", "a state in the card shows its page");
  assert.deepEqual(await titles(), ["Stay signed in", "Buttons are easier to hit"]);
  assert.equal(await card(), null);
  console.log("+N: every page and state behind it, by pointer and by keyboard");

  // ---- The title bar: page, search, days ----
  const pick = async name => { await click(...await center(`${W} .ui-select`)); await until("the page menu opens", () => evaluate("Boolean(document.querySelector('#select-options-cl-page:popover-open'))")); await evaluate(`[...document.querySelectorAll('#select-options-cl-page [role^=menuitem]')].find(i => i.textContent.trim() === ${JSON.stringify(name)}).click()`); };
  await click(...await center(`${W} .ui-select`));
  assert.deepEqual(await evaluate("[...document.querySelectorAll('#select-options-cl-page [role^=menuitem]')].map(i => i.textContent.trim())"), ["All pages", "Extra", "Idle", "Home", "Login", "Quiet", "Lab", "Old pricing (deleted)"], "the Page Manager's order, removed pages last");
  await key("Escape", "Escape", 27);
  await pick("Old pricing (deleted)");
  assert.deepEqual(await titles(), ["The old page looked better"]);
  await pick("All pages");
  await click(...await center(`${W} .cl-chip[data-page="home"]`));
  assert.equal(await pageName(), "Home", "a chip shows only its page");
  assert.deepEqual(await titles(), ["Stay signed in", "Buttons are easier to hit", "The sign in button stays put"]);
  await pick("All pages");
  await evaluate(`document.querySelector('${W} .cl').focus()`);
  await key("f", "KeyF", 70, 4);
  assert.equal(await evaluate("document.activeElement.type"), "search", "Command+F goes to the search field");
  await type("sign in");
  assert.deepEqual(await titles(), ["Stay signed in", "The sign in button stays put"]);
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('${W} mark.cl-mark')].map(m => m.textContent)`), ["Sign in", "sign in"], "matches are marked, in titles and details");
  await shot("changelog-search");
  await key("Escape", "Escape", 27);
  assert.equal(await count(), 100, "Escape clears it");
  await setSearch("idle");
  assert.deepEqual(await titles(), ["Buttons are easier to hit"], "a page's name finds its changes");
  assert.equal(await evaluate(`document.querySelector('${W} .cl-chip').textContent`), "Idle", "and that page is shown first, not behind +N");
  await setSearch("zzz");
  assert.equal(await evaluate(`document.querySelector('${W} .cl-empty strong').textContent`), "No results");
  assert.equal(await evaluate(`document.querySelector('${W} .cl-empty').textContent.includes('zzz')`), false, "an empty result never repeats the words");
  await evaluate(`document.querySelector('${W} .cl-empty button').click()`);
  assert.equal(await count(), 100, "Show everything clears the search");
  const CAL = "#cl-log-calendar";
  await click(...await center(`${W} .cl-range-button`));
  await until("the calendar opens", () => evaluate(`document.querySelector('${CAL}').matches(':popover-open')`));
  await click(...await center(`${CAL} .cl-cell[data-day="2026-12-10"]`));
  await click(...await center(`${CAL} .cl-cell[data-day="2026-12-12"]`));
  assert.deepEqual(await days(), ["2026-12-12", "2026-12-10"], "a range of days");
  await key("Escape", "Escape", 27);
  await click(...await center(`${W} .cl-range .ui-input-clear`));
  assert.equal(await count(), 100);
  console.log("title bar: page, search with marks, days");

  // ---- What is new since the window was last closed ----
  await closeApp();
  await add(["home"], "faster", "Pages open at once", "2026-12-18");
  // Closed, the dock icon counts it; opening the window clears the count.
  await until("the dock icon counts it", async () => (await count_()) === "1", 9000);
  assert.equal(await evaluate("document.querySelector('#os-dock-changelog').getAttribute('aria-label')"), "Product change log, 1 new change");
  assert.equal(await evaluate("getComputedStyle(document.querySelector('#os-dock-changelog .os-dock-new')).backgroundColor"), await evaluate("(() => { const i = document.createElement('i'); i.style.color = 'var(--canvas-accent)'; document.body.append(i); const c = getComputedStyle(i).color; i.remove(); return c; })()"), "in the accent colour");
  await shot("dock-count");
  await openApp();
  assert.equal(await count_(), null, "no count while the list is in view");
  assert.equal(await lede(), `1 new change since your last visit on ${await evaluate("(() => { const d = new Date(); return d.getDate() + ' ' + d.toLocaleDateString('en-GB', { month: 'long' }).slice(0, 3) + ' ' + d.getFullYear(); })()")}.`);
  assert.deepEqual((await rows()).slice(0, 2), ["Pages open at once *", "Stay signed in"], "only the unseen one is marked");
  assert.notEqual(await evaluate(`getComputedStyle(document.querySelector('${W} .cl-row[data-fresh] h4')).color`), await evaluate(`getComputedStyle(document.querySelector('${W} .cl-row:not([data-fresh]) h4')).color`), "in another colour");
  await shot("changelog-new");
  // What an agent writes while the window is open shows by itself, marked.
  await add(["all"], "fixed", "Dates show the right day", "2026-12-19");
  await until("the new change shows", async () => (await rows())[0] === "Dates show the right day *", 9000);
  await closeApp();
  await sleep(4500);
  assert.equal(await count_(), null, "what was in view when the window closed is seen");
  // The count is asked for cheaply: an unchanged log sends no ids.
  const asked = await (await api("GET", "/product-changelog/ids")).json();
  assert.equal(asked.ids.length > 100, true);
  assert.deepEqual(await (await api("GET", `/product-changelog/ids?stamp=${encodeURIComponent(asked.stamp)}`)).json(), { stamp: asked.stamp });
  await openApp();
  assert.match(await lede(), /^Nothing new since your last visit/);
  assert.equal((await rows()).filter(row => row.endsWith("*")).length, 0);
  await send("Page.reload");
  await until("the window comes back after a reload", () => evaluate(`document.querySelectorAll('${W} .cl-row').length > 0`));
  console.log("new since the last visit: marked until the window closes");

  // A window at its narrowest (dragged by its right edge): the pages move under the text and the three fields still fit.
  const [ex, ey] = await center(`${W} .os-resize[data-edge="e"]`);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: ex, y: ey });
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: ex, y: ey, button: "left", clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: ex - 600, y: ey, button: "left" });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: ex - 600, y: ey, button: "left", clickCount: 1 });
  await sleep(300);
  const narrow = await evaluate(`(() => { const box = s => document.querySelector('${W}' + s).getBoundingClientRect(), w = box(''), l = document.querySelector('${W} .cl'), row = [...l.querySelectorAll('.cl-row')].find(r => r.querySelector('.cl-more-button')); return { width: Math.round(w.width), fields: box(' .ui-select').right <= w.right, sideways: l.scrollWidth > l.clientWidth, title: getComputedStyle(document.querySelector('${W} .os-title')).display, under: row.querySelector('.cl-pages').getBoundingClientRect().top >= row.querySelector('.cl-text').getBoundingClientRect().bottom }; })()`);
  assert.deepEqual(narrow, { width: 560, fields: true, sideways: false, title: "none", under: true }, "nothing spills sideways at the narrowest");
  await shot("changelog-narrow");
  // And dark.
  await evaluate("document.documentElement.setAttribute('data-dark', '')");
  await sleep(200);
  await shot("changelog-dark");
  await evaluate("document.documentElement.removeAttribute('data-dark')");

  // ---- The dock icon's right-click menu: only while the window is open, and it stays open ----
  const menu = () => evaluate("(() => { const m = document.querySelector('#os-dock-menu'); return m.matches(':popover-open') ? [...m.querySelectorAll('[role=menuitem]')].map(i => i.textContent.trim()) : null; })()");
  const rightClick = async id => { await click(...await center(`#os-dock-${id}`), { button: "right" }); await sleep(250); };
  await rightClick("pages");
  assert.equal(await menu(), null, "an app with no window has no menu");
  await rightClick("changelog");
  assert.deepEqual(await menu(), ["Close"], "open after the button is up again");
  await shot("dock-menu");
  await key("Escape", "Escape", 27);
  assert.equal(await menu(), null, "Escape closes it");
  await rightClick("changelog");
  await click(20, 20);
  assert.equal(await menu(), null, "so does a press elsewhere");
  await rightClick("changelog");
  await click(...await center("#os-dock-menu [data-action=close]"));
  await until("Close closes the window", () => evaluate(`!document.querySelector('${W}')`));
  assert.equal(await menu(), null);
  assert.equal(await evaluate("Boolean(document.querySelector('.os-dock-count, #os-dock-windows'))"), false, "no count and no list of windows");
  await openApp();
  console.log("dock menu: only for an open window");

  // ---- Closing the window takes its menus along ----
  await evaluate(`document.querySelector('${W} .cl-more-button').scrollIntoView({ block: 'center' })`);
  await sleep(200);
  await click(...await center(`${W} .cl-more-button`));
  await until("the card opens", () => evaluate("Boolean(document.querySelector('.cl-more:popover-open'))"));
  await key("w", "KeyW", 87, 4);
  await until("Command-W closes it", () => evaluate(`!document.querySelector('${W}')`));
  assert.deepEqual(await evaluate("['.cl-more', '#cl-log-calendar', '#select-options-cl-page'].filter(s => document.querySelector(s))"), [], "nothing of it is left on the page");
  console.log("closing: nothing left behind");
  assert.deepEqual(await evaluate("window.__errors"), [], "no page threw");
  console.log("PASS the product change log in a browser");
} finally {
  await chrome?.stop();
  await server.stop();
  await rm(root, { recursive: true, force: true });
}
