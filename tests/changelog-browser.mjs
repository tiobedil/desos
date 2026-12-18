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
await add(["extra"], "new", "Extra shows up.", "2026-12-14");
await add(["extra"], "fixed", "Extra lines up.", "2026-12-14");
await add(["login/empty"], "new", "The empty form shows a hint.", "2026-12-12");
for (let n = 1; n <= 60; n++) await add(["lab"], "improved", `Filler change ${n} for scrolling${n === 60 ? " zzq" : ""}.`, "2026-12-15");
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

  // ---- The app: the dock, the list ----
  await send("Page.navigate", { url: `${server.url}/desos/` });
  await until("the home screen is ready", () => evaluate("document.body.hasAttribute('data-ready')"));
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.os-dock-app')].map(b => b.getAttribute('aria-label'))"), ["Canvas", "Page Manager", "Product change log", "Settings"], "the new app sits right of the Page Manager");
  const tone = await evaluate("getComputedStyle(document.querySelector('.os-dock-icon[data-app=changelog]')).getPropertyValue('--tone').trim()");
  assert.match(tone, /^oklch\(0\.62 0\.15 160\)$|var\(--os-emerald\)/, `the icon is emerald: ${tone}`);
  await click(...await center("#os-dock-changelog"));
  const W = "#os-window-changelog";
  assert.equal(await evaluate("document.querySelector('#os-dock-changelog').hasAttribute('data-running')"), true, "the dock icon shows the app is open");
  await until("the list loads", () => evaluate(`document.querySelectorAll('${W} .fm-entry').length > 0`));
  const names = () => evaluate(`[...document.querySelectorAll('${W} .fm-entry')].map(e => e.querySelector('.fm-name, .fm-title')?.textContent.trim() + ' | ' + (e.querySelector('.fm-meta')?.textContent.trim() ?? ''))`);
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('${W} .fm-space')].map(b => b.querySelector('span').textContent)`), ["Global", "Production", "Prototypes", "Deleted pages"], "Global first, Deleted pages last");
  assert.equal(await evaluate(`Boolean(document.querySelector('${W} .fm-new-folder:not([hidden])'))`), false, "no folder can be made here");
  const rows = await names();
  assert.deepEqual(rows, ["Busy | 2 changes", "Hush | ", "Home | 4 changes · latest 17 Dec 2026", "Login | 1 change · latest 17 Dec 2026", "Quiet | "], "a folder adds up the changes inside it (folders within folders too), pages show their own, and empty ones stay blank");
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
  await until("production again", async () => (await names())[0]?.startsWith("Busy"));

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
  // A day is picked by a click; the date field narrows the list to a day or a range.
  await click(...await center(`${L} .cl-day[data-day="2026-11-03"]`));
  assert.equal(await evaluate(`document.querySelector('${L} .cl-day-section h3').textContent`), "Tuesday, 3 November 2026");
  const CAL = "#cl-page-home-calendar";
  const calendar = async () => { if (!await evaluate(`document.querySelector('${CAL}').matches(':popover-open')`)) await click(...await center(`${L} .cl-range-button`)); await until("the calendar opens", () => evaluate(`document.querySelector('${CAL}').matches(':popover-open')`)); };
  const cell = day => center(`${CAL} .cl-cell[data-day="${day}"]`);
  const range = () => evaluate(`document.querySelector('${L} .cl-range-text').textContent`);
  assert.equal(await range(), "All days");
  await calendar();
  assert.equal(await evaluate(`document.querySelector('${CAL} .cl-month-title').textContent`), "December 2026", "it opens on the latest month that has changes");
  assert.equal(await evaluate(`[...document.querySelectorAll('${CAL} .cl-calendar-foot button')].find(b => b.textContent === 'All days').disabled`), true, "All days does nothing while every day is shown, so it is off");
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('${CAL} .cl-cell[data-changes]')].map(c => c.dataset.day)`), ["2026-12-10", "2026-12-17"], "a dot marks the days that have changes");
  await shot("changelog-calendar");
  // A window low on the screen: the calendar opens above its field instead of running off the bottom.
  // The calendar fades out when it goes (it used to vanish at once), and a press on its field while it is open closes it for good.
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  const rect = await evaluate(`(() => { const r = document.querySelector('${CAL}').getBoundingClientRect(); return [r.left, r.right]; })()`);
  await click(rect[1] + 40, 60);
  await until("the calendar closes", () => evaluate(`!document.querySelector('${CAL}').matches(':popover-open')`));
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('${CAL}')).transitionProperty.includes('opacity')`), true, "the calendar has a fade");
  await sleep(300);
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  // A window that starts to move takes the calendar with it: it closes at once.
  await calendar();
  const [bx, by] = await evaluate(`(() => { const r = document.querySelector('${L} .cl-toolbar').getBoundingClientRect(); const t = document.querySelector('[id="os-window-log:page:home"] .os-title').getBoundingClientRect(); return [t.right + 120, t.y + t.height / 2]; })()`);
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: bx, y: by, button: "left", clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: bx + 3, y: by + 20, button: "left" });
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: bx + 6, y: by + 40, button: "left" });
  assert.equal(await evaluate(`document.querySelector('${CAL}').matches(':popover-open')`), false, "the calendar closes as the window moves");
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: bx + 6, y: by + 40, button: "left", clickCount: 1 });
  await calendar();
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 560, deviceScaleFactor: 1, mobile: false });
  await sleep(200);
  await evaluate(`(() => { const w = document.querySelector('${L}'); w.style.transform = 'translate(334px, 250px)'; })()`);
  await evaluate(`document.querySelector('${CAL}').hidePopover()`);
  await calendar();
  const low = await evaluate(`(() => { const r = document.querySelector('${CAL}').getBoundingClientRect(); return [r.top, r.bottom, innerHeight]; })()`);
  assert.ok(low[0] >= 0 && low[1] <= low[2], `the calendar stays inside the window: ${low}`);
  await evaluate(`document.querySelector('${CAL}').hidePopover()`);
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await sleep(200);
  await calendar();
  await click(...await cell("2026-12-10"));
  assert.equal(await range(), "10 Dec 2026", "one click: that day alone");
  await click(...await cell("2026-12-17"));
  assert.equal(await range(), "10 Dec – 17 Dec 2026", "a second click: the range");
  assert.equal(await evaluate(`[...document.querySelectorAll('${CAL} .cl-calendar-foot button')].find(b => b.textContent === 'All days').disabled`), false, "and All days is on");
  assert.equal(await evaluate(`document.querySelector('${L} .cl-range-button').dataset.tooltip`), "10 Dec 2026 – 17 Dec 2026", "hovering the field says the whole range");
  assert.deepEqual(await days(), ["2026-12-17", "2026-12-10*"], "the range narrows the list; the first click already left 3 Nov out, so 10 Dec opened and stays open");
  assert.equal(await evaluate(`document.querySelectorAll('${CAL} .cl-cell[data-inside]').length`), 8, "the days between are tinted");
  // One band along a row: no gap between neighbours, 4 px between rows, and only the ends of a row are rounded.
  const cellLook = day => evaluate(`(() => { const c = document.querySelector('${CAL} [data-day="${day}"]'), r = c.getBoundingClientRect(), s = getComputedStyle(c); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, radii: [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius].map(Number.parseFloat) }; })()`);
  const [d11, d12, d13, d14] = await Promise.all(["2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14"].map(cellLook));
  assert.equal(d11.right, d12.left, "neighbours touch"); assert.equal(d12.right, d13.left);
  assert.equal(d14.top - d13.bottom, 4, "rows are 4 px apart");
  assert.deepEqual([d11.radii, d12.radii], [[0, 0, 0, 0], [0, 0, 0, 0]], "a day in the middle of a row is square");
  assert.ok(d13.radii[0] === 0 && d13.radii[3] === 0 && d13.radii[1] > 0 && d13.radii[2] > 0, `the last day of a row is rounded on its right only: ${d13.radii}`);
  assert.ok(d14.radii[1] === 0 && d14.radii[2] === 0 && d14.radii[0] > 0 && d14.radii[3] > 0, `the first day of the next row is rounded on its left only: ${d14.radii}`);
  const endRadii = await evaluate(`["2026-12-10", "2026-12-17"].map(day => { const s = getComputedStyle(document.querySelector('${CAL} [data-day="' + day + '"]'), '::after'); return [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius].map(Number.parseFloat); })`);
  assert.ok(endRadii.flat().every(radius => radius === d13.radii[1] && radius > 0), `the first and last day are rounded all round by the same radius: ${JSON.stringify(endRadii)}`);
  await shot("changelog-range");
  await click(...await evaluate(`(() => { const r = document.querySelector('${L} .cl-range .ui-input-clear').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`));
  assert.equal(await range(), "All days", "the clear button shows every day");
  assert.equal((await days()).length, 3);
  // Nothing before the first day that has changes, nothing after today, and no month outside them.
  await calendar();
  assert.equal(await evaluate(`document.querySelector('${CAL} .cl-cell[data-day="2026-12-01"]').disabled`), false, "a day in the month of the first change can be chosen");
  await evaluate(`document.querySelector('${CAL} .cl-month-step[aria-label="Previous month"]').click()`);
  assert.equal(await evaluate(`document.querySelector('${CAL} .cl-month-title').textContent`), "November 2026");
  assert.equal(await evaluate(`document.querySelector('${CAL} .cl-month-step[aria-label="Previous month"]').disabled`), true, "no month before the first change (3 Nov)");
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('${CAL} .cl-cell')].filter(c => !c.disabled).map(c => c.dataset.day).slice(0, 2)`), ["2026-11-03", "2026-11-04"], "days before the first change are off");
  assert.equal(await evaluate(`document.querySelector('${CAL} .cl-cell[data-day="2026-11-02"]').disabled`), true);
  await evaluate(`for (let n = 0; n < 40; n++) document.querySelector('${CAL} .cl-month-step[aria-label="Next month"]').click()`);
  const todayMonth = await evaluate(`document.querySelector('${CAL} .cl-month-title').textContent`);
  assert.equal(todayMonth, await evaluate(`new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })`), "the last month is today's");
  assert.equal(await evaluate(`document.querySelector('${CAL} .cl-month-step[aria-label="Next month"]').disabled`), true, "no month after today's");
  assert.equal(await evaluate(`(() => { const now = new Date(), p = n => String(n).padStart(2, '0'), today = now.getFullYear() + '-' + p(now.getMonth() + 1) + '-' + p(now.getDate()); const cells = [...document.querySelectorAll('${CAL} .cl-cell')]; return cells.filter(c => c.dataset.day > today).every(c => c.disabled) && cells.filter(c => c.dataset.day <= today).every(c => !c.disabled); })()`), true, "days after today are off");
  await key("Escape", "Escape", 27);
  // The arrow keys move through the calendar.
  await calendar();
  await evaluate(`document.querySelector('${CAL} [data-day="2026-12-10"]').focus()`);
  await key("ArrowDown", "ArrowDown", 40);
  assert.equal(await evaluate(`document.activeElement.dataset.day`), "2026-12-17", "Down is a week later");
  await key("ArrowRight", "ArrowRight", 39); await key("ArrowUp", "ArrowUp", 38);
  assert.equal(await evaluate(`document.activeElement.dataset.day`), "2026-12-11", "Right is a day later, Up a week earlier");
  await key("PageUp", "PageUp", 33);
  assert.equal(await evaluate(`document.querySelector('${CAL} .cl-month-title').textContent`), "November 2026", "Page Up goes back a month");
  await key("PageUp", "PageUp", 33);
  assert.equal(await evaluate(`document.activeElement.dataset.day`), "2026-11-03", "and never before the first change");
  await key("Escape", "Escape", 27);
  assert.equal(await evaluate(`document.querySelector('${CAL}').matches(':popover-open')`), false, "Escape closes the calendar");
  await click(...await evaluate(`(() => { const r = document.querySelector('${L} .cl-range .ui-input-clear').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`));
  assert.equal(await range(), "All days");

  // ---- Find: a count, and Next and Previous across days ----
  await click(...await center(`${L} .cl-day[data-day="2026-12-17"]`));
  assert.equal(await evaluate(`document.querySelector('${L} .cl-steps').hidden`), true, "no count or arrows before something is typed");
  await click(...await center(`${L} .cl-toolbar input`));
  await type("sign in");
  const found = () => evaluate(`document.querySelector('${L} .cl-count').textContent`);
  assert.equal(await found(), "1/3", "every place the words occur is counted, across all days");
  assert.equal(await evaluate(`document.querySelector('${L} .cl-day[data-current]').dataset.day`), "2026-12-17", "it starts at the day on screen or the next one with a result... and shows the first result");
  assert.equal(await evaluate(`document.querySelectorAll('${L} mark[data-mark="current"]').length`), 1, "one place is the current one");
  assert.deepEqual(await days(), ["2026-12-17*", "2026-12-10"], "only the days that contain the words stay on the left");
  await click(...await center(`${L} .cl-day[data-day="2026-12-10"]`));
  assert.equal(await found(), "3/3", "a day picked on the left selects its first result");
  await click(...await center(`${L} .cl-day[data-day="2026-12-17"]`));
  assert.equal(await found(), "1/3", "and back");
  await click(...await center(`${L} .cl-toolbar input`));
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
  // The date field narrows the find too: only the days left are searched, the topmost opens, and none left means an empty view.
  const clearRange = async () => click(...await evaluate(`(() => { const r = document.querySelector('${L} .cl-range .ui-input-clear').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`));
  await calendar();
  await click(...await cell("2026-12-10"));
  assert.deepEqual(await days(), ["2026-12-10*"], "only the chosen day is listed, and it is open");
  assert.equal(await found(), "1/1", "the find counts only inside the days left");
  await clearRange();
  assert.equal(await found(), "3/3", "clearing the range brings every day back into the find, staying on the open day");
  await calendar();
  await click(...await cell("2026-12-11"));
  assert.deepEqual(await days(), [], "no day fits");
  assert.equal(await evaluate(`Boolean(document.querySelector('${L} .cl-day-section'))`), false, "so the view is empty");
  assert.equal(await found(), "0/0");
  await clearRange();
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
  // A state's window names its page first.
  await evaluate(`window.__open = (name) => document.querySelector('#os-window-changelog .fm-entry[data-id="item:states:login/empty"]')`);
  await until("the Login page unfolds", () => evaluate(`(() => { const e = [...document.querySelectorAll('#os-window-changelog .fm-entry')].find(x => x.dataset.id === 'item:login'); e?.querySelector('.fm-twisty')?.click(); return Boolean(window.__open()); })()`));
  await evaluate(`window.__open().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
  await until("the state window opens", () => evaluate(`Boolean(document.querySelector('[id="os-window-log:state:login/empty"]'))`));
  assert.equal(await evaluate(`document.querySelector('[id="os-window-log:state:login/empty"] .os-title').textContent`), "Login / EmptyChange log", "a state's title has its page first");
  await evaluate(`document.querySelector('[id="os-window-log:state:login/empty"] .os-close').click()`);
  await until("the state window closes", () => evaluate(`!document.querySelector('[id="os-window-log:state:login/empty"]:not([data-closing])')`));
  const Q = '[id="os-window-log:page:quiet"]';
  assert.equal(await evaluate(`document.querySelector('${Q} .os-title').textContent`), "QuietChange log", "the title: what it is of, then Change log");
  await writeFile(path.join(root, "dev/canvas/pages.js"), (await readFile(path.join(root, "dev/canvas/pages.js"), "utf8")).replace("title: 'Quiet'", "title: 'Hush'"));
  await until("the window title follows the rename", () => evaluate(`document.querySelector('${Q} .os-title').textContent === 'HushChange log'`), 9000);
  assert.deepEqual(await evaluate(`[document.querySelector('${Q} .cl-toolbar input').disabled, document.querySelector('${Q} .cl-range-button').disabled]`), [true, true], "with nothing written, the find and the days are off");
  assert.deepEqual(await evaluate(`[document.querySelector('${L} .cl-toolbar input').disabled, document.querySelector('${L} .cl-range-button').disabled]`), [false, false], "and on where there is something");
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
  // ---- The dock icon with several windows: a count, a list on hover, Command-W, and the right-click menu ----
  const open = () => evaluate("[...document.querySelectorAll('.os-window:not([data-closing])')].map(w => w.dataset.app)");
  const frontApp = () => evaluate("document.querySelector('.os-window[data-focused]')?.dataset.app ?? null");
  const dockBadge = id => evaluate(`(() => { const b = document.querySelector('#os-dock-${id} .os-dock-count'); return b.hidden ? null : b.textContent; })()`);
  const menuOf = selector => evaluate(`(() => { const m = document.querySelector(${JSON.stringify(selector)}); return m?.matches(':popover-open') ? [...m.querySelectorAll('[role=menuitem]')].map(i => i.textContent.trim()) : null; })()`);
  assert.equal(await dockBadge("changelog"), "2", "two windows of the app show a count on its icon");
  assert.equal(await dockBadge("settings"), null, "an icon with no window has none");
  assert.equal(await evaluate("document.querySelector('#os-dock-changelog').getAttribute('aria-label')"), "Product change log, 2 windows", "and its name says so");
  await click(...await center("#os-dock-settings"));
  await until("Settings opens", () => evaluate("Boolean(document.querySelector('#os-window-settings'))"));
  assert.equal(await dockBadge("settings"), null, "one window shows no count");
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
  const [ix, iy] = await center("#os-dock-changelog");
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: ix, y: iy });
  await until("hovering the icon lists its windows", async () => (await menuOf("#os-dock-windows"))?.length === 2);
  assert.deepEqual((await menuOf("#os-dock-windows")).sort(), ["Home", "Product change log"], "one row per window: a change log by what it is of, without \"Change log\" after it");
  assert.equal(await evaluate("document.querySelector('#os-dock-windows').getBoundingClientRect().bottom <= document.querySelector('#os-dock-changelog').getBoundingClientRect().top"), true, "the list opens above the icon");
  await shot("dock-window-list");
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: ix, y: iy - 50 });
  await sleep(60);
  assert.equal(await evaluate("document.querySelector('#os-dock-windows').matches(':popover-open')"), true, "moving from the icon up into the list keeps it open");
  const listOpen = () => evaluate("document.querySelector('#os-dock-windows').matches(':popover-open')");
  const hoverIcon = async () => { await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 }); await sleep(800); await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: ix, y: iy }); };
  // Leaving the list towards the dock closes it at once, and the icon it lands on does not open it again.
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: ix, y: iy });
  await sleep(60);
  assert.equal(await listOpen(), false, "leaving the list towards the dock closes it at once");
  await sleep(400);
  assert.equal(await listOpen(), false, "and landing on the icon does not flash it open again");
  await until("but a pause on the icon opens it again", listOpen, 2000);
  await hoverIcon();
  await until("after leaving the icon, hovering opens it again", listOpen);
  // Moving straight to another icon closes the list at once.
  const [sx, sy] = await center("#os-dock-settings");
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: sx, y: sy });
  await sleep(60);
  assert.equal(await listOpen(), false, "moving to another icon closes the list at once");
  await hoverIcon();
  await until("and the icon opens it again", listOpen);
  // A tall list is capped and scrolls.
  const tall = await evaluate("(() => { const l = document.querySelector('#os-dock-windows'); for (let i = 0; i < 10; i++) l.append(l.firstElementChild.cloneNode(true)); const r = l.getBoundingClientRect(); return [Math.round(r.height), l.scrollHeight > l.clientHeight]; })()");
  assert.ok(tall[0] <= 240 && tall[1], `a long list is capped and scrolls: ${JSON.stringify(tall)}`);
  await shot("dock-window-list-tall");
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
  await until("the list closes when the pointer is away", async () => !(await listOpen()));
  await hoverIcon();
  await until("and opens again, with its own rows", listOpen);
  // While the right-click menu is open, no list opens.
  await click(...await center("#os-dock-changelog"), { button: "right" });
  await until("the menu opens", async () => (await menuOf("#os-dock-menu"))?.length === 1);
  assert.equal(await listOpen(), false, "the right-click menu closes the list");
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
  await sleep(300);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: ix, y: iy });
  await sleep(500);
  assert.equal(await listOpen(), false, "no list opens while the menu is open");
  await key("Escape", "Escape", 27);
  await until("Escape closes the menu", async () => (await menuOf("#os-dock-menu")) === null);
  await hoverIcon();
  await until("once the menu is closed, hovering opens the list", listOpen);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: ix, y: iy - 50 });
  await click(...await center('#os-dock-windows [data-window="changelog"]'));
  await until("a click on a row brings that window to the front", async () => (await frontApp()) === "changelog");
  assert.equal(await evaluate("document.querySelector('#os-dock-windows').matches(':popover-open')"), false, "and the list closes");
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
  await key("w", "KeyW", 87, 2);
  await until("Ctrl-W closes the window in front", async () => !(await open()).includes("changelog"));
  assert.deepEqual((await open()).sort(), ["log:page:home", "settings"], "and only that one");
  assert.equal(await dockBadge("changelog"), null, "one window left, no count");
  await click(...await center("#os-dock-changelog"), { button: "right" });
  await until("right-click opens a menu", async () => (await menuOf("#os-dock-menu"))?.length === 1);
  assert.deepEqual(await menuOf("#os-dock-menu"), ["Close"], "one window: Close");
  await key("Escape", "Escape", 27);
  await until("Escape closes the menu", async () => (await menuOf("#os-dock-menu")) === null);
  assert.equal((await open()).length, 2, "and closes nothing");
  await click(...await center("#os-dock-changelog"), { button: "right" });
  await until("the menu opens again", async () => (await menuOf("#os-dock-menu"))?.length === 1);
  await click(...await center("#os-dock-menu [data-action=close]"));
  await until("Close closes it", async () => !(await open()).includes("log:page:home"));
  await click(...await center("#os-dock-changelog"));
  await until("the app opens again", () => evaluate(`Boolean(${entry("Home")})`));
  await click(...await evaluate(`(() => { const r = ${entry("Home")}.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`), { count: 2 });
  await until("two windows again", async () => (await dockBadge("changelog")) === "2");
  // A row of the list has its own close button.
  await hoverIcon();
  await until("the list opens", listOpen);
  assert.equal(await evaluate("getComputedStyle(document.querySelector('#os-dock-windows .os-dock-row-close')).opacity"), "0", "a row's close button is hidden until the pointer is on the row");
  const [rx, ry] = await center('#os-dock-windows [data-window="log:page:home"]');
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: rx, y: ry });
  await until("the pointer on a row shows its close button", () => evaluate("getComputedStyle(document.querySelector('#os-dock-windows [data-close-window=\"log:page:home\"]')).opacity === '1'"));
  const rowLook = await evaluate(`(() => { const rows = [...document.querySelectorAll('#os-dock-windows .os-dock-row')], front = rows.filter(r => r.hasAttribute('data-front')), other = rows.find(r => !r.hasAttribute('data-front')), x = document.querySelector('#os-dock-windows [data-close-window]'); const c = x.getBoundingClientRect(), r = x.closest('.os-dock-row').getBoundingClientRect(); const probe = document.createElement('i'); probe.style.color = 'var(--canvas-accent)'; document.body.append(probe); const accent = getComputedStyle(probe).color; probe.remove(); return { fronts: front.length, frontColor: getComputedStyle(front[0]).color, accent, frontBackground: getComputedStyle(front[0]).backgroundColor, otherColor: getComputedStyle(other.querySelector('.ui-menu-item')).color, square: [Math.round(c.width), Math.round(c.height)], inside: c.left >= r.left && c.right <= r.right && c.top >= r.top && c.bottom <= r.bottom }; })()`);
  assert.equal(rowLook.fronts, 1, "one row is the window in front");
  assert.equal(rowLook.frontColor, rowLook.otherColor, "the window in front keeps plain text, like the other rows");
  assert.notEqual(rowLook.frontColor, rowLook.accent, "not the accent colour");
  assert.notEqual(rowLook.frontBackground, "rgba(0, 0, 0, 0)", "and a tinted background");
  assert.deepEqual(rowLook.square, [28, 28], "the close button is a square");
  assert.equal(rowLook.inside, true, "inside its row");
  const [cx, cy] = await center('#os-dock-windows [data-close-window="log:page:home"]');
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: cx, y: cy });
  await until("pointing at the close button tints it in the accent", () => evaluate(`(() => { const b = [...document.querySelectorAll('#os-dock-windows [data-close-window]')].find(x => x.dataset.closeWindow === 'log:page:home'); return getComputedStyle(b).backgroundColor !== 'rgba(0, 0, 0, 0)'; })()`));
  assert.equal(await evaluate(`(() => { const b = [...document.querySelectorAll('#os-dock-windows [data-close-window]')].find(x => x.dataset.closeWindow === 'log:page:home'), probe = document.createElement('i'); probe.style.color = 'var(--canvas-accent)'; document.body.append(probe); const accent = getComputedStyle(probe).color; probe.remove(); return getComputedStyle(b).color === accent; })()`), false, "the cross stays plain");
  await sleep(300);
  await shot("dock-window-list-close");
  // In a row that is not in front the close button stays neutral.
  const [ox, oy] = await center('#os-dock-windows [data-close-window="changelog"]');
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: ox, y: oy });
  await sleep(300);
  assert.equal(await evaluate(`(() => { const b = document.querySelector('#os-dock-windows [data-close-window="changelog"]'), probe = document.createElement('i'); probe.style.color = 'var(--canvas-accent)'; document.body.append(probe); const accent = getComputedStyle(probe).color; probe.remove(); return getComputedStyle(b).color === accent; })()`), false, "the close button of a row not in front stays neutral");
  await shot("dock-window-list-close-neutral");
  await click(...await center('#os-dock-windows [data-close-window="log:page:home"]'));
  await until("a row's close button closes its window", async () => !(await open()).includes("log:page:home"));
  await until("and the list goes with the second window", async () => !(await listOpen()));
  await click(...await center("#os-dock-changelog"));
  await click(...await evaluate(`(() => { const r = ${entry("Home")}.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`), { count: 2 });
  await until("two windows once more", async () => (await dockBadge("changelog")) === "2");
  await click(...await center("#os-dock-changelog"), { button: "right" });
  await until("the menu opens", async () => (await menuOf("#os-dock-menu"))?.length === 1);
  assert.deepEqual(await menuOf("#os-dock-menu"), ["Close all"], "several windows: Close all");
  await shot("dock-menu");
  await click(...await center("#os-dock-menu [data-action=close]"));
  await until("Close all closes every window of the app", async () => (await open()).join() === "settings");
  await key("w", "KeyW", 87, 4);
  await until("Command-W closes Settings", async () => (await open()).length === 0);
  assert.equal(await evaluate("[...document.querySelectorAll('.os-dock-app')].some(b => b.hasAttribute('data-running'))"), false, "no icon says it is open");
  await click(...await center("#os-dock-settings"), { button: "right" });
  assert.equal(await evaluate("document.querySelector('#os-dock-menu [data-action=close]').disabled"), true, "an app with no window has nothing to close");
  await key("Escape", "Escape", 27);
  console.log("dock icons: count, list on hover, Command-W, Close and Close all");
  assert.deepEqual(await evaluate("window.__errors"), [], "no page threw");
  console.log("PASS the product change log in a browser");
} finally {
  await chrome?.stop();
  await server.stop();
  await rm(root, { recursive: true, force: true });
}
