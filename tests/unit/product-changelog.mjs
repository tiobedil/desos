// The product change log as commands: what an agent writes with `desos do` and the Product change log app reads. One file of the
// project; a change is written once with the pages and states it touched, none when it touched every page. A version 1 file (a
// copy of a change per page) is read and written again as this shape.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { openCanvas, documentCommands } from "../../src/document/index.js";
import { main } from "../../src/cli.js";
import { parseChangelog, changelogText, isDay } from "../../src/product-changelog.js";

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
  assert.deepEqual(first.pages.map(item => [item.page, item.kind, item.changes]), [["home", "page", 0], ["login", "page", 0], ["login/empty", "state", 0], ["lab", "page", 0]]);
  assert.deepEqual([first.changes, first.whole, first.reviewedThrough], [0, 0, null]);
  await assert.rejects(file(), "no file yet");

  // A change is written once, with its pages; one that touched every page is kept with none.
  const add = (pages, type, title, day, extra = {}) => run([{ command: "productChangelog.add", pages, type, title, day, ...extra }]).then(([made]) => made);
  const some = await add(["home", "login"], "new", "Sign in remembers you", "2026-12-16", { detail: "For a month on the same device." });
  assert.deepEqual(some.pages, ["home", "login"]);
  const every = await add(["home", "login", "lab"], "improved", "Everything loads faster", "2026-12-17");
  assert.deepEqual(every.pages, []); assert.match(every.note, /every page/);
  const whole = await add(["all"], "fixed", "Dates show the right day", "2026-12-17");
  assert.deepEqual(whole.pages, []);
  await refuses([{ command: "productChangelog.add", pages: ["all", "home"], type: "new", title: "x" }], /do not list it with pages/);
  await refuses([{ command: "productChangelog.add", pages: ["nope"], type: "new", title: "x" }], /not a page in pages\.js/);
  await refuses([{ command: "productChangelog.add", pages: [], type: "new", title: "x" }], /"pages" is a list/);
  await refuses([{ command: "productChangelog.add", pages: ["home"], type: "great", title: "x" }], /one of new, improved, fixed, faster/);
  await refuses([{ command: "productChangelog.add", pages: ["home"], type: "new", title: "x", day: "2026-13-40" }], /YYYY-MM-DD/);
  await refuses([{ command: "productChangelog.add", pages: ["home"], type: "new", title: "   " }], /cannot be empty/);
  await refuses([{ command: "productChangelog.add", pages: ["home"], type: "new", title: "x".repeat(91) }], /at most 90/);
  await refuses([{ command: "productChangelog.add", pages: ["home"], type: "new", title: "x", detail: "y".repeat(401) }], /at most 400/);
  await refuses([{ command: "productChangelog.add", pages: ["home"], type: "new", title: "x", day: "2099-01-01" }], /in the future/);
  await refuses([{ command: "productChangelog.edit", id: every.id, day: "2099-01-01" }], /in the future/);
  // Every page, with a removed page and a state beside them, is still one change for the whole product.
  const wide = await add(["home", "login", "lab", "page:old", "login/empty"], "faster", "Pages open at once", "2026-12-14");
  assert.deepEqual(wide.pages, []); await run([{ command: "productChangelog.remove", id: wide.id }]);
  // A state, and a page that no longer exists (its history is kept, with the title it had).
  await add(["login/empty"], "fixed", "The empty form shows a hint", "2026-12-12");
  await add(["page:pricing"], "new", "A pricing page", "2026-10-01", { pageName: "Pricing" });
  const [after] = await run([{ command: "productChangelog.list" }]);
  assert.deepEqual(after.pages.map(item => [item.page, item.kind, item.changes, item.latest]), [
    ["home", "page", 1, "2026-12-16"], ["login", "page", 1, "2026-12-16"], ["login/empty", "state", 1, "2026-12-12"], ["lab", "page", 0, null], ["pricing", "deleted", 1, "2026-10-01"],
  ], "counts and the latest day; a removed page is 'deleted'");
  assert.deepEqual([after.pages.at(-1).title, after.changes, after.whole, after.latest], ["Pricing", 5, 2, "2026-12-17"]);

  // Reading: day by day, newest first; by page (its states too), by day, by range, a few days at a time.
  const get = args => run([{ command: "productChangelog.get", ...args }]).then(([found]) => found);
  const titles = found => found.days.map(entry => [entry.day, entry.changes.map(change => change.title)]);
  const all = await get({});
  assert.deepEqual(titles(all), [["2026-12-17", ["Dates show the right day", "Everything loads faster"]], ["2026-12-16", ["Sign in remembers you"]], ["2026-12-12", ["The empty form shows a hint"]], ["2026-10-01", ["A pricing page"]]], "newest day first, the last written first inside a day");
  assert.deepEqual(all.days[1].changes[0], { id: some.id, type: "new", title: "Sign in remembers you", detail: "For a month on the same device.", pages: ["home", "login"] });
  assert.deepEqual(all.names, { home: "Home", login: "Login", "login/empty": "Login / Empty", pricing: "Pricing" });
  assert.equal(all.more, false);
  assert.deepEqual((await get({ page: "login" })).days.map(entry => entry.day), ["2026-12-16", "2026-12-12"], "a page holds its states' changes");
  assert.deepEqual((await get({ page: "login/empty" })).days.map(entry => entry.day), ["2026-12-12"]);
  assert.deepEqual((await get({ page: "page:pricing" })).days.map(entry => entry.day), ["2026-10-01"]);
  assert.deepEqual((await get({ page: "all" })).days.map(entry => entry.day), ["2026-12-17"], "only the changes of the whole product");
  assert.equal((await get({ day: "2026-12-16" })).days.length, 1);
  assert.deepEqual((await get({ from: "2026-12-12", to: "2026-12-16" })).days.map(entry => entry.day), ["2026-12-16", "2026-12-12"]);
  const paged = await get({ limit: 2 });
  assert.deepEqual([paged.days.map(entry => entry.day), paged.more], [["2026-12-17", "2026-12-16"], true]);
  assert.deepEqual((await get({ limit: 2, before: "2026-12-16" })).days.map(entry => entry.day), ["2026-12-12", "2026-10-01"]);
  await refuses([{ command: "productChangelog.get", from: "2026-12-20", to: "2026-12-01" }], /after/);
  await refuses([{ command: "productChangelog.get", before: "soon" }], /YYYY-MM-DD/);
  // Search: title, detail and page names.
  const search = (query, extra = {}) => run([{ command: "productChangelog.search", query, ...extra }]).then(([found]) => found.matches.map(item => item.title));
  assert.deepEqual(await search("SIGN IN"), ["Sign in remembers you"]);
  assert.deepEqual(await search("same device"), ["Sign in remembers you"], "the detail");
  assert.deepEqual(await search("empty"), ["The empty form shows a hint"], "a state's name");
  assert.deepEqual(await search("login"), ["Sign in remembers you", "The empty form shows a hint"], "a page's name");
  assert.deepEqual(await search("login", { page: "home" }), ["Sign in remembers you"]);

  // Edit and remove work by id.
  const [edited] = await run([{ command: "productChangelog.edit", id: some.id, title: "Sign in remembers you for a month", detail: "", day: "2026-12-15", pages: ["home"] }]);
  assert.deepEqual([edited.day, edited.pages], ["2026-12-15", ["home"]]);
  assert.deepEqual((await get({ page: "home" })).days, [{ day: "2026-12-15", changes: [{ id: some.id, type: "new", title: "Sign in remembers you for a month", pages: ["home"] }] }]);
  await refuses([{ command: "productChangelog.edit", id: some.id }], /Say what changes/);
  await run([{ command: "productChangelog.remove", id: some.id }]);
  assert.deepEqual((await get({ page: "home" })).days, []);
  await refuses([{ command: "productChangelog.remove", id: "nope" }], /no change with the id/);

  // A batch is all or nothing: a later mistake puts the file back.
  const before = await file();
  await refuses([{ command: "productChangelog.add", pages: ["lab"], type: "new", title: "Lab begins" }, { command: "productChangelog.add", pages: ["nope"], type: "new", title: "x" }], /not a page/);
  assert.equal(await file(), before, "the first command of a failed batch is undone");

  // The file is plain, versioned and stable; a damaged or foreign file reads as empty.
  const saved = JSON.parse(before);
  assert.equal(saved.format, "desos-product-changelog"); assert.equal(saved.version, 2);
  assert.deepEqual(Object.keys(saved.changes), ["2026-10-01", "2026-12-12", "2026-12-17"], "days oldest first");
  assert.deepEqual(saved.names, { "login/empty": "Login / Empty", pricing: "Pricing" }, "only the names still used");
  assert.equal(changelogText(parseChangelog(before)), before, "reading and writing gives the same text");
  const nothing = { reviewedThrough: null, names: {}, changes: [] };
  assert.deepEqual(parseChangelog("not json"), nothing);
  assert.deepEqual(parseChangelog('{"format":"other","changes":{}}'), nothing);
  assert.ok(isDay("2026-02-28") && !isDay("2026-02-30") && !isDay("26-1-1"));

  // A version 1 file: copies of a change (one id, or the same words on one day) become one change; global has no pages.
  const item = (id, text, extra = {}) => ({ id, type: "new", text, ...extra });
  const old = JSON.stringify({ format: "desos-product-changelog", version: 1, reviewedThrough: "abc", scopes: {
    global: { entries: { "2026-12-10": [item("g", "Everywhere")] } },
    "page:home": { title: "Home", entries: { "2026-12-11": [item("a", "Both", { commit: "c1" }), item("b", "Said twice")] } },
    "page:login": { title: "Login", entries: { "2026-12-11": [item("a", "Both"), item("c", "Said twice")] } },
    "state:login/empty": { title: "Login / Empty", entries: { "2026-12-11": [item("a", "Both")] } },
  } });
  const moved = parseChangelog(old);
  assert.equal(moved.reviewedThrough, "abc");
  assert.deepEqual(moved.changes.map(change => [change.id, change.day, change.title, change.pages, change.commit]), [
    ["g", "2026-12-10", "Everywhere", [], ""], ["a", "2026-12-11", "Both", ["home", "login", "login/empty"], "c1"], ["b", "2026-12-11", "Said twice", ["home", "login"], ""],
  ]);
  assert.deepEqual(moved.names, { home: "Home", login: "Login", "login/empty": "Login / Empty" });
  const path1 = path.join(dir, "dev/canvas/product-changelog.json");
  await writeFile(path1, old);
  assert.equal((await run([{ command: "productChangelog.list" }]))[0].changes, 3, "read as it is");
  assert.equal(await file(), old, "reading writes nothing");
  await run([{ command: "productChangelog.edit", id: "b", detail: "Once is enough." }]);
  assert.equal(JSON.parse(await file()).version, 2, "the next change writes the new shape");
  assert.equal((await run([{ command: "productChangelog.list" }]))[0].changes, 3, "with nothing lost");
  // A file of a later version is never written over.
  const later = JSON.stringify({ format: "desos-product-changelog", version: 3, something: [] });
  await writeFile(path1, later);
  await refuses([{ command: "productChangelog.add", pages: ["lab"], type: "new", title: "x" }], /newer version/);
  assert.equal(await file(), later);
  await writeFile(path1, before);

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
  assert.equal(await main(["do", "productChangelog.add", "--pages", '["lab"]', "--type", "faster", "--title", "Lab opens at once", "--day", "2026-12-18", "--root", dir], io), 0, err);
  assert.deepEqual(JSON.parse(out).results[0].pages, ["lab"]);
  out = "";
  assert.equal(await main(["skill", "product-changelog"], io), 0);
  assert.match(out, /^---\nname: desos-product-changelog/);
  out = "";
  assert.equal(await main(["skill", "product-changelog", "--install", "--root", dir], io), 0);
  assert.match(await readFile(path.join(dir, ".claude/skills/desos-product-changelog/SKILL.md"), "utf8"), /npx desos skill product-changelog/);
  const skill = await readFile(new URL("../../skills/desos-product-changelog/SKILL.md", import.meta.url), "utf8");
  for (const spec of documentCommands.filter(item => item.group === "productChangelog")) assert.ok(skill.includes(`\`${spec.name}`), `the skill explains ${spec.name}`);
  for (const word of ['["all"]', "pageName", "detail", "behind", "reviewedThrough", "page:<id>"]) assert.ok(skill.includes(word), `the skill says "${word}"`);
  console.log("PASS product change log: written once with its pages, deleted pages, get and search, edit, remove, all or nothing, version 1 files, commits and review");
} finally {
  await rm(dir, { recursive: true, force: true });
}
