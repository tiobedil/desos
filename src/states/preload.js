// Server-side mocks for state frames. Load it into the project's dev server, in development only:
//   NODE_OPTIONS="--import @tiodihan/desos/state-preload" next dev      (or nuxt dev, astro dev, vite, ...)
// Every request of a state frame carries the cookie desos-state=<state>. While the dev server answers such a request,
// a `fetch` it makes (to an API, a CMS, its own routes) gets the recipe's mock when one matches; anything else goes out
// as usual. Requests of ordinary frames and of the real site are never touched. Works in any server that runs on Node
// and serves with node:http (Next.js, Nuxt/Nitro, SvelteKit, Astro, Remix, Vite...), worker threads included.
// The project is found from the current folder; DESOS_ROOT, DESOS_CONFIG and DESOS_STATES change that.
import http from "node:http";
import { AsyncLocalStorage } from "node:async_hooks";
import { resolveProject } from "../project.js";
import { loadRecipe } from "./store.js";
import { parseStateId, STATE_COOKIE } from "./recipe.js";
import { findMock, mockResponseParts } from "../../client/state/match.js";

// The names before the rename (TIO_CANVAS_*) still work.
const env = name => process.env[`DESOS_${name}`] || process.env[`TIO_CANVAS_${name}`] || undefined;
const project = resolveProject({ root: env("ROOT") || process.cwd(), config: env("CONFIG"), states: env("STATES") });
const debug = env("STATE_DEBUG") ? (...parts) => console.error("[desos state]", ...parts) : () => {};
const current = new AsyncLocalStorage();
const MARK = Symbol.for("desos.state-preload");

/** The state a request is for, from its cookie, or null. */
function stateOf(request) {
  const cookie = String(request?.headers?.cookie ?? "").split(";").map(part => part.trim()).find(part => part.startsWith(`${STATE_COOKIE}=`));
  if (!cookie) return null;
  try { return parseStateId(decodeURIComponent(cookie.slice(STATE_COOKIE.length + 1))); } catch { return null; }
}

// A recipe is read again after a second, so an edit counts on the next refresh without reading it for every fetch.
const recipes = new Map();
function recipeOf({ page, name }) {
  const key = `${page}/${name}`, hit = recipes.get(key);
  if (hit && Date.now() - hit.at < 1000) return hit.recipe;
  const recipe = loadRecipe(project, page, name).catch(error => { debug(`cannot read ${key}: ${error.message}`); return null; });
  recipes.set(key, { at: Date.now(), recipe });
  return recipe;
}

if (!globalThis[MARK]) {
  globalThis[MARK] = true;
  const emit = http.Server.prototype.emit;
  http.Server.prototype.emit = function (event, request, ...rest) {
    if (event === "request") {
      const state = stateOf(request);
      if (state) return current.run(state, () => emit.call(this, event, request, ...rest));
    }
    return emit.call(this, event, request, ...rest);
  };

  const realFetch = globalThis.fetch;
  if (typeof realFetch === "function") {
    globalThis.fetch = async function fetch(input, init) {
      const state = current.getStore();
      if (!state) return realFetch.call(this, input, init);
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input?.url;
      const method = init?.method ?? (typeof input === "object" && !(input instanceof URL) ? input?.method : undefined) ?? "GET";
      const recipe = await recipeOf(state);
      const mock = recipe && findMock(recipe.mocks, method, url, null);
      debug(`${state.page}/${state.name}: ${method} ${url} -> ${mock ? `mock ${mock.status}` : "network"}`);
      if (!mock) return realFetch.call(this, input, init);
      const { status, headers, body, delay } = mockResponseParts(mock);
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      return new Response(status === 204 || status === 304 ? null : body, { status, headers });
    };
  }
  debug(`ready for ${project.statesDir}`);
}
