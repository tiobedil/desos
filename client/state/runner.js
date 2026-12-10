// Runs the steps of a state's recipe on the page of a state frame (the service worker adds this script to every page
// the frame opens). It goes on where it stopped when a step opens another page, then hands the frame to the canvas:
// it reports the result and loads the bridge, which tells the canvas the frame is ready. From then on the page is
// the person's to use; only the frame's refresh button starts the state again.
const KEY = 'tio-canvas-state';
const canvas = `${location.protocol}//canvas.localhost${location.port ? `:${location.port}` : ''}`;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
const words = text => String(text ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

function context() { try { return JSON.parse(sessionStorage.getItem(KEY)); } catch { return null; } }
function keep(value) { try { sessionStorage.setItem(KEY, JSON.stringify(value)); } catch {} }

/** The page has loaded and stopped asking the network for things (or 3 seconds went by). */
async function settled() {
  if (document.readyState !== 'complete') await new Promise(resolve => addEventListener('load', resolve, { once: true }));
  const end = performance.now() + 3000;
  let count = -1;
  while (performance.now() < end) {
    const now = performance.getEntriesByType('resource').length;
    if (now === count) break;
    count = now; await sleep(120);
  }
  await frame();
}

const visible = element => {
  if (!element.isConnected) return false;
  const box = element.getBoundingClientRect(), style = getComputedStyle(element);
  return (box.width > 0 || box.height > 0) && style.visibility !== 'hidden' && style.display !== 'none';
};
const textOf = element => words(element.getAttribute?.('aria-label') || element.innerText || element.textContent || element.value || element.getAttribute?.('title'));
function labelsOf(element) {
  const names = [element.getAttribute('aria-label'), element.getAttribute('placeholder'), element.getAttribute('name'), element.id, element.getAttribute('title')];
  for (const label of element.labels ?? []) names.push(label.innerText || label.textContent);
  for (const id of (element.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean)) names.push(document.getElementById(id)?.textContent);
  return names.filter(Boolean).map(words);
}
/** The best match among `elements` for `wanted`: an exact name first, then one that holds the words. */
function pick(elements, wanted, names) {
  const target = words(wanted), shown = elements.filter(visible);
  return shown.find(element => names(element).includes(target)) ?? shown.find(element => names(element).some(name => name.includes(target))) ?? null;
}
const FIELDS = 'input:not([type=hidden]):not([type=submit]):not([type=button]),textarea,select,[contenteditable=""],[contenteditable="true"],[role=textbox],[role=combobox]';
const CLICKABLE = 'button,a[href],[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=checkbox],[role=switch],[role=radio],input[type=submit],input[type=button],input[type=checkbox],input[type=radio],summary,label';
function findField(wanted, selector = FIELDS) { return pick([...document.querySelectorAll(selector)], wanted, labelsOf); }
function findClickable(wanted) {
  const target = words(wanted);
  const found = pick([...document.querySelectorAll(CLICKABLE)], wanted, element => [textOf(element), ...labelsOf(element)]);
  if (found) return found;
  // Any element whose own text is exactly that: the innermost one.
  const all = [...document.body.querySelectorAll('*')].filter(element => visible(element) && words(element.innerText) === target);
  return all.find(element => ![...element.children].some(child => words(child.innerText) === target)) ?? null;
}
async function waitFor(find, what) {
  const end = performance.now() + 5000;
  for (;;) {
    const found = find();
    if (found) return found;
    if (performance.now() > end) throw new Error(`${what} is not on the page`);
    await sleep(80);
  }
}

function setValue(element, value) {
  // Never scroll: in a frame, scrolling into view also scrolls the canvas around the frame.
  element.focus({ preventScroll: true });
  if (element.isContentEditable) { element.textContent = value; element.dispatchEvent(new InputEvent('input', { bubbles: true })); return; }
  const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  // The prototype's setter, so frameworks that watch the value (React) see the change.
  Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
}
function press(element) {
  const box = element.getBoundingClientRect(), at = { bubbles: true, cancelable: true, composed: true, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, button: 0 };
  element.dispatchEvent(new PointerEvent('pointerdown', { ...at, pointerType: 'mouse', isPrimary: true }));
  element.dispatchEvent(new MouseEvent('mousedown', at));
  element.focus?.({ preventScroll: true });
  element.dispatchEvent(new PointerEvent('pointerup', { ...at, pointerType: 'mouse', isPrimary: true }));
  element.dispatchEvent(new MouseEvent('mouseup', at));
  element.click();
}
function key(name) {
  const target = document.activeElement ?? document.body;
  const init = { key: name, code: name.length === 1 ? `Key${name.toUpperCase()}` : name, bubbles: true, cancelable: true, composed: true };
  const allowed = target.dispatchEvent(new KeyboardEvent('keydown', init));
  target.dispatchEvent(new KeyboardEvent('keyup', init));
  // A browser submits a form on Enter in one of its fields; a made-up key press does not, so do it here.
  if (allowed && name === 'Enter' && target.form && target instanceof HTMLInputElement) target.form.requestSubmit();
}

const describe = step => step.wait !== undefined ? `wait ${step.wait} ms` : Object.entries(step).filter(([name]) => name !== 'value').map(([name, value]) => `${name} "${value}"`)[0];

async function run(step) {
  if (step.wait !== undefined) return sleep(step.wait);
  if (step.goto) { location.assign(step.goto); return new Promise(() => {}); }
  if (step.waitFor) return waitFor(() => words(document.body.innerText).includes(words(step.waitFor)) || null, `The text "${step.waitFor}"`);
  if (step.press) return key(step.press);
  if (step.fill) return setValue(await waitFor(() => findField(step.fill), `A field "${step.fill}"`), step.value);
  if (step.select) {
    const select = await waitFor(() => findField(step.select, 'select'), `A select "${step.select}"`);
    const option = [...select.options].find(item => words(item.textContent) === words(step.value) || item.value === step.value);
    if (!option) throw new Error(`"${step.select}" has no option "${step.value}"`);
    return setValue(select, option.value);
  }
  if (step.check || step.uncheck) {
    const wanted = step.check ?? step.uncheck;
    const box = await waitFor(() => findField(wanted, 'input[type=checkbox],input[type=radio],[role=checkbox],[role=switch],[role=radio]'), `A checkbox "${wanted}"`);
    const on = box.checked ?? box.getAttribute('aria-checked') === 'true';
    if (on !== Boolean(step.check)) press(box);
    return;
  }
  if (step.click) return press(await waitFor(() => findClickable(step.click), `Something to click called "${step.click}"`));
}

function finish(result) {
  window.__tioCanvasState = result;
  if (parent !== window) parent.postMessage({ type: 'tio-canvas:state', ...result }, canvas);
  // The bridge (pan, zoom, shortcuts) talks to the canvas, which is another host.
  globalThis.__tioCanvasHost = canvas;
  if (parent !== window) import('/canvas/bridge.js');
}

// Password managers (Apple Passwords, the browser's own, 1Password...) offer to fill and to save passwords when a form
// with a password field is filled and sent. The steps are not a person signing in, so while they run every password
// field is a text field with autocomplete off, which managers leave alone; each goes back to what it was before the
// page is shown. (Nothing shows: the frame stays covered until the steps are done.)
const shielded = new Map();
function shieldField(field) {
  if (shielded.has(field)) return;
  shielded.set(field, { type: field.getAttribute('type'), autocomplete: field.getAttribute('autocomplete') });
  field.setAttribute('autocomplete', 'off');
  if (field.type === 'password') field.setAttribute('type', 'text');
}
const shieldAll = root => { for (const field of root.querySelectorAll?.('input[type=password], input[autocomplete*=password], input[autocomplete=username], input[autocomplete=email], input[type=email]') ?? []) shieldField(field); };
let shieldWatch = null;
function shield() {
  shieldAll(document);
  shieldWatch = new MutationObserver(list => { for (const change of list) for (const node of change.addedNodes) { if (node.matches?.('input[type=password]')) shieldField(node); shieldAll(node); } });
  shieldWatch.observe(document.documentElement, { childList: true, subtree: true });
}
function unshield() {
  shieldWatch?.disconnect(); shieldWatch = null;
  for (const [field, was] of shielded) {
    if (was.type === null) field.removeAttribute('type'); else field.setAttribute('type', was.type);
    if (was.autocomplete === null) field.removeAttribute('autocomplete'); else field.setAttribute('autocomplete', was.autocomplete);
  }
  shielded.clear();
}

const current = context();
if (!current) finish({ ok: true, note: 'This page was opened without its state; refresh the frame to start it again.' });
else if (current.done) finish({ ok: !current.error, ...(current.error ? { error: current.error } : {}), again: true });
else {
  try {
    if (document.readyState === 'loading') await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
    if (current.step < current.steps.length) shield();
    await settled();
    while (current.step < current.steps.length) {
      const index = current.step, step = current.steps[index];
      // Counted before it runs: a step that opens another page goes on from the next one there.
      current.step++; keep(current);
      try { await run(step); }
      catch (error) { throw new Error(`Step ${index + 1} (${describe(step)}): ${error?.message ?? error}.`); }
      await settled();
    }
    current.done = true; keep(current);
    unshield();
    finish({ ok: true });
  } catch (error) {
    current.done = true; current.error = String(error?.message ?? error); keep(current);
    unshield();
    finish({ ok: false, error: current.error });
  }
}
