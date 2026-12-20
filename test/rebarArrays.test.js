import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectDocument, validateAndNormalizeProject } from '../src/projectFile.js';
import { defaultMaterials, serializeMaterial } from '../src/materials.js';
import { arrayCenters, arraySelection, centerPath, closestArrayBar, moveGrip, referenceCorners, offsetArray, restoreArrays, saveArrays } from '../src/rebarArrays.js';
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

test('line cover is normal to the drawn reference and responds to face and size', () => {
  const spec = { ...line, start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, cover: 2 };
  assert.deepEqual(arrayCenters(spec).points, [{ x: 0, y: 2 }, { x: 5, y: 2 }, { x: 10, y: 2 }]);
  assert.equal(centerPath({ ...spec, side: 'right' })[1].y, -2);
  assert.equal(centerPath({ ...spec, reference: 'outside' }, 8)[0].y, 2.5);
  assert.equal(centerPath({ ...spec, reference: 'outside' }, 4)[0].y, 2.25);
  assert.equal(centerPath({ ...spec, reference: 'inside' }, 8)[0].y, 1.5);
  const vertical = moveGrip(spec, 1, { x: 0, y: 12 });
  assert.deepEqual(centerPath(vertical), [{ x: -2, y: 0 }, { x: -2, y: 12 }]);
  const diagonal = moveGrip(spec, 1, { x: 3, y: 4 });
  const [a] = centerPath(diagonal);
  assert.ok(Math.hypot(a.x + 1.6, a.y - 1.2) < 1e-10);
  assert.deepEqual(spec.end, { x: 10, y: 0 });
  assert.deepEqual(moveGrip(spec, 0, { x: 1, y: 1 }).start, { x: 1, y: 1 });
});

test('rectangles inset from each side regardless of corner order and reject collapsed layouts', () => {
  const spec = { ...rect, cover: 2, reference: 'outside' };
  for (const mode of ['grid', 'perimeter']) {
    const points = arrayCenters({ ...spec, mode }, [], 8).points;
    assert.deepEqual(points[0], { x: 6.5, y: 9.5 });
    assert.deepEqual(points.at(-1), { x: 2.5, y: 2.5 });
    assert.ok(points.every(p => p.x >= 2.5 && p.y >= 2.5 && p.x <= 6.5 && p.y <= 9.5));
  }
  assert.throws(() => arrayCenters({ ...spec, cover: 4 }, [], 8), /cover/);
  assert.throws(() => arrayCenters({ ...rect, cover: NaN }), /cover/);
  assert.throws(() => arrayCenters({ ...rect, reference: 'unknown' }), /cover/);
  const before = referenceCorners(rect);
  for (let i = 0; i < 4; i++) {
    const target = { x: 20, y: 18 };
    const after = referenceCorners(moveGrip(rect, i, target));
    assert.deepEqual(after[i], target);
    assert.deepEqual(after[(i + 2) % 4], before[(i + 2) % 4]);
  }
});

test('clicking between bars selects the bounded reference and offset edges', () => {
  const bar = { arraySpec: { ...line, cover: 2 }, rebarSize: 6 };
  const rectangle = { arraySpec: offsetArray(rect, 30, 0) };
  for (const y of [0, 2]) assert.equal(closestArrayBar([bar], { x: 4, y }, 0.1), bar);
  assert.equal(closestArrayBar([bar], { x: 15, y: 2 }, 0.1), undefined);
  assert.equal(closestArrayBar([rectangle], { x: 39, y: 3 }, 0.1), rectangle);
  assert.equal(closestArrayBar([rectangle], { x: 35, y: 3 }, 0.1), undefined);
});

test('saved offsets survive moves, copies and restore without shifting centers twice', () => {
  const spec = { ...line, cover: 2, reference: 'outside', side: 'right' };
  const moved = offsetArray(spec, 10, 20);
  const bars = [spec, moved].flatMap(arraySpec => arrayCenters(arraySpec, [], 6).points.map(({ x, y }) => ({
    arraySpec, geometry: { attributes: { position: { array: new Float32Array([x, y, 0]) } } }
  })));
  const raw = documentFor(bars);
  const { project, errors } = validateAndNormalizeProject(raw);
  assert.deepEqual(errors, []);
  const restored = bars.map(() => ({}));
  restoreArrays(project.rebarArrays, project.reinforcement, restored);
  assert.deepEqual(restored[0].arraySpec, spec);
  assert.deepEqual(restored.at(-1).arraySpec, moved);
  raw.rebarArrays[0].cover = 1;
  assert.ok(validateAndNormalizeProject(raw).errors.length);
});
