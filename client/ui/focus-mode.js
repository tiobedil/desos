// A focus ring shows only after Tab has been pressed. Clicking, arrow keys, Enter, Escape or a dialog moving focus on its own
// never draw one, and the next press with a pointer hides it again. ui.css reads the attribute this sets. Importing the
// UI kit starts it (tests import the kit without a page, so it waits for one).
if (typeof document !== 'undefined') {
  const root = document.documentElement;
  addEventListener('keydown', event => { if (event.key === 'Tab') root.setAttribute('data-tabbing', ''); }, true);
  for (const type of ['pointerdown', 'mousedown', 'touchstart']) addEventListener(type, () => root.removeAttribute('data-tabbing'), true);
}
