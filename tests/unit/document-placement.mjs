// Where an agent's new things land when it gives no position, and what it is told when it gives a bad one.
import assert from "node:assert/strict";
import { runCommands } from "../../src/document/run.js";
import { describeCanvas } from "../../src/document/describe.js";
import { createModel } from "../../src/document/model.js";
import { freeSpot, warningsFor, GAP } from "../../src/document/placement.js";
import { extent } from "../../client/extent.js";

const project = { root: "/n", documentFile: "/n/c.json", screens: [
  { id: "home", kind: "production", title: "Home", src: "/", x: 160, y: 160, width: 1440, height: 900, preset: "laptop" },
  { id: "phone", kind: "prototype", title: "Phone", src: "/p", x: 1700, y: 160, width: 390, height: 844, preset: "iphone-16" },
], components: [] };
const run = (state, commands) => runCommands(state, project, commands);
const boxes = r => describeCanvas(createModel(r.state, project)).screens.map(s => ({ x: s.x, y: s.y - 32, width: s.width, height: s.height + 32, ref: s.ref }));
const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

// An empty canvas: the first screen is in the middle, not at a corner.
const first = await run(null, [{ command: "screen.add", source: "home" }]);
const at = first.results[0];
assert.ok(Math.abs(at.x + at.width / 2 - extent.width / 2) <= 100 && Math.abs(at.y + at.height / 2 - extent.height / 2) <= 100, "the middle of an empty canvas");
assert.equal(at.warnings, undefined);

// The next ones go beside it, on the same top line, never on top, and stay near.
const many = await run(null, [{ command: "screen.add", source: "home" }, ...Array.from({ length: 11 }, () => ({ command: "screen.add", source: "phone" })), { command: "text.create", text: "A note about the flow" }]);
const all = boxes(many);
for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) assert.equal(overlap(all[i], all[j]), false, `${i} and ${j} do not overlap`);
const ys = new Set(all.slice(0, 6).map(box => box.y));
assert.equal(ys.size, 1, "a row shares its top line");
const left = Math.min(...all.map(b => b.x)), right = Math.max(...all.map(b => b.x + b.width)), top = Math.min(...all.map(b => b.y)), bottom = Math.max(...all.map(b => b.y + b.height));
assert.ok(right - left < 14000 && bottom - top < 6000, `a dozen screens stay in one tidy group (${right - left} by ${bottom - top})`);
assert.ok(left > 20000 && right < 60000, "and near the middle of the canvas");
assert.ok(many.results.every(item => !item.warnings));
const text = many.results.at(-1);
assert.ok(text.x > 0 && text.y > 0, "a text with no position is placed too");

// Beside what is already there, even at the corner where a project's own pages are.
const corner = await run({ version: 1, removedSources: [], instances: [], screens: {}, order: [] }, [{ command: "screen.add", source: "phone" }, { command: "screen.add", source: "phone" }]);
assert.ok(corner.results[0].x < 3000 && corner.results[0].y < 3000, "next to the project's own pages, not dragged to the middle");
assert.ok(corner.results[1].x > corner.results[0].x, "and further along");

// near: to the right of that object.
const near = await run(null, [{ command: "screen.add", source: "home", x: 5000, y: 5000, as: "a" }, { command: "screen.add", source: "phone", x: 20000, y: 5000, as: "b" }, { command: "screen.add", source: "phone", near: "$a" }, { command: "text.create", text: "beside b", near: "$b" }]);
assert.ok(near.results[2].x >= 5000 + 1440 + GAP && near.results[2].x < 5000 + 1440 + 400 && near.results[2].y === 5000, "right of `near`, on its top line");
assert.ok(near.results[3].x >= 20000 + 393 && near.results[3].x < 21000, "a text beside a screen");

// A position the agent chose: warned when it crowds, hides or strays.
const warned = await run(null, [
  { command: "screen.add", source: "home", x: 5000, y: 5000 },
  { command: "screen.add", source: "phone", x: 5200, y: 5300 },
  { command: "screen.add", source: "phone", x: 30000, y: 30000 },
  { command: "text.create", x: 5050, y: 5100, text: "on top" },
  { command: "text.create", x: 5000, y: 4800, text: "beside, fine" },
  { command: "decision.create", x: 70000, y: 40000 },
  { command: "section.create", x: 100, y: 100, width: 800, height: 600 },
]);
const w = warned.results.map(item => item.warnings?.join(" ") ?? "");
assert.equal(w[0], "", "the first is fine"); assert.match(w[1], /overlaps screen:/); assert.match(w[2], /pixels from the nearest object/);
assert.match(w[3], /overlaps screen:/); assert.equal(w[4], "");
assert.match(w[5], /pixels from the nearest object/); assert.match(w[6], /pixels from the nearest object/);
const lonely = await run(null, [{ command: "text.create", x: 100, y: 100, text: "alone at the edge" }]);
assert.match(lonely.results[0].warnings[0], /from the edge of the canvas/);
assert.ok(warned.state, "a warning does not stop the command");
await assert.rejects(() => run(null, [{ command: "text.create", x: 100, text: "half" }]), /both x and y, or neither/);

// A section that wraps some things and spills over another gives a warning.
const spill = await run(null, [{ command: "screen.add", source: "home", x: 5000, y: 5000, as: "a" }, { command: "screen.add", source: "phone", x: 6550, y: 5000, as: "b" }, { command: "section.wrap", refs: ["$a"], title: "Only home" }]);
const both = await run(null, [{ command: "screen.add", source: "home", x: 5000, y: 5000, as: "a" }, { command: "screen.add", source: "phone", x: 6550, y: 5000, as: "b" }, { command: "section.wrap", refs: ["$a", "$b"], title: "Both" }]);
assert.match(spill.results[2].warnings?.join(" ") ?? "", /overlaps screen:.*which it does not hold/, "wrapping one of two close screens catches the other");
assert.equal(both.results[2].warnings, undefined, "wrapping both is fine");

// The helpers on their own.
assert.throws(() => freeSpot({ screens: [], texts: [], sections: [], decisions: [], arrows: [] }, { width: extent.width, height: 100 }), /no free place/, "a thing that cannot fit anywhere says so");
assert.deepEqual(warningsFor({ screens: [], texts: [], sections: [], decisions: [], arrows: [] }, { x: 38000, y: 21000, width: 500, height: 500 }), [], "the middle of an empty canvas is fine");
console.log("PASS placement: the middle when empty, beside the others, wrapping rows, near, and warnings for a chosen position");
