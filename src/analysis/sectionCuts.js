// The resolved mesh already accounts for openings and overlapping materials.
// Work in section coordinates (u along the axis, v perpendicular to it).
export function triangleUV(element, cx, cy, cos, sin) {
  const xyz = element.geometry.attributes.position.array;
  return [0, 3, 6].map(i => {
    const x = xyz[i] - cx;
    const y = xyz[i + 1] - cy;
    return { u: cos * x + sin * y, v: -sin * x + cos * y };
  });
}

function intersection(a, b, fraction) {
  return { u: a.u + fraction * (b.u - a.u), v: a.v + fraction * (b.v - a.v) };
}

// All nonuniform design profiles hold the extreme compression fiber at −0.003.
// A single cut therefore bounds the active block. Integrate its area and first
// moments exactly, including the quadrilateral left by removing a corner.
export function whitneyContribution(element, center, [slope, intercept], block) {
  const [a, b, c] = center.vertices;
  const offset = intercept - block.cutoff;
  const da = slope * a.v + offset;
  const db = slope * b.v + offset;
  const dc = slope * c.v + offset;
  const force = block.stress * element.area;
  if (Math.max(da, db, dc) <= 0) return { force, firstU: force * center.u, firstV: force * center.v };
  if (Math.min(da, db, dc) >= 0) return null;

  // Find the vertex on its own side of the cut. The product of the two
  // edge fractions gives the fraction of the original area in that corner.
  const distances = [da, db, dc];
  const i = (da <= 0) === (db <= 0) ? 2 : (da <= 0) === (dc <= 0) ? 1 : 0;
  const j = (i + 1) % 3;
  const k = (i + 2) % 3;
  const vertex = center.vertices[i];
  const t = distances[i] / (distances[i] - distances[j]);
  const s = distances[i] / (distances[i] - distances[k]);
  const p = intersection(vertex, center.vertices[j], t);
  const q = intersection(vertex, center.vertices[k], s);
  const corner = force * t * s;
  const firstU = corner * (vertex.u + p.u + q.u) / 3;
  const firstV = corner * (vertex.v + p.v + q.v) / 3;
  return distances[i] <= 0
    ? { force: corner, firstU, firstV }
    : { force: force - corner, firstU: force * center.u - firstU, firstV: force * center.v - firstV };
}

const tolerance = 1e-8;
function mergeIntervals(intervals) {
  const merged = [];
  for (const interval of intervals.sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && interval[0] <= last[1] + tolerance) last[1] = Math.max(last[1], interval[1]);
    else merged.push(interval);
  }
  return merged;
}

export function neutralAxisSegments(section, angle, [slope, intercept]) {
  if (!slope || !Number.isFinite(intercept / slope)) return [];
  const v = -intercept / slope;
  const cos = Math.cos(angle * Math.PI / 180);
  const sin = Math.sin(angle * Math.PI / 180);
  const { centroidX: cx, centroidY: cy } = section;
  const above = [], below = [];
  for (const element of section.FEMmesh) {
    const vertices = triangleUV(element, cx, cy, cos, sin);
    const distances = vertices.map(p => Math.abs(p.v - v) <= tolerance ? 0 : p.v - v);
    const hits = [];
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      if (distances[i] === 0) hits.push(vertices[i].u);
      if (distances[i] * distances[j] < 0) {
        hits.push(intersection(vertices[i], vertices[j], distances[i] / (distances[i] - distances[j])).u);
      }
    }
    if (hits.length < 2) continue;
    if (Math.max(...distances) > 0) above.push([Math.min(...hits), Math.max(...hits)]);
    if (Math.min(...distances) < 0) below.push([Math.min(...hits), Math.max(...hits)]);
  }
  // Require material on both sides. Keep shared mesh edges, drop tangencies
  // and boundary edges, and leave gaps through openings or between islands.
  const top = mergeIntervals(above), bottom = mergeIntervals(below);
  const xy = u => [cx + u * cos - v * sin, cy + u * sin + v * cos, 0];
  const segments = [];
  for (let i = 0, j = 0; i < top.length && j < bottom.length;) {
    const start = Math.max(top[i][0], bottom[j][0]);
    const end = Math.min(top[i][1], bottom[j][1]);
    if (end - start > tolerance) segments.push([xy(start), xy(end)]);
    if (top[i][1] < bottom[j][1]) i++;
    else j++;
  }
  return segments;
}
