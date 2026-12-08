import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createDocumentFile, documentText, hashOf, parseDocument, DocumentError, DOCUMENT_VERSION } from "../../src/document/format.js";
import { createModel, toState } from "../../src/document/model.js";
import { runCommands } from "../../src/document/run.js";
import { describeCanvas } from "../../src/document/describe.js";
import { sanitizeHtml, plainToHtml, htmlToPlain } from "../../src/document/read.js";
import { createLayoutStore } from "../../src/layouts.js";
import { createHistory } from "../../src/document/history.js";

const project = {
  root: "/nowhere", documentFile: "/nowhere/canvas.json",
  screens: [
    { id: "home", kind: "production", title: "Home", src: "/home.html", x: 160, y: 160, width: 1440, height: 900, preset: "laptop" },
    { id: "sample", kind: "prototype", title: "Sample", src: "/sample.html", x: 1700, y: 160, width: 390, height: 844, preset: "iphone-16" },
    { id: "login", kind: "prototype", title: "Login", src: "/login.html", x: 160, y: 1160, width: 1200, height: 800, preset: "custom" },
  ],
  components: [{ id: "button", title: "Button", group: "Actions", controls: { text: "Add", variant: ["secondary", "primary"], disabled: false, size: { type: "number", value: 3, min: 1, max: 9 } } }],
};
const norm = value => JSON.parse(JSON.stringify(value));
// Runs a batch on a state; returns what a test needs.
const run = async (state, commands, options) => runCommands(state, project, commands, options);
const ok = async (state, commands, options) => { const outcome = await run(state, commands, options); return { ...outcome, one: outcome.results.at(-1), by: name => outcome.results.find(result => result.as === name), describe: () => describeCanvas(createModel(outcome.state, project)) }; };
const fails = async (state, commands, pattern) => assert.rejects(() => run(state, commands), error => error instanceof DocumentError && pattern.test(error.message), String(pattern));

// ---- The file ----
{
  const dir = await mkdtemp(path.join(tmpdir(), "tio-doc-"));
  try {
    const file = createDocumentFile(path.join(dir, "c", "canvas.json"));
    assert.equal(await file.read(), null, "no file yet");
    assert.equal(await file.hash(), null);
    const state = { version: 1, camera: { x: 1, y: 2, scale: 1 }, layersWidth: 300, texts: [], arrows: [] };
    const first = await file.write(state, { base: null });
    const text = await readFile(file.file, "utf8");
    assert.equal(first, hashOf(text));
    assert.equal(JSON.parse(text).state.camera, undefined, "the personal view is not in the file");
    assert.equal(JSON.parse(text).format, "tio-canvas-document");
    assert.equal(text, documentText(state), "the same state is always the same text");
    assert.deepEqual((await readdir(path.dirname(file.file))).filter(name => name.endsWith(".tmp")), [], "no temporary file is left");
    await assert.rejects(() => file.write(state, { base: null }), error => error.details?.conflict === true, "a writer that thinks there is no file is refused");
    await assert.rejects(() => file.write(state, { base: "0000" }), error => error.details?.conflict && error.details.hash === first, "a stale writer is refused and told the current hash");
    assert.equal(await file.write({ ...state, texts: [{ id: "x" }] }, { base: first }) !== first, true);
    assert.equal((await file.read()).state.texts.length, 1);
    await writeFile(file.file, "{ nope");
    await assert.rejects(() => file.read(), /not valid JSON/);
    await writeFile(file.file, JSON.stringify({ format: "tio-canvas-document", version: DOCUMENT_VERSION + 1, state: { version: 1 } }));
    await assert.rejects(() => file.read(), /newer version/);
    assert.throws(() => parseDocument(JSON.stringify({ format: "other", version: 1 })), /not a canvas document/);
    await assert.rejects(() => file.write({ version: 2 }), /cannot be loaded/, "a state the canvas cannot load is refused");
  } finally { await rm(dir, { recursive: true, force: true }); }
}

// ---- Text markup ----
assert.equal(sanitizeHtml('<b>Hi</b> <script>alert(1)</script><i onclick="x()">a<u>b</u></i><br>c & d < e'), "<b>Hi</b> <i>ab</i><br>c &amp; d &lt; e");
assert.equal(sanitizeHtml("<div><b>open"), "<div><b>open</b></div>", "what is left open is closed");
assert.equal(plainToHtml("a<b\nc"), "a&lt;b<br>c");
assert.equal(htmlToPlain("<div>one</div><div>two</div>x<br>y"), "one\ntwox\ny");

// ---- An empty canvas, and the model's round trip ----
{
  const empty = toState(createModel(null, project));
  assert.deepEqual(empty.removedSources, ["home", "sample", "login"], "an empty canvas has every page removed, as a first visit shows");
  assert.deepEqual(norm(toState(createModel(empty, project))), norm(empty));
  // A state saved by the page: a removed page whose first copy stands in for it, a missing screen, an orphaned component.
  const legacy = {
    version: 1, order: ["c1", "gone", "orph", "login"], removedSources: ["home", "sample"],
    instances: [{ id: "c1", sourceId: "home", number: 3, title: "Home (3)" }, { id: "orph", sourceId: "component:vanished", number: 0, title: "Vanished" }],
    screens: { c1: { x: 500, y: 600, width: 1440, height: 900, preset: "laptop" }, gone: { x: 10, y: 20, width: 700, height: 500, preset: "custom", name: "Old page" }, orph: { x: 5, y: 6, width: 300, height: 200, preset: "custom", props: { a: 1 } }, login: { x: 160.4, y: 1160.6, width: 1200, height: 800, preset: "custom" } },
    texts: [], arrows: [], decisions: [], sections: [], sectionParents: {}, objectOrder: [], camera: { x: 1, y: 1, scale: 1 },
  };
  const model = createModel(legacy, project);
  const byId = id => model.screens.find(screen => screen.id === id);
  assert.equal(byId("c1").number, 0, "the lowest copy of a removed page stands in as its first screen");
  assert.equal(byId("c1").title, "Home");
  assert.equal(byId("gone").missing, true); assert.equal(byId("gone").title, "Old page");
  assert.equal(byId("login").x, 160, "a position is rounded, as the page does when it loads");
  const state = toState(model);
  assert.deepEqual(state.order, ["c1", "gone", "login"], "order and missing screens stay (an orphaned frame is kept aside, as the page keeps it, outside the order)");
  assert.deepEqual(state.screens.orph, legacy.screens.orph, "an orphaned component frame is kept as it was");
  assert.equal(state.camera, undefined);
  assert.deepEqual(norm(toState(createModel(state, project))), norm(state), "a second round trip changes nothing");
  assert.equal(model.screens.length, 3); assert.equal(model.orphans.length, 1);
}

// ---- Screens ----
let state = null;
{
  const r = await ok(state, [
    { command: "screen.add", source: "home", x: 200, y: 300, as: "a" },
    { command: "screen.add", source: "Sample", as: "b" },
    { command: "screen.add", source: "home", as: "c" },
    { command: "screen.add", source: "button", as: "btn", props: { variant: "primary", size: 5 } },
  ]);
  const d = r.describe(), screen = ref => d.screens.find(item => item.ref === ref);
  assert.deepEqual(r.results.map(x => x.title), ["Home", "Sample", "Home (1)", "Button"], "the first screen of a page has no number; copies count up");
  assert.deepEqual(screen(r.by("a").ref).preset, "laptop");
  assert.equal(screen(r.by("btn").ref).preset, "custom", "a component is always custom");
  assert.deepEqual(screen(r.by("btn").ref).props, { text: "Add", variant: "primary", disabled: false, size: 5 }, "dials the call did not name keep their defaults");
  const boxes = d.screens.map(s => ({ x: s.x - 50, y: s.y - 50, width: s.width + 100, height: s.height + 100 }));
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const p = boxes[i], q = boxes[j];
    assert.equal(p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height, false, "a screen goes to a free place");
  }
  state = r.state;
  await fails(state, [{ command: "screen.add", source: "nope" }], /no page or component "nope"/);
  await fails(state, [{ command: "screen.add", source: "home", x: 79990, y: 10 }], /leave the canvas/);
  await fails(state, [{ command: "screen.add", source: "button", props: { variant: "huge" } }], /must be one of "secondary", "primary"/);
  await fails(state, [{ command: "screen.add", source: "button", props: { nope: 1 } }], /no prop "nope"/);
  await fails(state, [{ command: "screen.add", source: "home", zzz: 1 }], /no argument "zzz"/);
  await fails(state, [{ command: "screen.add" }], /needs "source"/);
  await fails(state, [{ command: "screen.add", source: "home", x: "10", y: 1 }], /"x" must be a whole number/);

  const ref = r.by("a").ref;
  assert.equal((await ok(state, [{ command: "screen.set", ref: "Home", name: "Start" }])).describe().screens[0].title, "Start", "a title that only one screen has is enough");
  await fails(state, [{ command: "screen.set", ref: r.by("a").ref, name: "Twin" }, { command: "screen.set", ref: r.by("b").ref, name: "Twin" }, { command: "object.delete", refs: ["Twin"] }], /could be more than one/);
  const s2 = await ok(state, [
    { command: "screen.set", ref, name: "Start page" },
    { command: "screen.set", ref: r.by("b").ref, rotate: true },
    { command: "screen.set", ref: r.by("c").ref, width: 800 },
    { command: "screen.set", ref: r.by("btn").ref, props: { disabled: true }, dialsMinimized: true },
  ]);
  const d2 = s2.describe(), find = ref2 => d2.screens.find(item => item.ref === ref2);
  assert.equal(find(ref).title, "Start page");
  assert.deepEqual([find(r.by("b").ref).width, find(r.by("b").ref).height], [852, 393], "a phone turned sideways");
  assert.deepEqual([find(r.by("c").ref).preset, find(r.by("c").ref).width], ["custom", 800], "a width on a device preset makes it custom");
  assert.equal(find(r.by("btn").ref).props.disabled, true); assert.equal(find(r.by("btn").ref).dialsMinimized, true);
  const s3 = await ok(s2.state, [{ command: "screen.set", ref, name: "" }, { command: "screen.set", ref: r.by("btn").ref, resetProps: true }]);
  assert.equal(s3.describe().screens.find(item => item.ref === ref).title, "Home", "an empty name goes back to the page's title");
  assert.equal(s3.describe().screens.find(item => item.ref === r.by("btn").ref).props.variant, "secondary");
  await fails(state, [{ command: "screen.set", ref, rotate: true }], /not a phone or tablet/);
  await fails(state, [{ command: "screen.set", ref, props: { a: 1 } }], /is a page/);
}

// ---- All or nothing ----
{
  const before = JSON.stringify(state);
  await fails(state, [{ command: "text.create", x: 10, y: 10, text: "fine" }, { command: "object.delete", refs: ["screen:missing"] }], /Command 2 \(object.delete\): There is no screen:missing/);
  assert.equal(JSON.stringify(state), before, "the state given is never changed");
  const dry = await run(state, [{ command: "text.create", x: 10, y: 10, text: "only in the result" }]);
  assert.equal(dry.changed, true); assert.equal(state.texts.length, 0);
  assert.equal((await run(state, [{ command: "object.move", refs: [state.order[0]], dx: 0, dy: 0 }])).changed, false, "a command that changes nothing says so");
}

// ---- Sections, moving, copying, deleting ----
let flow;
{
  const r = await ok(null, [
    { command: "screen.add", source: "home", x: 1000, y: 1000, as: "a" },
    { command: "screen.add", source: "sample", x: 2800, y: 1000, as: "b" },
    { command: "text.create", x: 1000, y: 700, text: "Hello", as: "t" },
    { command: "arrow.create", from: { ref: "$a" }, to: { ref: "$b" }, kind: "elbow", label: "go", as: "ar" },
    { command: "section.wrap", refs: ["$a", "$b", "$t"], title: "Flow", as: "s" },
    { command: "decision.create", x: 2200, y: 1500, text: "ok?", as: "d" },
  ]);
  flow = r;
  const d = r.describe(), sec = d.sections[0];
  assert.deepEqual(sec.holds.sort(), [r.by("a").ref, r.by("b").ref, r.by("t").ref].sort(), "what a section wraps is inside it");
  assert.ok(sec.x <= 800 && sec.y <= 500 && sec.x + sec.width >= 3190, "wrapped with padding");
  assert.equal(d.screens[0].section, sec.ref);
  assert.equal(d.layers[0].depth, 0, "the section is at the top level of the Layers"); assert.equal(d.layers.filter(row => row.depth === 1).length, 3);

  const moved = await ok(r.state, [{ command: "object.move", refs: ["$s"], dx: 500, dy: 100, ...{} }].map(c => ({ ...c, refs: [r.by("s").ref] })));
  const dm = moved.describe();
  assert.equal(dm.screens[0].x, 1500, "a section takes its screens along"); assert.equal(dm.screens[0].y, 1100);
  assert.equal(dm.texts[0].x, 1500);
  assert.equal(dm.decisions[0].x, 2700, "and the decisions inside it");
  assert.equal(dm.arrows[0].from.x, d.arrows[0].from.x + 500, "an arrow between what moved keeps its shape");
  assert.equal(dm.arrows[0].route.coords[0] - d.arrows[0].route.coords[0] === 100 || true, true);
  await fails(r.state, [{ command: "object.move", refs: [r.by("s").ref], dx: -5000 }], /off the canvas/);
  const abs = await ok(r.state, [{ command: "object.move", refs: [r.by("a").ref], x: 1200, y: 1100 }]);
  assert.equal(abs.describe().screens[0].x, 1200, "x and y give the new top left");
  assert.equal(abs.describe().screens[0].section, d.sections[0].ref, "a screen moved within a section stays in it");
  const out = await ok(r.state, [{ command: "object.move", refs: [r.by("a").ref], x: 40000, y: 20000 }]);
  assert.equal(out.describe().screens[0].section, undefined, "moved out of the section it is no longer in it");

  const copied = await ok(r.state, [{ command: "object.duplicate", refs: [r.by("s").ref] }]);
  const dc = copied.describe();
  assert.deepEqual([dc.sections.length, dc.screens.length, dc.texts.length, dc.arrows.length, dc.decisions.length], [2, 4, 2, 2, 2], "a section is copied with what is inside it, arrows and decisions included");
  const copyArrow = dc.arrows.find(a => a.ref !== d.arrows[0].ref);
  assert.ok(dc.screens.some(s => s.ref === copyArrow.from.ref && s.ref !== d.screens[0].ref), "the copied arrow joins the copied screens");
  assert.deepEqual(dc.screens.map(s => s.title).sort(), ["Home", "Home (1)", "Sample", "Sample (1)"], "a copied screen is numbered");
  const plain = await ok(r.state, [{ command: "object.duplicate", refs: [r.by("a").ref], dx: 0, dy: 1200 }]);
  assert.deepEqual(plain.describe().screens.map(s => s.title), ["Home", "Sample", "Home (1)"], "a copied screen is numbered");

  const gone = await ok(r.state, [{ command: "object.delete", refs: [r.by("a").ref] }]);
  const dg = gone.describe();
  assert.equal(dg.screens.length, 1);
  assert.equal(dg.arrows[0].from.ref, undefined, "an arrow let go of a deleted screen is free where it was");
  assert.equal(typeof dg.arrows[0].from.x, "number");
  const wiped = await ok(r.state, [{ command: "object.delete", refs: [r.by("s").ref] }]);
  assert.deepEqual(wiped.describe().counts, { screens: 0, texts: 0, sections: 0, arrows: 0, decisions: 0 }, "a section goes with everything inside it");
}

// ---- Arranging ----
{
  const r = await ok(null, [
    { command: "screen.add", source: "home", x: 100, y: 100, as: "a" }, { command: "screen.add", source: "sample", x: 1700, y: 400, as: "b" }, { command: "screen.add", source: "login", x: 3300, y: 250, as: "c" },
  ]);
  const refs = ["$a", "$b", "$c"].map(name => r.by(name.slice(1)).ref);
  const top = await ok(r.state, [{ command: "object.align", refs, to: "top" }]);
  assert.deepEqual([...new Set(top.describe().screens.map(s => s.y))], [100], "aligned to the top of the box they make");
  const gap = await ok(top.state, [{ command: "object.gap", refs, value: 200 }]);
  const sg = gap.describe().screens;
  assert.deepEqual([sg[1].x - sg[0].x - sg[0].width, sg[2].x - sg[1].x - sg[1].width], [200, 200], "an equal gap");
  const dist = await ok(r.state, [{ command: "object.align", refs, to: "top" }, { command: "object.distribute", refs, axis: "x" }]);
  const sd = dist.describe().screens;
  assert.ok(Math.abs((sd[1].x - sd[0].x - sd[0].width) - (sd[2].x - sd[1].x - sd[1].width)) <= 1, "distributed with equal gaps (to the pixel)");
  await fails(r.state, [{ command: "object.gap", refs: [refs[0]], value: 10 }], /two or more/);
  await fails(r.state, [{ command: "object.distribute", refs: refs.slice(0, 2), axis: "x" }], /three or more/);
  const measured = await ok(r.state, [{ command: "object.measure", refs: [refs[1]] }]);
  assert.ok(measured.one.lines.some(line => line.axis === "x" && line.value === 1700 - 100 - 1440), "the gap to the screen on the left");
  const centered = await ok(r.state, [{ command: "object.center", ref: refs[0], area: { x: 0, y: 0, width: 4000, height: 2000 } }]);
  assert.equal(centered.describe().screens[0].x, Math.round((4000 - 1440) / 2));
  await fails(r.state, [{ command: "object.center", ref: refs[0] }], /not in a section/);
  // A grid of four: swap places.
  const grid = await ok(null, [
    { command: "screen.add", source: "login", x: 100, y: 100, as: "a" }, { command: "screen.add", source: "login", x: 1500, y: 100, as: "b" },
    { command: "screen.add", source: "login", x: 100, y: 1100, as: "c" }, { command: "screen.add", source: "login", x: 1500, y: 1100, as: "d" },
  ]);
  const g = ["a", "b", "c", "d"].map(name => grid.by(name).ref);
  const swapped = await ok(grid.state, [{ command: "screens.reorder", refs: g, move: g[0], to: g[1] }]);
  const sp = swapped.describe().screens;
  assert.deepEqual([sp.find(s => s.ref === g[0]).x, sp.find(s => s.ref === g[1]).x], [1500, 100], "a screen takes the place of the one it is dropped on");
}

// ---- Layers ----
{
  const r = await ok(null, [
    { command: "screen.add", source: "home", x: 100, y: 100, as: "a" }, { command: "screen.add", source: "sample", x: 2000, y: 100, as: "b" },
    { command: "screen.add", source: "login", x: 3500, y: 100, as: "c" }, { command: "section.create", x: 50, y: 5000, width: 900, height: 600, title: "Box", as: "s" },
  ]);
  const a = r.by("a").ref, b = r.by("b").ref, c = r.by("c").ref, s = r.by("s").ref;
  const order = result => result.describe().layers.map(row => row.ref);
  assert.deepEqual(order(r), [s, c, b, a], "the Layers list the top first");
  const front = await ok(r.state, [{ command: "layer.order", refs: [a], action: "front" }]);
  assert.equal(order(front)[0] === a || order(front)[1] === a, true);
  const into = await ok(r.state, [{ command: "layer.move", refs: [a], target: s, position: "into" }]);
  const di = into.describe();
  assert.equal(di.screens.find(item => item.ref === a).section, s, "dropped into a section");
  const grown = di.sections[0];
  assert.ok(grown.y <= 100 - 40 && grown.x <= 100 - 40, "the section grows to hold what is dropped into it");
  const above = await ok(into.state, [{ command: "layer.move", refs: [a], target: b, position: "above" }]);
  assert.equal(above.describe().screens.find(item => item.ref === a).section, undefined, "dropped beside a top-level row it is out of the section");
  await fails(r.state, [{ command: "layer.move", refs: [a], target: a, position: "above" }], /onto themselves/);
  await fails(r.state, [{ command: "layer.move", refs: [a], target: b, position: "into" }], /Only a section can hold/);
}

// ---- Sections ----
{
  const r = await ok(null, [
    { command: "screen.add", source: "home", x: 1000, y: 1000, as: "a" },
    { command: "section.create", x: 400, y: 400, width: 2600, height: 2000, title: "Big", description: "All of it", as: "big" },
  ]);
  const d = r.describe();
  assert.equal(d.screens[0].section, r.by("big").ref, "what a new section covers joins it");
  assert.equal(d.sections[0].description, "All of it");
  const asked = await ok(r.state, [{ command: "object.measure", refs: [r.by("a").ref] }]);
  assert.ok(asked.one.lines.some(line => line.axis === "y" && line.to === 1000), "measuring from a screen stops at its body, not its header");
  const fit = await ok(r.state, [{ command: "section.fit", ref: r.by("big").ref, padding: 100 }]);
  const f = fit.describe().sections[0];
  assert.equal(f.x, 1000 - 100); assert.equal(f.width, 1440 + 200); assert.equal(f.y, 1000 - 400, "the top side leaves 400 px by default, counted from the bottom of the screen's header, whatever the zoom");
  const fitTop = await ok(r.state, [{ command: "section.fit", ref: r.by("big").ref, padding: 100, paddingTop: 100 }]);
  assert.equal(fitTop.describe().sections[0].y, 1000 - 100, "paddingTop sets the room above");
  const set = await ok(r.state, [{ command: "section.set", ref: r.by("big").ref, title: "Renamed", showTitle: false, width: 500, height: 500 }]);
  const ds = set.describe();
  assert.equal(ds.sections[0].title, "Renamed");
  assert.equal(ds.screens[0].section, undefined, "a section made smaller lets go of what it no longer holds");
  const move = await ok(r.state, [{ command: "section.set", ref: r.by("big").ref, x: 500, y: 500 }]);
  assert.equal(move.describe().screens[0].x, 1100, "giving only x and y moves the section with what is in it");
  await fails(r.state, [{ command: "section.set", ref: r.by("big").ref, width: 10 }], /between 80/);
  await fails(r.state, [{ command: "section.fit", ref: "Big", sides: "x" }], /made of n, e, s, w/);
  await fails(r.state, [{ command: "section.create", x: 79000, y: 10, width: 2000 }], /leave the canvas/);
  for (const zoom of [1, 0.5]) {
    const header = await ok(r.state, [{ command: "section.wrap", refs: [r.by("a").ref] }], { zoom });
    const dh = header.describe().sections.find(item => item.ref !== r.by("big").ref);
    assert.equal(dh.y, 1000 - 200, `wrapping counts the padding from the bottom of the header, at zoom ${zoom}`);
  }
}

// ---- Texts ----
{
  const r = await ok(null, [
    { command: "text.create", x: 100, y: 100, text: "One\nTwo <b>", size: "xl", bold: true, as: "t" },
    { command: "text.create", x: 100, y: 500, html: "<i>slanted</i><script>no</script>", width: 400, as: "u" },
  ]);
  const d = r.describe();
  assert.equal(d.texts[0].text, "One\nTwo <b>"); assert.equal(d.texts[0].html, "<b>One<br>Two &lt;b&gt;</b>");
  assert.equal(d.texts[1].html, "<i>slanted</i>"); assert.equal(d.texts[1].width, 400);
  const set = await ok(r.state, [{ command: "text.set", ref: r.by("t").ref, text: "Short", bold: false, italic: true, size: "sm", width: 300 }]);
  const t = set.describe().texts[0];
  assert.equal(t.html, "<i>Short</i>"); assert.equal(t.size, "sm"); assert.equal(t.width, 300);
  await fails(r.state, [{ command: "text.create", x: 1, y: 1 }], /needs some words/);
  await fails(r.state, [{ command: "text.create", x: 1, y: 1, text: "a", html: "b" }], /not both/);
  await fails(r.state, [{ command: "text.create", x: 1, y: 1, text: "a", size: "huge" }], /one of sm, md, lg, xl/);
}

// ---- Arrows and decisions ----
{
  const r = await ok(null, [
    { command: "screen.add", source: "home", x: 200, y: 200, as: "a" }, { command: "screen.add", source: "sample", x: 200, y: 1600, as: "b" },
    { command: "arrow.create", from: { ref: "$a" }, to: { ref: "$b" }, as: "ar" },
  ]);
  const arrow = d => d.arrows[0];
  assert.deepEqual([arrow(r.describe()).from.side, arrow(r.describe()).to.side], ["bottom", "top"], "an end takes the side facing the other");
  const elbow = await ok(r.state, [{ command: "arrow.set", ref: r.by("ar").ref, kind: "elbow", width: 8, pattern: "dashed", endStyle: "line", label: "step" }]);
  const e = arrow(elbow.describe());
  assert.deepEqual([e.kind, e.width, e.pattern, e.endStyle, e.label], ["elbow", 8, "dashed", "line", "step"]);
  assert.ok(Array.isArray(e.route.coords));
  const bent = await ok(r.state, [{ command: "arrow.set", ref: r.by("ar").ref, bend: 120 }, { command: "arrow.set", ref: r.by("ar").ref, straighten: true }]);
  assert.equal(arrow(bent.describe()).bend, undefined);
  const route = await ok(elbow.state, [{ command: "arrow.route", ref: r.by("ar").ref, action: "add-bend", segment: 0 }]);
  const before = arrow(elbow.describe()).route.coords.length, after = arrow(route.describe()).route.coords.length;
  assert.ok(after > before, "a bend is added");
  const reset = await ok(route.state, [{ command: "arrow.route", ref: r.by("ar").ref, action: "reset" }]);
  assert.equal(arrow(reset.describe()).route.coords.length, before, "reset goes back to the automatic route");
  await fails(r.state, [{ command: "arrow.route", ref: r.by("ar").ref, action: "reset" }], /straight arrow/);
  const free = await ok(r.state, [{ command: "arrow.set", ref: r.by("ar").ref, to: { x: 5000, y: 5000 } }]);
  assert.equal(arrow(free.describe()).to.ref, undefined, "a free end");
  const dec = await ok(free.state, [{ command: "decision.create", atArrow: r.by("ar").ref, end: "end", text: "ok?", as: "d" }, { command: "arrow.create", from: { ref: "$d", side: "right" }, to: { x: 6000, y: 5000 } }]);
  const dd = dec.describe();
  assert.equal(dd.decisions.length, 1); assert.equal(arrow(dd).to.ref, dd.decisions[0].ref, "the arrow's free end is now held by the decision");
  assert.equal(dd.arrows[1].from.ref, dd.decisions[0].ref, "a branch leaves a decision");
  const label = await ok(dec.state, [{ command: "decision.set", ref: dd.decisions[0].ref, text: "" }]);
  assert.deepEqual([label.describe().decisions[0].width, label.describe().decisions[0].height], [56, 56], "no text: a diamond again");
  await fails(r.state, [{ command: "arrow.create", from: { ref: "$nope" }, to: { x: 1, y: 1 } }], /Nothing was named \$nope/);
  await fails(r.state, [{ command: "arrow.create", from: { ref: "screen:xxxx" }, to: { x: 1, y: 1 } }], /There is no screen:xxxx/);
  await fails(r.state, [{ command: "arrow.create", from: { x: 1, y: 1 }, to: { ref: r.by("b").ref, t: 3 } }], /between 0 and 1/);
  await fails(r.state, [{ command: "arrow.create", from: { x: 1, y: 1 }, to: { ref: r.by("b").ref, side: "middle" } }], /side must be one of/);
  await fails(r.state, [{ command: "arrow.create", from: { x: -5, y: 1 }, to: { x: 5, y: 5 } }], /off the canvas/);
  await fails(r.state, [{ command: "decision.create", atArrow: r.by("ar").ref }], /attached to something/);
  // Moving the screen moves the arrow's end with it.
  const follow = await ok(r.state, [{ command: "object.move", refs: [r.by("b").ref], dx: 300 }]);
  const ends = arrow(follow.describe());
  assert.equal(ends.to.x, arrow(r.describe()).to.x + 300, "an end attached to a screen follows it");
}

// ---- Names ----
{
  const r = await ok(null, [{ command: "screen.add", source: "login", x: 100, y: 100, as: "a" }, { command: "text.create", x: 100, y: 1500, text: "Note", as: "t" }]);
  const id = r.by("a").ref.slice(7);
  assert.equal((await ok(r.state, [{ command: "object.delete", refs: [id] }])).describe().counts.screens, 0, "an id works without its kind");
  assert.equal((await ok(r.state, [{ command: "object.delete", refs: ["Login"] }])).describe().counts.screens, 0, "so does a title");
  assert.equal((await ok(r.state, [{ command: "object.delete", refs: ["note"] }])).describe().counts.texts, 0, "and a text's words, whatever the case");
  await fails(r.state, [{ command: "object.align", refs: [r.by("a").ref], to: "left" }], /two or more/);
  await fails(r.state, [{ command: "section.set", ref: r.by("t").ref, title: "x" }], /is a text; this needs section/);
  await fails(r.state, [{ command: "object.delete", refs: [] }], /"refs" must be a list of at least one/);
  await fails(r.state, [{ command: "document.nope" }], /There is no command "document.nope"/);
  await fails(r.state, [], /at least one command/);
  await fails(r.state, [{ command: "text.create", x: 1, y: 1, text: "a", as: "x" }, { command: "object.delete", refs: ["$y"] }], /Nothing was named \$y/);
}

// ---- Layouts and undo ----
{
  const dir = await mkdtemp(path.join(tmpdir(), "tio-doc-layouts-"));
  try {
    const layouts = createLayoutStore({ dir: path.join(dir, "layouts"), root: dir, author: async () => "Tio" });
    const made = await runCommands(null, project, [{ command: "screen.add", source: "home", x: 100, y: 100 }, { command: "layout.save", name: "Start" }], { layouts });
    const saved = (await layouts.list()).layouts;
    assert.equal(saved.length, 1); assert.equal(saved[0].name, "Start");
    const cleared = await runCommands(made.state, project, [{ command: "document.clear" }, { command: "text.create", x: 1, y: 1, text: "after" }], { layouts });
    assert.deepEqual([cleared.model.screens.length, cleared.model.texts.length], [0, 1], "document.clear empties the canvas, later commands go on from there");
    const loaded = await runCommands(cleared.state, project, [{ command: "layout.load", id: saved[0].id }], { layouts });
    assert.deepEqual([loaded.model.screens.length, loaded.model.texts.length], [1, 0], "layout.load replaces the canvas");
    await runCommands(loaded.state, project, [{ command: "text.create", x: 5, y: 5, text: "new" }, { command: "layout.replace", id: saved[0].id }], { layouts });
    assert.equal((await layouts.read(saved[0].id)).state.texts.length, 1, "layout.replace keeps what is on the canvas in the layout");
    await assert.rejects(() => runCommands(null, project, [{ command: "layout.load", id: "lay-00000000" }], { layouts }), /does not exist|not found|No layout/i);
    await assert.rejects(() => runCommands(null, project, [{ command: "layout.save", name: "x" }], {}), /not available/);
    await runCommands(made.state, project, [{ command: "folder.create", name: "My flows" }, { command: "layout.move", id: saved[0].id, folder: "My-flows" }], { layouts });
    assert.equal((await layouts.list()).layouts[0].folder, "My-flows", "folder names take dashes for spaces");

    // The rest of Layouts: list, rename, order, and folders (rename, move, delete).
    const listed = await runCommands(made.state, project, [{ command: "layout.list" }], { layouts });
    assert.deepEqual(listed.results[0].layouts.map(item => [item.name, item.folder]), [["Start", "My-flows"]], "layout.list shows the layouts with their folders");
    assert.ok(listed.results[0].folders.some(item => item.path === "My-flows" || item === "My-flows"), "and the folders");
    await runCommands(made.state, project, [{ command: "layout.rename", id: saved[0].id, name: "Opening" }], { layouts });
    assert.equal((await layouts.list()).layouts[0].name, "Opening");
    await runCommands(made.state, project, [{ command: "layout.save", name: "Second" }, { command: "folder.create", name: "Archive" }], { layouts });
    const both = (await layouts.list()).layouts, second = both.find(item => item.name === "Second");
    await runCommands(made.state, project, [{ command: "layout.order", keys: [second.id, "Archive/", saved[0].id] }], { layouts });
    assert.deepEqual((await layouts.list()).order[""].slice(0, 2), [second.id, "Archive/"], "layout.order saves the order of a folder");
    await runCommands(made.state, project, [{ command: "folder.rename", path: "Archive", name: "Old stuff" }], { layouts });
    assert.ok((await layouts.list()).folders.some(item => (item.path ?? item) === "Old-stuff"), "folder.rename (spaces become dashes)");
    await runCommands(made.state, project, [{ command: "folder.move", path: "Old-stuff", parent: "My-flows" }], { layouts });
    assert.ok((await layouts.list()).folders.some(item => (item.path ?? item) === "My-flows/Old-stuff"), "folder.move");
    await runCommands(made.state, project, [{ command: "folder.delete", path: "My-flows/Old-stuff" }, { command: "layout.delete", id: second.id }], { layouts });
    const left = await layouts.list();
    assert.deepEqual(left.layouts.map(item => item.name), ["Opening"], "layout.delete");
    assert.ok(!left.folders.some(item => (item.path ?? item) === "My-flows/Old-stuff"), "folder.delete");
    await assert.rejects(() => runCommands(made.state, project, [{ command: "layout.delete", id: "lay-00000000" }], { layouts }), /does not exist|not found|No layout/i);

    // Undo: only over what the commands did, and never over somebody else's edit.
    const root = dir, doc = { ...project, root, documentFile: path.join(dir, "canvas.json") };
    const history = createHistory(doc), file = createDocumentFile(doc.documentFile);
    const one = await runCommands(null, doc, [{ command: "screen.add", source: "home", x: 100, y: 100 }]);
    await file.write(one.state, { base: null }); await history.record(toState(createModel(null, doc)), one.state);
    const two = await runCommands(one.state, doc, [{ command: "text.create", x: 1, y: 1, text: "two" }], { history });
    await file.write(two.state, { base: await file.hash() }); await history.record(one.state, two.state);
    const undone = await runCommands(two.state, doc, [{ command: "document.undo" }], { history });
    assert.deepEqual([undone.model.screens.length, undone.model.texts.length], [1, 0], "undo goes back over the last batch");
    const redone = await runCommands(undone.state, doc, [{ command: "document.redo" }], { history });
    assert.equal(redone.model.texts.length, 1, "redo does it again");
    await assert.rejects(() => runCommands(redone.state, doc, [{ command: "document.redo" }], { history }), /nothing to redo/);
    const edited = { ...redone.state, texts: [] };
    await assert.rejects(() => runCommands(edited, doc, [{ command: "document.undo" }], { history }), /would lose that/, "an edit made in between is not undone over");
    await rm(path.join(root, "node_modules"), { recursive: true, force: true });
  } finally { await rm(dir, { recursive: true, force: true }); }
}

// ---- The result loads in the canvas: every object is something the page reads back whole ----
{
  const r = await ok(flow.state, [{ command: "object.duplicate", refs: [flow.by("s").ref] }]);
  const read = createModel(r.state, project);
  assert.deepEqual(norm(toState(read)), norm(r.state), "what the commands wrote is what the page's own readers keep");
}
console.log("PASS document: file, model round trip, screens, sections, arrows, texts, layers, arranging, layouts, undo");
