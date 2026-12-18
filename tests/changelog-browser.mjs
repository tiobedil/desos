// The Product change log app and a canvas opened in a new tab, in a headless browser against a throwaway project:
// node tests/changelog-browser.mjs [--shots <folder>]
// Needs Chrome, Chromium or the Playwright cache. Starts its own small server on a free port and stops it again.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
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
await writeFile(path.join(root, "dev/canvas/pages.js"), `export const pages = [${page("home", "production", "Home")}, ${page("login", "production", "Login")}, ${page("quiet", "production", "Quiet")}, ${page("lab", "prototype", "Lab")}];\n`);
await writeFile(path.join(root, "dev/canvas/states/login/empty.mjs"), "export default { title: 'Empty', steps: [] };\n");
const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: root, stdio: "pipe" });
git("init", "-q"); git("add", "-A"); git("commit", "-qm", "first");

// What an agent writes, straight into the project's file (the browser only reads it).
const doc = await openCanvas({ root, scan: false });
const add = async (scopes, type, text, day, extra = {}) => (await doc.apply([{ command: "productChangelog.add", scopes, type, text, day, ...extra }])).results[0];
await add(["global"], "improved", "Everything loads faster.", "2026-12-17");
await add(["home", "login"], "new", "Sign in now remembers you.", "2026-12-17");
await add(["home"], "fixed", "The sign in button no longer jumps.", "2026-12-17");
await add(["home"], "fixed", "Sign in errors read clearly.", "2026-12-10");
await add(["home"], "improved", "The header is calmer.", "2026-11-03");
await add(["login/empty"], "new", "The empty form shows a hint.", "2026-12-12");
for (let n = 1; n <= 60; n++) await add(["lab"], "improved", `Filler change ${n} for scrolling${n === 60 ? " zzq" : ""}.`, "2026-12-20");
await add(["page:gone"], "improved", "The old page looked better.", "2026-10-01", { title: "Old pricing" });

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
  const click = async (x, y, { count = 1 } = {}) => {
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    for (let i = 1; i <= count; i++) { await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: i }); await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: i }); }
  };

  // ---- A canvas opened in a new tab keeps a Back button: the home screen is the entry before it ----
  await send("Page.navigate", { url: `${server.url}/desos/?then=${encodeURIComponent(`/desos/?canvas=${canvas.id}`)}` });
  await until("the editor is ready", () => evaluate("document.body.hasAttribute('data-ready') && location.search.includes('canvas=')"));
  const history = await send("Page.getNavigationHistory");
  history.entries = history.entries.filter(entry => entry.url !== "about:blank");
  assert.equal(history.entries.length, 2, "the new tab has two history entries");
  assert.equal(new URL(history.entries[0].url).pathname + new URL(history.entries[0].url).search, "/desos/", "the first is the home screen, with no leftover address");
  assert.ok(new URL(history.entries[1].url).search.startsWith(`?canvas=${canvas.id}`), "the second is the canvas");
  await send("Page.navigateToHistoryEntry", { entryId: history.entries[0].id });
  await until("Back lands on the home screen", () => evaluate("document.body.hasAttribute('data-ready') && !location.search"));
  // An address that is not a canvas of this site is ignored.
  await send("Page.navigate", { url: `${server.url}/desos/?then=${encodeURIComponent("https://example.com/")}` });
  await until("a foreign address stays home", () => evaluate("document.body.hasAttribute('data-ready')"));
  assert.ok(new URL(await evaluate("location.href")).hostname.endsWith("localhost"), "it never leaves the site");
  console.log("a canvas in a new tab: home first, the canvas second, so Back works");

  // ---- The app: the dock, the list ----
  await send("Page.navigate", { url: `${server.url}/desos/` });
  await until("the home screen is ready", () => evaluate("document.body.hasAttribute('data-ready')"));
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.os-dock-app')].map(b => b.getAttribute('aria-label'))"), ["Canvas", "Page Manager", "Product change log", "Settings"], "the new app sits right of the Page Manager");
  const tone = await evaluate("getComputedStyle(document.querySelector('.os-dock-icon[data-app=changelog]')).getPropertyValue('--tone').trim()");
  assert.match(tone, /^oklch\(0\.62 0\.15 160\)$|var\(--os-emerald\)/, `the icon is emerald: ${tone}`);
  await click(...await center("#os-dock-changelog"));
  const W = "#os-window-changelog";
  await until("the list loads", () => evaluate(`document.querySelectorAll('${W} .fm-entry').length > 0`));
  const names = () => evaluate(`[...document.querySelectorAll('${W} .fm-entry')].map(e => e.querySelector('.fm-name, .fm-title')?.textContent.trim() + ' | ' + (e.querySelector('.fm-meta')?.textContent.trim() ?? ''))`);
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('${W} .fm-space')].map(b => b.querySelector('span').textContent)`), ["Global", "Production", "Prototypes", "Deleted pages"], "Global first, Deleted pages last");
  assert.equal(await evaluate(`Boolean(document.querySelector('${W} .fm-new-folder:not([hidden])'))`), false, "no folder can be made here");
  const rows = await names();
  assert.deepEqual(rows, ["Home | 4 changes · latest 17 Dec 2026", "Login | 1 change · latest 17 Dec 2026", "Quiet | No changes yet"], "pages show how much they have, empty ones too");
  assert.match(await evaluate(`document.querySelector('${W} .fm-notice .fm-notice-text').textContent`), /1 commit is not in the change log yet/);
  assert.equal(await evaluate(`document.querySelector('${W} .fm-notice button').textContent`), "Copy prompt", "the notice has a Copy prompt button at its right");
  await evaluate(`window.__copied = null; navigator.clipboard.writeText = async text => { window.__copied = text; }; 1`);
  await evaluate(`document.querySelector('${W} .fm-notice button').click()`);
  const prompt = await evaluate("window.__copied");
  assert.match(prompt, /npx desos skill product-changelog/); assert.match(prompt, /behind: 0/);
  await shot("changelog-list");
  // Global and Deleted pages.
  await click(...await center(`${W} .fm-space[data-space="global"]`));
  await until("the global list", async () => (await names()).length === 1);
  assert.deepEqual(await names(), ["Global | 1 change · latest 17 Dec 2026"]);
  await click(...await center(`${W} .fm-space[data-space="deleted"]`));
  await until("the deleted list", async () => (await names()).join().includes("Old pricing"));
  assert.deepEqual(await names(), ["Old pricing | 1 change · latest 1 Oct 2026"], "a removed page keeps its change log, with the title it had");
  await click(...await center(`${W} .fm-space[data-space="production"]`));
  await until("production again", async () => (await names())[0]?.startsWith("Home"));

  // ---- A change log opens in a window of its own ----
  const entry = text => `Array.from(document.querySelectorAll('${W} .fm-entry')).find(e => e.textContent.includes(${JSON.stringify(text)}))`;
  await click(...await evaluate(`(() => { const r = ${entry("Home")}.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`), { count: 2 });
  const L = '[id="os-window-log:page:home"]';
  await until("the Home change log opens", () => evaluate(`Boolean(document.querySelector('${L} .cl-day'))`));
  assert.equal(await evaluate(`document.querySelectorAll('.os-window').length`), 2, "a window of its own, beside the app");
  const days = () => evaluate(`[...document.querySelectorAll('${L} .cl-day')].map(b => b.dataset.day + (b.hasAttribute('data-current') ? '*' : ''))`);
  assert.deepEqual(await days(), ["2026-12-17*", "2026-12-10", "2026-11-03"], "newest day first, and it is the one shown");
  assert.equal(await evaluate(`document.querySelector('${L} .cl-day-section h3').textContent`), "Thursday, 17 December 2026");
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('${L} .changelog-group h4')].map(h => h.textContent)`), ["Feature", "Fixed"], "the changes are grouped by type, like the desOS change log");
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('${L} .cl-day')].map(b => b.querySelector('.fm-space-count').textContent)`), ["2", "1", "1"]);
  assert.equal(await evaluate(`Boolean(document.querySelector('${L} .cl-day .ui-icon'))`), false, "a day has no icon");
  await shot("changelog-viewer");
  // A day is picked by a click; the day search narrows the list.
  await click(...await center(`${L} .cl-day[data-day="2026-11-03"]`));
  assert.equal(await evaluate(`document.querySelector('${L} .cl-day-section h3').textContent`), "Tuesday, 3 November 2026");
  await click(...await center(`${L} .fm-sidebar input`));
  await type("dec");
  assert.deepEqual(await days(), ["2026-12-17*", "2026-12-10"], "the day search keeps matching days, and the open one (3 Nov) is gone, so the topmost opens");
  await key("Escape", "Escape", 27);
  assert.equal((await days()).length, 3, "Escape clears the day search");

  // ---- Find: a count, and Next and Previous across days ----
  assert.equal(await evaluate(`document.querySelector('${L} .cl-steps').hidden`), true, "no count or arrows before something is typed");
  await click(...await center(`${L} .cl-toolbar input`));
  await type("sign in");
  const found = () => evaluate(`document.querySelector('${L} .cl-count').textContent`);
  assert.equal(await found(), "1/3", "every place the words occur is counted, across all days");
  assert.equal(await evaluate(`document.querySelector('${L} .cl-day[data-current]').dataset.day`), "2026-12-17", "it starts at the day on screen or the next one with a result... and shows the first result");
  assert.equal(await evaluate(`document.querySelectorAll('${L} mark[data-mark="current"]').length`), 1, "one place is the current one");
  await key("Enter", "Enter", 13);
  assert.equal(await found(), "2/3");
  await key("Enter", "Enter", 13);
  assert.equal(await found(), "3/3");
  assert.equal(await evaluate(`document.querySelector('${L} .cl-day[data-current]').dataset.day`), "2026-12-10", "Next goes on to an older day");
  await key("Enter", "Enter", 13);
  assert.equal(await found(), "1/3", "and starts again after the last");
  await key("Enter", "Enter", 13, 8);
  assert.equal(await found(), "3/3", "Shift+Enter goes back");
  await click(...await center(`${L} .cl-step:last-child`));
  assert.equal(await found(), "1/3", "the buttons do the same");
  // The day search narrows the find too: only the days left are searched, the topmost opens, and none left means an empty view.
  await click(...await center(`${L} .fm-sidebar input`));
  await type("10");
  assert.deepEqual(await days(), ["2026-12-10*"], "only the matching day is listed, and it is open");
  assert.equal(await found(), "1/1", "the find counts only inside the days left");
  assert.equal(await evaluate(`document.querySelector('${L} .cl-day-section h3').textContent`), "Thursday, 10 December 2026".replace("Thursday", "Thursday"));
  await key("Escape", "Escape", 27);
  assert.equal(await found(), "3/3", "clearing the day search brings every day back into the find, staying on the open day");
  await type("zzz");
  assert.deepEqual(await days(), [], "no day fits");
  assert.equal(await evaluate(`Boolean(document.querySelector('${L} .cl-day-section'))`), false, "so the view is empty");
  assert.equal(await found(), "0/0");
  await key("Escape", "Escape", 27);
  assert.equal(await found(), "1/3");
  await evaluate(`(() => { const input = document.querySelector('${L} .cl-toolbar input'); input.focus(); input.setSelectionRange(input.value.length, input.value.length); })()`);
  // Stepping never slides the window's own content: the body keeps its place under the title bar.
  assert.deepEqual(await evaluate(`(() => { const body = document.querySelector('${L} .os-body') ?? document.querySelector('${L}').querySelector('.os-body'); return [body.scrollTop, document.querySelector('${L}').scrollTop, document.scrollingElement.scrollTop]; })()`), [0, 0, 0], "no ancestor of the change log scrolled");
  const look = await evaluate(`(() => { const mark = getComputedStyle(document.querySelector('${L} mark[data-mark=current]')), accent = getComputedStyle(document.documentElement).getPropertyValue('--canvas-accent').trim(), h3 = getComputedStyle(document.querySelector('${L} .cl-day-section time')); return { markBg: mark.backgroundColor, accent, weight: h3.fontWeight, color: h3.color }; })()`);
  assert.equal(look.weight, "600", "the day heading has the weight of a version in the desOS change log");
  assert.equal(look.color, await evaluate("getComputedStyle(document.querySelector('.cl-day-section h3')).color"), "and its text colour");
  assert.notEqual(look.markBg, "rgba(0, 0, 0, 0)", "the current result is filled");
  await shot("changelog-find");
  await type("zzz");
  assert.equal(await found(), "0/0");
  assert.equal(await evaluate(`document.querySelector('${L} .cl-step').disabled`), true, "nothing to step through");
  await key("Escape", "Escape", 27);
  assert.equal(await evaluate(`document.querySelector('${L} .cl-steps').hidden`), true, "Escape clears the find bar and hides the count and arrows");

  // ---- Empty states, states, and a window that is not the same twice ----
  await click(...await center("#os-dock-changelog"));
  await click(...await evaluate(`(() => { const r = ${entry("Quiet")}.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`), { count: 2 });
  await until("the Quiet change log opens", () => evaluate(`Boolean(document.querySelector('[id="os-window-log:page:quiet"] .cl-empty'))`));
  assert.match(await evaluate(`document.querySelector('[id="os-window-log:page:quiet"] .cl-empty').textContent`), /No changes yet/, "a page with nothing yet says so");
  await click(...await center("#os-dock-changelog"));
  await click(...await evaluate(`(() => { const r = ${entry("Home")}.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`), { count: 2 });
  await until("still one window for Home", () => evaluate("document.querySelectorAll('.os-window').length === 3"));
  // What an agent writes while the window is open shows by itself.
  await add(["home"], "faster", "Pages open at once.", "2026-12-18");
  await until("the new day shows in the open window", async () => (await days())[0]?.startsWith("2026-12-18"), 9000);
  assert.deepEqual(await days(), ["2026-12-18", "2026-12-17*", "2026-12-10", "2026-11-03"], "the newest day is first, and the day being read stays open");
  // A result far down a long day scrolls only the change log itself, never the window around it (it used to slide up under the title bar).
  await click(...await center("#os-dock-changelog"));
  await click(...await center(`${W} .fm-space[data-space="prototype"]`));
  await until("the prototype list", async () => (await names()).some(name => name.startsWith("Lab")));
  await click(...await evaluate(`(() => { const r = ${entry("Lab")}.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`), { count: 2 });
  const T = '[id="os-window-log:page:lab"]';
  await until("the Lab change log opens", () => evaluate(`Boolean(document.querySelector('${T} .cl-day'))`));
  await click(...await center(`${T} .cl-toolbar input`));
  await type("zzq");
  await until("the result is in view", () => evaluate(`(() => { const m = document.querySelector('${T} mark[data-mark=current]'), c = document.querySelector('${T} .cl-content'); if (!m) return false; const a = m.getBoundingClientRect(), b = c.getBoundingClientRect(); return c.scrollTop > 0 && a.top >= b.top && a.bottom <= b.bottom; })()`));
  assert.deepEqual(await evaluate(`[document.querySelector('${T} .os-body').scrollTop, document.querySelector('${T}').scrollTop, document.scrollingElement.scrollTop]`), [0, 0, 0], "the window around the change log did not move");
  assert.deepEqual(await box(`${T} .os-titlebar`).then(b => b.y >= 0), true);
  await click(...await center(`${T} .os-close`)).catch(() => {});
  await evaluate(`document.querySelector('${T} .os-close')?.click()`);
  await until("it closes", () => evaluate(`!document.querySelector('${T}')`));
  // A reload opens the change logs that were open again, in the same place; closing one forgets it.
  const framesBefore = await evaluate(`[...document.querySelectorAll('.os-window:not([data-closing])')].map(w => w.id + '@' + w.style.transform)`);
  await send("Page.reload");
  await until("the windows come back", () => evaluate(`document.querySelectorAll('.os-window:not([data-closing])').length === 3 && Boolean(document.querySelector('[id="os-window-log:page:home"] .cl-day'))`));
  assert.deepEqual((await evaluate(`[...document.querySelectorAll('.os-window:not([data-closing])')].map(w => w.id + '@' + w.style.transform)`)).sort(), framesBefore.sort(), "the same windows, in the same places");
  await evaluate(`document.querySelector('[id="os-window-log:page:quiet"] .os-close').click()`);
  await until("it closes", () => evaluate(`!document.querySelector('[id="os-window-log:page:quiet"]')`));
  await send("Page.reload");
  await until("two windows after a reload", () => evaluate("document.querySelectorAll('.os-window').length === 2"));
  assert.equal(await evaluate(`Boolean(document.querySelector('[id="os-window-log:page:quiet"]'))`), false, "a closed change log stays closed");
  assert.deepEqual(await evaluate("window.__errors"), [], "no page threw");
  console.log("PASS the product change log in a browser");
} finally {
  await chrome?.stop();
  await server.stop();
  await rm(root, { recursive: true, force: true });
}
