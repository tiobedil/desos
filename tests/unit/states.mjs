import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { normalizeRecipe, frameLabel, isStateOrigin, bootUrl, parseStateId, STEP_ACTIONS } from "../../src/states/recipe.js";
import { findMock, mockResponseParts } from "../../client/state/match.js";
import { listStates } from "../../src/states/store.js";
import { stateActions, runStateAction } from "../../src/states/commands.js";
import { stateRoute } from "../../src/states/routes.js";
import { resolveProject } from "../../src/project.js";
import { openCanvas } from "../../src/document/index.js";
import { main } from "../../src/cli.js";
import { searchGroups } from "../../client/ui/spotlight-model.js";

// ---- Recipes ----
const recipe = normalizeRecipe({ title: " Wrong password ", start: "/login", cookies: { session: "abc" }, localStorage: { theme: "dark", user: { id: 1 } },
  mocks: [{ method: "post", url: "/api/login", status: 401, body: { error: "No" } }], steps: [{ fill: "Email", value: "a@b.co" }, { click: "Sign in" }, { wait: 100 }, { waitFor: "No" }] });
assert.equal(recipe.title, "Wrong password");
assert.deepEqual(recipe.localStorage, { theme: "dark", user: '{"id":1}' }, "objects are kept as JSON");
assert.equal(recipe.mocks[0].method, "POST");
assert.deepEqual(recipe.sessionStorage, {});
for (const [bad, message] of [
  [null, /export default an object/], [{}, /needs a title/], [{ title: "x", oops: 1 }, /unknown field "oops"/],
  [{ title: "x", start: "login" }, /start must be a path/], [{ title: "x", cookies: { "tio-canvas-state": "x" } }, /not a cookie name/],
  [{ title: "x", mocks: [{ url: "api" }] }, /url must be a path/], [{ title: "x", mocks: [{ url: "/a", status: 42 }] }, /status/],
  [{ title: "x", steps: [{ fill: "Email" }] }, /fill needs a value/], [{ title: "x", steps: [{ click: "A", fill: "B" }] }, /exactly one/],
  [{ title: "x", steps: [{ wait: 99999 }] }, /0 to 5000/], [{ title: "x", steps: [{ goto: "x" }] }, /goto needs a path/], [{ title: "x", preset: "custom" }, /preset/],
]) assert.throws(() => normalizeRecipe(bad), message);

// ---- Mocks ----
const mocks = [{ method: "POST", url: "/api/login", status: 401 }, { url: "https://api.example.com/users/*" }, { url: "/search?q=*" }, { url: "/api/*" }];
assert.equal(findMock(mocks, "POST", "http://s-a.canvas.localhost:3000/api/login", "http://s-a.canvas.localhost:3000"), mocks[0]);
assert.equal(findMock(mocks, "GET", "http://s-a.canvas.localhost:3000/api/login", "http://s-a.canvas.localhost:3000"), mocks[3], "another method falls through");
assert.equal(findMock(mocks, "GET", "https://api.example.com/users/7?x=1", "http://s-a.canvas.localhost:3000"), mocks[1], "the query is ignored without ? in the pattern");
assert.equal(findMock(mocks, "GET", "/search?q=shoes", "http://s-a.canvas.localhost:3000"), mocks[2]);
assert.equal(findMock(mocks, "GET", "https://other.example.com/api/x", "http://s-a.canvas.localhost:3000"), null, "a path matches only the page's own site in the browser");
assert.equal(findMock(mocks, "GET", "https://other.example.com/api/x", null), mocks[3], "on the server a path matches any host");
assert.deepEqual(mockResponseParts({ body: { a: 1 } }).headers["content-type"], "application/json; charset=utf-8");
assert.equal(mockResponseParts({ body: "hi", status: 500 }).status, 500);

// ---- Names ----
const label = frameLabel("4D2E-1f0c-UUID");
assert.match(label, /^s-[a-z0-9-]{1,61}$/);
assert.notEqual(frameLabel("a-b"), frameLabel("ab"), "ids that clean up alike still get their own host");
assert.ok(isStateOrigin(`http://${label}.canvas.localhost:4400`, "http://canvas.localhost:4400"));
assert.ok(!isStateOrigin(`http://${label}.canvas.localhost:4401`, "http://canvas.localhost:4400"), "another port is not this canvas");
assert.ok(!isStateOrigin("http://evil.example:4400", "http://canvas.localhost:4400"));
assert.equal(new URL(bootUrl({ port: "4400", instance: "x", state: "state:login/error", canvasOrigin: "http://canvas.localhost:4400" })).searchParams.get("state"), "state:login/error");
assert.deepEqual(parseStateId("state:login/error"), { frame: "login", name: "error" });
assert.equal(parseStateId("login/error"), null);

// ---- Nested rows in the Add frames panel ----
{
  const groups = [{ id: "production", label: "Production" }];
  const items = [{ id: "login", group: "production", title: "Sign in" }, { id: "state:login/error", group: "production", title: "Wrong password", parent: "login" }, { id: "state:login/empty", group: "production", title: "Empty", parent: "login" }, { id: "home", group: "production", title: "Home" }];
  const rows = (query, open) => searchGroups(groups, items, query, open).flatMap(group => group.items.map(entry => `${entry.item.id}:${entry.depth}${entry.children ? (entry.open ? "+" : "-") : ""}`));
  assert.deepEqual(rows(""), ["login:0-", "home:0"], "states start folded");
  assert.deepEqual(rows("", new Set(["login"])), ["login:0+", "state:login/error:1", "state:login/empty:1", "home:0"]);
  assert.deepEqual(rows("wrong"), ["login:0+", "state:login/error:1"], "a found state shows under its frame");
  assert.deepEqual(rows("wrong", new Set(["login"])), ["login:0+", "state:login/error:1"], "an unfolded frame shows only the states a search finds");
  const counts = query => searchGroups(groups, items, query, new Set(["login"])).flatMap(group => group.items).find(entry => entry.item.id === "login").children;
  assert.equal(counts("wrong"), 1, "the frame's pill counts the states the search finds");
  assert.equal(counts(""), 2);
  assert.deepEqual(rows("sign", new Set(["login"])), ["login:0+", "state:login/error:1", "state:login/empty:1"], "a frame found by its own title keeps all its states");
  assert.deepEqual(rows("sign"), ["login:0-"], "folded until unfolded");
  assert.equal(counts("sign"), 2);
}

// ---- A project with states ----
const dir = await mkdtemp(path.join(tmpdir(), "tio-states-"));
try {
  await mkdir(path.join(dir, "dev/canvas/states/login"), { recursive: true });
  await mkdir(path.join(dir, "dev/canvas/states/_shared"), { recursive: true });
  await writeFile(path.join(dir, "dev/canvas/frames.js"), `export const frames = [
  { id: "login", kind: "production", title: "Sign in", src: "/login", x: 0, y: 0, width: 393, height: 852, preset: "iphone-16" },
  { id: "login-v2", kind: "prototype", title: "Sign in v2", src: "/proto/login", x: 600, y: 0, width: 1440, height: 900, preset: "laptop" },
];`);
  await writeFile(path.join(dir, "dev/canvas/states/_shared/people.mjs"), `export const ana = { name: "Ana Wijaya", email: "ana@example.com" };`);
  await writeFile(path.join(dir, "dev/canvas/states/login/error.mjs"), `import { ana } from "../_shared/people.mjs";
export default { title: "Wrong password", mocks: [{ method: "POST", url: "/api/login", status: 401, body: { error: "No " + ana.name } }], steps: [{ fill: "Email", value: ana.email }, { click: "Sign in" }] };`);
  await writeFile(path.join(dir, "dev/canvas/states/login/broken.mjs"), `export default { title: "x", steps: [{ click: 3 }] };`);
  const project = resolveProject({ root: dir });
  const found = await listStates(project);
  assert.deepEqual(found.map(state => state.id), ["state:login/broken", "state:login/error"]);
  assert.match(found[0].error, /step 1: click needs text/);
  assert.equal(found[1].recipe.mocks[0].body.error, "No Ana Wijaya", "a recipe reads its shared fixtures");

  // The canvas model offers the state as a source, nested under its frame, sized like it.
  const doc = await openCanvas({ root: dir, scan: false });
  await doc.apply([{ command: "canvas.create", name: "Main" }]);
  const sources = await doc.sources();
  const source = sources.find(item => item.id === "state:login/error");
  assert.deepEqual([source.type, source.stateOf, source.width, source.height, source.group], ["state", "login", 393, 852, "production"]);
  assert.ok(!sources.some(item => item.id === "state:login/broken"), "a recipe that cannot be read is not offered");
  const added = await doc.apply([{ command: "frame.add", source: "login/error" }, { command: "frame.add", source: "state:login/error" }]);
  assert.equal(added.results.length, 2, "a state can be placed many times");
  const described = await doc.describe();
  assert.deepEqual(described.frames.filter(frame => frame.kind === "state").map(frame => frame.source), ["state:login/error", "state:login/error"]);

  // The commands
  const options = { root: dir };
  const listed = await runStateAction("list", options);
  assert.equal(listed.states.find(state => state.id === "state:login/error").placed.length, 2);
  await assert.rejects(() => runStateAction("add", options, { frame: "nope", name: "x", title: "X" }), /no frame "nope"/);
  await assert.rejects(() => runStateAction("add", options, { frame: "login", name: "Bad Name", title: "X" }), /lowercase/);
  await assert.rejects(() => runStateAction("add", options, { frame: "login", name: "error", title: "X" }), /exists/);
  await assert.rejects(() => runStateAction("add", options, { frame: "login", name: "x", source: "export default { steps: 1 }" }), /was not kept.*needs a title/);
  await assert.rejects(() => stat(path.join(dir, "dev/canvas/states/login/x.mjs")), "a recipe that cannot be read is not kept");
  const made = await runStateAction("add", options, { frame: "login-v2", name: "filled", title: "Filled" });
  assert.equal(made.id, "state:login-v2/filled");
  assert.match(await readFile(path.join(dir, made.file), "utf8"), /start: "\/proto\/login"/, "the template starts on the frame's page");
  const checked = await runStateAction("check", options);
  assert.equal(checked.ok, false);
  assert.deepEqual(checked.states.filter(state => !state.ok).map(state => state.id), ["state:login/broken"]);
  await runStateAction("remove", options, { frame: "login", name: "broken" });

  // Promote: the prototype's states move to production, and the placed frames follow.
  await (await openCanvas({ root: dir, scan: false })).apply([{ command: "frame.add", source: "login-v2/filled" }]);
  await assert.rejects(() => runStateAction("promote", options, { from: "login", to: "login-v2" }), /Only a prototype's states/);
  const promoted = await runStateAction("promote", options, { from: "login-v2", to: "login" });
  assert.deepEqual([promoted.moved, promoted.repointed], [["state:login/filled"], 1]);
  const after = await (await openCanvas({ root: dir, scan: false })).describe();
  assert.ok(after.frames.some(frame => frame.source === "state:login/filled" && !frame.missing), "the placed frame now shows the production state");
  await assert.rejects(() => stat(path.join(dir, "dev/canvas/states/login-v2")), "the prototype's folder is gone");

  // The command line
  let out = "", err = "";
  const io = { out: text => { out += text; }, err: text => { err += text; } };
  assert.equal(await main(["state", "list", "--root", dir], io), 0);
  assert.deepEqual(JSON.parse(out).states.map(state => state.id), ["state:login/error", "state:login/filled"]);
  out = "";
  assert.equal(await main(["skill", "states"], io), 0);
  assert.match(out, /^---\nname: tio-canvas-states/);
  out = "";
  assert.equal(await main(["skill", "states", "--install", "--root", dir], io), 0);
  assert.match(await readFile(path.join(dir, ".claude/skills/tio-canvas-states/SKILL.md"), "utf8"), /npx tio-canvas skill states/);
  assert.match(await readFile(path.join(dir, ".agents/skills/tio-canvas-states/SKILL.md"), "utf8"), /name: tio-canvas-states/);

  // The boot page and the service worker
  const answer = async url => {
    const result = { headers: {}, body: "" };
    const response = { headersSent: false, writeHead(status, headers) { result.status = status; result.headers = headers ?? {}; return this; }, end(body) { result.body = String(body ?? ""); } };
    await stateRoute(project, { method: "GET", url, headers: { host: "s-x.canvas.localhost:4400", cookie: "old=1; session=2" } }, response, { screens: async () => [{ id: "login", src: "/login" }] });
    return result;
  };
  const boot = await answer("/canvas/api/state/boot?state=state%3Alogin%2Ferror&canvas=http%3A%2F%2Fcanvas.localhost%3A4400");
  assert.equal(boot.status, 200);
  assert.deepEqual(boot.headers["set-cookie"].slice(0, 2), ["old=; Path=/; Max-Age=0", "session=; Path=/; Max-Age=0"], "every cookie the frame had goes");
  assert.match(boot.headers["set-cookie"].at(-1), /^tio-canvas-state=state%3Alogin%2Ferror; Path=\//);
  assert.match(boot.body, /"start":"\/login"/, "without start the state opens its frame's page");
  assert.match(boot.body, /"canvas":"http:\/\/canvas.localhost:4400"/);
  const foreign = await answer("/canvas/api/state/boot?state=state%3Alogin%2Ferror&canvas=http%3A%2F%2Fevil.example");
  assert.match(foreign.body, /"canvas":null/, "only this canvas is reported to");
  assert.match((await answer("/canvas/api/state/boot?state=state%3Alogin%2Fnope")).body, /This state could not start/);
  const worker = await answer("/canvas/api/state/sw.js");
  assert.equal(worker.headers["service-worker-allowed"], "/");
  assert.match(worker.body, /function findMock/);
  assert.doesNotMatch(worker.body, /^export /m, "the worker is a classic script");
} finally { await rm(dir, { recursive: true, force: true }); }

// ---- The skill covers what agents can do ----
const skill = await readFile(new URL("../../skills/tio-canvas-states/SKILL.md", import.meta.url), "utf8");
for (const action of stateActions) assert.ok(skill.includes(`state ${action.name}`) && skill.includes(`state_${action.name}`), `the skill explains \`state ${action.name}\` (and its MCP tool)`);
for (const step of Object.keys(STEP_ACTIONS)) assert.ok(new RegExp(`\`${step}\``).test(skill), `the skill names the step "${step}"`);
for (const field of ["title", "description", "start", "preset", "cookies", "localStorage", "sessionStorage", "mocks", "steps"]) assert.ok(skill.includes(`\`${field}\``), `the skill names the recipe field "${field}"`);
assert.ok(skill.includes("state-preload"), "the skill says how to mock on the server");

console.log("PASS states: recipes, mocks, names, nested rows, sources, commands, promote, command line, boot page, skill coverage");
