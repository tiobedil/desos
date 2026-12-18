// Whether a newer version of the package is out, for the home screen: the Settings window (its version row and Update page) and
// the dot on the Settings icon in the dock share it. Only a project on the developer's own machine asks npm, now, when the tab is
// shown again and every half hour, so an update that lands while the home screen stays open still shows up.
import { version } from '../version.js';
import { compareVersions, fetchLatestVersion, isLocalHost } from '../update-check.js';

let latest = null, checking = null, last = 0;
const listeners = new Set();
const tell = () => listeners.forEach(listener => listener());

export const currentVersion = version;
export const updateAvailable = () => latest !== null && compareVersions(latest, version) > 0;
export const latestVersion = () => latest;
export const onUpdateChange = listener => { listeners.add(listener); return () => listeners.delete(listener); };

/** Asks npm now. Rejects when it cannot be reached; callers say so. */
export function checkForUpdate() {
  checking ??= fetchLatestVersion().then(found => { latest = found; last = Date.now(); }).finally(() => { checking = null; tell(); });
  return checking;
}

/** Starts the quiet checks (nothing is asked off the developer's machine). */
export function watchForUpdates() {
  if (!isLocalHost(location.hostname)) return;
  const quiet = () => { if (Date.now() - last > 10 * 60 * 1000) checkForUpdate().catch(() => {}); };
  quiet();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) quiet(); });
  setInterval(quiet, 30 * 60 * 1000);
}
