import assert from 'node:assert/strict';
import { canvasFile, canvasFileName, parseCanvasFile, parsePageFile, projectPageFile, portableState, cleanName, defaultPageName, FORMAT, LEGACY_FORMAT, CANVAS_FORMAT, CANVAS_ID, MAX_STATE_LENGTH, MAX_NAME_LENGTH, PAGE_ID } from '../../client/page-file.js';
const state = { version: 1, camera: { x: 1, y: 2, scale: .8 }, texts: [{ id: 't' }], arrows: [], instances: [], screens: { a: { x: 0 } } };
// A canvas file: every page with its folder, the folders and the order; it reads back as it was written.
const exported = canvasFile({ name: 'Shop', pages: [{ id: 'pg-0a1b2c3d', name: 'Cart', folder: 'Flows', createdAt: '2026-12-07T10:00:00.000Z', createdBy: 'Tio', state }, { name: 'Home', state: { ...state, camera: undefined } }], folders: ['Flows', 'Empty'], order: { '': ['Flows/'] } }, new Date('2026-12-07T10:00:00Z'));
assert.equal(JSON.parse(exported).format, CANVAS_FORMAT);
assert.equal(JSON.parse(exported).pages[0].state.camera, undefined, 'the personal view is not exported');
const back = parseCanvasFile(exported);
assert.deepEqual([back.name, back.pages.map(page => [page.id, page.name, page.folder]), back.folders, back.order], ['Shop', [['pg-0a1b2c3d', 'Cart', 'Flows'], [undefined, 'Home', '']], ['Flows', 'Empty'], { '': ['Flows/'] }]);
for (const [name, input] of [['not JSON', 'nope'], ['a JSON array', '[]'], ['no pages', JSON.stringify({ format: CANVAS_FORMAT, pages: [] })], ['a damaged page', JSON.stringify({ format: CANVAS_FORMAT, pages: [{ name: 'x', state: { version: 2 } }] })], ['another file', JSON.stringify({ version: 1 })]])
  assert.ok(parseCanvasFile(input).error, `${name} is refused for a canvas`);
// A single page file, or a layout saved before pages, imports as a canvas of one page.
const single = parseCanvasFile(JSON.stringify({ format: LEGACY_FORMAT, version: 1, name: 'Old layout', state }));
assert.deepEqual([single.name, single.pages.length, single.pages[0].name], ['Old layout', 1, 'Old layout']);
assert.deepEqual(parsePageFile(JSON.stringify({ format: LEGACY_FORMAT, version: 1, id: 'lay-0a1b2c3d', name: 'Old', createdAt: 'x', createdBy: '', state })), { state, id: 'lay-0a1b2c3d', name: 'Old', createdAt: 'x', createdBy: '' }, 'an old layout file still reads as a page');
assert.equal(canvasFileName('Checkout flow!', new Date(2026, 11, 7, 10, 49, 52)), 'tio-canvas-checkout-flow-07-12-2026-10-49-52.json');
assert.equal(canvasFileName('!!!', new Date(2026, 0, 2, 15, 4, 9)), 'tio-canvas-canvas-02-01-2026-15-04-09.json', 'Zero-padded, 24-hour clock');
assert.match('checkout-flow', CANVAS_ID); for (const bad of ['Main', '-x', 'a/b', '', 'x'.repeat(61)]) assert.doesNotMatch(bad, CANVAS_ID, `${bad} is not a canvas id`);
for (const [name, input] of [
  ['not JSON', 'nope'],
  ['a JSON array', '[]'],
  ['another JSON file', JSON.stringify({ version: 1, texts: [] })],
  ['an unknown state version', JSON.stringify({ format: FORMAT, state: { version: 2 } })],
  ['a damaged list', JSON.stringify({ format: FORMAT, state: { version: 1, texts: 'x' } })],
  ['damaged screens', JSON.stringify({ format: FORMAT, state: { version: 1, screens: [] } })],
  ['a state too large to load', JSON.stringify({ format: FORMAT, state: { version: 1, texts: ['x'.repeat(MAX_STATE_LENGTH)] } })],
]) {
  const result = parsePageFile(input);
  assert.equal(result.state, undefined, `${name} is refused`);
  assert.ok(result.error, `${name} says why`);
}

// A page kept in the project: no personal view, fixed key order, and its own name.
const whole = { ...state, layersWidth: 300, layersCollapsed: true };
assert.deepEqual(Object.keys(portableState(whole)), ['version', 'texts', 'arrows', 'instances', 'screens'].filter(key => key in state), 'camera and panel width stay out');
const kept = projectPageFile({ id: 'lay-0a1b2c3d', name: 'Checkout', createdAt: '2026-12-07T10:00:00.000Z', createdBy: 'Tio', state: whole });
assert.ok(kept.endsWith('\n'));
assert.deepEqual(Object.keys(JSON.parse(kept)), ['format', 'version', 'id', 'name', 'createdAt', 'createdBy', 'state']);
assert.equal(kept, projectPageFile({ id: 'lay-0a1b2c3d', name: 'Checkout', createdAt: '2026-12-07T10:00:00.000Z', createdBy: 'Tio', state: { ...whole } }), 'same page, same text');
assert.deepEqual(parsePageFile(kept), { state: portableState(state), id: 'lay-0a1b2c3d', name: 'Checkout', createdAt: '2026-12-07T10:00:00.000Z', createdBy: 'Tio' });
assert.match('lay-0a1b2c3d', PAGE_ID);
for (const bad of ['lay-0A1B2C3D', 'lay-0a1b2c3', '../lay-0a1b2c3d', 'lay-0a1b2c3d.json', '']) assert.doesNotMatch(bad, PAGE_ID, `${bad} is not an id`);
assert.equal(cleanName('  Two\n  lines\u0007 '), 'Two lines');
assert.equal(cleanName(7), '');
assert.equal(cleanName('x'.repeat(500)).length, MAX_NAME_LENGTH);
assert.equal(defaultPageName(3), 'Page 3');
console.log('page file: canvas file round trip, name, project file and every refusal');
