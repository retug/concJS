import { arrayCenters, centerPath } from './rebarArrays.js';
import { defaultMaterials } from './materials.js';
import { rebarDia } from './rebarProperties.js';

export const coverControls = `
  <div class="draw-row cover-row">
    <label>Clear cover (in)<input name="cover" type="number" min="0" step="any" value="0" required></label>
    <label>Measure to<select name="reference">
      <option value="center">Center of bar</option>
      <option value="outside">Outside face</option>
      <option value="inside">Inside face</option>
    </select></label>
  </div>
  <label data-side>Offset side<select name="side">
    <option value="left">Left of line</option><option value="right">Right of line</option>
  </select></label>`;

export function readCover(root, line) {
  return {
    cover: root.querySelector('[name=cover]').valueAsNumber,
    reference: root.querySelector('[name=reference]').value,
    ...(line ? { side: root.querySelector('[name=side]').value } : {})
  };
}

const template = `
  <header><strong></strong><span></span></header>
  <label data-layout>Layout<select name="layout">
    <option value="perimeter">Perimeter</option><option value="grid">Filled grid</option>
  </select></label>
  <div class="draw-row">
    <label><span data-pitch></span><input name="spacing" type="number" min="0.001" step="any" required></label>
    <label data-vertical>Max Y (in)<input name="vertical" type="number" min="0.001" step="any"></label>
  </div>
  <div class="draw-row">
    <label>Bar size<select name="size"></select></label>
    <label>Bar material<select name="material"></select></label>
  </div>
  ${coverControls}
  <label class="draw-snap"><input type="checkbox" name="snap"> Snap grips to 1 in</label>
  <p data-guide></p>
  <p role="status"></p>
  <div class="draw-row">
    <button type="button" data-ungroup title="Keep these bars and edit them individually">Ungroup</button>
  </div>`;

export function showArrayEditors(bars, { scene, replace, ungroup }) {
  let container = document.getElementById('arrayEditors');
  if (!container) {
    container = document.createElement('div');
    container.id = 'arrayEditors';
    document.querySelector('#selection-actions').after(container);
  }
  container.replaceChildren();
  const groups = new Map();
  for (const bar of bars) {
    if (!bar.arraySpec) continue;
    if (!groups.has(bar.arraySpec)) groups.set(bar.arraySpec, []);
    groups.get(bar.arraySpec).push(bar);
  }
  const editors = [];
  for (const [spec, members] of groups) {
    const form = document.createElement('form');
    form.className = 'draw-panel array-editor';
    form.innerHTML = template;
    const find = selector => form.querySelector(selector);
    const line = spec.mode === 'line', rounded = spec.mode === 'rounded';
    const { layout, spacing, vertical, size, material, cover, reference, side, snap } = form.elements;
    find('strong').textContent = line ? 'Line array' : rounded ? 'Rounded array' : 'Rectangle array';
    find('[data-layout]').hidden = find('[data-vertical]').hidden = line || rounded;
    find('[data-side]').hidden = !line;
    find('[data-pitch]').textContent = line ? 'Spacing (in)' : rounded ? 'Max pitch (in)' : 'Max X (in)';
    find('[data-guide]').textContent = line
      ? 'Drag either end of the dashed line. Side follows the drawing direction.'
      : 'Drag any corner of the dashed outline. Cover is measured inward from each edge.';
    layout.value = spec.mode;
    spacing.value = spec.spacing;
    vertical.value = spec.vertical ?? '';
    vertical.required = !line && !rounded;
    cover.value = spec.cover ?? 0;
    reference.value = spec.reference ?? 'center';
    side.value = spec.side ?? 'left';
    snap.checked = document.getElementById('draw-snap').checked;
    for (const n of Object.keys(rebarDia)) size.add(new Option('#' + n, n));
    for (const item of defaultMaterials) material.add(new Option(item.name, item.name));
    size.value = members[0].rebarSize;
    material.value = members[0].materialData.name;
    const status = find('[role="status"]');
    const updateCount = () => {
      find('header span').textContent = members.length + (members.length === 1 ? ' bar' : ' bars');
    };
    updateCount();

    function read(bounds) {
      const next = { ...bounds, ...readCover(form, line), spacing: spacing.valueAsNumber };
      if (!line && !rounded) {
        next.mode = layout.value;
        next.vertical = vertical.valueAsNumber;
      }
      const selectedMaterial = defaultMaterials.find(m => m.name === material.value);
      if (!selectedMaterial || !rebarDia[size.value]) throw new Error('Choose a bar size and material.');
      // A material-only change must not fill previously skipped locations.
      const oldPath = centerPath(spec, members[0].rebarSize);
      const changed = next.mode !== spec.mode || next.spacing !== spec.spacing || next.vertical !== spec.vertical
        || centerPath(next, size.value).some((p, i) => p.x !== oldPath[i].x || p.y !== oldPath[i].y);
      const { points, skipped } = changed
        ? arrayCenters(next, scene.children.filter(obj => obj.isRebar && obj.arraySpec !== spec), size.value)
        : { points: members.map(bar => {
            const [x, y] = bar.geometry.attributes.position.array;
            return { x, y };
          }), skipped: 0 };
      return { next, points, skipped, size: Number(size.value), material: selectedMaterial };
    }

    function commit(bounds = spec) {
      try {
        const change = read(bounds);
        // Keep the focused input and the group's identity across live edits.
        const replacement = replace(members, { ...change, spec });
        Object.assign(spec, change.next);
        members.splice(0, members.length, ...replacement);
        updateCount();
        status.classList.remove('draw-error');
        status.textContent = change.skipped ? change.skipped + ' occupied centers skipped.' : '';
        document.dispatchEvent(new Event('arrays:refresh'));
        return true;
      } catch (error) {
        status.textContent = error.message;
        status.classList.add('draw-error');
        return false;
      }
    }

    form.addEventListener('input', event => {
      if (event.target !== snap) commit();
    });
    form.addEventListener('submit', event => event.preventDefault());
    find('[data-ungroup]').addEventListener('click', () => ungroup(members));
    editors.push({ spec, read, commit, snap });
    container.append(form);
  }
  document.dispatchEvent(new CustomEvent('arrays:selection', { detail: editors }));
}
