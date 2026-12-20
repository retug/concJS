/** Colors used to distinguish concurrent axial-load bands in the 2D M–M chart. */
import { momentX, momentY } from './momentCoordinates.js';

export const MM_LOAD_COLORS = [
  '#087b7a', '#294d7d', '#a55e30', '#6b698e',
  '#55807b', '#367ca1', '#8e5365', '#67723e'
];

export function getMMLoadColor(index = 0) {
  return MM_LOAD_COLORS[((Number(index) % MM_LOAD_COLORS.length) + MM_LOAD_COLORS.length) % MM_LOAD_COLORS.length];
}

function isValidSolution(solution) {
  return solution && momentX(solution) !== null && momentY(solution) !== null;
}

/** Build the nominal and design traces for one M–M axial-load band. */
export function createMM2DTraces(result, { loadIndex = 0, single = false } = {}) {
  if (!result?.points?.length || !Number.isFinite(result.axialLoad)) return [];
  const loadColor = getMMLoadColor(loadIndex);
  const loadLabel = `P = ${result.axialLoad.toFixed(2)} kips`;
  const pointMetadata = result.points.map((point, pointIndex) => [
    point.angle,
    pointIndex,
    result.axialLoad
  ]);

  return ['nominal', 'phi'].flatMap(mode => {
    if (!result.points.some(point => isValidSolution(point[mode]))) return [];
    const design = mode === 'phi';
    const color = single && !design ? '#587088' : loadColor;
    return [{
      x: result.points.map(point => isValidSolution(point[mode]) ? momentX(point[mode]) : null),
      y: result.points.map(point => isValidSolution(point[mode]) ? momentY(point[mode]) : null),
      customdata: pointMetadata,
      mode: 'lines+markers',
      type: 'scatter',
      name: single ? (design ? 'Design φ' : 'Nominal') : `${loadLabel} · ${design ? 'Design φ' : 'Nominal'}`,
      legendgroup: single ? mode : `mm-load-${loadIndex}`,
      connectgaps: false,
      line: { color, width: design ? 2.8 : 1.9, dash: design ? 'solid' : 'dash', simplify: false },
      marker: { color, size: 5, opacity: 0 },
      fill: single && design && result.points.every(p => isValidSolution(p.phi))
        && result.points.length > 2 && result.points[0].angle + 360 === result.points.at(-1).angle
        ? 'toself' : 'none',
      fillcolor: 'rgba(8,123,122,0.075)',
      meta: {
        isMomentMomentCurve: true,
        mode,
        loadIndex,
        axialLoad: result.axialLoad
      },
      hovertemplate: `${design ? 'φ' : ''}Mx: %{x:.2f} kip-ft<br>`
        + `${design ? 'φ' : ''}My: %{y:.2f} kip-ft<br>`
        + `P: %{customdata[2]:.2f} kips<br>NA angle: %{customdata[0]:.2f}°<extra>${design ? 'Design φ' : 'Nominal'} · ${loadLabel}</extra>`
    }];
  });
}

/** Solved M–M contours at one axial load, also shown on the 3D PMM surface. */
export function createMM3DTraces(result, selected = null) {
  if (!result) return [];
  const valid = isValidSolution;
  const traces = ['nominal', 'phi'].flatMap(mode => {
    if (!result.points.some(point => valid(point[mode]))) return [];
    const name = mode === 'phi' ? 'M–M · Design φ' : 'M–M · Nominal';
    const color = mode === 'phi' ? '#103e54' : '#435f79';
    return [{
      x: result.points.map(point => valid(point[mode]) ? momentX(point[mode]) : null),
      y: result.points.map(point => valid(point[mode]) ? momentY(point[mode]) : null),
      z: result.points.map(point => valid(point[mode]) ? result.axialLoad : null),
      customdata: result.points.map((point, pointIndex) => [point.angle, pointIndex]),
      mode: 'lines+markers', type: 'scatter3d', connectgaps: false,
      name, legendgroup: `mm-${mode}`,
      line: { color, width: mode === 'phi' ? 5 : 3.5, dash: mode === 'phi' ? 'solid' : 'dash' },
      marker: { color, size: 2, opacity: 0 },
      meta: { isMomentMomentSlice: true, mode },
      hovertemplate: `${mode === 'phi' ? 'φ' : ''}M2 / Mx: %{x:.2f} kip-ft<br>`
        + `${mode === 'phi' ? 'φ' : ''}M3 / My: %{y:.2f} kip-ft<br>`
        + `P: %{z:.2f} kips<br>NA angle: %{customdata[0]:.2f}°<extra>${name}</extra>`
    }];
  });
  const point = selected ? result.points[selected.pointIndex] : null;
  const solution = point?.[selected?.mode];
  if (valid(solution)) traces.push({
    x: [momentX(solution)], y: [momentY(solution)], z: [result.axialLoad],
    customdata: [[point.angle, selected.pointIndex]],
    mode: 'markers', type: 'scatter3d', name: 'Selected MM point',
    marker: { color: '#ff8c69', size: 10, symbol: 'diamond', line: { color: '#263747', width: 2 } },
    showlegend: false,
    meta: { isMomentMomentSlice: true, isMomentMomentHighlight: true, mode: selected.mode },
    hovertemplate: 'M2 / Mx: %{x:.2f} kip-ft<br>M3 / My: %{y:.2f} kip-ft<br>P: %{z:.2f} kips<extra>Selected MM</extra>'
  });
  return traces;
}
