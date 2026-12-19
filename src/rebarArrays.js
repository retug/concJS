import { layoutBars, skipExisting } from './drawingGeometry.js';
import { rebarDia } from './rebarProperties.js';

// Each member is still a normal Three.js bar for the solver and Revit.
// Shared object identity links just the bars created by this placement.
export function arrayCenters(spec, others = []) {
  const { mode, start, end, spacing, vertical } = spec;
  const points = layoutBars(mode, start, end, spacing, vertical);
  const fresh = skipExisting(points, others);
  if (!fresh.length) throw new Error('All centers are occupied. Choose a different spacing or location.');
  return { points: fresh, skipped: points.length - fresh.length };
}

export function offsetArray(spec, dx, dy) {
  const offset = p => ({ x: p.x + dx, y: p.y + dy });
  return { ...spec, start: offset(spec.start), end: offset(spec.end) };
}

export function arraySelection(hits, objects) {
  const specs = new Set(hits.map(bar => bar.arraySpec).filter(Boolean));
  if (!specs.size) return hits;
  return [...new Set([...hits, ...objects.filter(bar => specs.has(bar.arraySpec))])];
}

export function saveArrays(bars, records) {
  const groups = new Map();
  bars.forEach(({ arraySpec }, i) => {
    if (!arraySpec) return;
    if (!groups.has(arraySpec)) groups.set(arraySpec, { ...arraySpec, members: [] });
    groups.get(arraySpec).members.push(records[i].id);
  });
  return [...groups.values()];
}

export function restoreArrays(groups, records, bars) {
  const byId = new Map(records.map(({ id }, i) => [id, bars[i]]));
  for (const { members, ...spec } of groups ?? []) {
    for (const id of members) byId.get(id).arraySpec = spec;
  }
}

// Membership is explicit because existing centers are skipped during placement.
// Never infer a group from a line of independent or imported Revit bars.
export function normalizeArrays(value, records, errors) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > records.length) {
    errors.push('Invalid rebar array list.');
    return [];
  }
  const remaining = new Map(records.map(bar => [bar.id, bar]));
  const result = [];
  const point = p => ({ x: p?.x, y: p?.y });
  for (const [index, raw] of value.entries()) {
    try {
      const { mode, spacing, vertical, members } = raw;
      if (!['line', 'grid', 'perimeter'].includes(mode) || !Array.isArray(members) || !members.length) {
        throw new Error('Missing layout or members.');
      }
      const spec = { mode, start: point(raw.start), end: point(raw.end), spacing };
      if (mode !== 'line') {
        if (!Number.isFinite(vertical)) throw new Error('Missing vertical spacing.');
        spec.vertical = vertical;
      }
      const { points } = arrayCenters(spec);
      const first = remaining.get(members[0]);
      // A move may round a Float32 bar twice. Match each layout center at most once.
      const near = (a, b) => Math.abs(a - b) <= Math.max(0.0001, Math.abs(a) * 2e-7);
      const available = new Set(points);
      for (const id of members) {
        const bar = remaining.get(id);
        let center;
        if (bar) {
          for (const candidate of available) {
            if (near(bar.x, candidate.x) && near(bar.y, candidate.y)) { center = candidate; break; }
          }
        }
        if (!bar || bar.materialId !== first.materialId || bar.size.barNumber !== first.size.barNumber ||
            !rebarDia[bar.size.barNumber] || !available.delete(center)) {
          throw new Error('Check bar membership, coordinates, material and size.');
        }
        remaining.delete(id);
      }
      result.push({ ...spec, members: [...members] });
    } catch (error) {
      errors.push('Rebar array ' + (index + 1) + ' is invalid. ' + error.message);
      break;
    }
  }
  return result;
}
