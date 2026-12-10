// The service worker of a state frame (served at /canvas/api/state/sw.js, after the text of match.js). It answers the
// frame's requests that the recipe mocks, and adds the step runner to every page the frame opens. Everything else
// goes to the network untouched. Each state frame is a host of its own, so each has its own worker and recipe.
const STORE = 'tio-canvas-state', KEY = '/__tio-canvas-state/recipe';
const RUNNER = '<script type="module" src="/canvas/state/runner.js"></script>';
let recipe = null;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('message', event => {
  if (event.data?.type !== 'tio-canvas:recipe') return;
  recipe = event.data.recipe;
  event.waitUntil((async () => {
    const cache = await caches.open(STORE);
    await cache.put(KEY, new Response(JSON.stringify(recipe), { headers: { 'content-type': 'application/json' } }));
    event.ports[0]?.postMessage('ok');
  })());
});

// The worker may be stopped between requests; the recipe is kept in the Cache API for when it wakes.
async function currentRecipe() {
  if (recipe) return recipe;
  const stored = await (await caches.open(STORE)).match(KEY);
  recipe = stored ? await stored.json() : null;
  return recipe;
}

const ownPath = url => url.origin === self.location.origin && url.pathname.startsWith('/canvas/');

async function mocked(mock) {
  const { status, headers, body, delay } = mockResponseParts(mock);
  if (delay) await new Promise(resolve => setTimeout(resolve, delay));
  return new Response(status === 204 || status === 304 ? null : body, { status, headers });
}

// A page of the site: the runner goes in at the start of <head>, so it runs whatever the page does.
async function withRunner(request) {
  const response = await fetch(request);
  if (response.type === 'opaqueredirect' || !(response.headers.get('content-type') ?? '').includes('text/html')) return response;
  const text = await response.text();
  const head = /<head(\s[^>]*)?>/i.exec(text);
  const html = head ? text.slice(0, head.index + head[0].length) + RUNNER + text.slice(head.index + head[0].length) : RUNNER + text;
  const headers = new Headers(response.headers);
  headers.delete('content-length'); headers.delete('content-encoding');
  headers.set('cache-control', 'no-store');
  return new Response(html, { status: response.status, statusText: response.statusText, headers });
}

function answer(event, current) {
  const request = event.request, url = new URL(request.url);
  if (ownPath(url)) return null;
  const mock = findMock(current?.mocks, request.method, request.url, self.location.origin);
  if (mock) return mocked(mock);
  if (request.mode === 'navigate' && url.origin === self.location.origin) return withRunner(request);
  return null;
}

self.addEventListener('fetch', event => {
  // With the recipe at hand the worker decides at once and lets untouched requests go by themselves (faster).
  if (recipe) { const response = answer(event, recipe); if (response) event.respondWith(response); return; }
  event.respondWith(currentRecipe().then(current => answer(event, current) ?? fetch(event.request)));
});
