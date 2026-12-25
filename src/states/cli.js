// The command line of states: `desos state <action> ...` (see commands.js) and `desos skill states`.
import path from "node:path";
import { readFile, mkdir, writeFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { DocumentError } from "../document/format.js";

/** The skills the package ships, by name: the file is the one true copy, and moves with the package's version. */
export const SKILLS = {
  states: fileURLToPath(new URL("../../skills/desos-states/SKILL.md", import.meta.url)),
  "product-changelog": fileURLToPath(new URL("../../skills/desos-product-changelog/SKILL.md", import.meta.url)),
};
const PRODUCT_CHANGELOG_WORK = "Mandatory for the product change log of a desos project (what changed in the product the project builds, by day, with the pages and states each change touched): for filling it from the project's git history when it is new or the package was just updated, and for adding an entry after every change a user would notice.";

const OWN = new Set(["title", "start", "from", "replace", "base"]);

/** A state action's arguments from the words and flags of the command line. */
export async function stateArgs(action, words, flags) {
  const args = {};
  const two = (a, b) => { if (words[0] !== undefined) args[a] = words[0]; if (words[1] !== undefined) args[b] = words[1]; };
  if (action === "add" || action === "remove") two("page", "name");
  else if (action === "promote") two("from", "to");
  else if (action === "check" && words[0] !== undefined) args.state = words[0];
  if (words.length > (action === "check" ? 1 : action === "list" ? 0 : 2)) throw new DocumentError(`Unexpected "${words.at(-1)}". \`desos help\` shows how to write state ${action}.`);
  for (const [name, value] of Object.entries(flags)) {
    if (!OWN.has(name)) continue;
    if (name === "from") args.source = await readFile(String(value), "utf8").catch(() => { throw new DocumentError(`Cannot read ${value}.`); });
    else if (name === "replace") args.replace = value === true || value === "true";
    else args[name] = String(value);
  }
  return args;
}

/** A pointer an agent's skill folder holds: short, so it never goes stale; the skill itself comes from the installed package. */
const STUB_DESCRIPTION = {
  states: `Mandatory for any work on the states of desos pages (a page shown in one state - empty, filled, error, signed in or out - as a frame on the canvas), for adding, changing, checking, removing or promoting them, and for any change to a page that has states. Read the full procedure from the installed package before acting.`,
  "product-changelog": PRODUCT_CHANGELOG_WORK,
};
const STUB_BEFORE = { states: "Before doing anything with states", "product-changelog": "Before filling or changing the product change log, or after a change to the product that a user would notice" };
export const skillStub = name => `---
name: desos-${name}
description: ${STUB_DESCRIPTION[name]}
---

# desos ${name}

The procedure lives in the installed package, so it always matches its version. ${STUB_BEFORE[name]}, run:

\`\`\`bash
npx desos skill ${name}
\`\`\`

and follow what it prints, step by step.
`;

export async function skillCommand(words, flags, { out, root }) {
  const [name] = words;
  if (!name || !Object.hasOwn(SKILLS, name)) throw new DocumentError(`Say which skill: ${Object.keys(SKILLS).join(", ")}. For example \`desos skill states\`.`);
  if (flags.install) {
    const written = [];
    for (const folder of [".agents/skills", ".claude/skills"]) {
      const file = path.join(root, folder, `desos-${name}`, "SKILL.md");
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, skillStub(name));
      written.push(path.relative(root, file));
      // Before the rename (the package was tio-canvas) the stub had another name; drop it when it is only our pointer.
      const old = path.join(root, folder, `tio-canvas-${name}`);
      const oldStub = await readFile(path.join(old, "SKILL.md"), "utf8").catch(() => "");
      if (oldStub.includes(`npx tio-canvas skill ${name}`)) { await rm(old, { recursive: true, force: true }); written.push(`${path.relative(root, old)} (removed: renamed)`); }
    }
    out(`${JSON.stringify({ ok: true, written, note: "These point at the package's skill. Commit them, and keep the rule in AGENTS.md that makes the skill mandatory (docs/integration.md has it)." }, null, 2)}\n`);
    return 0;
  }
  out(await readFile(SKILLS[name], "utf8"));
  return 0;
}
