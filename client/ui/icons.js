// Every icon the canvas draws, by name. One 20x20 grid, drawn with a 1.5 stroke
// that takes the colour of the text around it. Shapes marked `data-solid` are
// filled instead. Draw an icon with Icon('name'); swap one with setIcon(svg, 'name').
const shapes = {
  // Tools
  cursor: '<path d="m4 3 12 8-6 1-3 5Z"/>',
  arrow: '<path d="M4 16 16 4M6 4h10v10"/>',
  elbow: '<path d="M4 17V8h12m-4-4 4 4-4 4"/>',
  text: '<path d="M4 5.5V4h12v1.5M10 4v12M7.5 16h5"/>',
  'collapse-all': '<path d="m6 4 4 4 4-4M6 16l4-4 4 4"/>',
  'expand-all': '<path d="m6 8 4-4 4 4M6 12l4 4 4-4"/>',
  decision: '<path d="M10 3 17 10 10 17 3 10Z"/>',
  section: '<rect x="3" y="4" width="14" height="12" rx="1.5"/><path d="M6 7.5h5"/>',
  plus: '<path d="M10 4v12M4 10h12"/>',
  search: '<circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4 4"/>',
  undo: '<path d="m7 4-4 4 4 4M3 8h8a5 5 0 0 1 0 10"/>',
  redo: '<path d="m13 4 4 4-4 4m4-4H9a5 5 0 0 0 0 10"/>',
  'zoom-out': '<circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4 4M6 8.5h5"/>',
  'zoom-in': '<circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4 4M6 8.5h5M8.5 6v5"/>',
  bold: '<path d="M6 4h5a3 3 0 0 1 0 6H6zm0 6h6a3 3 0 0 1 0 6H6z"/>',
  italic: '<path d="M8 4h6M6 16h6M11.5 4l-3 12"/>',
  // Arrow endings
  'end-line': '<path d="M3 10h14"/>',
  'end-start': '<path d="M17 10H3m5-5-5 5 5 5"/>',
  'end-finish': '<path d="M3 10h14m-5-5 5 5-5 5"/>',
  // Actions
  close: '<path d="m5 5 10 10M15 5 5 15"/>',
  grip: '<circle cx="7.5" cy="5" r="1.1" data-solid/><circle cx="12.5" cy="5" r="1.1" data-solid/><circle cx="7.5" cy="10" r="1.1" data-solid/><circle cx="12.5" cy="10" r="1.1" data-solid/><circle cx="7.5" cy="15" r="1.1" data-solid/><circle cx="12.5" cy="15" r="1.1" data-solid/>',
  dots: '<path d="M10 4.5h.01M10 10h.01M10 15.5h.01" stroke-width="2.5"/>',
  'dots-row': '<path d="M4.5 10h.01M10 10h.01M15.5 10h.01" stroke-width="2.5"/>',
  'dots-horizontal': '<circle cx="4.5" cy="10" r="1" data-solid/><circle cx="10" cy="10" r="1" data-solid/><circle cx="15.5" cy="10" r="1" data-solid/>',
  'chevron-up': '<path d="M5 12.5l5-5 5 5"/>',
  'chevron-down': '<path d="M5 7.5l5 5 5-5"/>',
  'sidebar-close': '<rect x="3" y="4" width="14" height="12" rx="2"/><path d="M8 4v12M13.5 8l-2 2 2 2"/>',
  'sidebar-open': '<rect x="3" y="4" width="14" height="12" rx="2"/><path d="M8 4v12M11.5 8l2 2-2 2"/>',
  menu: '<path d="M4 5h12M4 10h12M4 15h12"/>',
  'zoom-actual': '<circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4 4M7.2 7.4 9 6.5v4.5"/>',
  'fit-all': '<path d="M3 7V4a1 1 0 0 1 1-1h3m6 0h3a1 1 0 0 1 1 1v3m0 6v3a1 1 0 0 1-1 1h-3m-6 0H4a1 1 0 0 1-1-1v-3"/><rect x="6.5" y="6.5" width="3" height="3" rx=".5"/><rect x="10.5" y="10.5" width="3" height="3" rx=".5"/>',
  'fit-selection': '<path d="M3 7V4a1 1 0 0 1 1-1h3m6 0h3a1 1 0 0 1 1 1v3m0 6v3a1 1 0 0 1-1 1h-3m-6 0H4a1 1 0 0 1-1-1v-3"/><rect x="6.5" y="6.5" width="7" height="7" rx="1"/>',
  refresh: '<path d="M16 7a6.5 6.5 0 1 0 .3 5M16 3v4h-4"/>',
  tree: '<rect x="3" y="3" width="5" height="4" rx="1"/><path d="M5.5 7v8.5M5.5 10H11M5.5 15.5H11"/><rect x="11" y="8" width="6" height="4" rx="1"/><rect x="11" y="13.5" width="6" height="4" rx="1"/>',
  'folder-plus': '<path d="M3.5 5.5a1 1 0 0 1 1-1h3.6l1.6 2h5.8a1 1 0 0 1 1 1v7.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1Z"/><path d="M10 9v4M8 11h4"/>',
  'arrow-up': '<path d="M10 16V4m0 0L5.5 8.5M10 4l4.5 4.5"/>',
  'arrow-down': '<path d="M10 4v12m0 0 4.5-4.5M10 16l-4.5-4.5"/>',
  folder: '<path d="M3.5 5.5a1 1 0 0 1 1-1h3.6l1.6 2h5.8a1 1 0 0 1 1 1v7.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1Z"/>',
  'fullscreen-exit': '<path d="M3 7h4V3m6 0v4h4M7 17v-4H3m14 0h-4v4"/>',
  fullscreen: '<path d="M7 3H3v4m10-4h4v4M3 13v4h4m10-4v4h-4"/>',
  duplicate: '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M12 7V3H3v9h4"/>',
  trash: '<path d="M3 5h14M8 5V3h4v2M5 5l1 12h8l1-12M8 8v6M12 8v6"/>',
  theme: '<circle cx="10" cy="10" r="7"/><path d="M10 3a7 7 0 0 1 0 14Z" data-solid/>',
  // The theme toggle: a moon and a sun, one shown at a time (data-mode on the svg, set by the page); the change is a transition in ui.css.
  'sun-moon': '<g class="sm-moon"><path d="M16.8 11.6A6.9 6.9 0 0 1 8.4 3.2a6.9 6.9 0 1 0 8.4 8.4Z"/></g><g class="sm-sun"><circle class="sm-core" cx="10" cy="10" r="3.4"/><g class="sm-ray" style="--i:0"><path d="M10 2.6v1.7" transform="rotate(0 10 10)"/></g><g class="sm-ray" style="--i:1"><path d="M10 2.6v1.7" transform="rotate(45 10 10)"/></g><g class="sm-ray" style="--i:2"><path d="M10 2.6v1.7" transform="rotate(90 10 10)"/></g><g class="sm-ray" style="--i:3"><path d="M10 2.6v1.7" transform="rotate(135 10 10)"/></g><g class="sm-ray" style="--i:4"><path d="M10 2.6v1.7" transform="rotate(180 10 10)"/></g><g class="sm-ray" style="--i:5"><path d="M10 2.6v1.7" transform="rotate(225 10 10)"/></g><g class="sm-ray" style="--i:6"><path d="M10 2.6v1.7" transform="rotate(270 10 10)"/></g><g class="sm-ray" style="--i:7"><path d="M10 2.6v1.7" transform="rotate(315 10 10)"/></g></g>',
  keyboard: '<rect x="2.5" y="4.5" width="15" height="11" rx="2"/><path d="M5.5 8h.01M8.5 8h.01M11.5 8h.01M14.5 8h.01M5.5 11h.01M14.5 11h.01M8 12h4" stroke-width="2"/>',
  package: '<path d="M10 2.5 16.5 6v8L10 17.5 3.5 14V6Z"/><path d="M3.5 6 10 9.5 16.5 6M10 9.5v8"/>',
  sparkles: '<path d="M8.5 6c.4 3 1.9 4.6 5 5-3.1.4-4.6 2-5 5-.4-3-1.9-4.6-5-5 3.1-.4 4.6-2 5-5Z"/><path d="M15.5 2.5v4M13.5 4.5h4"/>',
  book: '<path d="M10 5.5C8.6 4.4 6.6 4 3.5 4v11c3.1 0 5.1.4 6.5 1.5m0-11C11.4 4.4 13.4 4 16.5 4v11c-3.1 0-5.1.4-6.5 1.5m0-11v11"/>',
  bulb: '<path d="M10 2.5a5 5 0 0 0-3 9c.6.5 1 1.1 1 1.8V15h4v-1.7c0-.7.4-1.3 1-1.8a5 5 0 0 0-3-9ZM8.5 17.5h3"/>',
  help: '<circle cx="10" cy="10" r="7"/><path d="M8.2 8a1.9 1.9 0 1 1 2.9 1.6c-.7.4-1.1.8-1.1 1.6M10 14h.01"/>',
  document: '<path d="M5.5 3h9a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM7.5 7h5M7.5 10h5M7.5 13h3"/>',
  download: '<path d="M10 3v9m0 0-3.5-3.5M10 12l3.5-3.5M4 14v2a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-2"/>',
  upload: '<path d="M10 12V3m0 0L6.5 6.5M10 3l3.5 3.5M4 14v2a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-2"/>',
  save: '<path d="M5 3h8.2a1 1 0 0 1 .7.3l2.8 2.8a1 1 0 0 1 .3.7V15a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M6.5 3v4h5.5V3M6.5 17v-5h7v5"/>',
  'folder-open': '<path d="M3.5 15V5a1 1 0 0 1 1-1h3.6l1.6 2h4.8a1 1 0 0 1 1 1v1.5"/><path d="M3.5 15l1.8-5.2a1 1 0 0 1 .95-.7H17a.5.5 0 0 1 .47.65L15.8 14.5a1 1 0 0 1-.95.7H3.5Z"/>',
  edit: '<path d="M3.5 16.5l.8-3.6L13.6 3.6a1.5 1.5 0 0 1 2.1 0l.7.7a1.5 1.5 0 0 1 0 2.1L7.1 15.7zM11.8 5.4l2.8 2.8"/>',
  minus: '<path d="M4 10h12"/>',
  sliders: '<path d="M3 6h8m4 0h2M3 14h2m4 0h8"/><circle cx="13" cy="6" r="2"/><circle cx="7" cy="14" r="2"/>',
  mouse: '<rect x="5" y="2" width="10" height="16" rx="5"/><path d="M10 2v6"/>',
  // Devices
  phone: '<rect x="6" y="2" width="8" height="16" rx="2"/><path d="M9 15h2"/>',
  tablet: '<rect x="4" y="2" width="12" height="16" rx="2"/><path d="M9 15h2"/>',
  foldable: '<rect x="4" y="2" width="12" height="16" rx="2"/><path d="M10 2v16"/>',
  laptop: '<rect x="4" y="3" width="12" height="10" rx="1"/><path d="M2 15h16l-1 2H3Z"/>',
  desktop: '<rect x="3" y="3" width="14" height="10" rx="1"/><path d="M10 13v4m-4 0h8"/>',
  custom: '<path d="M4 10V4h6M4 4l12 12m0-6v6h-6"/>',
  component: '<path d="M10 2.5 12.5 5 10 7.5 7.5 5ZM15 7.5l2.5 2.5-2.5 2.5-2.5-2.5ZM5 7.5 7.5 10 5 12.5 2.5 10ZM10 12.5l2.5 2.5-2.5 2.5L7.5 15Z"/>',
  portrait: '<rect x="5" y="2" width="10" height="16" rx="2"/>',
};
// The small caret that marks a control which opens something.
const chevron = '<path d="m3 4.5 3 3 3-3"/>';

const SVG = 'http://www.w3.org/2000/svg';
function draw(svg, markup) { svg.innerHTML = markup; return svg; }

export function Icon(name, { className = '' } = {}) {
  if (!(name in shapes)) throw new Error(`Unknown icon "${name}"`);
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', `ui-icon${className ? ` ${className}` : ''}`);
  svg.dataset.icon = name;
  if (name === 'sun-moon') svg.dataset.mode = 'moon';
  return draw(svg, shapes[name]);
}

export function setIcon(svg, name) {
  if (!(name in shapes)) throw new Error(`Unknown icon "${name}"`);
  svg.dataset.icon = name;
  return draw(svg, shapes[name]);
}

export function Chevron() {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'ui-chevron');
  return draw(svg, chevron);
}

export const iconNames = Object.keys(shapes);
