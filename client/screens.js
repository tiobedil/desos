// The canvas reads its pages and components from here. `project.js` is not a
// file of the package: the development server serves the project's own config in
// its place (and a build writes it), so both lists always belong to the project.
import './legacy-storage.js';
import * as project from './project.js';
import { screenKinds, presets, validateScreens, validateComponents } from './registry.js';
// `screens` is the list of pages (`pages`; `frames` before 2.0, `screens` before that), under the name the canvas code uses.
const screens = project.pages ?? project.frames ?? project.screens, { storageKey } = project;
// Components are optional: a project that lists none shows an empty Components tab.
// The ones the canvas found by itself (autoComponents) come after the ones the project lists.
const components = [...(project.components ?? []), ...(project.autoComponents ?? [])];
// What the scan could not settle (see component-issues.js); only a development server sends any.
const componentIssues = project.componentIssues ?? [];
// Where the scan looked ({ folders, files }) or why it failed ({ error }); null from a build.
const componentScan = project.componentScan ?? null;
// The states of the pages (src/states): only a development server sends them; a recipe that cannot be read has an `error`.
const states = (project.states ?? []).filter(state => !state.error);
// How the Page Manager sorts the pages into folders (and each page's states): { production, prototype, 'states:<id>' }.
const pageFolders = project.pageFolders ?? {};
// How the Component Manager sorts the components into folders, one tree per group.
const componentFolders = project.componentFolders ?? {};
validateScreens(screens);
validateComponents(components);
export { screens, components, componentIssues, componentScan, states, screenKinds, presets, storageKey, pageFolders, componentFolders };
