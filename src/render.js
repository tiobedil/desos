// A picture of the canvas, for a program that cannot look at a screen (`tio-canvas screenshot`, the MCP tool). It
// starts what it needs, takes the picture and stops it all again, within a time limit:
//   - the project's own dev server when its config says how (`devServer`, see project.js), so every page is drawn;
//   - otherwise the canvas alone (standalone.js): layout, components and text are drawn, a page's frame is empty.
// A Chromium that is already on this computer draws it (capture.js); nothing is added as a dependency.
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { launchChrome } from "./capture.js";
import { startStandalone } from "./standalone.js";
import { createCanvasHost } from "./server.js";
import { createCanvasDocument } from "./document/index.js";
import { createModel } from "./document/model.js";
import { loadProject, resolveProject } from "./project.js";
import { describeCanvas } from "./document/describe.js";
import { DocumentError } from "./document/format.js";
import { extent } from "../client/extent.js";

const LIMIT_MS = 90_000;
// What gets in the way of seeing the canvas itself: the panels and tool bars around it.
const CHROME = "#layers,.layers-grip,#edit-tools,#corner-tools,#history-tools,#zoom-tools,#arrow-inspector,#text-inspector,#inspector,#group-inspector,#canvas-contact,#measure";

const freePort = () => new Promise((resolve, reject) => { const server = createServer(); server.once("error", reject); server.listen(0, "127.0.0.1", () => { const { port } = server.address(); server.close(() => resolve(port)); }); });

async function startProjectServer(project, devServer, { limit }) {
  const port = await freePort(), url = `http://localhost:${port}`;
  const child = spawn(devServer.command.replaceAll("{port}", String(port)), { shell: true, cwd: project.root, detached: true, stdio: "ignore", env: { ...process.env, PORT: String(port) } });
  const stop = async () => { try { process.kill(-child.pid, "SIGTERM"); } catch { /* already gone */ } await sleep(200); try { process.kill(-child.pid, "SIGKILL"); } catch { /* gone */ } };
  const until = Date.now() + Math.min(60_000, limit);
  let exited = false; child.once("exit", () => { exited = true; });
  while (Date.now() < until && !exited) {
    try { if ((await fetch(`${url}${devServer.ready}`, { signal: AbortSignal.timeout(2000) })).ok) return { url, stop }; } catch { /* not up yet */ }
    await sleep(400);
  }
  await stop();
  throw new DocumentError(`The project's dev server (${devServer.command}) did not answer at ${devServer.ready} in time.`);
}

/** The part of the canvas to show: given by `region`, by `refs`, or everything. Header strips and a little room are included. */
export function regionFor(description, { region, refs }) {
  if (region) return region;
  const boxes = [];
  const want = refs ? new Set(refs) : null;
  for (const list of [description.frames, description.texts, description.sections, description.decisions]) for (const item of list) if (!want || want.has(item.ref)) boxes.push(item);
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y)) - 60;
  return { x, y, width: Math.max(...boxes.map(b => b.x + b.width)) - x, height: Math.max(...boxes.map(b => b.y + b.height)) - y };
}

/** The camera that puts a region in the middle of a window of this size, as large as fits (never past 2x). */
export function cameraFor(region, { width, height }, margin = 40, scale) {
  const fit = scale ?? Math.max(0.01, Math.min(2, (width - 2 * margin) / region.width, (height - 2 * margin) / region.height));
  // The canvas cannot be panned past its top left, nor past its far corner.
  const keep = (value, size, extent) => Math.min(0, Math.max(size - extent * fit, value));
  return { scale: fit, x: keep((width - region.width * fit) / 2 - region.x * fit, width, extent.width), y: keep((height - region.height * fit) / 2 - region.y * fit, height, extent.height) };
}

/**
 * Takes the picture. Options: { width, height, region, refs, scale, base, chrome (keep the panels), out, canvas, board }.
 * Returns { path, png (Buffer), width, height, region, camera, source }.
 */
export async function renderCanvas(options, picture = {}) {
  const project = resolveProject(options), loaded = await loadProject(project, { scan: options.scan !== false });
  const doc = createCanvasDocument(project, loaded);
  const { state, canvas, board } = await doc.read({ canvas: picture.canvas, board: picture.board, page: picture.page });
  const description = describeCanvas(createModel(state, { ...project, screens: loaded.screens, components: loaded.components }));
  // This browser starts empty and keeps its view of the board under this key (see client/document-sync.js).
  const viewKey = `${loaded.storageKey}:${canvas.id}:${board.id}`;
  const size = { width: picture.width ?? 1600, height: picture.height ?? 1000 };
  const region = regionFor(description, picture);
  if (!region) throw new DocumentError(picture.refs ? "None of those objects is on the canvas." : "The canvas is empty: there is nothing to take a picture of.");
  const camera = cameraFor(region, size, 40, picture.scale);
  const cleanups = [];
  let timer;
  const cleanup = async () => { clearTimeout(timer); for (const step of cleanups.reverse()) try { await step(); } catch { /* best effort */ } };
  const watchdog = new Promise((_, reject) => { timer = setTimeout(() => reject(new DocumentError("Taking the picture took longer than 90 seconds and was stopped.")), LIMIT_MS); });
  try {
    return await Promise.race([watchdog, (async () => {
      let base = picture.base, source = "the running dev server you named";
      if (!base && loaded.devServer) { const server = await startProjectServer(project, loaded.devServer, { limit: LIMIT_MS }); cleanups.push(server.stop); base = server.url; source = "the project's dev server"; }
      if (!base) { const host = createCanvasHost({ ...options, root: project.root }); const server = await startStandalone(host); cleanups.push(server.stop); base = server.url; source = "the canvas alone (pages are not drawn: add devServer to the project config)"; }
      const chrome = await launchChrome(process.env.CHROME_BIN);
      cleanups.push(chrome.stop);
      const { send } = chrome;
      await send("Emulation.setDeviceMetricsOverride", { width: size.width, height: size.height, deviceScaleFactor: picture.density ?? 1, mobile: false });
      // This browser starts empty: give it the camera, and mark it as in step so it does not save a board of its own.
      const key = viewKey;
      await send("Page.addScriptToEvaluateOnNewDocument", { source: `try{localStorage.setItem(${JSON.stringify(`${key}:synced`)},'1');if(!localStorage.getItem(${JSON.stringify(key)}))localStorage.setItem(${JSON.stringify(key)},${JSON.stringify(JSON.stringify({ version: 1, camera }))});}catch{}` });
      await send("Page.navigate", { url: `${base}/canvas/?canvas=${encodeURIComponent(canvas.id)}&board=${encodeURIComponent(board.id)}&tio-canvas-picture` });
      let ready = false;
      for (let attempt = 0; attempt < 150 && !ready; attempt++) {
        await sleep(100);
        ready = (await send("Runtime.evaluate", { expression: "document.body?.hasAttribute('data-ready') === true", returnByValue: true })).result.value;
      }
      if (!ready) throw new DocumentError("The canvas page did not open.");
      const css = picture.chrome ? "" : `${CHROME}{display:none!important}`;
      await send("Runtime.evaluate", { expression: `(async()=>{const s=document.createElement('style');s.textContent=${JSON.stringify(css)};document.head.append(s);const t0=Date.now();while(Date.now()-t0<20000){const f=[...document.querySelectorAll('iframe')];if(f.every(x=>{try{return x.contentDocument?.readyState==='complete'}catch{return true}}))break;await new Promise(r=>setTimeout(r,200));}await document.fonts.ready;await new Promise(r=>setTimeout(r,900));return true})()`, awaitPromise: true, returnByValue: true });
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      const png = Buffer.from(data, "base64");
      const file = picture.out ? path.resolve(picture.out) : path.join(tmpdir(), "tio-canvas", `canvas-${Date.now()}.png`);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, png);
      return { path: file, png, ...size, region, camera, source };
    })()]);
  } finally { await cleanup(); }
}

export async function screenshotCommand({ flags, options, print }) {
  const number = name => flags[name] === undefined ? undefined : Number(flags[name]);
  const region = flags.region ? String(flags.region).split(",").map(Number) : null;
  if (region && (region.length !== 4 || region.some(Number.isNaN))) throw new DocumentError("--region is x,y,width,height in canvas pixels.");
  const { png: _png, ...result } = await renderCanvas(options, {
    width: number("width"), height: number("height"), scale: number("scale"), density: number("density"), out: flags.out ? String(flags.out) : undefined, base: flags.base ? String(flags.base).replace(/\/$/, "") : undefined,
    canvas: flags.canvas ? String(flags.canvas) : undefined, board: flags.board ? String(flags.board) : undefined, page: flags.page, refs: flags.refs ? String(flags.refs).split(",") : undefined, region: region ? { x: region[0], y: region[1], width: region[2], height: region[3] } : undefined, chrome: flags.chrome === true,
  });
  print({ ok: true, ...result });
  return 0;
}
