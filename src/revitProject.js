import { createProjectDocument } from './projectFile.js';
import { rebarArea, rebarDia } from './rebarProperties.js';

function contour(points) {
  return { segments: points.map((from, i) => ({
    type: 'line', from, to: points[(i + 1) % points.length]
  })) };
}

// Follow the built-in fc4ksi / fy60ksi curves, with a 29,000 ksi elastic
// modulus for additional steel grades. All inputs are inches and psi.
export function revitProject(section) {
  if (section.version !== 1 || !section.shapes?.length) throw Error('Unsupported Revit section.');
  const materials = new Map();
  function material(type, strength) {
    const concrete = type === 'concrete';
    const id = (concrete ? 'fc' : 'fy') + (strength / 1000) + 'ksi';
    if (!materials.has(id)) {
      const y = strength === 60000 ? 0.00207 : strength / 29000000;
      const plateau = Math.max(0.005, y);
      const points = concrete
        ? [[-2, 0], [-1, -strength], [-0.002, -strength], [0, 0]]
        : [[-2, -10], [-1, -strength], [-plateau, -strength], [-y, -strength], [0, 0],
          [y, strength], [plateau, strength], [1, strength], [2, 10]];
      materials.set(id, {
        id, name: id, type, strengthBasis: 'normal',
        ...(concrete ? { compressiveStrengthACI: strength } : {}),
        stressStrain: points.map(([strain, stress]) => ({ strain, stress }))
      });
    }
    return id;
  }
  const concreteShapes = section.shapes.map(({ exterior, openings, fc }, i) => ({
    id: 'shape-' + i, materialId: material('concrete', fc), priority: 0,
    geometry: { exterior: contour(exterior), openings: openings.map(contour) }
  }));
  const reinforcement = section.bars.map(({ x, y, size, fy }, i) => ({
    id: 'bar-' + i, materialId: material('steel', fy), x, y,
    size: { designation: '#' + size, barNumber: size, diameter: rebarDia[size], area: rebarArea[size] }
  }));
  material('steel', 60000);
  return createProjectDocument({
    metadata: { name: 'Revit section', notes: 'Plan coordinates in inches relative to the exported section.' },
    materials: [...materials.values()], concreteShapes, reinforcement,
    analysisConfiguration: { edgeSpacing: 3, interiorSpacing: 3, momentMomentAxialLoad: 0 }
  });
}

function containsCenter({ geometry }, { x, y }) {
  // Revit transfers use closed line contours, including tessellated curves.
  const inside = contour => contour.segments.reduce((crossed, { from: a, to: b }) => {
    const crosses = (a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x;
    return crosses ? !crossed : crossed;
  }, false);
  return inside(geometry.exterior) && !geometry.openings.some(inside);
}

export function newBars(original, edited) {
  if (JSON.stringify(original.concreteShapes) !== JSON.stringify(edited.concreteShapes)) {
    throw Error('Concrete outlines changed. Restore them or start a new transfer from Revit.');
  }
  const remaining = [...edited.reinforcement];
  for (const bar of original.reinforcement) {
    const i = remaining.findIndex(b => b.size.barNumber === bar.size.barNumber &&
      Math.hypot(b.x - bar.x, b.y - bar.y) < 0.001);
    if (i < 0) throw Error('Restore moved, removed or resized original bars before sending additions.');
    remaining.splice(i, 1);
  }
  if (!remaining.length) throw Error('Add at least one new bar to this section first.');
  for (const bar of remaining) {
    if (!original.concreteShapes.some(shape => containsCenter(shape, bar))) {
      throw Error('Move the bar at (' + bar.x + ', ' + bar.y + ') inside the original concrete.');
    }
  }
  return remaining.map(({ x, y, size }) => ({ x, y, size: size.barNumber }));
}

export async function initializeRevit({ ready, requestImport, serialize, showNotice, showDiagnostics }) {
  const id = new URLSearchParams(location.search).get('revit');
  const button = document.getElementById('sendToRevit');
  const report = error => showDiagnostics({
    title: 'Revit transfer', summary: error.message, details: []
  });
  try {
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) throw Error('Invalid Revit link.');
    await ready;
    const url = '/api/revit/transfers/' + id + '/';
    const response = await fetch(url, { credentials: 'same-origin', redirect: 'error' });
    if (!response.ok) throw Error('Open this link in the authorizing browser within one hour, or resend from Revit.');
    const { section, csrf, sent } = await response.json();
    const project = revitProject(section);
    requestImport(project, 'Revit section', () => {
      const baseline = serialize();
      document.getElementById('rebar_mat').value = project.materials.find(m => m.type === 'steel').name;
      if (sent) {
        showNotice('Bars already sent. Choose Receive bars in Revit.');
        return;
      }
      button.hidden = false;
      button.onclick = async () => {
        button.disabled = true;
        try {
          const bars = newBars(baseline, serialize());
          if (!window.confirm('Send ' + bars.length + (bars.length === 1 ? ' new bar' : ' new bars') + ' to Revit? Only centers and sizes are sent. ' +
            'Material and geometry edits stay here. Review the Revit types before placement. ' +
            'Only one batch can be sent per transfer.')) return;
          const result = await fetch(url, {
            method: 'POST', credentials: 'same-origin', redirect: 'error',
            headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrf },
            body: JSON.stringify({ bars })
          });
          if (!result.ok) {
            const detail = await result.json().catch(() => ({}));
            throw Error(detail.error || 'Transfer expired. Start again in Revit.');
          }
          button.hidden = true;
          showNotice('Sent ' + bars.length + (bars.length === 1 ? ' bar.' : ' bars.') + ' Choose Receive bars in Revit to review and place them.');
        } catch (error) { report(error); }
        finally { button.disabled = false; }
      };
    });
  } catch (error) { report(error); }
}
