import { arrayCenters } from './rebarArrays.js';
import { defaultMaterials } from './materials.js';
import { rebarDia } from './rebarProperties.js';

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
  <p role="status"></p>
  <div class="draw-row">
    <button type="button" data-ungroup title="Keep these bars and edit them individually">Ungroup</button>
    <button type="submit" data-apply>Apply array</button>
  </div>`;

export function showArrayEditors(bars, { scene, replace, ungroup }) {
  let container = document.getElementById('arrayEditors');
  if (!container) {
    container = document.createElement('div');
    container.id = 'arrayEditors';
    document.querySelector('#userSelection > div').after(container);
  }
  container.replaceChildren();
  const groups = new Map();
  for (const bar of bars) {
    if (!bar.arraySpec) continue;
    if (!groups.has(bar.arraySpec)) groups.set(bar.arraySpec, []);
    groups.get(bar.arraySpec).push(bar);
  }
  for (const [spec, members] of groups) {
    const form = document.createElement('form');
    form.className = 'draw-panel array-editor';
    form.innerHTML = template;
    const find = selector => form.querySelector(selector);
    const line = spec.mode === 'line';
    const { layout, spacing, vertical, size, material } = form.elements;
    find('strong').textContent = line ? 'Line array' : 'Rectangle array';
    find('header span').textContent = members.length + (members.length === 1 ? ' bar' : ' bars');
    find('[data-layout]').hidden = find('[data-vertical]').hidden = line;
    find('[data-pitch]').textContent = line ? 'Spacing (in)' : 'Max X (in)';
    layout.value = spec.mode;
    spacing.value = spec.spacing;
    vertical.value = spec.vertical ?? '';
    vertical.required = !line;
    for (const n of Object.keys(rebarDia)) size.add(new Option('#' + n, n));
    for (const item of defaultMaterials) material.add(new Option(item.name, item.name));
    size.value = members[0].rebarSize;
    material.value = members[0].materialData.name;
    const status = find('[role="status"]');
    const apply = find('[data-apply]');
    apply.disabled = true;
    function read() {
      const next = { ...spec, spacing: spacing.valueAsNumber };
      if (!line) {
        next.mode = layout.value;
        next.vertical = vertical.valueAsNumber;
      }
      const changed = next.mode !== spec.mode || next.spacing !== spec.spacing || next.vertical !== spec.vertical;
      const { points, skipped } = changed
        ? arrayCenters(next, scene.children.filter(obj => obj.isRebar && obj.arraySpec !== spec))
        : { points: members.map(bar => {
            const [x, y] = bar.geometry.attributes.position.array;
            return { x, y };
          }), skipped: 0 };
      const selectedMaterial = defaultMaterials.find(m => m.name === material.value);
      if (!selectedMaterial || !rebarDia[size.value]) throw new Error('Choose a bar size and material.');
      return { next, points, skipped, size: Number(size.value), material: selectedMaterial };
    }
    const warn = error => {
      status.textContent = error.message;
      status.classList.add('draw-error');
      apply.disabled = true;
    };
    form.addEventListener('input', () => {
      try {
        const { points, skipped } = read();
        status.textContent = points.length + ' bars after applying' + (skipped ? ' / ' + skipped + ' occupied centers skipped' : '');
        status.classList.remove('draw-error');
        apply.disabled = false;
      } catch (error) { warn(error); }
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      try { replace(members, read()); } catch (error) { warn(error); }
    });
    find('[data-ungroup]').addEventListener('click', () => ungroup(members));
    container.append(form);
  }
}
