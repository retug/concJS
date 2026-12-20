import { buildPMMSurfaceMesh } from './demandCapacity.js';
import { momentArray } from './momentCoordinates.js';

const HIGHLIGHT = '#d45b2b';
// Opposing directions share one guide. Keep all sampled angles pickable.
const ANGLES = Array.from({ length: 12 }, (_, i) => i * 15);
const MODES = [
  { basis: 'nominal', name: 'Nominal capacity', columns: ['P', 'Mx', 'My'], color: '#91a9bd', guide: '#637e96', opacity: 0.13, dash: 'dash' },
  { basis: 'design', name: 'Design capacity (φ)', columns: ['phiP', 'phiMx', 'phiMy'], color: '#369b9a', guide: '#167476', opacity: 0.23, dash: 'solid' }
];

function surfaceTrace(results, mode) {
  const { vertices, faces } = buildPMMSurfaceMesh(results, mode.basis);
  return {
    type: 'mesh3d',
    name: mode.name,
    x: vertices.map(point => point[1]),
    y: vertices.map(point => point[2]),
    z: vertices.map(point => point[0]),
    i: faces.map(face => face[0]),
    j: faces.map(face => face[1]),
    k: faces.map(face => face[2]),
    color: mode.color,
    opacity: mode.opacity,
    flatshading: false,
    lighting: { ambient: 0.9, diffuse: 0.3, specular: 0.05, roughness: 0.9 },
    hoverinfo: 'skip',
    showlegend: false,
    legendgroup: `pmm-${mode.basis}`,
    meta: { isPMMSurface: true, strengthBasis: mode.basis }
  };
}

function axisTrace(results, selectedAngle, mode, selected = true) {
  const arrays = mode.columns.map(column => column.endsWith('Mx') || column === 'Mx'
    ? momentArray(results[selectedAngle], column)
    : column.endsWith('My') || column === 'My'
      ? momentArray(results[selectedAngle], column)
      : results[selectedAngle]?.[column]?.flat());
  if (arrays.some(array => array?.length !== 100 || !array.every(Number.isFinite))) {
    throw new Error(`PMM results at ${selectedAngle}° are incomplete. Regenerate PMM before plotting.`);
  }
  // Close the loop with profile 0, retaining source metadata even at the seam.
  const indices = [...Array.from({ length: 100 }, (_, index) => index), 0];
  const prefix = mode.basis === 'design' ? 'φ' : '';
  return {
    type: 'scatter3d',
    mode: 'lines',
    name: `${selectedAngle}° · ${prefix ? 'Design φ' : 'Nominal'}`,
    x: indices.map(index => arrays[1][index]),
    y: indices.map(index => arrays[2][index]),
    z: indices.map(index => arrays[0][index]),
    line: {
      color: selected ? HIGHLIGHT : mode.guide,
      width: selected ? (mode.basis === 'design' ? 5 : 3.5) : 1.2,
      dash: mode.dash
    },
    opacity: selected ? 1 : (mode.basis === 'design' ? 0.36 : 0.27),
    customdata: indices.map(index => [selectedAngle, index]),
    hovertemplate: `${prefix}P: %{z:.1f} kips<br>${prefix}M2 / Mx: %{x:.1f} kip-ft<br>`
      + `${prefix}M3 / My: %{y:.1f} kip-ft<br>Angle: %{customdata[0]}°<br>`
      + `Profile: %{customdata[1]}<extra>${mode.name}</extra>`,
    showlegend: selected,
    legendgroup: `pmm-${mode.basis}`,
    meta: {
      ...(selected ? { isPMMAxis: true } : { isPMMAngleGuide: true }),
      mode: mode.basis === 'design' ? 'phi' : 'nominal', strengthBasis: mode.basis
    }
  };
}

/** Rebuild only the two clickable selected-axis loops when the angle changes. */
export function createPMMAxisTraces(results, selectedAngle) {
  const angle = Number(selectedAngle);
  if (!Number.isFinite(angle) || !results?.[angle]) throw new Error('Choose an available PMM bending angle.');
  return MODES.map(mode => axisTrace(results, angle, mode));
}

/** Translucent surfaces and subdued guides, with the selected axis emphasized. */
export function createPMMPlotTraces(results, selectedAngle) {
  const axisTraces = createPMMAxisTraces(results, selectedAngle);
  return [
    ...MODES.map(mode => surfaceTrace(results, mode)),
    ...ANGLES.flatMap(angle => MODES.map(mode => axisTrace(results, angle, mode, false))),
    ...axisTraces
  ];
}
