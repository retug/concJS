import { layoutBars, skipExisting } from './drawingGeometry.js';
import { rebarDia } from './rebarProperties.js';

// Each member is still a normal Three.js bar for the solver and Revit.
// Shared object identity links just the bars created by this placement.
// start/end always describe the user's reference, never the offset centers.
// The outside face is the face nearest that reference. A left normal to
// the directed line (0,0) -> (10,0) points along positive Y.
export function centerPath(spec, size) {
  const { mode, start, end, cover = 0, reference = 'center', side = 'left' } = spec;
  if (!Number.isFinite(cover) || cover < 0 || !['outside', 'center', 'inside'].includes(reference)
      || !['left', 'right'].includes(side)) throw new Error('Check clear cover, face and direction.');
  const radius = reference === 'center' ? 0 : rebarDia[size] / 2;
  if (!Number.isFinite(radius)) throw new Error('Choose a bar size.');
  const offset = cover + (reference === 'outside' ? radius : -radius);
  const dx = end.x - start.x, dy = end.y - start.y;
  if (mode === 'line') {
    const length = Math.hypot(dx, dy);
    if (!length) throw new Error('Pick two distinct endpoints.');
    const factor = (side === 'right' ? -offset : offset) / length;
    const shift = p => ({ x: p.x - dy * factor, y: p.y + dx * factor });
    return [shift(start), shift(end)];
  }
  if (Math.min(Math.abs(dx), Math.abs(dy)) <= offset * 2) {
    throw new Error('Reduce cover or enlarge the reference rectangle.');
  }
  const x = Math.sign(dx) * offset, y = Math.sign(dy) * offset;
  return [{ x: start.x + x, y: start.y + y }, { x: end.x - x, y: end.y - y }];
}

export function arrayPoints(spec, size) {
  const [a, b] = centerPath(spec, size);
  return layoutBars(spec.mode, a, b, spec.spacing, spec.vertical);
}

export function referenceCorners({ mode, start, end }) {
  return mode === 'line' ? [start, end]
    : [start, { x: end.x, y: start.y }, end, { x: start.x, y: end.y }];
}

// The fixed diagonal corner stays fixed, even when dragged across an axis.
export function moveGrip(spec, index, point) {
  const start = { ...spec.start }, end = { ...spec.end };
  const x = index === 0 || index === 3 ? start : end;
  const y = index === 0 || (index === 1 && spec.mode !== 'line') ? start : end;
  x.x = point.x;
  y.y = point.y;
  return { ...spec, start, end };
}

export function arrayCenters(spec, others = [], size) {
  const points = arrayPoints(spec, size);
  const fresh = skipExisting(points, others);
  if (!fresh.length) throw new Error('All centers are occupied. Choose a different spacing or location.');
  return { points: fresh, skipped: points.length - fresh.length };
}

export function offsetArray(spec, dx, dy) {
  const offset = p => ({ x: p.x + dx, y: p.y + dy });
  return { ...spec, start: offset(spec.start), end: offset(spec.end) };
}

// Let a gap between bars or a reference edge select the group. Keep
// direct bar hits higher priority and use a screen-scaled pick tolerance.
export function closestArrayBar(bars, point, tolerance) {
  const seen = new Set();
  let closest;
  for (const bar of bars) {
    const spec = bar.arraySpec;
    if (!spec || seen.has(spec) || bar.visible === false) continue;
    seen.add(spec);
    const [start, end] = centerPath(spec, bar.rebarSize);
    const paths = [referenceCorners(spec)];
    if (start.x !== spec.start.x || start.y !== spec.start.y) {
      paths.push(referenceCorners({ ...spec, start, end }));
    }
    for (const path of paths) {
      if (path.length === 4) path.push(path[0]);
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1], b = path[i];
        const dx = b.x - a.x, dy = b.y - a.y;
        const x = point.x - a.x, y = point.y - a.y;
        const u = Math.max(0, Math.min(1, (x * dx + y * dy) / (dx * dx + dy * dy)));
        const distance = Math.hypot(x - u * dx, y - u * dy);
        if (distance < tolerance) {
          closest = bar;
          tolerance = distance;
        }
      }
    }
  }
  return closest;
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
      for (const field of ['cover', 'reference', 'side']) {
        if (raw[field] !== undefined) spec[field] = raw[field];
      }
      const first = remaining.get(members[0]);
      const { points } = arrayCenters(spec, [], first?.size?.barNumber);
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
