// Run by semantic-release to publish the package (publishCmd in .releaserc.json).
//
// `npm publish --provenance` asks Sigstore's public log to sign the release, and that log has gone down for a while
// (TLOG_CREATE_ENTRY_ERROR, a 500): the version was tagged on main but never reached npm, and running the job again
// cannot fix it because the tag already exists. So: try with provenance a few times, and when the log stays down publish
// without it. A release that reaches npm without a signature is better than a tag with no package.
import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const TRIES = Number(process.env.PUBLISH_TRIES ?? 3), WAIT_MS = Number(process.env.PUBLISH_WAIT_MS ?? 30_000);
const publish = extra => spawnSync("npm", ["publish", "--access", "public", ...extra], { stdio: "inherit" }).status === 0;

for (let attempt = 1; attempt <= TRIES; attempt++) {
  if (publish(["--provenance"])) process.exit(0);
  if (attempt < TRIES) { console.error(`publish: attempt ${attempt} of ${TRIES} failed, trying again in ${WAIT_MS / 1000}s`); await sleep(WAIT_MS); }
}
console.error("publish: could not publish with provenance; publishing without it");
process.exit(publish(["--provenance=false"]) ? 0 : 1);
