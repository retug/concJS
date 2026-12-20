import test from 'node:test';
import assert from 'node:assert/strict';
import { dimensions } from '../src/dimensions.js';
import { arrayPoints, normalizeArrays, templateArrays, offsetArray, closestArrayBar } from '../src/rebarArrays.js';

const a = { x: 1, y: 2 }, b = { x: 49, y: 26 };
test('template layouts preserve counts, cover and membership on reload', () => {
  for (const rounded of [true, false]) {
    const [spec] = templateArrays(a, b, 2, rounded, 20);
    const points = arrayPoints(spec, 8);
    assert.equal(points.length, 20);
    assert.ok(points.every(p => p.x >= 3 && p.y >= 4 && p.x <= 47 && p.y <= 24));
    const records = points.map((p, i) => ({ ...p, id: String(i), materialId: 'm', size: { barNumber: 8 } }));
    const groups = [{ ...spec, members: records.map(r => r.id) }];
    const errors = [];
    assert.deepEqual(normalizeArrays(groups, records, errors), groups);
    assert.deepEqual(errors, []);
    const copy = offsetArray(spec, 5, 10);
    assert.equal(arrayPoints(copy, 8).length, 20);
    const bar = { arraySpec: spec, rebarSize: 8 };
    assert.equal(closestArrayBar([bar], points[0], .1), bar);
  }
  assert.equal(arrayPoints(templateArrays(a, b, 2, false, null, 5)[0], 8).length, 26);
  assert.throws(() => templateArrays(a, b, 12, true, 12));
  const lines = templateArrays(a, b, 2, false, 15);
  assert.ok(lines.every(s => s.mode === 'line'));
  const centers = lines.flatMap(s => arrayPoints(s, 8));
  assert.equal(new Set(centers.map(p => p.x.toFixed(4) + ',' + p.y.toFixed(4))).size, 15);
});
test('dimensions measure in model units at different zoom levels', () => {
  for (const zoom of [3, 30]) {
    const project = p => ({ x: p.x * zoom, y: -p.y * zoom });
    assert.match(dimensions([{ x: 0, y: 0 }, { x: 3, y: 4 }], project, []), />5″/);
  }
  const circle = Array.from({ length: 48 }, (_, i) => ({
    x: 12 * Math.cos(i * Math.PI / 24), y: 12 * Math.sin(i * Math.PI / 24)
  }));
  const labels = dimensions(circle, p => ({ x: p.x * 8, y: -p.y * 8 }), []);
  assert.equal(labels.match(/>24″/g).length, 4);
});
