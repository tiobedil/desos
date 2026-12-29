// Everything a person can do on the canvas has a command, or a stated reason it needs none. The Guide (client/shortcuts.js)
// and the Tips (client/tips.js) list what a person can do; a row added there without an entry in src/document/parity.js fails here.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parity } from "../../src/document/parity.js";
import { documentCommands } from "../../src/document/index.js";

const labelsOf = async file => (await readFile(new URL(`../../client/${file}`, import.meta.url), "utf8")).split("\n").flatMap(line => { const match = line.match(/^\s{4}\['(.+?)',\s/); return match ? [match[1].replace(/\\u2019/g, "\u2019")] : []; });
const guide = await labelsOf("shortcuts.js"), tips = await labelsOf("tips.js");
assert.ok(guide.length > 60 && tips.length > 40, "the Guide and the Tips were read");

const missing = [...guide.map(label => `Guide: ${label}`), ...tips.map(label => `Tips: ${label}`)].filter(row => !(row.replace(/^(Guide|Tips): /, "") in parity));
assert.deepEqual(missing, [], `Add these to src/document/parity.js (a command that does it, or why it needs none):\n  ${missing.join("\n  ")}`);

const known = new Set([...guide, ...tips]);
const stale = Object.keys(parity).filter(label => !known.has(label));
assert.deepEqual(stale, [], `These rows of src/document/parity.js are not in the Guide or Tips any more:\n  ${stale.join("\n  ")}`);

const names = new Set(documentCommands.map(spec => spec.name));
for (const [label, row] of Object.entries(parity)) {
  assert.ok(row.commands || row.view, `${label} needs commands or a view reason`);
  for (const name of row.commands ?? []) assert.ok(names.has(name), `${label}: there is no command ${name}`);
  if (row.view) assert.ok(row.view.length > 12, `${label}: say why no command is needed`);
}

// Every command is how a person does something, and says what.
const used = new Set(Object.values(parity).flatMap(row => row.commands ?? []));
const unused = [...names].filter(name => !used.has(name));
assert.deepEqual(unused, [], `These commands are not in any row of src/document/parity.js: ${unused.join(", ")}`);
for (const spec of documentCommands) {
  assert.ok(spec.summary?.length > 20, `${spec.name} needs a summary`);
  assert.ok(spec.ui?.length > 3, `${spec.name} needs to say what a person does to get the same`);
  for (const [name, rule] of Object.entries(spec.args)) assert.ok(rule.type, `${spec.name}.${name} needs a type`);
}
// Every command is run by at least one test.
const tests = (await Promise.all(["document", "document-cli", "canvases", "document-placement", "document-mcp-process", "page-folders", "component-manager", "product-changelog"].map(name => readFile(new URL(`./${name}.mjs`, import.meta.url), "utf8")))).join("\n");
const untested = [...names].filter(name => !tests.includes(`"${name}"`));
assert.deepEqual(untested, [], `These commands are run by no test: ${untested.join(", ")}`);
assert.equal(new Set(documentCommands.map(spec => spec.name)).size, documentCommands.length, "command names are unique");
console.log(`PASS parity: ${guide.length} Guide rows and ${tips.length} Tips rows each have a command or a reason; ${names.size} commands all used`);
