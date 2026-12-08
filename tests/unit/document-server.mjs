// The canvas document over HTTP, through the same handler hosts already use for layouts.
import assert from "node:assert/strict";
import { createServer, request as httpRequest } from "node:http";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createCanvasHost } from "../../src/index.js";

const root = await mkdtemp(path.join(tmpdir(), "tio-docserver-"));
let server;
try {
  await mkdir(path.join(root, "dev/canvas"), { recursive: true });
  await writeFile(path.join(root, "dev/canvas/screens.js"), `export const screens = [{ id: "home", kind: "production", title: "Home", src: "/home.html", x: 160, y: 160, width: 1440, height: 900, preset: "laptop" }];`);
  const host = createCanvasHost({ root });
  server = createServer(async (request, response) => { if (!(await host.layoutsApi(request, response))) { response.writeHead(404).end(); } });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const call = (method, url, { body, headers = {} } = {}) => new Promise((resolve, reject) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const req = httpRequest({ host: "127.0.0.1", port, method, path: url, headers: { host: `localhost:${port}`, ...(data ? { "content-type": "application/json", "content-length": Buffer.byteLength(data) } : {}), ...headers } }, response => {
      let text = ""; response.on("data", chunk => { text += chunk; });
      response.on("end", () => resolve({ status: response.statusCode, json: text ? JSON.parse(text) : null }));
    });
    req.on("error", reject); req.end(data);
  });
  const write = { "x-tio-canvas": "1" };
  const API = "/canvas/api/document";

  assert.deepEqual((await call("GET", API)).json, { exists: false, hash: null }, "no canvas file yet");
  assert.deepEqual((await call("GET", `${API}/version`)).json, { hash: null });
  assert.equal((await call("PUT", API, { body: { state: { version: 1 }, base: null } })).status, 403, "a write needs the canvas's own header");
  assert.equal((await call("GET", API, { headers: { host: "evil.example" } })).status, 403, "only localhost");
  assert.equal((await call("PUT", API, { body: { state: { version: 2 }, base: null }, headers: write })).status, 422, "a state the canvas cannot load is refused");

  const state = { version: 1, camera: { x: 1, y: 1, scale: 1 }, removedSources: ["home"], instances: [], screens: {}, order: [] };
  const first = await call("PUT", API, { body: { state, base: null }, headers: write });
  assert.equal(first.status, 200); assert.match(first.json.hash, /^[0-9a-f]{16}$/);
  const file = JSON.parse(await readFile(path.join(root, "dev/canvas/canvas.json"), "utf8"));
  assert.equal(file.state.camera, undefined, "a page's camera is not written into the project");
  const got = (await call("GET", API)).json;
  assert.equal(got.exists, true); assert.equal(got.hash, first.json.hash); assert.deepEqual(got.state.removedSources, ["home"]);
  assert.equal((await call("GET", `${API}/version`)).json.hash, first.json.hash);

  const stale = await call("PUT", API, { body: { state, base: "0000000000000000" }, headers: write });
  assert.equal(stale.status, 409); assert.equal(stale.json.hash, first.json.hash, "a stale writer is refused and told what is there now");
  assert.equal((await call("PUT", API, { body: { state, base: null }, headers: write })).status, 409, "so is one that thinks there is no file");

  const ran = await call("POST", `${API}/commands`, { body: { commands: [{ command: "screen.add", source: "home", x: 300, y: 400 }, { command: "text.create", x: 10, y: 10, text: "hi" }] }, headers: write });
  assert.equal(ran.status, 200); assert.equal(ran.json.written, true); assert.equal(ran.json.results.length, 2);
  assert.notEqual((await call("GET", `${API}/version`)).json.hash, first.json.hash, "a command changes what a polling page sees");
  const dry = await call("POST", `${API}/commands`, { body: { commands: [{ command: "object.delete", refs: ["Home"] }], dryRun: true }, headers: write });
  assert.equal(dry.json.written, false);
  const wrong = await call("POST", `${API}/commands`, { body: { commands: [{ command: "screen.add", source: "nope" }] }, headers: write });
  assert.equal(wrong.status, 422); assert.match(wrong.json.error, /Command 1 \(screen.add\)/); assert.equal(wrong.json.index, 0);
  assert.equal((await call("POST", `${API}/commands`, { body: { commands: [] }, headers: write })).status, 422);
  const described = await call("GET", `${API}/describe`);
  assert.deepEqual([described.json.counts.screens, described.json.counts.texts], [1, 1]);
  assert.equal((await call("GET", `${API}/sources`)).json[0].id, "home");
  assert.ok((await call("GET", `${API}/schema`)).json.length > 30);
  assert.equal((await call("DELETE", API, { headers: write })).status, 405);
  assert.equal((await call("GET", "/canvas/api/layouts")).status, 200, "layouts still answer from the same handler");
  assert.equal((await call("GET", "/canvas/api/documents")).status, 404, "a path that only starts like it is not it");
} finally { server?.close(); await rm(root, { recursive: true, force: true }); }
console.log("PASS document server: read, version, write with a base, conflict, commands, describe, sources, schema, local-only");
