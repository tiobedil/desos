// A state frame shows a page of the project in one state (an empty form, a filled one, an error, signed in or out)
// without changing the page's code. Its recipe says how to get there: where to start, what the browser holds first
// (cookies, localStorage), what the servers answer (mocks), and what to do on the page (steps). This file checks a
// recipe and names things; it touches no file and no browser.
import { presets } from "../../client/registry.js";
import { STATE_COOKIE } from "../../client/state/names.js";
export { STATE_PREFIX, STATE_COOKIE, CANVAS_HOST, stateId, parseStateId, frameLabel, isStateOrigin, bootUrl } from "../../client/state/names.js";

export const STATE_NAME = /^[a-z0-9][a-z0-9-]{0,59}$/;
/** The folder of shared fixtures beside the frames' folders; never a frame id (frame ids start with a letter or digit). */
export const SHARED_FOLDER = "_shared";
export const RECIPE_EXTENSION = ".mjs";

export const STEP_ACTIONS = {
  fill: "type `value` into the field with this label, placeholder or name",
  select: "choose the option `value` (its text or value) in the select with this label",
  check: "tick the checkbox or radio with this label",
  uncheck: "untick the checkbox with this label",
  click: "click the button, link or other element with this text or label",
  press: "press this key (Enter, Escape, Tab, ...) on the element that has focus",
  waitFor: "wait until this text is on the page",
  wait: "wait this many milliseconds (up to 5000)",
  goto: "go to this path of the page's site",
};

export class RecipeError extends Error {}

const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const fail = (where, message) => { throw new RecipeError(`${where}: ${message}`); };

/** The recipe a module exports, checked and made plain (JSON) data. Throws a RecipeError that says what is wrong. */
export function normalizeRecipe(value, where = "recipe") {
  if (!isObject(value)) fail(where, "export default an object: { title, start, cookies, localStorage, mocks, steps }.");
  const known = new Set(["title", "description", "start", "preset", "cookies", "localStorage", "sessionStorage", "mocks", "steps"]);
  for (const key of Object.keys(value)) if (!known.has(key)) fail(where, `unknown field "${key}". A recipe has: ${[...known].join(", ")}.`);
  if (typeof value.title !== "string" || !value.title.trim()) fail(where, "needs a title, the name the state frame shows (for example \"Wrong password\").");
  const recipe = { title: value.title.trim().slice(0, 80) };
  if (value.description !== undefined) { if (typeof value.description !== "string") fail(where, "description must be text."); recipe.description = value.description.trim().slice(0, 500); }
  if (value.start !== undefined) { if (typeof value.start !== "string" || !value.start.startsWith("/") || value.start.startsWith("//")) fail(where, "start must be a path of the site, like \"/login\"."); recipe.start = value.start; }
  if (value.preset !== undefined) { if (!Object.hasOwn(presets, value.preset) || value.preset === "custom") fail(where, `preset must be one of ${Object.keys(presets).filter(key => key !== "custom").join(", ")}.`); recipe.preset = value.preset; }
  recipe.cookies = {};
  if (value.cookies !== undefined) {
    if (!isObject(value.cookies)) fail(where, "cookies must be an object of name: value.");
    for (const [name, cookie] of Object.entries(value.cookies)) {
      if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name) || name === STATE_COOKIE) fail(where, `"${name}" is not a cookie name it can set.`);
      if (typeof cookie !== "string" || /[;\r\n]/.test(cookie)) fail(where, `cookie "${name}" must be text without ";" or line breaks.`);
      recipe.cookies[name] = cookie;
    }
  }
  for (const area of ["localStorage", "sessionStorage"]) {
    recipe[area] = {};
    if (value[area] === undefined) continue;
    if (!isObject(value[area])) fail(where, `${area} must be an object of key: value.`);
    for (const [key, item] of Object.entries(value[area])) recipe[area][key] = typeof item === "string" ? item : JSON.stringify(item);
  }
  recipe.mocks = [];
  if (value.mocks !== undefined) {
    if (!Array.isArray(value.mocks) || value.mocks.length > 200) fail(where, "mocks must be a list (up to 200).");
    value.mocks.forEach((mock, index) => {
      const at = `${where}: mock ${index + 1}`;
      if (!isObject(mock)) fail(at, "must be an object { method?, url, status?, body?, headers?, delay? }.");
      for (const key of Object.keys(mock)) if (!["method", "url", "status", "body", "headers", "delay"].includes(key)) fail(at, `unknown field "${key}".`);
      if (typeof mock.url !== "string" || !(mock.url.startsWith("/") || /^https?:\/\//.test(mock.url))) fail(at, "url must be a path (\"/api/login\") or a whole address (\"https://api.example.com/*\").");
      if (mock.method !== undefined && !/^[A-Za-z]+$/.test(mock.method)) fail(at, "method must be a word like GET or POST.");
      if (mock.status !== undefined && !(Number.isInteger(mock.status) && mock.status >= 100 && mock.status <= 599)) fail(at, "status must be an HTTP status, 100 to 599.");
      if (mock.headers !== undefined && !(isObject(mock.headers) && Object.values(mock.headers).every(item => typeof item === "string"))) fail(at, "headers must be an object of text.");
      if (mock.delay !== undefined && !(Number.isFinite(mock.delay) && mock.delay >= 0 && mock.delay <= 10000)) fail(at, "delay must be milliseconds, 0 to 10000.");
      let body;
      try { body = mock.body === undefined ? undefined : JSON.parse(JSON.stringify(mock.body)); } catch { fail(at, "body must be text or plain data (JSON)."); }
      recipe.mocks.push({ ...(mock.method ? { method: mock.method.toUpperCase() } : {}), url: mock.url, status: mock.status ?? 200, ...(body !== undefined ? { body } : {}), ...(mock.headers ? { headers: mock.headers } : {}), ...(mock.delay ? { delay: mock.delay } : {}) });
    });
  }
  recipe.steps = [];
  if (value.steps !== undefined) {
    if (!Array.isArray(value.steps) || value.steps.length > 100) fail(where, "steps must be a list (up to 100).");
    value.steps.forEach((step, index) => {
      const at = `${where}: step ${index + 1}`;
      if (!isObject(step)) fail(at, `must be an object such as { fill: "Email", value: "ana@example.com" } or { click: "Sign in" }.`);
      const actions = Object.keys(step).filter(key => Object.hasOwn(STEP_ACTIONS, key));
      if (actions.length !== 1) fail(at, `needs exactly one of ${Object.keys(STEP_ACTIONS).join(", ")}.`);
      const [action] = actions, target = step[action];
      for (const key of Object.keys(step)) if (key !== action && key !== "value") fail(at, `unknown field "${key}".`);
      if (action === "wait") { if (!(Number.isFinite(target) && target >= 0 && target <= 5000)) fail(at, "wait is milliseconds, 0 to 5000."); }
      else if (typeof target !== "string" || !target.trim()) fail(at, `${action} needs text.`);
      if (action === "goto" && !target.startsWith("/")) fail(at, "goto needs a path like \"/account\".");
      if (["fill", "select"].includes(action)) { if (typeof step.value !== "string") fail(at, `${action} needs a value (text).`); }
      else if (step.value !== undefined) fail(at, `${action} takes no value.`);
      recipe.steps.push(action === "wait" ? { wait: target } : { [action]: target.trim(), ...(step.value !== undefined ? { value: step.value } : {}) });
    });
  }
  return recipe;
}
