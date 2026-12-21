import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { concreteCurve, serializeMaterial } from '../src/materials.js';
import { createMaterialDraft, materialFromDraft } from '../src/materialEditorData.js';
import { validateAndNormalizeProject } from '../src/projectFile.js';
import { analyzeProjectAtAngle } from '../src/analysis/headlessProject.js';
import { neutralAxisSegments } from '../src/analysis/sectionCuts.js';
import { linearStrainAtPoint } from '../src/analysis/sectionResponseField.js';
import { concreteModelStudy } from '../scripts/lib/concrete-model-study.mjs';

const project = () => JSON.parse(readFileSync(new URL('../verification/concrete-stress-strain-model-study.json', import.meta.url)));
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} vs ${expected}`);
const draft = { name: '6 ksi', type: 'concrete', strengthBasis: 'normal', compressiveStrengthACI: 6000, concreteModel: 'whitney' };

test('Whitney coefficients, vertical step and concrete strain limits', () => {
  for (const [fc, beta] of [[2500, .85], [4000, .85], [5500, .775], [6000, .75], [8000, .65], [10000, .65]]) {
    const block = concreteCurve('whitney', fc);
    close(block.beta1, beta);
    close(block.stress, -.85 * fc);
  }
  assert.throws(() => materialFromDraft({ ...draft, compressiveStrengthACI: 2499 }), /2,500/);
  const material = materialFromDraft(draft);
  assert.deepEqual(material.strainData, [-.003, -.00075, -.00075, 0]);
  assert.deepEqual([-.0031, -.003, -.001, -.00075, -.000749, 0, .001].map(e => material.stress(e)),
    [0, -5100, -5100, -5100, 0, 0, 0]);
  const linear = materialFromDraft({ ...draft, concreteModel: 'linear-constant' });
  close(linear.stress(-.001), -3000);
  close(linear.stress(-.003), -5100);
});

test('copy, serialize and import preserve the model and regenerate the block from strength', () => {
  const copy = materialFromDraft(createMaterialDraft(materialFromDraft(draft)));
  const input = project();
  const saved = serializeMaterial(copy, 'material-9');
  assert.equal(saved.concreteModel, 'whitney');
  input.materials[8] = saved;
  saved.compressiveStrengthACI = 8000;
  const { section } = analyzeProjectAtAngle({ ...input, concreteShapes: [{ ...input.concreteShapes[0], materialId: saved.id }] });
  assert.equal(section.material.stress(-.001), 0);
  assert.equal(section.material.stress(-.00105), -6800);
  saved.concreteModel = 'unknown';
  assert.equal(validateAndNormalizeProject(input).canImport, false);
});

test('partial triangles recover the exact rectangular block force and moment on both faces', () => {
  const input = project();
  input.concreteShapes[0].materialId = 'material-9';
  input.reinforcement = [];
  input.rebarArrays = [];
  const { section } = analyzeProjectAtAngle(input, 0);
  for (const sign of [-1, 1]) {
    const depth = 9.5;
    const a = .75 * depth;
    const slope = -.003 * sign / depth;
    const r = section._calculateProfileResponse(0, [slope, -.003 - slope * sign * 8]);
    close(r.P, -5.1 * 28 * a);
    close(r.Mx, -r.P * sign * (8 - a / 2) / 12);
    close(r.My, 0);
  }
});

test('constant-P study uses the saved column and crosses unity when only the polygon changes', () => {
  const input = project();
  const { linear, block, delta, reduction } = concreteModelStudy(input);
  close(linear.dcr, 1.010680671);
  close(block.dcr, .916557983);
  close(delta, -.094122688);
  close(reduction, 9.312801856);
  assert.equal(linear.P, -865);
  assert.equal(block.P, -865);
  assert.equal(input.concreteShapes[0].materialId, 'material-3');
});

test('zero-strain axis follows angle, ignores deformed z and clips to the interior', () => {
  const { section } = analyzeProjectAtAngle(project(), 0);
  const cut = (angle, profile) => neutralAxisSegments(section, angle, profile);
  for (const profile of [[0, -.003], [0, .00507], [0, 0], [.001, .008], [.001, -.009]]) {
    assert.deepEqual(cut(0, profile), []);
  }
  for (const element of section.FEMmesh) element.geometry.attributes.position.array[2] = 4;
  const horizontal = cut(0, [.001, 0]);
  assert.equal(horizontal.length, 1);
  horizontal.flat(2).forEach((value, i) => close(value, [-12, 4, 0, 16, 4, 0][i]));
  for (const angle of [30, 90, 165, 292.5]) {
    const profile = [.001, .002];
    const result = cut(angle, profile);
    assert.equal(result.length, 1);
    for (const [x, y, z] of result[0]) {
      close(linearStrainAtPoint(x, y, 2, 4, angle, profile), 0);
      close(z, 0);
      close(Math.max(Math.abs(x - 2) / 14, Math.abs(y - 4) / 8), 1);
    }
  }
});

test('zero-strain line leaves a gap at a through-opening', () => {
  const input = project();
  const corners = [{ x: 0, y: 2 }, { x: 4, y: 2 }, { x: 4, y: 6 }, { x: 0, y: 6 }];
  input.concreteShapes[0].geometry.openings.push({
    segments: corners.map((from, i) => ({ type: 'line', from, to: corners[(i + 1) % 4] }))
  });
  const { section } = analyzeProjectAtAngle(input, 0);
  const segments = neutralAxisSegments(section, 0, [.001, 0]);
  assert.equal(segments.length, 2);
  close(segments[0][1][0], 0);
  close(segments[1][0][0], 4);
});
