// Reading the parts of a saved canvas that the page reads with the DOM (texts) or inside a closure (decisions),
// for the command line, which has neither. They keep what the page keeps and drop what it drops,
// so a document written here loads in the canvas whole.
import { TEXT_SIZES, TEXT_MAX_HTML, TEXT_LINE_HEIGHT, TEXT_DEFAULT_WIDTH } from "../../client/text-format.js";
import { DECISION_TEXT_MAX } from "../../client/arrow-geometry.js";

export { TEXT_SIZES, TEXT_LINE_HEIGHT, TEXT_DEFAULT_WIDTH };
export const DECISION_SIZE = 56, DECISION_MAX = 500, TEXT_MAX = 500;

const TAGS = { b: "b", strong: "b", i: "i", em: "i", br: "br", div: "div", p: "div" };
const SKIPPED = new Set(["script", "style", "template", "iframe", "object", "embed"]);
const decode = value => value.replace(/&(lt|gt|amp|quot|#39|nbsp);/g, (_, name) => ({ lt: "<", gt: ">", amp: "&", quot: '"', "#39": "'", nbsp: "\u00a0" })[name]);
const encode = value => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * The markup a text may hold: bold, italic, line breaks and blocks, rebuilt from what is allowed. Everything else
 * is dropped (its words stay). The page rebuilds it the same way when it loads, so this is the form it will keep.
 */
export function sanitizeHtml(html) {
  const input = String(html ?? "").slice(0, TEXT_MAX_HTML);
  const pattern = /<!--[\s\S]*?-->|<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>|[^<]+|</g;
  let output = "", skip = 0;
  const open = [];
  for (const match of input.matchAll(pattern)) {
    const [token, name] = match;
    if (!name) { if (!skip && !token.startsWith("<!--")) output += token.startsWith("<") ? "&lt;" : token.replace(/&(?!(lt|gt|amp|quot|#39|nbsp);)/g, "&amp;").replace(/>/g, "&gt;"); continue; }
    const tag = name.toLowerCase(), closing = token.startsWith("</");
    if (SKIPPED.has(tag)) { skip = Math.max(0, skip + (closing ? -1 : token.endsWith("/>") ? 0 : 1)); continue; }
    if (skip) continue;
    const kept = TAGS[tag];
    if (!kept) continue;
    if (kept === "br") { if (!closing) output += "<br>"; continue; }
    if (closing) { const at = open.lastIndexOf(kept); if (at >= 0) { open.length = at; output += `</${kept}>`; } continue; }
    if (open.length < 24) { open.push(kept); output += `<${kept}>`; }
  }
  while (open.length) output += `</${open.pop()}>`;
  return output;
}

/** Words to the markup a text keeps: HTML characters escaped, a new line a break. */
export const plainToHtml = value => encode(String(value).replace(/\r\n?/g, "\n")).replace(/\n/g, "<br>");

/** The words of a text without its markup. */
export const htmlToPlain = html => decode(String(html).replace(/<br\s*\/?>/gi, "\n").replace(/<\/div>\s*<div>/gi, "\n").replace(/<[^>]*>/g, ""));

export function readTexts(value) {
  if (!Array.isArray(value)) return [];
  const finite = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
  const ids = new Set();
  return value.slice(0, 500).filter(t => {
    if (!t || typeof t.id !== "string" || t.id.length > 100 || ids.has(t.id) || typeof t.html !== "string"
      || !finite(t.x, -80000, 80000) || !finite(t.y, -80000, 80000) || !finite(t.width, 8, 8000)
      || !Object.hasOwn(TEXT_SIZES, t.size) || !(t.fit === true || finite(t.height, 8, 20000))) return false;
    ids.add(t.id); return true;
  }).map(t => ({ id: t.id, x: t.x, y: t.y, width: t.width, height: t.fit === true ? 0 : t.height, fit: t.fit === true, fitWidth: t.fitWidth === true, size: t.size, html: sanitizeHtml(t.html) }));
}

export function readDecisions(value) {
  if (!Array.isArray(value)) return [];
  const ids = new Set(), number = n => Number.isFinite(n) && Math.abs(n) <= 160000;
  return value.slice(0, DECISION_MAX).filter(d => d && typeof d.id === "string" && d.id.length <= 100 && !ids.has(d.id) && ids.add(d.id) && number(d.x) && number(d.y)
    && Number.isFinite(d.width) && d.width >= 8 && d.width <= 2000 && Number.isFinite(d.height) && d.height >= 8 && d.height <= 2000 && (d.text === undefined || typeof d.text === "string"))
    .map(d => ({ id: d.id, x: d.x, y: d.y, width: d.width, height: d.height, text: (d.text ?? "").slice(0, DECISION_TEXT_MAX) }));
}

/**
 * How tall a text is when the page has not measured it (a text that fits its words keeps no height in the file).
 * An estimate: the words wrapped at an average letter width. The page measures the real one when it loads.
 */
export function estimateTextHeight(text) {
  const size = TEXT_SIZES[text.size] ?? TEXT_SIZES.md, perLine = Math.max(1, Math.floor(text.width / (size * 0.52)));
  const lines = htmlToPlain(text.html).split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / perLine)), 0);
  return Math.round(lines * size * TEXT_LINE_HEIGHT);
}
