// The home screen's wallpaper: a photo (home/wallpaper.jpg) drawn as a very faded, one-colour dither in the canvas's own
// text colour over its surface colour, so it follows light and dark mode (in dark mode the dots mark the light parts). Tuned in dev/prototypes/wallpaper-dither.jsx,
// which uses this same file: change WALLPAPER_DEFAULTS there, then here.

export const WALLPAPER_URL = '/canvas/home/wallpaper.jpg';
/** How a dot is drawn: an ordered (Bayer) pattern, random grain, or a halftone of circles, squares or lines. */
export const DITHER_SHAPES = ['bayer', 'noise', 'dots', 'squares', 'lines'];
export const WALLPAPER_DEFAULTS = Object.freeze({
  shape: 'bayer',   // one of DITHER_SHAPES
  pixel: 3,         // size of one dot, in CSS pixels
  zoom: 1,          // 1 covers the screen; more crops in
  focusX: 50,       // where the crop sits across the photo, in %
  focusY: 60,       // and down it
  contrast: 1.4,    // how hard light and dark are pushed apart
  brightness: 0.05, // added to every value before the dither (lighter = fewer dots)
  gamma: 1,         // above 1 thins the mid tones
  invert: false,    // dots for the light parts instead of the dark ones
  opacity: 0.09,    // how faded the whole wallpaper is
});

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const grain = (x, y) => { let n = (x * 374761393 + y * 668265263) >>> 0; n = Math.imul(n ^ (n >>> 13), 1274126177) >>> 0; return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };

/** Loads the photo once. */
let photo = null;
export function loadWallpaper(url = WALLPAPER_URL) {
  photo ??= new Promise((resolve, reject) => { const image = new Image(); image.decoding = 'async'; image.onload = () => resolve(image); image.onerror = reject; image.src = url; });
  return photo;
}

/**
 * How much ink each dot gets (0 to 1), for a screen of `cols` × `rows` dots: the photo covers it (like background-size:
 * cover), zoomed and cropped at the focus, turned to grey, then contrast, brightness and gamma.
 */
function inkMap(image, cols, rows, settings) {
  const sample = document.createElement('canvas');
  sample.width = cols; sample.height = rows;
  const context = sample.getContext('2d', { willReadFrequently: true });
  const scale = Math.max(cols / image.naturalWidth, rows / image.naturalHeight) * settings.zoom;
  const width = image.naturalWidth * scale, height = image.naturalHeight * scale;
  context.drawImage(image, (cols - width) * settings.focusX / 100, (rows - height) * settings.focusY / 100, width, height);
  const { data } = context.getImageData(0, 0, cols, rows);
  const ink = new Float32Array(cols * rows);
  for (let i = 0; i < ink.length; i++) {
    const light = (0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]) / 255;
    let value = Math.min(1, Math.max(0, (light - 0.5) * settings.contrast + 0.5 + settings.brightness));
    value = Math.pow(value, settings.gamma);
    ink[i] = settings.invert ? value : 1 - value;
  }
  return ink;
}

/** Draws the wallpaper into `canvas` at `width` × `height` CSS pixels, in `color`. */
export function drawWallpaper(canvas, image, settings, { width, height, color, ratio = devicePixelRatio || 1 }) {
  const s = { ...WALLPAPER_DEFAULTS, ...settings };
  const cell = Math.max(1, s.pixel), cols = Math.ceil(width / cell), rows = Math.ceil(height / cell);
  canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
  canvas.style.width = `${width}px`; canvas.style.height = `${height}px`; canvas.style.opacity = String(s.opacity);
  const context = canvas.getContext('2d');
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  context.fillStyle = color;
  const ink = inkMap(image, cols, rows, s);
  const path = new Path2D();
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const amount = ink[y * cols + x];
    if (amount <= 0.01) continue;
    const left = x * cell, top = y * cell;
    if (s.shape === 'bayer') { if (amount > (BAYER[(y % 4) * 4 + (x % 4)] + 0.5) / 16) path.rect(left, top, cell, cell); }
    else if (s.shape === 'noise') { if (amount > grain(x, y)) path.rect(left, top, cell, cell); }
    else if (s.shape === 'dots') { const r = Math.sqrt(amount) * cell * 0.62; path.moveTo(left + cell / 2 + r, top + cell / 2); path.arc(left + cell / 2, top + cell / 2, r, 0, Math.PI * 2); }
    else if (s.shape === 'squares') { const side = Math.sqrt(amount) * cell; path.rect(left + (cell - side) / 2, top + (cell - side) / 2, side, side); }
    else { const thick = amount * cell; path.rect(left, top + (cell - thick) / 2, cell, thick); }
  }
  context.fill(path);
}

/**
 * Puts the wallpaper in `host` (it fills it) and keeps it right as the window resizes and the theme changes.
 * Returns { update(settings), destroy() }.
 */
export function mountWallpaper(host, settings = {}) {
  let current = { ...WALLPAPER_DEFAULTS, ...settings }, image = null, frame = 0;
  const canvas = document.createElement('canvas');
  canvas.className = 'os-wallpaper';
  canvas.setAttribute('aria-hidden', 'true');
  host.prepend(canvas);
  const draw = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!image) return;
      const box = host.getBoundingClientRect();
      const color = getComputedStyle(host).getPropertyValue('--canvas-text').trim() || '#333';
      // Light dots on a dark surface mark the light parts, so the photo never shows as its negative.
      const dark = document.documentElement.hasAttribute('data-dark');
      drawWallpaper(canvas, image, { ...current, invert: dark ? !current.invert : current.invert }, { width: Math.max(1, Math.round(box.width)), height: Math.max(1, Math.round(box.height)), color });
    });
  };
  loadWallpaper().then(loaded => { image = loaded; draw(); }).catch(() => canvas.remove());
  let resizeTimer = 0;
  const onResize = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(draw, 80); };
  addEventListener('resize', onResize);
  // The dots take the theme's text colour: draw again when light or dark mode changes.
  const theme = new MutationObserver(() => setTimeout(draw, 300));
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-dark'] });
  return {
    update(next) { current = { ...current, ...next }; draw(); },
    destroy() { removeEventListener('resize', onResize); theme.disconnect(); canvas.remove(); },
  };
}
