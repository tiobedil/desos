// The product change log: what changed in the product being built, for the people who use it. It is one JSON file of the
// project (dev/canvas/product-changelog.json), so it is one change in git.
//
//   { "format": "desos-product-changelog", "version": 2, "reviewedThrough": "<commit>" | null,
//     "names": { "<page>" | "<page>/<state>": "Title" },
//     "changes": { "YYYY-MM-DD": [ { id, type, title, detail?, pages?: ["<page>" | "<page>/<state>"], commit? } ] } }
//
// Only an agent writes it (the `productChangelog.*` commands). There are no versions: a day is the only heading. A change is
// written once, with the pages and states it touched; with no `pages` it touched the whole product. `names` keeps the title each
// page and state had, so a removed one is still named. A version 1 file (a copy of each change per page, state or "global") is
// read as this shape, its copies merged, and written this way at the next change (see `fromScopes`).
import path from "node:path";
import { randomBytes, createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { lock } from "./folder-file.js";

export const PRODUCT_CHANGELOG_FORMAT = "desos-product-changelog";
export const VERSION = 2;
export const TYPES = ["new", "improved", "fixed", "faster"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const hashOf = text => createHash("sha256").update(text).digest("hex").slice(0, 16);

/** True for a real calendar day written YYYY-MM-DD. */
export function isDay(value) {
  if (typeof value !== "string" || !DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
/** Today in this computer's time zone, as YYYY-MM-DD. */
export const today = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

const emptyData = () => ({ reviewedThrough: null, names: {}, changes: [] });
const word = value => typeof value === "string" ? value.trim() : "";
const isObject = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);

function cleanChange(day, item) {
  if (!isObject(item) || !word(item.id) || !TYPES.includes(item.type) || !word(item.title)) return null;
  const pages = Array.isArray(item.pages) ? [...new Set(item.pages.map(word).filter(Boolean))] : [];
  return { id: item.id, day, type: item.type, title: word(item.title), detail: word(item.detail), pages, commit: word(item.commit) };
}

/**
 * The changes of a version 1 file, which held a copy of a change in every page, state or "global" it showed in: copies become
 * one change with all those pages (global: no pages, the whole product). Copies are told by their id, and, for a sentence an
 * agent wrote page by page, by being the same words of the same type on the same day. The sentence becomes the title.
 */
function fromScopes(scopes) {
  const data = emptyData(), byId = new Map(), byWords = new Map(), whole = new Set();
  for (const scope of Object.keys(scopes).sort()) {
    const body = scopes[scope];
    const page = scope.startsWith("page:") ? scope.slice(5) : scope.startsWith("state:") ? scope.slice(6) : null;
    if (!isObject(body) || (scope !== "global" && !page)) continue;
    if (page && word(body.title)) data.names[page] = word(body.title);
    for (const [day, list] of Object.entries(isObject(body.entries) ? body.entries : {})) {
      if (!isDay(day) || !Array.isArray(list)) continue;
      for (const item of list) {
        const change = cleanChange(day, { id: item?.id, type: item?.type, title: item?.text, commit: item?.commit });
        if (!change) continue;
        const words = `${day}\0${change.type}\0${change.title}`;
        let kept = byId.get(change.id) ?? byWords.get(words);
        if (!kept) { kept = change; data.changes.push(kept); byWords.set(words, kept); }
        byId.set(change.id, kept);
        if (!page) { whole.add(kept); kept.pages = []; }
        else if (!whole.has(kept) && !kept.pages.includes(page)) kept.pages.push(page);
        kept.commit ||= change.commit;
      }
    }
  }
  data.changes.sort((a, b) => a.day.localeCompare(b.day));
  return data;
}

/**
 * The data a file's text holds, cleaned: { reviewedThrough, names, changes } with the changes oldest day first, in the order
 * written. A missing, damaged or foreign file holds none (and is not overwritten until a change). `newer` marks a file of a
 * later version of desOS, which is never written over.
 */
export function parseChangelog(text) {
  let value;
  try { value = JSON.parse(text); } catch { return emptyData(); }
  if (!isObject(value) || value.format !== PRODUCT_CHANGELOG_FORMAT) return emptyData();
  let data = emptyData();
  if (Number(value.version) > VERSION) data.newer = true;
  else if (isObject(value.scopes)) data = fromScopes(value.scopes);
  else if (isObject(value.changes)) {
    for (const day of Object.keys(value.changes).filter(isDay).sort()) {
      if (Array.isArray(value.changes[day])) data.changes.push(...value.changes[day].map(item => cleanChange(day, item)).filter(Boolean));
    }
    for (const [id, name] of Object.entries(isObject(value.names) ? value.names : {})) if (word(name)) data.names[id] = word(name);
  }
  data.reviewedThrough = word(value.reviewedThrough) || null;
  return data;
}

/** A change as it is written and answered: without what it does not have. */
export const changeOut = ({ id, type, title, detail, pages, commit }) => ({ id, type, title, ...(detail ? { detail } : {}), ...(pages.length ? { pages } : {}), ...(commit ? { commit } : {}) });

/** The text of the file: days and names in a fixed order, so a change is a small diff. */
export function changelogText(data) {
  const changes = {};
  for (const change of [...data.changes].sort((a, b) => a.day.localeCompare(b.day))) (changes[change.day] ??= []).push(changeOut(change));
  const used = [...new Set(data.changes.flatMap(change => change.pages))].sort();
  const names = Object.fromEntries(used.filter(id => data.names[id]).map(id => [id, data.names[id]]));
  return `${JSON.stringify({ format: PRODUCT_CHANGELOG_FORMAT, version: VERSION, reviewedThrough: data.reviewedThrough ?? null, names, changes }, null, 2)}\n`;
}

export function createProductChangelog({ file }) {
  let queue = Promise.resolve();
  const readText = () => readFile(file, "utf8").catch(() => "");
  const api = {
    file,
    /** { data, hash }: what the file holds, and a hash of its text (to tell whether it changed). */
    async read() { const text = await readText(); return { data: parseChangelog(text), hash: hashOf(text) }; },
    /** The file's text as it is now (null when there is none), to put back with restore() if a batch fails later on. */
    snapshot: () => readFile(file, "utf8").catch(() => null),
    restore(text) {
      const run = async () => {
        const release = await lock(`${file}.lock`);
        try { if (text === null) await rm(file, { force: true }); else await writeFile(file, text); } finally { await release(); }
      };
      const done = queue.then(run, run);
      queue = done.catch(() => {});
      return done;
    },
    /** Changes the data: `change(data)` edits it in place (or throws a refusal) and returns what to report. It runs while this process holds the lock file. */
    edit(change) {
      const run = async () => {
        const release = await lock(`${file}.lock`);
        try {
          const text = await readText(), data = parseChangelog(text);
          if (data.newer) throw new Error("The product change log was written by a newer version of desOS. Update @tiodihan/desos before writing it.");
          const result = await change(data);
          const next = changelogText(data);
          if (next !== (text || changelogText(emptyData()))) {
            await mkdir(path.dirname(file), { recursive: true });
            const temporary = `${file}.${randomBytes(4).toString("hex")}.tmp`;
            try { await writeFile(temporary, next); await rename(temporary, file); } finally { await rm(temporary, { force: true }); }
          }
          return result;
        } finally { await release(); }
      };
      const done = queue.then(run, run);
      queue = done.catch(() => {});
      return done;
    },
  };
  return api;
}

export const newId = () => randomBytes(3).toString("hex");

// ---- The commits of the project's git history, for an agent to turn into entries ----
const git = (root, args) => new Promise((resolve, reject) => execFile("git", args, { cwd: root, maxBuffer: 256 * 1024 * 1024 }, (error, stdout) => error ? reject(error) : resolve(stdout)));

/** The full sha of a commit, or null when `sha` names none. */
export const fullSha = (root, sha) => git(root, ["rev-parse", "--verify", "--quiet", `${sha}^{commit}`]).then(out => out.trim() || null, () => null);
// The release commit semantic-release makes after every merge changes no page and tells no user anything: it is never counted or listed,
// so a log that is up to date stays at 0 instead of falling one commit behind at each release.
const NOT_RELEASES = ["--invert-grep", "--grep=^chore(release):"];

/** True when `sha` names a commit of the project's repository. */
export const hasCommit = (root, sha) => git(root, ["cat-file", "-e", `${sha}^{commit}`]).then(() => true, () => false);

/**
 * The commits after `through` (all of them when there is none, or when it is no longer in the history), oldest first, without
 * merges: { total, commits: [{ sha, day, subject, body, files }] } with at most `limit` commits. `total` is how many are left in
 * all. Null when the project is not a git repository (or has no commit yet).
 */
export async function commitsAfter(root, { through = null, limit = 40 } = {}) {
  const range = through && await hasCommit(root, through) ? `${through}..HEAD` : "HEAD";
  let shas;
  try { shas = (await git(root, ["rev-list", "--reverse", "--no-merges", ...NOT_RELEASES, range])).split("\n").filter(Boolean); } catch { return null; }
  const take = shas.slice(0, Math.max(1, limit));
  if (!take.length) return { total: 0, commits: [] };
  const out = await git(root, ["log", "--no-walk=unsorted", "--name-only", "--date=format-local:%Y-%m-%d", "--format=%x1e%H%x1f%ad%x1f%s%x1f%b%x1f", ...take]);
  const commits = out.split("\x1e").filter(part => part.trim()).map(part => {
    const [sha, day, subject, body, files = ""] = part.split("\x1f");
    return { sha: sha.trim(), day, subject, body: body.trim(), files: files.split("\n").map(line => line.trim()).filter(Boolean) };
  });
  return { total: shas.length, commits };
}

/** How many commits (without merges) come after `through`; null when there is no git history to count. */
export async function commitsBehind(root, through) {
  try {
    const range = through && await hasCommit(root, through) ? `${through}..HEAD` : "HEAD";
    return Number((await git(root, ["rev-list", "--count", "--no-merges", ...NOT_RELEASES, range])).trim());
  } catch { return null; }
}
