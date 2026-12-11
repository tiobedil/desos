// Before the package was renamed to desos, this browser kept its notes under keys that start with "tio-canvas:" (the theme, the
// shortcut keyboard, the settings, unsaved edits). They are copied once to the new prefix so nobody starts over; the old keys stay.
// Import this first in any module that reads storage when it loads.
const OLD = 'tio-canvas:', NEW = 'desos:';
try {
  const keys = Object.keys(localStorage).filter(key => key.startsWith(OLD));
  for (const key of keys) {
    const next = NEW + key.slice(OLD.length);
    if (localStorage.getItem(next) === null) localStorage.setItem(next, localStorage.getItem(key));
  }
} catch { /* storage is blocked or full: the new keys start empty */ }
