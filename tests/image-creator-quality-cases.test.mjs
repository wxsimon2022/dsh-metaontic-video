import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const suite = JSON.parse(await readFile(new URL('./fixtures/image-creator-quality-cases.json', import.meta.url), 'utf8'));
const supportedRatios = new Set(['1:1', '4:3', '3:2', '16:9', '3:4', '2:3', '9:16']);
const knownDimensions = new Set(suite.dimensions);

test('image creator quality cases are complete, unique and use supported image ratios', () => {
 assert.equal(suite.version, 1);
 assert.ok(suite.cases.length >= 20);
 const ids = new Set();
 for (const item of suite.cases) {
  assert.ok(item.id && !ids.has(item.id), `case id is missing or repeated: ${item.id}`);
  ids.add(item.id);
  assert.ok(item.input.trim(), `${item.id} needs a real user input`);
  assert.ok(item.type && item.purpose, `${item.id} needs a creation type and purpose`);
  assert.ok(supportedRatios.has(item.ratio), `${item.id} has an unsupported ratio`);
  assert.ok(Array.isArray(item.references), `${item.id} needs a reference list`);
  for (const key of ['must_preserve', 'agent_design', 'expected', 'forbidden', 'dimensions']) {
   assert.ok(Array.isArray(item[key]) && item[key].length > 0, `${item.id} needs ${key}`);
  }
  assert.ok(item.dimensions.every(value => knownDimensions.has(value)), `${item.id} has unknown scoring dimensions`);
 }
 for (const value of ['logo', 'sports', 'product_advertising', 'traditional_art', 'video_first_frame', 'image_edit']) {
  assert.ok(suite.cases.some(item => item.type === value), `quality suite is missing ${value}`);
 }
});
