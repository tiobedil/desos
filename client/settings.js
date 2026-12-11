import './legacy-storage.js';
import { h, Section, Switch } from './ui/index.js';

// Settings kept on this device, not in a layout: they follow the person's hardware, so they are
// shared by every project opened in this browser.
const KEY = 'desos:settings';
const values = { horizontalScrollZoom: false };
try {
  const saved = JSON.parse(localStorage.getItem(KEY));
  if (saved?.horizontalScrollZoom === true) values.horizontalScrollZoom = true;
} catch { /* nothing saved, or storage is blocked: the defaults stand */ }

export const settings = {
  /** Sideways scrolling zooms the canvas; panning sideways then needs Shift held. */
  get horizontalScrollZoom() { return values.horizontalScrollZoom; },
};

function set(name, value) {
  values[name] = value;
  try { localStorage.setItem(KEY, JSON.stringify(values)); } catch { /* the setting still applies until the page closes */ }
}

/** Draws the settings into `body`: the canvas dialog (More, then Settings) and the Settings app of the home screen share it. */
export function renderSettings(body) {
  body.replaceChildren();
  const zoom = Switch({ id: 'setting-horizontal-zoom', label: 'Sideways scroll zooms', checked: values.horizontalScrollZoom, 'aria-describedby': 'setting-horizontal-zoom-text' });
  zoom.addEventListener('change', event => set('horizontalScrollZoom', event.detail));
  body.append(
    Section({ title: 'Tio\u2019s preference', titleId: 'settings-preference', 'aria-labelledby': 'settings-preference' },
      // The note belongs to the whole section, so it sits right under the heading.
      h('p', { class: 'settings-note' }, 'You most likely do not need this. It is a personal preference of the person who made this tool, shaped by what certain devices can and cannot do. Leave it off unless you know you want it.'),
      h('div', { class: 'settings-row' },
        h('div', { class: 'settings-copy' },
          h('strong', {}, 'Sideways scroll zooms'),
          h('p', { id: 'setting-horizontal-zoom-text' }, 'Scrolling sideways zooms the canvas in and out. Scrolling sideways to pan then needs Shift held.')),
        zoom)));
}

const dialogBody = document.querySelector('#settings .settings-body');
if (dialogBody) renderSettings(dialogBody);
