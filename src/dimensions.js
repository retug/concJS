// Dimensions are in model inches. Offset lines and text stay at a fixed screen size.
export function dimensions(points, project, occupied, offset = 24) {
  const corners = points.map(project);
  // On a faceted curve, adjacent short chords would print on top of each
  // other. Measure its overall extents instead of a few arbitrary chords.
  if (points.length > 8 && corners.filter((p, i) => {
    const q = corners[(i + 1) % corners.length];
    return Math.hypot(q.x - p.x, q.y - p.y) < 50;
  }).length > points.length / 2) {
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    const left = Math.min(...xs), right = Math.max(...xs);
    const top = Math.max(...ys), bottom = Math.min(...ys);
    return dimensions([{ x: left, y: bottom }, { x: right, y: bottom },
      { x: right, y: top }, { x: left, y: top }], project, occupied, offset);
  }
  const line = points.length === 2;
  const area = corners.reduce((sum, p, i) => {
    const q = corners[(i + 1) % corners.length];
    return sum + p.x * q.y - q.x * p.y;
  }, 0);
  const marks = [];
  for (let i = 0; i < (line ? 1 : points.length); i++) {
    const j = (i + 1) % points.length;
    const a = corners[i], b = corners[j];
    const dx = b.x - a.x, dy = b.y - a.y;
    const pixels = Math.hypot(dx, dy);
    const inches = Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y);
    if (pixels < 2 || !Number.isFinite(inches)) continue;
    const label = +inches.toFixed(3) + '″';
    const width = 10 + label.length * 7;
    if (pixels < width && points.length > 4) continue;
    const side = (line ? dx >= 0 : area > 0) ? -1 : 1;
    const ux = dx / pixels, uy = dy / pixels;
    const nx = -side * uy, ny = side * ux;
    const angle = Math.atan2(dy, dx) * 180 / Math.PI;
    const x = (a.x + b.x) / 2 + nx * offset;
    const y = (a.y + b.y) / 2 + ny * offset;
    const w = (Math.abs(ux) * width + Math.abs(uy) * 18) / 2;
    const h = (Math.abs(uy) * width + Math.abs(ux) * 18) / 2;
    if (occupied.some(r => Math.abs(r.x - x) < r.w + w && Math.abs(r.y - y) < r.h + h)) continue;
    occupied.push({ x, y, w, h });
    const tick = p => 'M' + (p.x + nx * 9) + ',' + (p.y + ny * 9) + 'l' + nx * (offset - 4) + ',' + ny * (offset - 4)
      + 'm' + (-ux * 4) + ',' + (-uy * 4) + 'l' + (ux * 8 - nx * 10) + ',' + (uy * 8 - ny * 10);
    marks.push(`<g class="measure"><path d="${tick(a)}${tick(b)}M${a.x + nx * offset},${a.y + ny * offset}l${dx},${dy}"/>
      <text transform="translate(${x} ${y}) rotate(${angle > 90 ? angle - 180 : angle < -90 ? angle + 180 : angle})"
        text-anchor="middle" dominant-baseline="central">${label}</text></g>`);
  }
  return marks.join('');
}
