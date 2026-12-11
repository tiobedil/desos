// The canvas document as something to work on: every screen, text, section, arrow and decision of a
// saved state, with the web pages and components of the project that the frames come from. It is built
// the way the canvas builds itself from a saved state (client/canvas.js), without a page, and gives the
// same state back, so what a command changes is what the canvas shows.
import { presets, componentSourceId, componentProps, normalizeControls, stateSource } from "../../client/registry.js";
import { extent } from "../../client/extent.js";
import { pixelRect } from "../../client/geometry.js";
import { readSections, readParents } from "../../client/section-tree.js";
import { readArrows } from "../../client/arrow-geometry.js";
import { readTexts, readDecisions } from "./read.js";

export const MAX_SCREEN_SIZE = 3840, MIN_SCREEN_SIZE = 160, MAX_SOURCE_SCREENS = 200;
// A saved board names a frame's layer "screen:<id>" (what the boards in git hold); here, and for every agent, it is "frame:<id>".
const keyIn = key => typeof key === "string" && key.startsWith("screen:") ? `frame:${key.slice(7)}` : key;
const keyOut = key => key.startsWith("frame:") ? `screen:${key.slice(6)}` : key;
const parentsIn = parents => parents && typeof parents === "object" && !Array.isArray(parents) ? Object.fromEntries(Object.entries(parents).map(([key, value]) => [keyIn(key), value])) : parents;
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const finite = (n, fallback, min, max) => Number.isFinite(n) ? clamp(n, min, max) : fallback;
/** A frame is named after its page; copies keep that name (no number is added). */
export const titleFor = source => source.title;

/** The pages and components a project offers, each as a source a screen can come from. */
export function createSources({ screens = [], components = [], states = [] }) {
  const sources = new Map(), controls = new Map();
  for (const page of screens) sources.set(page.id, { ...page });
  // A state of a page (src/states) is a source of its own, nested under its page: "state:<page>/<name>".
  for (const state of states) { const page = screens.find(item => item.id === state.page); if (page && !state.error) sources.set(state.id, stateSource(state, page)); }
  for (const component of components) {
    const id = componentSourceId(component.id);
    sources.set(id, { id, kind: "component", title: component.title, group: component.group ?? "Components", src: `/canvas/component.html?component=${encodeURIComponent(component.id)}`,
      x: 0, y: 0, width: component.width ?? 1100, height: component.height ?? 600, preset: "custom" });
    controls.set(id, normalizeControls(component.controls));
  }
  return { sources, controls };
}

/** A screen as the canvas builds it from its source and what was saved for it (createEntry in client/canvas.js). */
export function resolveScreen(definition, value, controls) {
  const preset = Object.hasOwn(presets, value?.preset) ? value.preset : definition.preset;
  const model = { ...definition, preset, x: finite(value?.x, definition.x, 0, extent.width - MAX_SCREEN_SIZE), y: finite(value?.y, definition.y, 0, extent.height - MAX_SCREEN_SIZE),
    width: finite(value?.width, definition.width, MIN_SCREEN_SIZE, MAX_SCREEN_SIZE), height: finite(value?.height, definition.height, MIN_SCREEN_SIZE, MAX_SCREEN_SIZE) };
  if (preset !== "custom") {
    const size = presets[preset];
    const rotated = ["phone", "tablet"].includes(size.device) && value?.width === size.height && value?.height === size.width;
    Object.assign(model, { width: rotated ? size.height : size.width, height: rotated ? size.width : size.height });
  }
  Object.assign(model, pixelRect(model));
  model.x = Math.round(finite(value?.x, model.x, 0, extent.width - model.width));
  model.y = Math.round(finite(value?.y, model.y, 0, extent.height - model.height));
  if (typeof value?.name === "string" && value.name.trim()) { model.name = value.name.trim().slice(0, 200); model.title = model.name; }
  if (controls) { model.props = componentProps(controls, value?.props ?? definition.props); model.dialsMinimized = (value?.dialsMinimized ?? definition.dialsMinimized) === true; }
  return model;
}

/**
 * Builds the model of a saved state. `state` may be null (nothing saved: an empty canvas, as a first visit shows).
 * Screens of a removed page or a component that is gone stay as they were (`missing`), never dropped.
 */
export function createModel(state, project) {
  const { sources, controls } = createSources(project);
  const saved = state ?? { version: 1 };
  const removed = new Set(state ? saved.removedSources ?? [] : [...project.screens.map(page => page.id)]);
  const screens = [];
  const byId = id => screens.find(screen => screen.id === id);
  // Only the pages this board holds (its `order`): a page added to pages.js later goes on no board by itself. A board saved
  // without `order` (an older version) still shows every page but the removed ones.
  const onBoard = Array.isArray(saved.order) ? new Set(saved.order) : null;
  if (state) for (const page of project.screens) if (!removed.has(page.id) && (!onBoard || onBoard.has(page.id))) screens.push(resolveScreen(page, saved.screens?.[page.id]));
  // Copies: the first screen of a page carries no number; when the original was removed, the lowest saved copy stands in for it.
  const instances = Array.isArray(saved.instances) ? saved.instances.slice(0, 200) : [];
  const hasFirst = new Set(instances.filter(instance => instance?.number === 0).map(instance => instance.sourceId));
  const firstCopy = new Map();
  if (Array.isArray(saved.removedSources)) for (const instance of instances) {
    if (!saved.removedSources.includes(instance?.sourceId) || hasFirst.has(instance.sourceId) || !Number.isInteger(instance.number) || instance.number < 1) continue;
    const lowest = firstCopy.get(instance.sourceId);
    if (!lowest || instance.number < lowest.number) firstCopy.set(instance.sourceId, instance);
  }
  const orphans = [];
  for (const instance of instances) {
    const source = sources.get(instance?.sourceId);
    if (!source && typeof instance?.sourceId === "string" && instance.sourceId.startsWith(componentSourceId("")) && typeof instance.id === "string" && saved.screens?.[instance.id]) { orphans.push({ instance, state: saved.screens[instance.id] }); continue; }
    if (!source || typeof instance.id !== "string" || instance.id.length > 100 || byId(instance.id) || !Number.isInteger(instance.number) || instance.number < 0 || instance.number > 100000) continue;
    const number = firstCopy.get(source.id) === instance ? 0 : instance.number;
    screens.push({ ...resolveScreen({ ...source, id: instance.id, sourceId: source.id, number, title: titleFor(source, number) }, saved.screens?.[instance.id], controls.get(source.id)), instance: true });
  }
  // A page the project no longer has stays as a frame with its place and size.
  if (Array.isArray(saved.order)) for (const id of saved.order.slice(0, 500)) {
    const value = saved.screens?.[id];
    if (typeof id !== "string" || id.length > 100 || !value || typeof value !== "object" || byId(id) || orphans.some(orphan => orphan.instance.id === id)) continue;
    const instance = saved.instances?.find?.(item => item?.id === id);
    const title = [instance?.title, value.name, value.title].find(item => typeof item === "string" && item.trim());
    screens.push({ ...resolveScreen({ id, kind: "missing", missing: true, title: (title ?? "Removed screen").trim().slice(0, 200), sourceId: typeof instance?.sourceId === "string" ? instance.sourceId : id,
      number: Number.isInteger(instance?.number) ? instance.number : 0, x: 0, y: 0, width: 800, height: 600, preset: "custom" }, value), instance: Boolean(instance) });
  }
  if (Array.isArray(saved.order)) {
    const order = new Map(saved.order.filter(id => typeof id === "string").map((id, index) => [id, index]));
    screens.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
  }
  const model = {
    project, sources, controls, frames: screens, orphans,
    texts: readTexts(saved.texts), sections: readSections(saved.sections), arrows: readArrows(saved.arrows), decisions: readDecisions(saved.decisions),
    parents: {}, objectOrder: Array.isArray(saved.objectOrder) ? saved.objectOrder.filter(id => typeof id === "string").map(keyIn) : [],
    // Anything in the state this version does not know is kept as it is.
    extra: Object.fromEntries(Object.entries(saved).filter(([name]) => !KNOWN.has(name))),
  };
  model.parents = readParents(parentsIn(saved.sectionParents), new Set(keysOf(model)), new Set(model.sections.map(section => section.id)));
  syncOrder(model);
  return model;
}

const KNOWN = new Set(["version", "camera", "objectOrder", "arrows", "decisions", "texts", "sections", "sectionParents", "order", "layersCollapsed", "layersWidth", "layerFolds", "layersSplit", "removedSources", "instances", "screens"]);

/** The layer key of every object: "frame:<id>", "text:<id>", "section:<id>", "arrow:<id>". */
export const keysOf = model => [...model.frames.map(s => `frame:${s.id}`), ...model.arrows.map(a => `arrow:${a.id}`), ...model.texts.map(t => `text:${t.id}`), ...model.sections.map(s => `section:${s.id}`)];

/** The layer order lists exactly what exists: gone things leave it, new things join it on top (as the canvas does). */
export function syncOrder(model) {
  const wanted = keysOf(model), exists = new Set(wanted);
  model.objectOrder = [...new Set(model.objectOrder.filter(key => exists.has(key)))];
  const present = new Set(model.objectOrder);
  for (const key of wanted) if (!present.has(key)) model.objectOrder.push(key);
  const ids = new Set(model.sections.map(section => section.id));
  model.parents = readParents(model.parents, new Set(wanted), ids);
}

/** The state the canvas loads and keeps (what `layoutState` in client/canvas.js makes), without what belongs to one person's view. */
export function toState(model) {
  syncOrder(model);
  const originals = new Set(model.frames.filter(screen => !screen.instance && !screen.missing).map(screen => screen.id));
  return {
    version: 1,
    objectOrder: model.objectOrder.map(keyOut),
    arrows: model.arrows, decisions: model.decisions, texts: model.texts, sections: model.sections, sectionParents: Object.fromEntries(Object.entries(model.parents).map(([key, value]) => [keyOut(key), value])),
    order: model.frames.map(screen => screen.id),
    removedSources: model.project.screens.filter(page => !originals.has(page.id)).map(page => page.id),
    instances: [...model.frames.filter(screen => screen.instance).map(screen => ({ id: screen.id, sourceId: screen.sourceId, number: screen.number, title: model.controls.has(screen.sourceId) ? model.sources.get(screen.sourceId)?.title : screen.title })),
      ...model.orphans.map(orphan => orphan.instance)],
    screens: Object.fromEntries([...model.frames.map(screen => [screen.id, { x: screen.x, y: screen.y, width: screen.width, height: screen.height, preset: screen.preset, name: screen.name, title: screen.title, props: screen.props, dialsMinimized: screen.dialsMinimized || undefined }]),
      ...model.orphans.map(orphan => [orphan.instance.id, orphan.state])]),
    ...model.extra,
  };
}
