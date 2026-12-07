import assert from 'node:assert/strict';
import { layoutFile, layoutFileName, parseLayoutFile, FORMAT, MAX_STATE_LENGTH } from '../../client/layout-file.js';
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
console.log('layout file: round trip, name, and every refusal');
