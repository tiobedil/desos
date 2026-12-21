// The product change log as commands: what an agent writes with `desos do` and the Product change log app reads. One file of the
// project, per page, per state and global; a change that touched some pages is written into each, one that touched all into global.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { openCanvas, documentCommands } from "../../src/document/index.js";
import { main } from "../../src/cli.js";
import { parseChangelog, changelogText, isDay, parseScope } from "../../src/product-changelog.js";

const dir = await mkdtemp(path.join(tmpdir(), "desos-product-changelog-"));
const page = (id, kind) => `{ id: "${id}", kind: "${kind}", title: "${id[0].toUpperCase()}${id.slice(1)}", src: "/${id}.html", x: 0, y: 0, width: 800, height: 600, preset: "custom" }`;
const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: dir, stdio: "pipe" }).toString();
try {
  await mkdir(path.join(dir, "dev/canvas/states/login"), { recursive: true });
  await mkdir(path.join(dir, "dev/site"), { recursive: true });
  await writeFile(path.join(dir, "dev/canvas/pages.js"), `export const pages = [${page("home", "production")}, ${page("login", "production")}, ${page("lab", "prototype")}];\n`);
  await writeFile(path.join(dir, "dev/canvas/states/login/empty.mjs"), "export default { title: 'Empty', steps: [] };\n");
  const doc = await openCanvas({ root: dir, scan: false });
  const run = async commands => (await doc.apply(commands)).results;
  const file = () => readFile(path.join(dir, "dev/canvas/product-changelog.json"), "utf8");
  const refuses = async (commands, pattern) => { await assert.rejects(run(commands), pattern); };

  // Nothing is written until something is: every page and state is listed, empty.
  const [first] = await run([{ command: "productChangelog.list" }]);
  assert.deepEqual(first.scopes.map(item => [item.scope, item.kind, item.changes]), [["global", "global", 0], ["page:home", "page", 0], ["page:login", "page", 0], ["state:login/empty", "state", 0], ["page:lab", "page", 0]]);
  assert.equal(first.reviewedThrough, null);
  await assert.rejects(file(), "no file yet");

  // A change goes into each page it touched; one that touched every page goes into global alone.
  const [some] = await run([{ command: "productChangelog.add", scopes: ["home", "login"], type: "new", text: "Sign in remembers you.", day: "2026-12-16" }]);
  assert.deepEqual(some.scopes, ["page:home", "page:login"], "two pages of three: shown in each, never in global");
  const [every] = await run([{ command: "productChangelog.add", scopes: ["home", "login", "lab"], type: "improved", text: "Everything loads faster.", day: "2026-12-17" }]);
  assert.deepEqual(every.scopes, ["global"], "every page: global alone");
  assert.match(every.note, /every page/);
  await refuses([{ command: "productChangelog.add", scopes: ["global", "home"], type: "new", text: "x" }], /do not list it with pages/);
  await refuses([{ command: "productChangelog.add", scopes: ["nope"], type: "new", text: "x" }], /not a page in pages\.js/);
  await refuses([{ command: "productChangelog.add", scopes: ["home"], type: "great", text: "x" }], /one of new, improved, fixed, faster/);
  await refuses([{ command: "productChangelog.add", scopes: ["home"], type: "new", text: "x", day: "2026-13-40" }], /YYYY-MM-DD/);
  await refuses([{ command: "productChangelog.add", scopes: ["home"], type: "new", text: "   " }], /cannot be empty/);
  // A change is dated the day it was made: never a day to come.
  await refuses([{ command: "productChangelog.add", scopes: ["home"], type: "new", text: "x", day: "2099-01-01" }], /in the future/);
  await refuses([{ command: "productChangelog.edit", id: every.id, day: "2099-01-01" }], /in the future/);
  // Every page, with a removed page and a state beside them, is still one change for the whole product.
  const [wide] = await run([{ command: "productChangelog.add", scopes: ["home", "login", "lab", "page:old", "login/empty"], type: "faster", text: "Pages open at once.", day: "2026-12-14" }]);
  assert.deepEqual(wide.scopes, ["global"]); await run([{ command: "productChangelog.remove", id: wide.id }]);
  // A state, and a page that no longer exists (its history is kept, with the title it had).
  await run([{ command: "productChangelog.add", scopes: ["login/empty"], type: "fixed", text: "The empty form shows a hint.", day: "2026-12-12" }]);
  await run([{ command: "productChangelog.add", scopes: ["page:pricing"], type: "new", text: "A pricing page.", day: "2026-10-01", title: "Pricing" }]);
  const [after] = await run([{ command: "productChangelog.list" }]);
  assert.deepEqual(after.scopes.map(item => [item.scope, item.kind, item.changes, item.latest]), [
    ["global", "global", 1, "2026-12-17"], ["page:home", "page", 1, "2026-12-16"], ["page:login", "page", 1, "2026-12-16"], ["state:login/empty", "state", 1, "2026-12-12"], ["page:lab", "page", 0, null], ["page:pricing", "deleted", 1, "2026-10-01"],
  ], "counts and the latest day; a removed page is 'deleted' and keeps its title");
  assert.equal(after.scopes.at(-1).title, "Pricing");

  // Reading: by scope, by day, and a search across scopes.
  const [home] = await run([{ command: "productChangelog.get", scope: "home" }]);
  assert.deepEqual(home.days.map(item => item.day), ["2026-12-16"]);
  await run([{ command: "productChangelog.add", scopes: ["home"], type: "fixed", text: "The Sign in button no longer jumps.", day: "2026-12-18" }]);
  const [both] = await run([{ command: "productChangelog.get", scope: "page:home" }]);
  assert.deepEqual(both.days.map(item => item.day), ["2026-12-18", "2026-12-16"], "newest day first");
  const [one] = await run([{ command: "productChangelog.get", scope: "home", day: "2026-12-16" }]);
  assert.equal(one.days.length, 1);
  const [search] = await run([{ command: "productChangelog.search", query: "sign in" }]);
  assert.deepEqual(search.matches.map(item => [item.scope, item.day]), [["page:home", "2026-12-18"], ["page:home", "2026-12-16"], ["page:login", "2026-12-16"]], "every scope, newest day first, not case sensitive");
  assert.equal((await run([{ command: "productChangelog.search", query: "sign in", scope: "login" }]))[0].count, 1);

  // All changes: every day, newest first; Global, then the pages in the Page Manager's order, then a page's states; a removed page last.
  const [all] = await run([{ command: "productChangelog.all" }]);
  assert.deepEqual(all.days.map(item => [item.day, item.count]), [["2026-12-18", 1], ["2026-12-17", 1], ["2026-12-16", 2], ["2026-12-12", 1], ["2026-10-01", 1]]);
  assert.deepEqual(all.days[2].groups.map(item => [item.scope, item.items.length]), [["page:home", 1], ["page:login", 1]], "a change written into two pages is in both");
  assert.deepEqual(all.days[3].groups.map(item => [item.scope, item.items.length, item.states.map(state => state.title)]), [["page:login", 0, ["Empty"]]], "a state with no change of its page still shows under it");
  assert.deepEqual(all.days[4].groups.map(item => [item.title, item.gone]), [["Pricing", true]]);
  assert.deepEqual([all.more, all.changes, all.dates.length], [false, 6, 5]);
  const [paged] = await run([{ command: "productChangelog.all", limit: 2 }]);
  assert.deepEqual([paged.days.map(item => item.day), paged.more], [["2026-12-18", "2026-12-17"], true], "a few days at a time");
  const [rest] = await run([{ command: "productChangelog.all", limit: 2, before: "2026-12-17" }]);
  assert.deepEqual([rest.days.map(item => item.day), rest.more], [["2026-12-16", "2026-12-12"], true], "before: the next batch");
  const [ranged] = await run([{ command: "productChangelog.all", from: "2026-12-12", to: "2026-12-16", limit: 1 }]);
  assert.deepEqual([ranged.days.map(item => item.day), ranged.more, ranged.changes, ranged.dates.length], [["2026-12-16"], true, 3, 5], "a range holds the days, and every day with changes is still listed for a calendar");
  // A name keeps the pages and states that match: a state keeps its page around it, and no other state of that page.
  const [named] = await run([{ command: "productChangelog.all", query: "empty" }]);
  assert.deepEqual(named.days.map(item => [item.day, item.groups.map(group => [group.title, group.items.length, group.states.map(state => state.title)])]), [["2026-12-12", [["Login", 0, ["Empty"]]]]]);
  const [byPage] = await run([{ command: "productChangelog.all", query: "login" }]);
  assert.deepEqual(byPage.days.map(item => [item.day, item.groups.map(group => [group.title, group.items.length, group.states.length])]), [["2026-12-16", [["Login", 1, 0]]]], "a page that matches keeps its own changes, and no state that does not match");
  assert.equal((await run([{ command: "productChangelog.all", query: "zzz" }]))[0].days.length, 0);
  await refuses([{ command: "productChangelog.all", from: "2026-12-20", to: "2026-12-01" }], /after/);
  await refuses([{ command: "productChangelog.all", before: "soon" }], /YYYY-MM-DD/);

  // Edit and remove work by id, in every scope the change is in.
  const [edited] = await run([{ command: "productChangelog.edit", id: some.id, text: "Sign in remembers you for a month.", day: "2026-12-15" }]);
  assert.deepEqual(edited.scopes, ["page:home", "page:login"]);
  assert.deepEqual((await run([{ command: "productChangelog.get", scope: "login" }]))[0].days.map(item => [item.day, item.items[0].text]), [["2026-12-15", "Sign in remembers you for a month."]]);
  await refuses([{ command: "productChangelog.edit", id: some.id }], /Say what changes/);
  await run([{ command: "productChangelog.remove", id: some.id }]);
  assert.deepEqual((await run([{ command: "productChangelog.get", scope: "login" }]))[0].days, [], "a scope left with nothing has no days");
  await refuses([{ command: "productChangelog.remove", id: "nope" }], /no change with the id/);

  // A batch is all or nothing: a later mistake puts the file back.
  const before = await file();
  await refuses([{ command: "productChangelog.add", scopes: ["lab"], type: "new", text: "Lab begins." }, { command: "productChangelog.add", scopes: ["nope"], type: "new", text: "x" }], /not a page/);
  assert.equal(await file(), before, "the first command of a failed batch is undone");

  // The file is plain, versioned and stable; a damaged or foreign file reads as empty.
  const saved = JSON.parse(before);
  assert.equal(saved.format, "desos-product-changelog"); assert.equal(saved.version, 1);
  assert.equal(changelogText(parseChangelog(before)), before, "reading and writing gives the same text");
  assert.deepEqual(parseChangelog("not json"), { reviewedThrough: null, scopes: {} });
  assert.deepEqual(parseChangelog('{"format":"other","scopes":{}}'), { reviewedThrough: null, scopes: {} });
  assert.ok(isDay("2026-02-28") && !isDay("2026-02-30") && !isDay("26-1-1"));
  assert.deepEqual(parseScope("state:login/empty"), { kind: "state", page: "login", name: "empty" });
  assert.equal(parseScope("page:"), null);

  // History: the commits not yet reviewed, oldest first, with the pages their files point at, then marked reviewed.
  await run([{ command: "productChangelog.list" }]);
  await assert.rejects(run([{ command: "productChangelog.commits" }]), /not a git repository/);
  git("init", "-q"); await writeFile(path.join(dir, "dev/site/home.html"), "a"); git("add", "-A"); git("commit", "-qm", "first: a home page");
  await writeFile(path.join(dir, "dev/site/home.html"), "ab"); git("commit", "-qam", "second", "-m", "- the home page grew");
  const [log] = await run([{ command: "productChangelog.commits", limit: 1 }]);
  assert.equal(log.remaining, 2); assert.equal(log.commits.length, 1, "limit caps the batch");
  assert.equal(log.commits[0].subject, "first: a home page");
  assert.ok(log.commits[0].files.includes("dev/site/home.html"));
  assert.deepEqual(log.commits[0].pages, ["home", "login"], "a file named after a page, or inside its folder (its states), points at it");
  assert.match(log.commits[0].day, /^\d{4}-\d{2}-\d{2}$/);
  const [reviewed] = await run([{ command: "productChangelog.review", through: log.commits[0].sha }]);
  assert.equal(reviewed.remaining, 1);
  const [next] = await run([{ command: "productChangelog.commits" }]);
  assert.deepEqual(next.commits.map(item => item.subject), ["second"]);
  assert.match(next.commits[0].body, /the home page grew/);
  assert.equal((await run([{ command: "productChangelog.list" }]))[0].behind, 1, "the list says how many commits are not in yet");
  await refuses([{ command: "productChangelog.review", through: "0000000" }], /not a commit/);
  await run([{ command: "productChangelog.review", through: "HEAD" }]);
  assert.equal((await run([{ command: "productChangelog.commits" }]))[0].commits.length, 0);
  // The release commit after every merge is not counted, so an up to date log stays at 0.
  await writeFile(path.join(dir, "dev/site/home.html"), "abc"); git("commit", "-qam", "chore(release): 1.0.1 [skip ci]");
  assert.equal((await run([{ command: "productChangelog.list" }]))[0].behind, 0, "a release commit is not behind");
  assert.equal((await run([{ command: "productChangelog.commits" }]))[0].commits.length, 0, "and is not listed");
  // A commit the log was reviewed through that left the history (a rebase) is said out loud, not silently started over.
  const keep = await readFile(path.join(dir, "dev/canvas/product-changelog.json"), "utf8");
  await writeFile(path.join(dir, "dev/canvas/product-changelog.json"), keep.replace(/"reviewedThrough": "[0-9a-f]+"/, '"reviewedThrough": "' + "1".repeat(40) + '"'));
  const [lost] = await run([{ command: "productChangelog.commits" }]);
  assert.match(lost.warning, /not in this history any more/); assert.equal(lost.commits.length, 2, "every commit is listed again");
  // The command line writes it too (an array comes as JSON), and the skill is printed and installed as a pointer.
  let out = "", err = "";
  const io = { out: text => { out += text; }, err: text => { err += text; } };
  assert.equal(await main(["do", "productChangelog.add", "--scopes", '["lab"]', "--type", "faster", "--text", "Lab opens at once.", "--day", "2026-12-18", "--root", dir], io), 0, err);
  assert.deepEqual(JSON.parse(out).results[0].scopes, ["page:lab"]);
  out = "";
  assert.equal(await main(["skill", "product-changelog"], io), 0);
  assert.match(out, /^---\nname: desos-product-changelog/);
  out = "";
  assert.equal(await main(["skill", "product-changelog", "--install", "--root", dir], io), 0);
  assert.match(await readFile(path.join(dir, ".claude/skills/desos-product-changelog/SKILL.md"), "utf8"), /npx desos skill product-changelog/);
  const skill = await readFile(new URL("../../skills/desos-product-changelog/SKILL.md", import.meta.url), "utf8");
  for (const spec of documentCommands.filter(item => item.group === "productChangelog")) assert.ok(skill.includes(`\`${spec.name}`), `the skill explains ${spec.name}`);
  for (const word of ["global", "Deleted pages", "behind", "reviewedThrough", "page:<id>"]) assert.ok(skill.includes(word), `the skill says "${word}"`);
  console.log("PASS product change log: scopes, collapse to global, deleted pages, find, edit, remove, all or nothing, commits and review");
} finally {
  await rm(dir, { recursive: true, force: true });
}
