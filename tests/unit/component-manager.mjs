// The component folders (componentFolder.*), component.list and component.usage, against a throwaway project.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openCanvas } from "../../src/document/index.js";
import { routeScore } from "../../src/component-usage.js";

assert.equal(routeScore("/tasks/*", "/tasks") !== null, true);
assert.equal(routeScore("/tasks/*", "/staff"), null);
assert.ok(routeScore("/a/create", "/a/create") > routeScore("/a/:id", "/a/create"), "a fixed part beats a parameter");
assert.equal(routeScore("/a", "/a/b"), null);
assert.ok(routeScore("/", "/") !== null);

const root = await mkdtemp(path.join(tmpdir(), "desos-components-"));
const file = async (name, text) => { await mkdir(path.dirname(path.join(root, name)), { recursive: true }); await writeFile(path.join(root, name), text); };
try {
  // The project's own TypeScript is what reads its source; this repository's stands in.
  await mkdir(path.join(root, "node_modules"));
  await symlink(path.dirname(fileURLToPath(import.meta.resolve("typescript/package.json"))), path.join(root, "node_modules/typescript"), "dir");
  await file("package.json", JSON.stringify({ name: "demo", type: "module" }));
  await file("tsconfig.json", JSON.stringify({ files: [], references: [{ path: "./tsconfig.app.json" }] }));
  await file("tsconfig.app.json", JSON.stringify({ compilerOptions: { jsx: "react-jsx", baseUrl: ".", paths: { "@/*": ["./src/*"] } } }));
  await file("src/components/forms/button.tsx", "export function Button() { return <button/>; }\n");
  await file("src/components/forms/field.tsx", "import { Button, Icon } from '@/components';\nexport function Field() { return <div><Button/></div>; }\nexport function Plain() { return <Icon/>; }\n");
  await file("src/components/icon.tsx", "import { memo } from 'react';\nfunction Base() { return <i/>; }\nexport const Icon = memo(Base);\n");
  await file("src/components/index.ts", "export * from './forms/button';\nexport { Icon } from './icon';\n");
  await file("src/pages/login.tsx", "import { Field } from '../components/forms/field';\nimport { routes } from '../routes';\nexport default function Login() { return <Field key={routes.length}/>; }\n");
  await file("src/pages/home.tsx", "import * as ui from '@/components';\nexport default function Home() { return <ui.Icon/>; }\n");
  await file("src/pages/shell.tsx", "import { Outlet } from 'react-router-dom';\nimport { Plain } from '../components/forms/field';\nexport default function Shell() { return <><Plain/><Outlet/></>; }\n");
  await file("src/routes.tsx", `const lazy = load => load;
const Login = lazy(() => import('./pages/login.tsx'));
const Home = lazy(() => import('@/pages/home'));
const Shell = lazy(() => import('./pages/shell'));
export const routes = [
  { path: '/', element: <Home /> },
  { path: '/auth', element: <Shell />, children: [{ path: 'login/*', element: <Login /> }] },
  { path: '*', element: <Home /> },
];
`);
  const page = (id, src, extra = "") => `{ id: '${id}', kind: 'production', title: '${id}', src: '${src}', x: 0, y: 0, width: 800, height: 600, preset: 'custom'${extra} }`;
  const components = ["button:Button:forms/button:Forms", "field:Field:forms/field:Forms", "plain:Plain:forms/field:Forms", "icon:Icon:icon:Content"].map(text => {
    const [id, name, module, group] = text.split(":");
    return `{ id: '${id}', title: '${name}', group: '${group}', module: '../../src/components/${module}.tsx', export: '${name}' }`;
  });
  await file("dev/canvas/pages.js", `export const pages = [
  ${page("home", "/?demo=1")}, ${page("login", "/auth/login")}, ${page("lost", "/nowhere")}, ${page("told", "/anything", ", source: '../../src/pages/login.tsx'")},
];
export const componentDirs = ['nothing'];
export const components = [${components.join(", ")}];
`);
  const canvas = await openCanvas({ root });
  const run = async command => (await canvas.apply([command])).results[0];

  const usage = id => run({ command: "component.usage", id });
  const ids = list => list.map(item => item.id).sort();
  let found = await usage("field");
  assert.deepEqual(ids(found.uses), ["button"], "only what this export uses, through the barrel; not what its neighbour uses");
  assert.deepEqual(ids(found.pages), ["login", "told"], "a route behind lazy(), and a page that names its source");
  assert.deepEqual(ids(found.unknownPages), ["lost"], "a page with no known source is said so, never counted as not using it");
  assert.deepEqual(ids((await usage("plain")).pages), ["login"], "a layout with an Outlet is on its children's pages");
  assert.deepEqual(ids((await usage("plain")).uses), ["icon"]);
  assert.deepEqual(ids((await usage("component:icon")).pages), ["home", "login"], "a namespace import and a memo wrapper");
  assert.deepEqual(ids((await usage("button")).pages), ["login", "told"], "used through another component; the route table is not read through");
  await assert.rejects(usage("nope"), /not a component/);

  let list = await run({ command: "component.list" });
  assert.deepEqual(Object.keys(list.groups), ["Forms", "Content"]);
  assert.equal((await run({ command: "componentFolder.create", in: "Forms", path: "Basics/Small" })).path, "Basics/Small");
  await run({ command: "componentFolder.put", items: ["button", "field"], folder: "Basics" });
  await run({ command: "componentFolder.rename", in: "Forms", path: "Basics", name: "Core" });
  await run({ command: "componentFolder.create", in: "Forms", path: "Spare" });
  await run({ command: "componentFolder.move", in: "Forms", path: "Spare", parent: "Core" });
  await run({ command: "componentFolder.order", in: "Forms", folder: "Core", keys: ["field", "button"] });
  list = await run({ command: "component.list" });
  assert.deepEqual(list.groups.Forms.items.filter(item => item.folder === "Core").map(item => item.id), ["field", "button"]);
  assert.deepEqual(list.groups.Forms.folders, ["Core", "Core/Small", "Core/Spare"]);
  await assert.rejects(run({ command: "componentFolder.put", in: "Forms", items: ["icon"], folder: "Core" }), /stays in its own group/);
  await assert.rejects(run({ command: "componentFolder.put", items: ["icon", "button"], folder: "" }), /different groups/);
  // A host that groups its own way shows "icon" under Forms: the Component Manager says so.
  await run({ command: "componentFolder.put", in: "Forms", items: ["icon"], folder: "Core", shown: true });
  assert.equal((await run({ command: "component.list" })).groups.Forms.items.find(item => item.id === "icon").folder, "Core");
  await run({ command: "componentFolder.put", in: "Forms", items: ["icon"], folder: "", shown: true });
  await run({ command: "componentFolder.delete", in: "Forms", path: "Core" });
  list = await run({ command: "component.list" });
  assert.deepEqual(list.groups.Forms.items.map(item => item.id).sort(), ["button", "field", "plain"], "deleting a folder deletes no component");
  await run({ command: "componentFolder.set", in: "Forms", tree: { folders: ["Again"], place: { plain: "Again" }, order: {} } });
  const kept = JSON.parse(await readFile(path.join(root, "dev/canvas/component-folders.json"), "utf8"));
  assert.equal(kept.format, "desos-component-folders");
  assert.equal(kept.version, 1);
  assert.deepEqual(kept.trees.Forms.place, { plain: "Again" });
  await assert.rejects(canvas.apply([{ command: "componentFolder.create", in: "Forms", path: "Gone" }, { command: "componentFolder.rename", in: "Forms", path: "Missing", name: "x" }]));
  assert.deepEqual((await run({ command: "component.list" })).groups.Forms.folders, ["Again"], "a batch that fails changes nothing");
  console.log("PASS component folders, component.list, component.usage (barrels, lazy routes, layouts, unknown pages)");
} finally {
  await rm(root, { recursive: true, force: true });
}
