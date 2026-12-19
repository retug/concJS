import test from 'node:test';
import assert from 'node:assert/strict';
import { revitProject, returnedBars } from '../src/revitProject.js';
import { validateAndNormalizeProject } from '../src/projectFile.js';
import { createProjectImportRequester } from '../src/projectImport.js';

function box(x, y, width, height) {
  return [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
}

const section = {
  version: 1,
  shapes: [
    { exterior: box(0, 0, 8, 162), openings: [], fc: 3500.19 },
    { exterior: box(8, 154, 150, 8), openings: [], fc: 4000 },
    { exterior: box(150, 108, 8, 46), openings: [], fc: 4000 },
    { exterior: box(145, 102, 18, 12), openings: [box(150, 108, 2, 3)], fc: 6000 }
  ],
  bars: [{ x: 4, y: 5, size: 8, fy: 60000 }, { x: 160, y: 105, size: 11, fy: 80000 }]
};

test('Revit outlines, openings, strengths and US sizes survive project validation', () => {
  const result = validateAndNormalizeProject(revitProject(section));
  assert.deepEqual(result.errors, []);
  assert.equal(result.project.concreteShapes.length, 4);
  assert.equal(result.project.concreteShapes[3].geometry.openings.length, 1);
  assert.deepEqual(result.project.concreteShapes.map(shape => shape.materialId),
    ['fc3.50019ksi', 'fc4ksi', 'fc4ksi', 'fc6ksi']);
  const imported = result.project.materials.find(m => m.id === 'fc3.50019ksi');
  assert.equal(imported.compressiveStrengthACI, 3500.19);
  assert.deepEqual(imported.stressStrain.map(p => p.stress), [0, -3500.19, -3500.19, 0]);
  assert.equal(result.project.materials[0].compressiveStrengthACI, 4000);
  assert.deepEqual(result.project.materials[0].stressStrain.map(p => p.stress), [0, -4000, -4000, 0]);
  assert.equal(result.project.reinforcement[0].size.area, 0.79);
  assert.equal(result.project.reinforcement[1].materialId, 'fy80ksi');
});

test('saved Revit projects retain all presets, share custom strengths and default missing fc only', () => {
  const shapes = [3500.19, undefined, 3500.19, 5000].map((fc, i) => ({ ...section.shapes[i], fc }));
  const project = revitProject({ version: 2, bars: [], shapes });
  const result = validateAndNormalizeProject(JSON.parse(JSON.stringify(project)));
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.project.concreteShapes.map(shape => shape.materialId),
    ['fc3.50019ksi', 'fc4ksi', 'fc3.50019ksi', 'fc5ksi']);
  assert.deepEqual(result.project.materials.map(m => m.name),
    ['fc4ksi', 'fc5ksi', 'fc6ksi', 'fce4ksi', 'fy50ksi', 'fy60ksi', 'A992 Grade 50', 'fye75ksi', 'fc3.50019ksi']);
});

test('moves and resizes keep their original index across scene reordering, copies are new', () => {
  const base = revitProject({ ...section, version: 2 });
  const edited = structuredClone(base);
  assert.throws(() => returnedBars(base, edited, [0, 1], 2), /first/);
  edited.reinforcement.reverse();
  edited.reinforcement.push({ ...base.reinforcement[0], y: 10 });
  const indices = [1, 0, undefined];
  const added = { x: 4, y: 10, size: 8 };
  assert.deepEqual(returnedBars(base, edited, indices, 1), [added]);
  edited.reinforcement[0].x += 1;
  edited.reinforcement[1].size.barNumber = 11;
  assert.throws(() => returnedBars(base, edited, indices, 1), /Install/);
  assert.deepEqual(returnedBars(base, edited, indices, 2), [
    { sourceIndex: 1, x: 161, y: 105, size: 11 },
    { sourceIndex: 0, x: 4, y: 5, size: 11 }, added
  ]);
  assert.throws(() => returnedBars(base, edited, [1, 1], 2), /Ambiguous/);
  edited.reinforcement.splice(1, 1);
  assert.throws(() => returnedBars(base, edited, [1, undefined], 2), /Deleting/);
  edited.concreteShapes.pop();
  assert.throws(() => returnedBars(base, edited, indices, 2), /outlines/);
});

test('the return action becomes available only after approved import', () => {
  let dialog, ready = false;
  const request = createProjectImportRequester({
    showImportModal: d => { dialog = d; }, replaceProject() {}, onImported() {}
  });
  request(revitProject(section), 'Revit', () => { ready = true; });
  assert.equal(ready, false);
  dialog.onConfirm();
  assert.equal(ready, true);
});

test('bars in openings or outside the original section cannot consume a transfer', () => {
  const base = revitProject({ ...section, shapes: [section.shapes[3]], bars: [] });
  for (const [x, y] of [[151, 109], [77, 77]]) {
    const edited = { ...base, reinforcement: [{ x, y, size: { barNumber: 8 } }] };
    assert.throws(() => returnedBars(base, edited, [undefined], 2), /inside/);
  }
});
