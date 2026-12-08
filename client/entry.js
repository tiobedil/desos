// The one script /canvas/ loads. A canvas to edit is named in the address (`?canvas=<id>`); without one this is the home page,
// where canvases are listed, made and opened. The editor's own styles load only when the editor does, so the home page stays small.
const editing = new URLSearchParams(location.search).has('canvas');
const style = href => new Promise(resolve => {
  const link = document.createElement('link');
  link.rel = 'stylesheet'; link.href = href; link.onload = link.onerror = resolve;
  document.head.append(link);
});
await style(editing ? '/canvas/canvas.css' : '/canvas/home.css');
await import(editing ? './canvas.js' : './home.js');
