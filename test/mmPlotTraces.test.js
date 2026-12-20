import test from 'node:test';
import assert from 'node:assert/strict';
import { createMM2DTraces, createMM3DTraces, getMMLoadColor } from '../src/analysis/mmPlotTraces.js';

const result = { axialLoad: -250, points: [
  { angle: 0, nominal: { P: -250.01, Mx: 60, My: 0 }, phi: { P: -249.99, Mx: 42, My: 0 } },
  { angle: 90, nominal: { Mx: 0, My: 100 }, phi: null },
  { angle: 180, nominal: { Mx: -60, My: 0 }, phi: { Mx: -42, My: 0 } }
] };

test('3D MM contours preserve solved moments, constant axial load, gaps and selectable point indices', () => {
  const [nominal, design] = createMM3DTraces(result);
  assert.deepEqual(nominal.x, [60, 0, -60]);
  assert.deepEqual(nominal.z, [-250, -250, -250]);
  assert.deepEqual(design.x, [42, null, -42]);
  assert.deepEqual(design.z, [-250, null, -250]);
  assert.equal(design.connectgaps, false);
  assert.deepEqual(design.customdata, [[0, 0], [90, 1], [180, 2]]);
  assert.notEqual(nominal.line.color, design.line.color);
  assert.notEqual(nominal.line.dash, design.line.dash);
});

test('MM selection highlights the same solved point on the 3D contour', () => {
  const traces = createMM3DTraces(result, { pointIndex: 2, mode: 'phi' });
  const selected = traces.at(-1);
  assert.equal(selected.meta.isMomentMomentHighlight, true);
  assert.equal(selected.meta.mode, 'phi');
  assert.deepEqual([selected.x, selected.y, selected.z], [[-42], [0], [-250]]);
  assert.deepEqual(selected.customdata, [[180, 2]]);
  assert.equal(createMM3DTraces(result, { pointIndex: 1, mode: 'phi' }).length, 2);
  assert.deepEqual(createMM3DTraces(null), []);
  assert.deepEqual(createMM3DTraces({ axialLoad: 0, points: [{ angle: 0 }] }), []);
});

test('2D MM overlays label each axial-load band and keep nominal/design styling distinct', () => {
  const traces = createMM2DTraces(result, { loadIndex: 2 });
  assert.equal(traces.length, 2);
  assert.equal(traces[0].name, 'P = -250.00 kips · Nominal');
  assert.equal(traces[1].name, 'P = -250.00 kips · Design φ');
  assert.equal(traces[0].line.color, getMMLoadColor(2));
  assert.equal(traces[1].line.color, getMMLoadColor(2));
  assert.notEqual(traces[0].line.dash, traces[1].line.dash);
  assert.deepEqual(traces[0].customdata[1], [90, 1, -250]);
  assert.equal(traces[0].meta.axialLoad, -250);
  assert.equal(createMM2DTraces({ axialLoad: 100, points: [] }).length, 0);
});

test('MM plots preserve M2/M3 aliases when a saved result uses demand-axis names', () => {
  const aliased = { axialLoad: 0, points: [
    { angle: 0, nominal: { P: 0, M2: 12, M3: -8 }, phi: { P: 0, M2: 9, M3: -6 } }
  ] };
  const traces = createMM2DTraces(aliased);
  assert.deepEqual([traces[0].x[0], traces[0].y[0]], [12, -8]);
  assert.deepEqual([traces[1].x[0], traces[1].y[0]], [9, -6]);
  const slice = createMM3DTraces(aliased);
  assert.deepEqual([slice[0].x[0], slice[0].y[0]], [12, -8]);
});

test('single load M-M uses the same dashed nominal and solid design convention as PMM, without filling gaps', () => {
  const [nominal, design] = createMM2DTraces(result, { single: true });
  assert.equal(nominal.line.dash, 'dash');
  assert.equal(design.line.dash, 'solid');
  assert.equal(design.fill, 'none');
  assert.notEqual(nominal.line.color, design.line.color);
  const closed = { ...result, points: [result.points[0], result.points[2], { ...result.points[0], angle: 360 }] };
  assert.equal(createMM2DTraces(closed, { single: true })[1].fill, 'toself');
  assert.equal(createMM2DTraces(closed)[1].fill, 'none');
});
