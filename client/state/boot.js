// The first page of a state frame, on the frame's own host (s-….canvas.localhost). It wipes what the frame's browser
// held, puts in what the recipe says (localStorage, sessionStorage; the server already set the cookies), starts the
// service worker that answers with the recipe's mocks, and goes on to the page. The refresh button of the frame
// loads this page again, so the frame is back in its state however it was used.
const data = JSON.parse(document.getElementById('tio-canvas-state').textContent);
const { recipe, state, canvas, start } = data;
const show = text => { document.getElementById('tio-canvas-state-status').textContent = text; };

async function wipe() {
  try { localStorage.clear(); } catch {}
  try { sessionStorage.clear(); } catch {}
  try { for (const db of await indexedDB.databases?.() ?? []) if (db.name) indexedDB.deleteDatabase(db.name); } catch {}
  try { for (const name of await caches.keys()) await caches.delete(name); } catch {}
}

async function worker() {
  if (!('serviceWorker' in navigator)) throw new Error('This browser has no service workers, so the mocks cannot run.');
  const registration = await navigator.serviceWorker.register('/canvas/api/state/sw.js', { scope: '/' });
  await registration.update().catch(() => {});
  const active = () => registration.active && registration.active.state === 'activated';
  if (!active()) await new Promise(resolve => {
    const check = () => { if (active()) resolve(); };
    for (const item of [registration.installing, registration.waiting, registration.active]) item?.addEventListener('statechange', check);
    registration.addEventListener('updatefound', () => registration.installing?.addEventListener('statechange', check));
    check();
  });
  await new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => reject(new Error('The service worker did not answer.')), 5000);
    channel.port1.onmessage = () => { clearTimeout(timer); resolve(); };
    registration.active.postMessage({ type: 'tio-canvas:recipe', recipe, state }, [channel.port2]);
  });
}

try {
  await wipe();
  for (const [key, value] of Object.entries(recipe.localStorage)) localStorage.setItem(key, value);
  for (const [key, value] of Object.entries(recipe.sessionStorage)) sessionStorage.setItem(key, value);
  // What the step runner needs on every page of the frame: the recipe, how far it got, and the canvas to report to.
  sessionStorage.setItem('tio-canvas-state', JSON.stringify({ state, canvas, steps: recipe.steps, step: 0, done: false }));
  await worker();
  location.replace(start);
} catch (error) {
  show(`This state could not start: ${error?.message ?? error}`);
  const result = { ok: false, error: `This state could not start: ${error?.message ?? error}` };
  window.__tioCanvasState = result;
  if (parent !== window && canvas) parent.postMessage({ type: 'tio-canvas:state', ...result }, canvas);
}
