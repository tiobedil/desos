// The component folders (componentFolder.*), component.list and component.usage, against a throwaway project.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openCanvas } from "../../src/document/index.js";
import { routeScore } from "../../src/component-usage.js";
import { componentTree, groupFolder } from "../../client/component-tree.js";

assert.deepEqual(["Module · Task", "Forms/Fields", "Components"].map(groupFolder), ["Module/Task", "Forms/Fields", ""]);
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

  // Every component starts in the folder of its group; folders are one tree for all of them.
  const at = async () => Object.fromEntries((await run({ command: "component.list" })).items.map(item => [item.id, item.folder]));
  const folders = async () => (await run({ command: "component.list" })).folders;
  assert.deepEqual(await at(), { button: "Forms", field: "Forms", plain: "Forms", icon: "Content" });
  assert.deepEqual(await folders(), ["Content", "Forms"]);
  assert.equal((await run({ command: "componentFolder.create", path: "Basics/Small" })).path, "Basics/Small");
  await run({ command: "componentFolder.put", items: ["button", "component:icon"], folder: "Basics" });
  assert.deepEqual(await at(), { button: "Basics", field: "Forms", plain: "Forms", icon: "Basics" }, "components of any group share a folder");
  assert.deepEqual(await folders(), ["Basics", "Basics/Small", "Content", "Forms"], "an emptied group folder stays");
  await run({ command: "componentFolder.put", items: ["field"], folder: "" });
  assert.equal((await at()).field, "", "moved to the top stays at the top");
  await run({ command: "componentFolder.rename", path: "Forms", name: "Inputs" });
  assert.equal((await at()).plain, "Inputs", "a renamed group folder stays renamed");
  await run({ command: "componentFolder.move", path: "Inputs", parent: "Basics" });
  assert.equal((await at()).plain, "Basics/Inputs");
  await run({ command: "componentFolder.order", folder: "Basics", keys: ["icon", "Inputs/", "button"] });
  assert.deepEqual((await run({ command: "component.list" })).order.Basics, ["icon", "Inputs/", "button"]);
  await run({ command: "componentFolder.delete", path: "Basics" });
  assert.deepEqual(await at(), { button: "", field: "", plain: "Inputs", icon: "" }, "deleting a folder deletes no component");
  await run({ command: "componentFolder.delete", path: "Content" });
  assert.deepEqual(await folders(), ["Inputs", "Small"], "a deleted group folder does not come back");
  await assert.rejects(run({ command: "componentFolder.put", items: ["nope"], folder: "" }), /not a component/);

  const before = (await run({ command: "component.list" })).stored;
  await run({ command: "componentFolder.delete", path: "Inputs" });
  const after = (await run({ command: "component.list" })).stored;
  await run({ command: "componentFolder.set", tree: before, expect: after });
  assert.equal((await at()).plain, "Inputs", "set puts back what was kept, renames of group folders too");
  await assert.rejects(run({ command: "componentFolder.set", tree: before, expect: after }), /changed since/);

  // A host that groups its own way says which group each component is shown in.
  const groups = { button: "Global", field: "Module · Task", plain: "Module · Task", icon: "Global" };
  await run({ command: "componentFolder.rename", path: "Module/Task", name: "Tasks", groups });
  const stored = (await run({ command: "component.list" })).stored;
  assert.deepEqual(componentTree(stored, Object.entries(groups).map(([id, group]) => ({ id, group }))).place, { plain: "Module/Tasks" }, "what was moved by hand stays where it was put");

  const kept = JSON.parse(await readFile(path.join(root, "dev/canvas/component-folders.json"), "utf8"));
  assert.equal(kept.format, "desos-component-folders");
  assert.equal(kept.version, 2);
  assert.ok(!Object.keys(kept.trees.components.place).includes("plain"), "only what someone moved is written down");
  await assert.rejects(canvas.apply([{ command: "componentFolder.create", path: "Gone" }, { command: "componentFolder.rename", path: "Missing", name: "x" }]));
  assert.ok(!(await folders()).includes("Gone"), "a batch that fails changes nothing");

  // A file of the older kind (a tree per group) is read as one tree.
  await file("dev/canvas/component-folders.json", JSON.stringify({ format: "desos-component-folders", version: 1, trees: {
    Forms: { folders: ["Basics"], place: { button: "Basics" }, order: { "": ["field", "Basics/"] } } } }));
  assert.deepEqual(await at(), { button: "Forms/Basics", field: "Forms", plain: "Forms", icon: "Content" });
  assert.deepEqual((await run({ command: "component.list" })).order, { Forms: ["field", "Basics/"] });
  console.log("PASS component folders, component.list, component.usage (barrels, lazy routes, layouts, unknown pages)");
} finally {
  await rm(root, { recursive: true, force: true });
}
