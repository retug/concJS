import * as THREE from 'three';

const LIMIT = 2000;
const EPS = 1e-8;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const finite = p => Number.isFinite(p.x) && Number.isFinite(p.y);

export function layoutBars(mode, a, b, spacing, vertical = spacing) {
  const line = mode === 'line';
  if (![a, b].every(finite) || ![spacing, vertical].every(s => Number.isFinite(s) && s >= 0.001)) {
    throw new Error('Enter a spacing of at least 0.001 in.');
  }
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = distance(a, b);
  if (line ? length < spacing - EPS : Math.min(Math.abs(dx), Math.abs(dy)) < 0.001) {
    throw new Error(line ? 'Extend the line by at least one spacing.' : 'Pick opposite corners of a rectangle.');
  }
  // Lines keep the exact pitch. Rectangles include all corners and divide each side evenly.
  // A pitch calculated from a requested count may divide to 3.0000000000000004.
  const divisions = (length, pitch) => Math.max(1, Math.ceil(Math.abs(length) / pitch - 1e-10));
  const nx = line ? Math.floor((length + EPS) / spacing) : divisions(dx, spacing);
  const ny = line ? 0 : divisions(dy, vertical);
  const count = line ? nx + 1 : mode === 'grid' ? (nx + 1) * (ny + 1) : 2 * (nx + ny);
  if (count > LIMIT) throw new Error('More than 2,000 bars. Increase spacing or shorten the array.');
  const points = [];
  for (let j = 0; j <= ny; j++) {
    const endsOnly = mode === 'perimeter' && j > 0 && j < ny;
    for (let i = 0; i <= nx; i += endsOnly ? nx : 1) {
      const u = line ? i * spacing / length : i / nx;
      points.push({ x: a.x + dx * u, y: a.y + dy * (line ? u : j / ny) });
    }
  }
  return points;
}

export function skipExisting(points, bars) {
  const positions = bars.map(bar => bar.geometry.attributes.position.array);
  return points.filter(p => !positions.some(([x, y]) =>
    (p.x - x) ** 2 + (p.y - y) ** 2 < 0.001 ** 2));
}

export function readPolygon(shape) {
  return [shape.baseshape, ...shape.baseshape.holes].map(path => {
    if (path.curves.some(curve => !curve.isLineCurve)) {
      throw new Error('Choose a straight-sided polygon with straight-sided openings.');
    }
    const points = path.getPoints().map(({ x, y }) => ({ x, y }));
    if (points.length > 1 && distance(points[0], points.at(-1)) < EPS) points.pop();
    return points;
  });
}

function cross(a, b, c) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function intersects(a, b, c, d) {
  for (const axis of ['x', 'y']) {
    if (Math.min(a[axis], b[axis]) > Math.max(c[axis], d[axis]) + EPS ||
        Math.min(c[axis], d[axis]) > Math.max(a[axis], b[axis]) + EPS) return false;
  }
  const straddles = (u, v) => Math.min(u, v) <= EPS && Math.max(u, v) >= -EPS;
  return straddles(cross(a, b, c), cross(a, b, d)) && straddles(cross(c, d, a), cross(c, d, b));
}

export function contains(ring, p) {
  let inside = false;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < a.x + (p.y - a.y) * (b.x - a.x) / (b.y - a.y)) {
      inside = !inside;
    }
  }
  return inside;
}

export function validatePolygon(rings) {
  for (const [k, ring] of rings.entries()) {
    const n = ring.length;
    if (n < 3 || !ring.every(finite) || Math.abs(THREE.ShapeUtils.area(ring)) < EPS) {
      throw new Error('Keep at least three vertices enclosing an area.');
    }
    for (let i = 0; i < n; i++) {
      const a = ring[i], b = ring[(i + 1) % n], c = ring[(i + 2) % n];
      if (distance(a, b) < EPS || (Math.abs(cross(a, b, c)) < EPS &&
          (a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y) > 0)) {
        throw new Error('Separate coincident vertices and overlapping edges.');
      }
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;
        if (intersects(a, b, ring[j], ring[(j + 1) % n])) throw new Error('Polygon edges cannot cross.');
      }
    }
    for (const other of rings.slice(0, k)) {
      if (contains(other, ring[0]) !== (other === rings[0]) || contains(ring, other[0]) ||
          ring.some((a, i) => other.some((c, j) =>
            intersects(a, ring[(i + 1) % n], c, other[(j + 1) % other.length])))) {
        throw new Error('Keep openings inside the outline and clear of each other.');
      }
    }
  }
}

export function applyPolygon(shape, rings) {
  validatePolygon(rings);
  const [outline, ...openings] = rings.map(ring => ring.map(p => new THREE.Vector2(p.x, p.y)));
  const path = new THREE.Shape(outline);
  path.closePath();
  path.holes = openings.map(points => {
    const hole = new THREE.Path(points);
    hole.closePath();
    return hole;
  });
  const geometry = new THREE.ShapeGeometry(path);
  const previous = shape.mesh.geometry;
  shape.mesh.geometry = geometry;
  shape.baseshape = path;
  shape.basePoints = outline;
  shape.holes = [...path.holes];
  shape.basePolyXY = [];
  shape.holesPolyXY = [];
  shape.resetAnalysisResults();
  previous.dispose();
}
