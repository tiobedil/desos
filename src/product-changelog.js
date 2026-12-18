// The product change log: what changed in the product being built, for the people who use it, kept per page, per state of a
// page, and globally. It is one JSON file of the project (dev/canvas/product-changelog.json), so it is one change in git.
//
//   { "format": "desos-product-changelog", "version": 1, "reviewedThrough": "<commit>" | null,
//     "scopes": { "global" | "page:<id>" | "state:<page>/<name>": { "title"?: "...", "entries": { "YYYY-MM-DD": [ { id, type, text, commit? } ] } } } }
//
// Only an agent writes it (the `productChangelog.*` commands). There are no versions: a day is the only heading. A change that
// touched several pages is written once into each page (never into the global scope), and a change that touched every page of
// the project is written into the global scope alone. The page of a scope that is no longer in pages.js keeps its history, with
// the title it had, and the home screen lists it under "Deleted pages".
import path from "node:path";
import { randomBytes, createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { lock } from "./folder-file.js";

export const PRODUCT_CHANGELOG_FORMAT = "desos-product-changelog";
export const TYPES = ["new", "improved", "fixed", "faster"];
export const GLOBAL = "global";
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

export const pageScope = id => `page:${id}`;
export const stateScope = (page, name) => `state:${page}/${name}`;
/** What a scope is: { kind: "global" } | { kind: "page", page } | { kind: "state", page, name } | null when it is none of them. */
export function parseScope(scope) {
  if (scope === GLOBAL) return { kind: "global" };
  if (typeof scope !== "string") return null;
  if (scope.startsWith("page:") && scope.length > 5) return { kind: "page", page: scope.slice(5) };
  if (scope.startsWith("state:")) {
    const rest = scope.slice(6), cut = rest.lastIndexOf("/");
    if (cut > 0 && cut < rest.length - 1) return { kind: "state", page: rest.slice(0, cut), name: rest.slice(cut + 1) };
  }
  return null;
}

const cleanItem = item => {
  if (!item || typeof item !== "object" || typeof item.id !== "string" || !TYPES.includes(item.type) || typeof item.text !== "string" || !item.text.trim()) return null;
  return { id: item.id, type: item.type, text: item.text.trim(), ...(typeof item.commit === "string" && item.commit ? { commit: item.commit } : {}) };
};
const emptyData = () => ({ reviewedThrough: null, scopes: {} });

/** The data a file's text holds, cleaned. A missing, damaged or foreign file holds none (and is not overwritten until a change). */
export function parseChangelog(text) {
  let value;
  try { value = JSON.parse(text); } catch { return emptyData(); }
  if (!value || typeof value !== "object" || value.format !== PRODUCT_CHANGELOG_FORMAT || !value.scopes || typeof value.scopes !== "object") return emptyData();
  const scopes = {};
  for (const [scope, body] of Object.entries(value.scopes)) {
    if (!parseScope(scope) || !body || typeof body !== "object") continue;
    const entries = {};
    for (const [day, list] of Object.entries(body.entries ?? {})) {
      const items = Array.isArray(list) ? list.map(cleanItem).filter(Boolean) : [];
      if (isDay(day) && items.length) entries[day] = items;
    }
    if (Object.keys(entries).length) scopes[scope] = { ...(typeof body.title === "string" && body.title ? { title: body.title } : {}), entries };
  }
  return { reviewedThrough: typeof value.reviewedThrough === "string" && value.reviewedThrough ? value.reviewedThrough : null, scopes };
}

/** The text of the file: keys in a fixed order, so a change is a small diff. */
export function changelogText(data) {
  const scopes = {};
  for (const scope of Object.keys(data.scopes).sort()) {
    const body = data.scopes[scope];
    const entries = Object.fromEntries(Object.keys(body.entries).sort().filter(day => body.entries[day].length).map(day => [day, body.entries[day].map(item => ({ id: item.id, type: item.type, text: item.text, ...(item.commit ? { commit: item.commit } : {}) }))]));
    if (Object.keys(entries).length) scopes[scope] = { ...(body.title ? { title: body.title } : {}), entries };
  }
  return `${JSON.stringify({ format: PRODUCT_CHANGELOG_FORMAT, version: 1, reviewedThrough: data.reviewedThrough ?? null, scopes }, null, 2)}\n`;
}

/** Every day of a scope, newest first: [{ day, items }]. */
export const daysOf = body => Object.keys(body?.entries ?? {}).sort().reverse().map(day => ({ day, items: body.entries[day] }));
export const countOf = body => Object.values(body?.entries ?? {}).reduce((sum, items) => sum + items.length, 0);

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
