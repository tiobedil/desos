// Fails when a change to what people see or use (client/ or src/) has no Change log
// entry. Run it before you finish any work: `pnpm check:changelog`.
// It compares this branch, committed and not yet committed, with where it left main.
// Pass `--none "reason"` only when the change truly cannot be seen or felt (a pure
// refactor, say); the reason is printed so it can be checked.
import { execFileSync } from 'node:child_process';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const none = process.argv.indexOf('--none');
if (none !== -1) {
  const reason = process.argv[none + 1];
  if (!reason) { console.error('--none needs a reason in quotes.'); process.exit(2); }
  console.log(`Change log skipped on purpose: ${reason}`);
  process.exit(0);
}

let base = process.env.CHANGELOG_BASE ?? 'HEAD';
for (const ref of process.env.CHANGELOG_BASE ? [] : ['origin/main', 'main']) {
  try { base = git('merge-base', 'HEAD', ref); break; } catch { /* try the next one */ }
}
const changed = new Set([
  ...git('diff', '--name-only', base).split('\n'),
  ...git('ls-files', '--others', '--exclude-standard').split('\n'),
].filter(Boolean));

const LOG = 'client/changelog.js';
// Files that never change what a person sees: the log itself and the release stamp.
const quiet = file => file === LOG || file === 'client/version.js';
const visible = [...changed].filter(file => /^(client|src)\//.test(file) && !quiet(file));

// A new feature usually has something a person would not find by looking: it needs a row in the Guide (client/tips.js).
const TIPS = 'client/tips.js';
const noTip = process.argv.indexOf('--no-tip');
const { entries } = await import(new URL(`../${LOG}`, import.meta.url));
const hasNew = entries.find(entry => entry.unreleased)?.items.some(item => item.type === 'new');
if (hasNew && !changed.has(TIPS) && noTip === -1) {
  console.error(`The unreleased Change log has a "new" item but ${TIPS} did not change.`);
  console.error('Add a row to the Guide (client/tips.js) for what is not obvious from the screen, or run with --no-tip "reason".');
  process.exit(1);
}
if (noTip !== -1) console.log(`Tips skipped on purpose: ${process.argv[noTip + 1] ?? '(no reason given)'}`);

// The states skill is how agents learn the state commands: a change to states must keep it right (see AGENTS.md).
const SKILL = 'skills/desos-states/SKILL.md';
const noSkill = process.argv.indexOf('--no-skill');
const stateCode = [...changed].filter(file => /^(src\/states\/|client\/state\/)/.test(file));
if (stateCode.length && !changed.has(SKILL) && noSkill === -1) {
  console.error(`States changed but ${SKILL} did not:\n${stateCode.map(file => `  ${file}`).join('\n')}\n`);
  console.error('Update the skill so agents do states the new way, or run with --no-skill "reason" when nothing an agent does changed.');
  process.exit(1);
}
// The product change log skill is how agents learn to fill and keep the product change log: a change to its commands or file must keep it right.
const LOG_SKILL = 'skills/desos-product-changelog/SKILL.md';
const logCode = [...changed].filter(file => /^(src\/product-changelog\.js|src\/document\/commands\/productChangelog\.js)$/.test(file));
if (logCode.length && !changed.has(LOG_SKILL) && noSkill === -1) {
  console.error(`The product change log changed but ${LOG_SKILL} did not:\n${logCode.map(file => `  ${file}`).join('\n')}\n`);
  console.error('Update the skill so agents use the product change log the new way, or run with --no-skill "reason" when nothing an agent does changed.');
  process.exit(1);
}
if (noSkill !== -1) console.log(`Skill skipped on purpose: ${process.argv[noSkill + 1] ?? '(no reason given)'}`);

if (!visible.length || changed.has(LOG)) { console.log('Change log: ok'); process.exit(0); }
console.error(`These files changed but ${LOG} did not:\n${visible.map(file => `  ${file}`).join('\n')}\n`);
console.error('Add an item to the unreleased entry (and update its summary), or run with --none "reason".');
process.exit(1);
