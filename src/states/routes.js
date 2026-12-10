// What the dev server answers for state frames, under /canvas/api/state/ (through layoutsApi, so a host needs no change):
//   GET /canvas/api/state/boot?state=state:<frame>/<name>[&canvas=<canvas origin>]
//        the first page of a state frame: resets the frame's cookies, sets the recipe's, and starts the frame (client/state/boot.js)
//   GET /canvas/api/state/sw.js     the frame's service worker (mocks, and the step runner on every page)
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseStateId, STATE_COOKIE, CANVAS_HOST } from "./recipe.js";
import { loadRecipe } from "./store.js";

const CLIENT_STATE = new URL("../../client/state/", import.meta.url);
export const STATE_PATH = "/canvas/api/state/";

const escapeHtml = text => String(text).replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
const jsonInHtml = value => JSON.stringify(value).replace(/</g, "\\u003c");

let workerText = null;
/** match.js (without its exports) and sw.js, as one classic script. Read once. */
async function serviceWorker() {
  workerText ??= Promise.all([readFile(fileURLToPath(new URL("match.js", CLIENT_STATE)), "utf8"), readFile(fileURLToPath(new URL("sw.js", CLIENT_STATE)), "utf8")])
    .then(([match, worker]) => `${match.replace(/^export /gm, "")}\n${worker}`);
  return workerText;
}

/** The cookie names a request carries. */
const cookieNames = header => String(header ?? "").split(";").map(part => part.split("=")[0].trim()).filter(Boolean);

/** The page a state frame shows when its state cannot start: the reason, and a message so the canvas shows the frame. */
function failurePage(message, canvas) {
  return `<!doctype html><meta charset="utf-8"><title>State</title><body style="font:14px/1.5 system-ui;padding:24px;color:#444">
<p><strong>This state could not start.</strong></p><p>${escapeHtml(message)}</p>
<script>window.__tioCanvasState=${jsonInHtml({ ok: false, error: message })};${canvas ? `parent!==window&&parent.postMessage(Object.assign({type:'tio-canvas:state'},window.__tioCanvasState),${jsonInHtml(canvas)});` : ""}</script></body>`;
}

/**
 * Answers a request under /canvas/api/state/. `screens` gives the project's frames (for a recipe without `start`,
 * which then opens its frame's own page). Resolves true when it answered.
 */
export async function stateRoute(project, request, response, { screens }) {
  const url = new URL(request.url, "http://x");
  const name = url.pathname.slice(STATE_PATH.length);
  if (request.method !== "GET") { response.writeHead(405).end(); return true; }
  if (name === "sw.js") {
    response.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "service-worker-allowed": "/", "cache-control": "no-store" }).end(await serviceWorker());
    return true;
  }
  if (name !== "boot") { response.writeHead(404, { "content-type": "text/plain" }).end("Not found"); return true; }
  const host = String(request.headers.host ?? "");
  const port = host.includes(":") ? host.slice(host.lastIndexOf(":") + 1) : "";
  // The canvas the frame reports to is always canvas.localhost on this port; anything else in the address is ignored.
  const canvas = url.searchParams.get("canvas") === `http://${CANVAS_HOST}${port ? `:${port}` : ""}` ? url.searchParams.get("canvas") : null;
  const html = body => ({ "content-type": "text/html; charset=utf-8", "cache-control": "no-store", ...body });
  const id = url.searchParams.get("state") ?? "", parsed = parseStateId(id);
  let recipe;
  try {
    if (!parsed) throw new Error(`"${id}" is not a state.`);
    recipe = await loadRecipe(project, parsed.frame, parsed.name);
  } catch (error) {
    response.writeHead(200, html({})).end(failurePage(error?.message ?? String(error), canvas));
    return true;
  }
  const frame = (await screens()).find(screen => screen.id === parsed.frame);
  const start = recipe.start ?? frame?.src ?? "/";
  // Every cookie the frame had goes (HttpOnly ones too, which the page cannot see), then the recipe's are set.
  const cookies = [
    ...cookieNames(request.headers.cookie).map(cookie => `${cookie}=; Path=/; Max-Age=0`),
    ...Object.entries(recipe.cookies).map(([cookie, value]) => `${cookie}=${value}; Path=/; SameSite=Lax`),
    `${STATE_COOKIE}=${encodeURIComponent(id)}; Path=/; SameSite=Lax`,
  ];
  response.writeHead(200, html({ "set-cookie": cookies })).end(`<!doctype html><meta charset="utf-8"><title>${escapeHtml(recipe.title)}</title>
<body style="margin:0;font:13px/1.5 system-ui;color:#888"><p id="tio-canvas-state-status" style="padding:16px"></p>
<script type="application/json" id="tio-canvas-state">${jsonInHtml({ state: id, canvas, start, recipe })}</script>
<script type="module" src="/canvas/state/boot.js"></script></body>`);
  return true;
}
