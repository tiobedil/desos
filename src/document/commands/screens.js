// Screens: pages and components on the canvas. Adding, naming, sizing, turning, and a component's dials.
import { presets, componentProps } from "../../../client/registry.js";
import { extent } from "../../../client/extent.js";
import { intersects } from "../../../client/geometry.js";
import { DocumentError } from "../format.js";
import { resolveScreen, titleFor, MAX_SCREEN_SIZE, MIN_SCREEN_SIZE, MAX_SOURCE_SCREENS } from "../model.js";
import { adopt, headedRect, keyOf, keysOfKind, place } from "../objects.js";
import { command } from "./define.js";

const sourceOf = screen => screen.sourceId ?? screen.id;

/** Which page or component a word means: its id, "component:<id>", the component's id, or a title when exactly one has it. */
export function resolveSource(model, word) {
  const { sources } = model;
  if (sources.has(word)) return sources.get(word);
  if (sources.has(`component:${word}`)) return sources.get(`component:${word}`);
  const byTitle = [...sources.values()].filter(source => source.title.toLowerCase() === word.toLowerCase());
  if (byTitle.length === 1) return byTitle[0];
  if (byTitle.length > 1) throw new DocumentError(`"${word}" is the title of more than one page or component: ${byTitle.map(source => source.id).join(", ")}. Use the id.`);
  throw new DocumentError(`This project has no page or component "${word}". \`sources\` lists them.`);
}

/** A place for a new box that touches nothing on the canvas: along the first row, then the rows below. */
export function freeSpot(model, width, height, zoom, gap = 100) {
  const taken = [...keysOfKind(model, "screen"), ...keysOfKind(model, "text"), ...keysOfKind(model, "section")].map(key => headedRect(model, key, zoom));
  const rowHeight = Math.max(height, ...taken.map(rect => rect.height), 0);
  for (let row = 0; row < 40; row++) for (let x = 160; x + width <= extent.width; x += Math.max(200, Math.round(width / 2))) {
    const y = 160 + row * (rowHeight + gap + 100), box = { x: x - gap / 2, y: y - gap / 2, width: width + gap, height: height + gap };
    if (y + height <= extent.height && !taken.some(rect => intersects(box, rect))) return { x, y };
  }
  throw new DocumentError("There is no free place left on the canvas for this screen. Give x and y.");
}

const nextNumber = (model, sourceId) => {
  const same = model.screens.filter(screen => sourceOf(screen) === sourceId);
  return same.length ? Math.max(...same.map(screen => screen.number ?? 0)) + 1 : 0;
};

/** Props of a component, each named after one of its dials and fitting it. */
export function checkProps(model, screen, props) {
  const controls = model.controls.get(screen.sourceId ?? screen.id);
  if (!controls) throw new DocumentError(`${screen.title} is a page: only a component has props.`);
  for (const [name, value] of Object.entries(props)) {
    const control = controls.find(item => item.name === name);
    if (!control) throw new DocumentError(`${screen.title} has no prop "${name}". It has: ${controls.map(item => item.name).join(", ")}.`);
    const fits = control.type === "select" ? control.options.some(option => option.value === value) : control.type === "boolean" ? typeof value === "boolean" : control.type === "text" ? typeof value === "string" : Number.isFinite(value);
    if (!fits) throw new DocumentError(`Prop "${name}" of ${screen.title}: ${control.type === "select" ? `must be one of ${control.options.map(option => JSON.stringify(option.value)).join(", ")}` : `must be ${control.type === "boolean" ? "true or false" : control.type === "text" ? "a string" : "a number"}`}.`);
  }
  return componentProps(controls, { ...screen.props, ...props });
}

export default [
  command({
    name: "screen.add",
    summary: "Puts a page or a component on the canvas as a new screen. Without x and y it goes to the first free place.",
    ui: "Add pages and components (Command+K), then click the canvas",
    args: {
      source: { type: "string", required: true, description: "a page id or title, or a component id or title (`sources` lists them)" },
      x: { type: "integer", description: "left edge in canvas pixels" }, y: { type: "integer", description: "top edge in canvas pixels" },
      preset: { type: "string", enum: Object.keys(presets), description: "a device size; a component is always custom" },
      width: { type: "integer", min: MIN_SCREEN_SIZE, max: MAX_SCREEN_SIZE }, height: { type: "integer", min: MIN_SCREEN_SIZE, max: MAX_SCREEN_SIZE },
      name: { type: "string", description: "a title of its own instead of the page's" },
      props: { type: "object", description: "a component's dial values, by prop name" },
      section: { type: "ref", description: "a section to put it in (otherwise the section its middle falls in)" },
    },
    returns: "{ ref, title, x, y, width, height }",
    run(ctx, args) {
      const { model } = ctx, source = resolveSource(model, args.source);
      if (model.screens.filter(screen => screen.instance).length >= MAX_SOURCE_SCREENS) throw new DocumentError(`The canvas supports up to ${MAX_SOURCE_SCREENS} added screens.`);
      const number = nextNumber(model, source.id), isComponent = model.controls.has(source.id);
      const value = { preset: args.preset ?? (isComponent ? "custom" : undefined), width: args.width, height: args.height, name: args.name, props: args.props && checkProps(model, { ...source, sourceId: source.id, title: source.title }, args.props) };
      // Size first, to find a place that fits it.
      const probe = resolveScreen({ ...source, x: 0, y: 0 }, { ...value, x: 0, y: 0 }, model.controls.get(source.id));
      const at = args.x !== undefined && args.y !== undefined ? { x: args.x, y: args.y } : freeSpot(model, probe.width, probe.height, ctx.zoom);
      if (at.x < 0 || at.y < 0 || at.x + probe.width > extent.width || at.y + probe.height > extent.height) throw new DocumentError(`A screen at (${at.x}, ${at.y}) of ${probe.width} by ${probe.height} would leave the canvas, which is ${extent.width} by ${extent.height}.`);
      const screen = { ...resolveScreen({ ...source, id: crypto.randomUUID(), sourceId: source.id, number, title: titleFor(source, number) }, { ...value, ...at }, model.controls.get(source.id)), instance: true };
      model.screens.push(screen);
      const key = keyOf("screen", screen.id);
      if (args.section) place(model, [key], ctx.ref(args.section, ["section"])); else adopt(model, [key]);
      return { ref: key, title: screen.title, x: screen.x, y: screen.y, width: screen.width, height: screen.height };
    },
  }),
  command({
    name: "screen.set",
    summary: "Changes a screen: its name, its device preset or size, turning a phone or tablet sideways, and a component's dials. Giving a width or height on a device preset makes it custom.",
    ui: "Rename (double-click the title), the preset menu, the width and height fields, the rotate button, the dials of a component frame",
    args: {
      ref: { type: "ref", required: true },
      name: { type: "string", description: "the screen's title; an empty string goes back to the page's own title" },
      preset: { type: "string", enum: Object.keys(presets) },
      width: { type: "integer", min: MIN_SCREEN_SIZE, max: MAX_SCREEN_SIZE }, height: { type: "integer", min: MIN_SCREEN_SIZE, max: MAX_SCREEN_SIZE },
      rotate: { type: "boolean", description: "turn a phone or tablet preset sideways (or back)" },
      props: { type: "object", description: "a component's dial values to change, by prop name" },
      resetProps: { type: "boolean", description: "put every dial back to its default (before `props` is applied)" },
      dialsMinimized: { type: "boolean", description: "hide or show a component's dials" },
    },
    returns: "{ ref, title, x, y, width, height, preset }",
    run(ctx, args) {
      const key = ctx.ref(args.ref, ["screen"]), screen = ctx.object(key), { model } = ctx;
      const source = model.sources.get(sourceOf(screen));
      if (args.name !== undefined) {
        const name = args.name.trim().slice(0, 200);
        if (name) { screen.name = name; screen.title = name; } else { delete screen.name; screen.title = source ? titleFor(source, screen.number ?? 0) : screen.title; }
      }
      if (args.preset !== undefined) {
        screen.preset = args.preset;
        if (args.preset !== "custom") Object.assign(screen, { width: presets[args.preset].width, height: presets[args.preset].height });
      }
      if (args.width !== undefined || args.height !== undefined) { screen.preset = "custom"; if (args.width !== undefined) screen.width = args.width; if (args.height !== undefined) screen.height = args.height; }
      if (args.rotate) {
        const size = presets[screen.preset];
        if (!size || !["phone", "tablet"].includes(size.device)) throw new DocumentError(`${screen.title} is not a phone or tablet preset, so it cannot be turned sideways.`);
        [screen.width, screen.height] = [screen.height, screen.width];
      }
      if (screen.x + screen.width > extent.width || screen.y + screen.height > extent.height) throw new DocumentError(`${screen.title} would leave the canvas at that size.`);
      if (args.resetProps || args.props) {
        const controls = model.controls.get(sourceOf(screen));
        if (!controls) throw new DocumentError(`${screen.title} is a page: only a component has props.`);
        const base = args.resetProps ? {} : screen.props;
        screen.props = componentProps(controls, { ...base, ...(args.props ? checkProps(model, screen, args.props) : {}) });
        if (args.resetProps && !args.props) screen.props = componentProps(controls, {});
      }
      if (args.dialsMinimized !== undefined) { if (!model.controls.has(sourceOf(screen))) throw new DocumentError(`${screen.title} is a page: it has no dials.`); screen.dialsMinimized = args.dialsMinimized; }
      return { ref: key, title: screen.title, x: screen.x, y: screen.y, width: screen.width, height: screen.height, preset: screen.preset, ...(screen.props ? { props: screen.props } : {}) };
    },
  }),
];
