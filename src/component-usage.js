/**
 * Which components a component uses, and which pages use a component, read from the source without running it.
 *
 * The graph is per top-level declaration, not per file, so a file that exports several components, or a barrel that
 * re-exports them, does not make everything use everything. It is parsed with the project's own TypeScript.
 *
 * A page is a web address, so its source file has to be found. In this order:
 *   1. `source` on the page in pages.js (a path or a list of them, relative to the config);
 *   2. Next.js or Astro file routes;
 *   3. route definitions in the source (`{ path, element }` objects and `<Route path element>`);
 *   4. an .html file at the page's address (its module scripts).
 * A page none of these find is reported in `unmapped`, never counted as "uses nothing".
 */
import path from "node:path";
import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { loadTypeScript, resolveModule } from "./component-scan.js";

const SKIP_DIRS = new Set(["node_modules", "dist", "build", "out", "coverage", "public", "__tests__", "__mocks__"]);
const SCRIPT = /\.(?:[cm]?[jt]sx?|astro)$/;
const TEST = /\.(?:test|spec|stories|story|d)\.[cm]?[jt]sx?$/;
const SIDE = "*";
const ROUTE_HINT = /<Route\b|\bpath\s*:/;
const ELEMENT_KEYS = new Set(["element", "Component", "component", "lazy", "page"]);

const parsed = new Map(); // file -> { time, size, info }

const keyOf = (file, name) => `${file}\0${name}`;
const splitKey = key => key.split("\0");

// ---- One file ----------------------------------------------------------------------

function parse(ts, file, text) {
  let code = text, kind;
  if (file.endsWith(".astro")) { code = /^\s*---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? ""; kind = ts.ScriptKind.TS; }
  else if (/\.[cm]?ts$/.test(file)) kind = ts.ScriptKind.TS;
  else if (/\.tsx$/.test(file)) kind = ts.ScriptKind.TSX;
  else kind = ts.ScriptKind.JSX;
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, kind);
  const info = { imports: new Map(), exports: new Map(), stars: [], effects: [], decls: new Map(), routes: [] };
  const decl = name => info.decls.get(name) ?? info.decls.set(name, { refs: new Set(), members: new Set(), lazy: new Set(), wraps: null, table: false }).get(name);
  const collect = (node, into) => visitRefs(ts, info, node, into);
  const modified = (node, kindOf) => ts.canHaveModifiers(node) && ts.getModifiers(node)?.some(item => item.kind === kindOf);

  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const spec = statement.moduleSpecifier.text, clause = statement.importClause;
    if (!clause) { info.effects.push(spec); continue; }
    if (clause.isTypeOnly) continue;
    if (clause.name) info.imports.set(clause.name.text, { spec, name: "default" });
    const named = clause.namedBindings;
    if (named && ts.isNamespaceImport(named)) info.imports.set(named.name.text, { spec, name: "*" });
    else for (const element of named?.elements ?? []) if (!element.isTypeOnly) info.imports.set(element.name.text, { spec, name: (element.propertyName ?? element.name).text });
  }

  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) || ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) continue;
    const exported = modified(statement, ts.SyntaxKind.ExportKeyword), isDefault = modified(statement, ts.SyntaxKind.DefaultKeyword);
    if (ts.isExportDeclaration(statement)) {
      if (statement.isTypeOnly) continue;
      const spec = statement.moduleSpecifier?.text, clause = statement.exportClause;
      if (!clause) info.stars.push(spec);
      else if (ts.isNamespaceExport(clause)) info.exports.set(clause.name.text, { spec, name: "*" });
      else for (const element of clause.elements) {
        const local = (element.propertyName ?? element.name).text;
        info.exports.set(element.name.text, spec ? { spec, name: local } : { local });
      }
    } else if (ts.isExportAssignment(statement)) {
      const value = statement.expression;
      if (ts.isIdentifier(value)) info.exports.set("default", { local: value.text });
      else {
        const own = decl("default");
        collect(value, own);
        own.wraps = wrapped(ts, value);
        info.exports.set("default", { local: "default" });
      }
    } else if (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement)) {
      const name = statement.name?.text ?? "default";
      collect(statement, decl(name));
      if (exported) info.exports.set(isDefault ? "default" : name, { local: name });
    } else if (ts.isVariableStatement(statement)) {
      for (const item of statement.declarationList.declarations) {
        for (const name of bindingNames(ts, item.name)) {
          const own = decl(name);
          if (item.initializer) { collect(item.initializer, own); own.wraps = wrapped(ts, item.initializer); own.table = isRouteTable(ts, item.initializer); }
          if (exported) info.exports.set(name, { local: name });
        }
      }
    } else {
      // `Card.Header = CardHeader` belongs to Card; anything else runs when the file is imported as a whole.
      const expression = ts.isExpressionStatement(statement) ? statement.expression : null;
      const target = expression && ts.isBinaryExpression(expression) && ts.isPropertyAccessExpression(expression.left) && ts.isIdentifier(expression.left.expression) ? info.decls.get(expression.left.expression.text) : null;
      if (target) collect(expression.right, target); else collect(statement, decl(SIDE));
    }
  }
  if (info.effects.length || file.endsWith(".astro")) decl(SIDE);
  // An .astro file's markup uses what its frontmatter imports.
  if (file.endsWith(".astro")) for (const name of info.imports.keys()) decl(SIDE).refs.add(name);
  if (ROUTE_HINT.test(code)) routesIn(ts, info, source);
  return info;
}

/** The names a variable declaration binds (`const { a, b } = ...` binds two). */
function bindingNames(ts, name) {
  if (ts.isIdentifier(name)) return [name.text];
  return name.elements.flatMap(element => ts.isBindingElement(element) ? bindingNames(ts, element.name) : []);
}

/** `memo(Button)`, `forwardRef(Field)`: the local name a wrapper call is around. */
function wrapped(ts, node) {
  if (!ts.isCallExpression(node)) return null;
  const [first] = node.arguments;
  if (!first) return null;
  return ts.isIdentifier(first) ? first.text : wrapped(ts, first);
}

/** An array or object that lists routes: reading through it would make one page's link to another look like use. */
function isRouteTable(ts, node) {
  let value = node;
  while (ts.isAsExpression(value) || ts.isParenthesizedExpression(value) || ts.isSatisfiesExpression?.(value)) value = value.expression;
  if (!ts.isArrayLiteralExpression(value) && !ts.isObjectLiteralExpression(value)) return false;
  let count = 0;
  const visit = child => {
    if (count > 1) return;
    if (ts.isPropertyAssignment(child) && child.name.getText() === "path" && ts.isStringLiteralLike(child.initializer)) count++;
    ts.forEachChild(child, visit);
  };
  visit(value);
  return count > 1;
}

/** Every value a piece of code refers to: names, `namespace.member`, and `import()`. */
function visitRefs(ts, info, root, into) {
  const visit = node => {
    if (ts.isExpressionWithTypeArguments(node)) { visit(node.expression); return; }
    if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isJsxClosingElement(node)) return;
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [spec] = node.arguments;
      if (spec && ts.isStringLiteralLike(spec)) into.lazy.add(spec.text);
      return;
    }
    if (ts.isPropertyAccessExpression(node)) {
      if (ts.isIdentifier(node.expression) && info.imports.get(node.expression.text)?.name === "*") into.members.add(keyOf(node.expression.text, node.name.text));
      else visit(node.expression);
      return;
    }
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      // A lowercase tag is an HTML element, not a name in this file.
      if (!ts.isIdentifier(node.tagName)) visit(node.tagName);
      else if (!/^[a-z]/.test(node.tagName.text)) into.refs.add(node.tagName.text);
      visit(node.attributes);
      return;
    }
    if (ts.isJsxAttribute(node)) { if (node.initializer) visit(node.initializer); return; }
    if (ts.isPropertyAssignment(node)) { if (ts.isComputedPropertyName(node.name)) visit(node.name); visit(node.initializer); return; }
    if (ts.isShorthandPropertyAssignment(node)) { into.refs.add(node.name.text); return; }
    if (ts.isIdentifier(node)) {
      const parent = node.parent;
      if (!(parent && (parent.name === node || parent.propertyName === node))) into.refs.add(node.text);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(root);
}

// ---- Route definitions -------------------------------------------------------------

const joinRoute = (parent, own) => `/${own.startsWith("/") ? own : `${parent}/${own}`}`.replace(/\/{2,}/g, "/").replace(/(.)\/$/, "$1");

function routesIn(ts, info, source) {
  const refsOf = node => { const into = { refs: new Set(), members: new Set(), lazy: new Set() }; if (node) visitRefs(ts, info, node, into); return into; };
  const add = (path, element, parents) => {
    const route = { path, element: refsOf(element), parents };
    info.routes.push(route);
    return route;
  };
  const visit = (node, parents) => {
    const parent = parents.at(-1)?.path ?? "";
    if (ts.isObjectLiteralExpression(node)) {
      const props = new Map(node.properties.filter(item => ts.isPropertyAssignment(item) || ts.isShorthandPropertyAssignment(item)).map(item => [item.name.getText(source), item.initializer ?? item.name]));
      const own = props.get("path"), index = props.get("index")?.kind === ts.SyntaxKind.TrueKeyword;
      const element = [...props.keys()].find(key => ELEMENT_KEYS.has(key));
      if (((own && ts.isStringLiteralLike(own)) || index) && (element || props.has("children"))) {
        const route = add(joinRoute(parent, own && ts.isStringLiteralLike(own) ? own.text : ""), props.get(element), parents);
        ts.forEachChild(node, child => visit(child, child.name?.getText(source) === "children" ? [...parents, route] : parents));
        return;
      }
    }
    const opening = ts.isJsxElement(node) ? node.openingElement : ts.isJsxSelfClosingElement(node) ? node : null;
    if (opening && opening.tagName.getText(source) === "Route") {
      const attrs = new Map(opening.attributes.properties.filter(ts.isJsxAttribute).map(item => [item.name.getText(source), item.initializer && ts.isJsxExpression(item.initializer) ? item.initializer.expression : item.initializer ?? null]));
      const own = attrs.get("path");
      const text = own && ts.isStringLiteralLike(own) ? own.text : attrs.has("index") || !attrs.has("path") ? "" : null;
      if (text !== null) {
        const element = [...attrs.keys()].find(key => ELEMENT_KEYS.has(key));
        const route = add(joinRoute(parent, text), attrs.get(element), parents);
        if (ts.isJsxElement(node)) for (const child of node.children) visit(child, [...parents, route]);
        return;
      }
    }
    ts.forEachChild(node, child => visit(child, parents));
  };
  visit(source, []);
}

/** How well a route pattern fits an address (higher is more exact), or null when it does not. */
export function routeScore(pattern, pathname) {
  const want = pattern.split("/").filter(Boolean), have = pathname.split("/").filter(Boolean);
  let score = 0;
  for (let index = 0; index < want.length; index++) {
    const part = want[index];
    if (part === "*" || /^\[?\[\.\.\./.test(part)) return index ? score : null;
    if (index >= have.length) return part.endsWith("?") && index === want.length - 1 ? score : null;
    if (part.startsWith(":") || part.startsWith("[")) score += 2;
    else if (part.replace(/\?$/, "") === have[index]) score += 3;
    else return null;
  }
  return want.length >= have.length ? score + (want.length ? 0 : 1) : null;
}

/** The entries that fit an address best. */
function bestRoutes(entries, pathname) {
  let best = -1, found = [];
  for (const entry of entries) {
    const score = routeScore(entry.path, pathname);
    if (score === null || score < best) continue;
    if (score > best) { best = score; found = []; }
    found.push(entry);
  }
  return found;
}

// ---- The project -------------------------------------------------------------------

async function walk(dir, files = []) {
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (!SKIP_DIRS.has(entry.name)) await walk(full, files); }
    else if (SCRIPT.test(entry.name) && !TEST.test(entry.name)) files.push(full);
  }
  return files;
}

/** The compiler options that say how an import is resolved; `paths` may sit in a referenced config (Vite's template). */
function compilerOptions(ts, root) {
  const read = file => {
    const config = ts.readConfigFile(file, ts.sys.readFile);
    if (config.error) return null;
    return { raw: config.config, options: ts.parseJsonConfigFileContent(config.config, { ...ts.sys, readDirectory: () => [] }, path.dirname(file), undefined, file).options };
  };
  const main = ["tsconfig.json", "jsconfig.json"].map(name => path.join(root, name)).find(file => existsSync(file));
  const first = main ? read(main) : null;
  let options = first?.options ?? {};
  if (!options.paths) {
    for (const reference of first?.raw.references ?? []) {
      let file = path.resolve(root, reference.path);
      if (!file.endsWith(".json")) file = path.join(file, "tsconfig.json");
      const inner = existsSync(file) ? read(file)?.options : null;
      if (inner?.paths) { options = { ...options, paths: inner.paths, baseUrl: inner.baseUrl, pathsBasePath: inner.pathsBasePath }; break; }
    }
  }
  return { ...options, allowJs: true, allowImportingTsExtensions: true, moduleResolution: ts.ModuleResolutionKind.Bundler ?? ts.ModuleResolutionKind.NodeJs, module: ts.ModuleKind.ESNext };
}

async function createGraph(ts, root) {
  const options = compilerOptions(ts, root), cache = ts.createModuleResolutionCache(root, name => name, options);
  const files = new Map(), resolved = new Map(), edges = new Map();

  /** What one file declares, read again only when it changed. Null for a file that cannot be read. */
  async function load(file) {
    if (files.has(file)) return files.get(file);
    let info = null;
    const found = await stat(file).catch(() => null);
    if (found?.isFile()) {
      const kept = parsed.get(file);
      if (kept && kept.time === found.mtimeMs && kept.size === found.size) info = kept.info;
      else {
        info = parse(ts, file, await readFile(file, "utf8"));
        parsed.set(file, { time: found.mtimeMs, size: found.size, info });
      }
    }
    files.set(file, info);
    return info;
  }

  async function resolve(spec, from) {
    if (!spec) return null;
    const key = `${path.dirname(from)}\0${spec}`;
    if (resolved.has(key)) return resolved.get(key);
    const plain = spec.replace(/\?.*$/, "");
    let file = ts.resolveModuleName(plain, from, options, ts.sys, cache).resolvedModule?.resolvedFileName ?? null;
    if (file && (file.includes("/node_modules/") || /\.d\.[cm]?ts$/.test(file))) file = null;
    if (!file && plain.startsWith(".")) file = (await resolveModule(path.dirname(from), plain)).file ?? null;
    if (file) file = SCRIPT.test(file) ? path.resolve(file) : null;
    resolved.set(key, file);
    return file;
  }

  /** The declarations behind an export, followed through re-exports and barrels. */
  async function origin(file, name, seen = new Set()) {
    if (!file || seen.has(keyOf(file, name))) return [];
    seen.add(keyOf(file, name));
    const info = await load(file);
    if (!info) return [];
    if (name === "*") {
      const all = info.decls.has(SIDE) ? [keyOf(file, SIDE)] : [];
      for (const each of info.exports.keys()) all.push(...await origin(file, each, seen));
      for (const spec of info.stars) all.push(...await origin(await resolve(spec, file), "*", seen));
      return all;
    }
    const exported = info.exports.get(name);
    if (exported) return exported.local !== undefined ? local(file, exported.local, seen) : origin(await resolve(exported.spec, file), exported.name, seen);
    for (const spec of info.stars) {
      const found = await origin(await resolve(spec, file), name, seen);
      if (found.length) return found;
    }
    return [];
  }

  /** The declarations a name stands for inside a file. */
  async function local(file, name, seen = new Set()) {
    const info = await load(file);
    if (!info) return [];
    if (info.decls.has(name)) return [keyOf(file, name)];
    const imported = info.imports.get(name);
    return imported ? origin(await resolve(imported.spec, file), imported.name, seen) : [];
  }

  async function targets(file, { refs, members, lazy }, self) {
    const out = [];
    for (const ref of refs) if (ref !== self) out.push(...await local(file, ref));
    const info = await load(file);
    for (const member of members) {
      const [namespace, property] = splitKey(member);
      out.push(...await origin(await resolve(info.imports.get(namespace).spec, file), property));
    }
    for (const spec of lazy) out.push(...await origin(await resolve(spec, file), "*"));
    return out;
  }

  async function edgesOf(key) {
    if (edges.has(key)) return edges.get(key);
    const [file, name] = splitKey(key), info = await load(file), decl = info?.decls.get(name);
    let out = [];
    if (decl) {
      out = await targets(file, decl, name);
      if (name === SIDE) for (const spec of info.effects) out.push(...await origin(await resolve(spec, file), "*"));
    }
    edges.set(key, out);
    return out;
  }

  const declOf = key => { const [file, name] = splitKey(key); return files.get(file)?.decls.get(name); };
  return { load, resolve, origin, local, targets, edgesOf, declOf };
}

// ---- Where a page's source is ------------------------------------------------------

/** Next.js (app/ and pages/) and Astro file routes: [{ path, files }]. Empty for a project that is neither. */
async function fileRoutes(root) {
  const packageJson = await readFile(path.join(root, "package.json"), "utf8").then(JSON.parse).catch(() => ({}));
  const has = name => Boolean(packageJson.dependencies?.[name] ?? packageJson.devDependencies?.[name]);
  if (!has("next") && !has("astro")) return [];
  const routes = [];
  const parts = relative => relative.split(path.sep).filter(part => part && !/^\(.*\)$|^@/.test(part));
  if (has("next")) for (const base of ["app", "src/app"]) {
    const dir = path.join(root, base), files = await walk(dir);
    for (const file of files) {
      if (!/^page\.[jt]sx?$/.test(path.basename(file))) continue;
      const around = [];
      for (let folder = path.dirname(file); folder.startsWith(dir); folder = path.dirname(folder)) around.push(...files.filter(other => path.dirname(other) === folder && /^(layout|template)\.[jt]sx?$/.test(path.basename(other))));
      routes.push({ path: `/${parts(path.relative(dir, path.dirname(file))).join("/")}`, files: [file, ...around] });
    }
  }
  for (const base of ["pages", "src/pages"]) {
    const dir = path.join(root, base), files = await walk(dir);
    const app = has("next") ? files.filter(file => path.dirname(file) === dir && /^_app\./.test(path.basename(file))) : [];
    for (const file of files) {
      if (!has("next") && !file.endsWith(".astro")) continue;
      const relative = path.relative(dir, file).replace(/\.[^.]+$/, "");
      if (/^_|^api(\/|$)/.test(relative)) continue;
      routes.push({ path: `/${parts(relative).filter(part => part !== "index").join("/")}`, files: [file, ...app] });
    }
  }
  return routes;
}

/** The module scripts of an .html file, as files. */
async function htmlScripts(graph, root, file) {
  const html = await readFile(file, "utf8"), found = [];
  const resolveScript = async spec => {
    if (!spec.startsWith("/")) return graph.resolve(spec.startsWith(".") ? spec : `./${spec}`, file);
    for (const base of [root, path.join(root, "public")]) {
      const full = path.join(base, spec);
      if (SCRIPT.test(full) && existsSync(full)) return full;
    }
    return null;
  };
  for (const [, attributes, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (!/type\s*=\s*["']module["']/i.test(attributes)) continue;
    const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(attributes)?.[1];
    const specs = src ? [src] : [...body.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map(match => match[1]);
    for (const spec of specs) { const target = await resolveScript(spec); if (target) found.push(target); }
  }
  return found;
}

/** Everything in an entry file. */
async function wholeFile(graph, file) {
  const info = await graph.load(file);
  return info ? [...[...info.decls.keys()].map(name => keyOf(file, name)), ...await graph.origin(file, "*")] : [];
}

async function pageFinder(graph, project) {
  const { root } = project;
  const byFile = await fileRoutes(root);
  const routes = [];
  const source = path.join(root, "src");
  for (const file of await walk(existsSync(source) ? source : root)) {
    const info = await graph.load(file);
    for (const route of info?.routes ?? []) {
      const { refs, lazy, members } = route.element;
      // A catch-all on its own would claim every address.
      if ((refs.size || lazy.size || members.size) && !/^\/\*?$|^\/\*/.test(route.path.length > 1 ? route.path : "")) routes.push({ ...route, file });
    }
  }

  /** A layout: a parent route whose element draws an <Outlet />, so it is on its children's pages too. */
  const drawsOutlet = async keys => {
    let layer = keys;
    for (let depth = 0; depth < 3; depth++) {
      if (layer.some(key => graph.declOf(key)?.refs.has("Outlet"))) return true;
      layer = (await Promise.all(layer.map(key => graph.edgesOf(key)))).flat();
    }
    return false;
  };

  /** The declarations a page starts from, or null when its source cannot be found. */
  return async function rootsOf(screen) {
    if (screen.source !== undefined) {
      const out = [];
      for (const given of [screen.source].flat()) {
        if (typeof given !== "string") return null;
        const target = await resolveModule(project.projectDir, /^\.{0,2}\//.test(given) ? given : `./${given}`);
        if (!target.file) return null;
        const entries = target.file.endsWith(".html") ? await htmlScripts(graph, root, target.file) : [target.file];
        for (const file of entries) out.push(...await wholeFile(graph, file));
      }
      return out;
    }
    let pathname;
    try { pathname = decodeURIComponent(new URL(screen.src, "http://page.invalid").pathname); } catch { return null; }
    const files = bestRoutes(byFile, pathname).flatMap(route => route.files);
    if (files.length) return (await Promise.all(files.map(file => wholeFile(graph, file)))).flat();
    const matched = bestRoutes(routes, pathname);
    if (matched.length) {
      const out = [];
      for (const route of matched) {
        out.push(...await graph.targets(route.file, route.element));
        for (const parent of route.parents) {
          const keys = await graph.targets(route.file, parent.element);
          if (await drawsOutlet(keys)) out.push(...keys);
        }
      }
      return out;
    }
    if (pathname.endsWith(".html")) {
      for (const base of [root, path.join(root, "public"), project.projectDir]) {
        const file = path.join(base, pathname);
        if (file.startsWith(base + path.sep) && existsSync(file)) return (await Promise.all((await htmlScripts(graph, root, file)).map(entry => wholeFile(graph, entry)))).flat();
      }
    }
    return null;
  };
}

// ---- The answer ----------------------------------------------------------------------

/**
 * { uses: { <component id>: [ids it uses directly] }, pages: { <component id>: [page ids it is on] }, unmapped: [page ids] }
 * or { error: "no-typescript" } when the project has no TypeScript to read its source with.
 */
export async function analyzeUsage(project, { components, screens }) {
  const ts = loadTypeScript(project.root);
  const uses = Object.fromEntries(components.map(component => [component.id, []]));
  const pages = Object.fromEntries(components.map(component => [component.id, []]));
  if (!ts) return { error: "no-typescript", uses, pages, unmapped: [] };
  const graph = await createGraph(ts, project.root);

  // Which declarations are components.
  const nodes = new Map(), at = new Map();
  for (const component of components) {
    const target = await resolveModule(project.projectDir, component.module);
    let found = [];
    if (target.file) {
      let name = component.export ?? "default";
      // A component drawn by `render` names no export; its title usually is one.
      if (component.export === undefined && component.render && (await graph.origin(target.file, component.title)).length) name = component.title;
      found = await graph.origin(target.file, name);
      for (const key of [...found]) {
        const [file] = splitKey(key), inner = graph.declOf(key)?.wraps;
        if (inner && (await graph.load(file)).decls.has(inner)) found.push(keyOf(file, inner));
      }
    }
    nodes.set(component.id, found);
    for (const key of found) (at.get(key) ?? at.set(key, new Set()).get(key)).add(component.id);
  }

  /** Walks everything reachable from `start`. `stop(key)` says not to go further than a declaration. */
  async function walkFrom(start, stop) {
    const seen = new Set(start), queue = [...start];
    while (queue.length) {
      const key = queue.pop();
      for (const next of await graph.edgesOf(key)) {
        if (seen.has(next)) continue;
        seen.add(next);
        if (!graph.declOf(next)?.table && !stop?.(next)) queue.push(next);
      }
    }
    return seen;
  }

  for (const component of components) {
    const found = new Set();
    await walkFrom(nodes.get(component.id), key => {
      const ids = at.get(key);
      if (!ids || ids.has(component.id)) return false;
      for (const id of ids) found.add(id);
      return true;
    });
    uses[component.id] = [...found];
  }

  const rootsOf = await pageFinder(graph, project);
  const unmapped = [];
  for (const screen of screens) {
    const start = await rootsOf(screen);
    if (!start) { unmapped.push(screen.id); continue; }
    const found = new Set();
    for (const key of await walkFrom(start)) for (const id of at.get(key) ?? []) found.add(id);
    for (const id of found) pages[id].push(screen.id);
  }
  return { uses, pages, unmapped };
}
