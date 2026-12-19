import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectDocument, validateAndNormalizeProject } from '../src/projectFile.js';
import { defaultMaterials, serializeMaterial } from '../src/materials.js';
import { arrayCenters, arraySelection, offsetArray, restoreArrays, saveArrays } from '../src/rebarArrays.js';
import { strainWindow } from '../src/responsePlot.js';

const line = { mode: 'line', spacing: 5, start: { x: 1, y: 0 }, end: { x: 13, y: 0 } };
const rect = { mode: 'grid', spacing: 4, vertical: 6, start: { x: 9, y: 12 }, end: { x: 0, y: 0 } };
const makeBars = arraySpec => arrayCenters(arraySpec).points.map(({ x, y }) => ({
  arraySpec, geometry: { attributes: { position: { array: new Float32Array([x, y, 0]) } } }
}));

function documentFor(bars) {
  const reinforcement = bars.map((bar, i) => ({
    id: 'r' + i, x: bar.geometry.attributes.position.array[0], y: bar.geometry.attributes.position.array[1],
    materialId: 'm', size: { designation: '#6', barNumber: 6, diameter: 0.75, area: 0.44 }
  }));
  return createProjectDocument({
    metadata: {}, materials: [serializeMaterial(defaultMaterials.find(m => m.name === 'fy60ksi'), 'm')],
    reinforcement, rebarArrays: saveArrays(bars, reinforcement), concreteShapes: [],
    analysisConfiguration: { edgeSpacing: 1, interiorSpacing: 1, momentMomentAxialLoad: 0 }
  });
}

test('project round trip preserves endpoints, pitch, separate group identities and membership', () => {
  const source = [...makeBars(line), ...makeBars(rect), ...makeBars(offsetArray(rect, 50, 0))];
  const raw = JSON.parse(JSON.stringify(documentFor(source)));
  const { project, errors } = validateAndNormalizeProject(raw);
  assert.deepEqual(errors, []);
  const restored = source.map(() => ({}));
  restoreArrays(project.rebarArrays, project.reinforcement, restored);
  assert.deepEqual(restored[0].arraySpec, line);
  assert.equal(restored[0].arraySpec, restored[2].arraySpec);
  assert.equal(arrayCenters({ ...restored[0].arraySpec, spacing: 3 }).points.length, 5);
  assert.deepEqual(restored[3].arraySpec, rect);
  assert.notEqual(restored[3].arraySpec, restored.at(-1).arraySpec);
  assert.equal(arraySelection([restored[4]], restored).length, 12);
  assert.equal(arraySelection([restored[0], restored[1], restored[4]], restored).length, 15);
  assert.equal(arrayCenters({ ...rect, mode: 'perimeter' }).points.length, 10);
});

test('ungroup leaves identical individual bars and legacy files still validate', () => {
  const bars = makeBars(line);
  const original = documentFor(bars);
  for (const bar of bars) delete bar.arraySpec;
  const ungrouped = documentFor(bars);
  assert.equal(ungrouped.rebarArrays, undefined);
  assert.deepEqual(original.reinforcement, ungrouped.reinforcement);
  assert.equal(arraySelection([bars[1]], bars).length, 1);
  assert.deepEqual(validateAndNormalizeProject(ungrouped).errors, []);
});

test('occupied locations are skipped, stale or overlapping memberships are rejected', () => {
  const bars = makeBars(line);
  assert.equal(arrayCenters(line, [bars[0]]).skipped, 1);
  assert.throws(() => arrayCenters(line, bars), /occupied/);
  const doc = documentFor(bars.slice(1));
  assert.deepEqual(validateAndNormalizeProject(doc).errors, []);
  doc.rebarArrays[0].members.push('r0');
  assert.ok(validateAndNormalizeProject(doc).errors.length);
  doc.rebarArrays[0].members.pop();
  doc.reinforcement[0].x += 2;
  assert.ok(validateAndNormalizeProject(doc).errors.length);
  doc.rebarArrays[0].spacing = 0;
  assert.ok(validateAndNormalizeProject(doc).errors.length);
});

test('focused plot preserves the selected point and supports full custom curves', () => {
  const concrete = defaultMaterials[0];
  assert.deepEqual(strainWindow(concrete), { min: -0.004, max: 0 });
  assert.equal(strainWindow(concrete, { x: -0.05 }).min, -0.05);
  assert.deepEqual(strainWindow(defaultMaterials.find(m => m.name === 'fy60ksi')), { min: -0.006, max: 0.006 });
  assert.equal(strainWindow({ type: 'steel', strainData: [-0.002, 0, 0.002] }), null);
});
