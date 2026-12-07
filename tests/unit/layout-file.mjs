import assert from 'node:assert/strict';
import { layoutFile, layoutFileName, parseLayoutFile, projectLayoutFile, portableState, cleanName, defaultLayoutName, FORMAT, MAX_STATE_LENGTH, MAX_NAME_LENGTH, LAYOUT_ID } from '../../client/layout-file.js';
const state = { version: 1, camera: { x: 1, y: 2, scale: .8 }, texts: [{ id: 't' }], arrows: [], instances: [], screens: { a: { x: 0 } } };
const text = layoutFile(state, new Date('2026-12-07T10:00:00Z'));
assert.deepEqual(parseLayoutFile(text), { state }, 'A saved layout loads back unchanged');
assert.equal(JSON.parse(text).format, FORMAT);
assert.equal(layoutFileName(new Date(2026, 11, 7, 10, 49, 52)), 'tio-canvas-layout-07-12-2026-10-49-52.json');
assert.equal(layoutFileName(new Date(2026, 0, 2, 15, 4, 9)), 'tio-canvas-layout-02-01-2026-15-04-09.json', 'Zero-padded, 24-hour clock');
for (const [name, input] of [
  ['not JSON', 'nope'],
  ['a JSON array', '[]'],
  ['another JSON file', JSON.stringify({ version: 1, texts: [] })],
  ['an unknown state version', JSON.stringify({ format: FORMAT, state: { version: 2 } })],
  ['a damaged list', JSON.stringify({ format: FORMAT, state: { version: 1, texts: 'x' } })],
  ['damaged screens', JSON.stringify({ format: FORMAT, state: { version: 1, screens: [] } })],
  ['a state too large to load', JSON.stringify({ format: FORMAT, state: { version: 1, texts: ['x'.repeat(MAX_STATE_LENGTH)] } })],
]) {
  const result = parseLayoutFile(input);
  assert.equal(result.state, undefined, `${name} is refused`);
  assert.ok(result.error, `${name} says why`);
}

// A layout kept in the project: no personal view, fixed key order, and its own name.
const whole = { ...state, layersWidth: 300, layersCollapsed: true };
assert.deepEqual(Object.keys(portableState(whole)), ['version', 'texts', 'arrows', 'instances', 'screens'].filter(key => key in state), 'camera and panel width stay out');
const kept = projectLayoutFile({ id: 'lay-0a1b2c3d', name: 'Checkout', createdAt: '2026-12-07T10:00:00.000Z', createdBy: 'Tio', state: whole });
assert.ok(kept.endsWith('\n'));
assert.deepEqual(Object.keys(JSON.parse(kept)), ['format', 'version', 'id', 'name', 'createdAt', 'createdBy', 'state']);
assert.equal(kept, projectLayoutFile({ id: 'lay-0a1b2c3d', name: 'Checkout', createdAt: '2026-12-07T10:00:00.000Z', createdBy: 'Tio', state: { ...whole } }), 'same layout, same text');
assert.deepEqual(parseLayoutFile(kept), { state: portableState(state), id: 'lay-0a1b2c3d', name: 'Checkout', createdAt: '2026-12-07T10:00:00.000Z', createdBy: 'Tio' });
assert.match('lay-0a1b2c3d', LAYOUT_ID);
for (const bad of ['lay-0A1B2C3D', 'lay-0a1b2c3', '../lay-0a1b2c3d', 'lay-0a1b2c3d.json', '']) assert.doesNotMatch(bad, LAYOUT_ID, `${bad} is not an id`);
assert.equal(cleanName('  Two\n  lines\u0007 '), 'Two lines');
assert.equal(cleanName(7), '');
assert.equal(cleanName('x'.repeat(500)).length, MAX_NAME_LENGTH);
assert.equal(defaultLayoutName(new Date(2026, 11, 7, 10, 49, 52)), 'Layout 07-12-2026 10:49');
console.log('layout file: round trip, name, project file and every refusal');
