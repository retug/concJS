import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { applyPolygon, readPolygon, validatePolygon, layoutBars, skipExisting } from '../src/drawingGeometry.js';

const p = (x, y) => ({ x, y });
const origin = p(0, 0);
const box = (a, b) => [p(a, a), p(b, a), p(b, b), p(a, b)];

test('lines keep exact pitch on diagonals, in reverse, and with a partial final span', () => {
  assert.deepEqual(layoutBars('line', origin, p(-6, 8), 5), [origin, p(-3, 4), p(-6, 8)]);
  assert.deepEqual(layoutBars('line', origin, p(13, 0), 6), [origin, p(6, 0), p(12, 0)]);
  assert.throws(() => layoutBars('line', origin, p(3, 4), 6));
  assert.throws(() => layoutBars('line', origin, p(3, 4), NaN));
});

test('rectangles use even maximum spacing and never duplicate corners', () => {
  const edge = layoutBars('perimeter', p(15, 10), origin, 6, 5);
  const grid = layoutBars('grid', p(15, 10), origin, 6, 5);
  assert.equal(edge.length, 10);
  assert.equal(grid.length, 12);
  assert.equal(new Set(edge.map(point => JSON.stringify(point))).size, 10);
  assert.ok(edge.every(point => point.x === 0 || point.x === 15 || point.y === 0 || point.y === 10));
  assert.ok(grid.some(point => point.x === 5 && point.y === 5));
  assert.equal(layoutBars('perimeter', origin, p(1, 1), 6).length, 4);
  assert.throws(() => layoutBars('grid', origin, p(1, 0), 6));
  assert.throws(() => layoutBars('perimeter', origin, p(12, 12), 0));
  assert.throws(() => layoutBars('grid', origin, p(1200, 1200), 1));
  const bar = { geometry: { attributes: { position: { array: [0, 0, 0] } } } };
  assert.equal(skipExisting(grid, [bar]).length, 11);
});

test('polygon edit rebuilds the same mesh including openings and preserves material and priority', () => {
  const mesh = new THREE.Mesh();
  const shape = { mesh, priority: 5, resetAnalysisResults() { this.reset = true; } };
  const material = mesh.material;
  const rings = [box(0, 10), box(3, 7)];
  applyPolygon(shape, rings);
  const draft = readPolygon(shape);
  draft[0].splice(1, 0, p(4, -2));
  draft[1].splice(2, 1);
  draft[0][0].x = -1;
  assert.deepEqual(readPolygon(shape), rings);
  applyPolygon(shape, draft);
  assert.deepEqual(readPolygon(shape), draft);
  assert.equal(shape.holes.length, 1);
  assert.equal(shape.mesh, mesh);
  assert.equal(mesh.material, material);
  assert.equal(shape.priority, 5);
  assert.equal(shape.reset, true);
  assert.ok(mesh.geometry.index.count > 0);
  assert.throws(() => applyPolygon(shape, [box(0, 1), box(2, 3)]));
  assert.deepEqual(readPolygon(shape), draft);
});

test('reject collapsed, crossing or touching contours and preserve curved paths', () => {
  for (const rings of [
    [[origin, p(0, 2)]], [[origin, p(2, 0), p(1, 0), p(0, 2)]],
    [[origin, p(5, 5), p(0, 4), p(4, 0)]],
    [box(0, 10), box(0, 3)], [box(0, 10), box(1, 5), box(4, 7)],
    [box(0, 10), box(1, 8), box(2, 4)]
  ]) assert.throws(() => validatePolygon(rings));
  const baseshape = new THREE.Shape();
  baseshape.absarc(0, 0, 10, 0, Math.PI * 2);
  assert.throws(() => readPolygon({ baseshape }), /straight-sided/);
});
