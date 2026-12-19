import { createDefaultMaterials, serializeMaterial, StructuralMaterial } from './materials.js';
import { createProjectDocument } from './projectFile.js';
import { rebarArea, rebarDia } from './rebarProperties.js';

function contour(points) {
  return { segments: points.map((from, i) => ({
    type: 'line', from, to: points[(i + 1) % points.length]
  })) };
}

export function revitProject(section) {
  if (![1, 2].includes(section.version) || !section.shapes?.length) throw Error('Unsupported Revit section.');
  const materials = new Map(createDefaultMaterials().map(m => [m.name, serializeMaterial(m, m.name)]));
  function concrete(strength = 4000) {
    const id = 'fc' + (strength / 1000) + 'ksi';
    if (!materials.has(id)) {
      const material = new StructuralMaterial(id, 'concrete', 'normal',
        [0, -strength, -strength, 0], [-2, -1, -0.002, 0], strength);
      materials.set(id, serializeMaterial(material, id));
    }
    return id;
  }
  function steel(strength = 60000) {
    const id = 'fy' + (strength / 1000) + 'ksi';
    if (!materials.has(id)) {
      const y = strength / 29000000;
      const plateau = Math.max(0.005, y);
      const points = [[-2, -10], [-1, -strength], [-plateau, -strength], [-y, -strength], [0, 0],
        [y, strength], [plateau, strength], [1, strength], [2, 10]];
      materials.set(id, {
        id, name: id, type: 'steel', strengthBasis: 'normal',
        stressStrain: points.map(([strain, stress]) => ({ strain, stress }))
      });
    }
    return id;
  }
  const concreteShapes = section.shapes.map(({ exterior, openings, fc }, i) => ({
    id: 'shape-' + i, materialId: concrete(fc), priority: 0,
    geometry: { exterior: contour(exterior), openings: openings.map(contour) }
  }));
  const reinforcement = section.bars.map(({ x, y, size, fy }, i) => ({
    id: 'bar-' + i, materialId: steel(fy), x, y,
    size: { designation: '#' + size, barNumber: size, diameter: rebarDia[size], area: rebarArea[size] }
  }));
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

// The scene order changes on table edits. Track the original detail by its
// transfer-local index, never by nearest point or a serialized project ID.
export function returnedBars(original, edited, indices, version) {
  const outlines = project => project.concreteShapes.map(shape => shape.geometry);
  if (JSON.stringify(outlines(original)) !== JSON.stringify(outlines(edited))) {
    throw Error('Concrete outlines changed. Restore them or start a new transfer from Revit.');
  }
  const seen = new Set();
  const changes = [];
  edited.reinforcement.forEach(({ x, y, size }, i) => {
    const sourceIndex = indices[i];
    const bar = { x, y, size: size.barNumber };
    if (sourceIndex !== undefined) {
      const before = original.reinforcement[sourceIndex];
      if (!before || seen.has(sourceIndex)) throw Error('Ambiguous bar identity. Resend the section from Revit.');
      seen.add(sourceIndex);
      if (before.size.barNumber === bar.size && Math.hypot(x - before.x, y - before.y) < 0.001) return;
      if (version !== 2) throw Error('Install connector 1.2 or later and resend the section to update existing details. This connection accepts new bars only.');
      bar.sourceIndex = sourceIndex;
    }
    if (!original.concreteShapes.some(shape => containsCenter(shape, bar))) {
      throw Error('Move the bar at (' + x + ', ' + y + ') inside the original concrete.');
    }
    changes.push(bar);
  });
  if (seen.size !== original.reinforcement.length) {
    throw Error('Deleting imported bars is unsupported. Restore the original details or resend from Revit.');
  }
  if (!changes.length) throw Error('Add, move or resize a bar first.');
  return changes;
}

export async function initializeRevit({ ready, requestImport, getDesignModel, serialize, showNotice, showDiagnostics }) {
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
      getDesignModel().reinforcement.forEach((mesh, i) => { mesh.revitIndex = i; });
      document.getElementById('rebar_mat').value = 'fy60ksi';
      const firstConcrete = project.concreteShapes[0].materialId;
      document.getElementById('concrete_mat').value = firstConcrete;
      const dropdown = document.getElementById('materialDropdown');
      dropdown.value = firstConcrete;
      dropdown.dispatchEvent(new Event('change'));
      if (sent) {
        showNotice('Bars already sent. Choose Receive bars in Revit.');
        return;
      }
      button.hidden = false;
      button.onclick = async () => {
        button.disabled = true;
        try {
          const indices = getDesignModel().reinforcement.map(mesh => mesh.revitIndex);
          const bars = returnedBars(baseline, serialize(), indices, section.version);
          const updates = bars.filter(b => b.sourceIndex !== undefined).length;
          if (!window.confirm('Send changes to Revit? New bars: ' + (bars.length - updates) +
            '. Updated details: ' + updates + '. Only centers and sizes are sent. ' +
            'Choose Receive bars in the original plan to review. Only one batch can be sent per transfer.')) return;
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
