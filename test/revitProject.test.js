import test from 'node:test';
import assert from 'node:assert/strict';
import { revitProject, newBars } from '../src/revitProject.js';
import { validateAndNormalizeProject } from '../src/projectFile.js';
import { createProjectImportRequester } from '../src/projectImport.js';

function box(x, y, width, height) {
  return [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
}

const section = {
  version: 1,
  shapes: [
    { exterior: box(0, 0, 8, 162), openings: [], fc: 4000 },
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
  assert.equal(result.project.concreteShapes[3].materialId, 'fc6ksi');
  assert.equal(result.project.reinforcement[0].size.area, 0.79);
  assert.equal(result.project.reinforcement[1].materialId, 'fy80ksi');
  assert.equal(revitProject({ ...section, bars: [] }).materials.at(-1).name, 'fy60ksi');
});

test('only new bars can return, regardless of scene ordering', () => {
  const base = revitProject(section);
  const edited = structuredClone(base);
  assert.throws(() => newBars(base, edited), /at least/);
  edited.reinforcement.reverse();
  edited.reinforcement.push({ ...base.reinforcement[0], y: 10 });
  assert.deepEqual(newBars(base, edited), [{ x: 4, y: 10, size: 8 }]);
  edited.reinforcement[0].x += 1;
  assert.throws(() => newBars(base, edited), /Restore/);
  edited.concreteShapes.pop();
  assert.throws(() => newBars(base, edited), /outlines/);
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
    assert.throws(() => newBars(base, edited), /inside/);
  }
});
