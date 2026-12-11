// Prototype for the home screen's wallpaper: the photo drawn as a very faded one-colour dither. Every property is a dial;
// the drawing is client/home/wallpaper.js itself, so what you see here is what the home screen draws.
// When it looks right, press "Copy values" and put them in WALLPAPER_DEFAULTS. Not part of the published package.
import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit } from 'dialkit';
import 'dialkit/styles.css';
import { h, Icon } from '../../client/ui/index.js';
import { mountWallpaper, WALLPAPER_DEFAULTS, DITHER_SHAPES } from '../../client/home/wallpaper.js';

// A stand-in desktop: the dock and one window, so the wallpaper is judged with what sits on it.
const desk = h('main', { class: 'proto-desk' },
  h('section', { class: 'proto-window' }, h('header', {}, h('i', { class: 'proto-red' }), h('i', { class: 'proto-green' }), h('strong', {}, 'Page Manager'))),
  h('nav', { class: 'proto-dock' }, h('span', { class: 'proto-app', dataset: { app: 'canvas' } }, Icon('canvas')), h('span', { class: 'proto-app', dataset: { app: 'pages' } }, Icon('folder'))));
document.body.append(desk);
const wallpaper = mountWallpaper(desk);

function Controls() {
  const d = WALLPAPER_DEFAULTS;
  const v = useDialKit('Wallpaper', {
    shape: { type: 'select', options: DITHER_SHAPES, default: d.shape },
    pixel: [d.pixel, 1, 16, 1],
    zoom: [d.zoom, 1, 4, 0.05],
    focusX: [d.focusX, 0, 100, 1],
    focusY: [d.focusY, 0, 100, 1],
    contrast: [d.contrast, 0.2, 4, 0.05],
    brightness: [d.brightness, -0.6, 0.6, 0.01],
    gamma: [d.gamma, 0.3, 3, 0.05],
    invert: d.invert,
    opacity: [d.opacity, 0, 1, 0.01],
    showWindow: false,
    theme: { type: 'select', options: ['light', 'dark'], default: 'light' },
    copy: { type: 'action', label: 'Copy values' },
  }, { onAction: () => navigator.clipboard?.writeText(JSON.stringify(settingsOf(latest), null, 2)) });
  const settingsOf = values => Object.fromEntries(Object.keys(WALLPAPER_DEFAULTS).map(key => [key, values[key]]));
  latest = v;
  useEffect(() => { wallpaper.update(settingsOf(v)); }, [v.shape, v.pixel, v.zoom, v.focusX, v.focusY, v.contrast, v.brightness, v.gamma, v.invert, v.opacity]);
  useEffect(() => { desk.querySelector('.proto-window').hidden = !v.showWindow; }, [v.showWindow]);
  useEffect(() => { document.documentElement.toggleAttribute('data-dark', v.theme === 'dark'); }, [v.theme]);
  return <DialRoot theme={v.theme} />;
}
let latest = {};
createRoot(document.body.appendChild(document.createElement('div'))).render(<Controls />);
