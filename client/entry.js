// The one script /canvas/ loads. A canvas to edit is named in the address (`?canvas=<id>`); without one this is the home page,
// where canvases are listed, made and opened. The editor's own styles load only when the editor does, so the home page stays small.
const editing = new URLSearchParams(location.search).has('canvas');
// A project with states opens the canvas on canvas.localhost: each state frame is a host under it, which keeps its
// cookies and storage its own while it can still sign in (cookies work between hosts of one site, not across sites).
if (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
  const { states } = await import('./project.js');
  if (states?.some(state => !state.error)) { location.replace(`${location.protocol}//canvas.localhost${location.port ? `:${location.port}` : ''}${location.pathname}${location.search}${location.hash}`); await new Promise(() => {}); }
}
const style = href => new Promise(resolve => {
  const link = document.createElement('link');
  link.rel = 'stylesheet'; link.href = href; link.onload = link.onerror = resolve;
  document.head.append(link);
});
await style(editing ? '/canvas/canvas.css' : '/canvas/home.css');
await import(editing ? './canvas.js' : './home.js');
