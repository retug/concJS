import { defaultMaterials } from './materials.js';
import { rebarDia } from './rebarProperties.js';
import { arrayPoints, offsetArray } from './rebarArrays.js';
import { defaultPriorityForMaterial } from './sectionMeshing.js';
import { movePoint, selection } from './CADfunctions.js';
import './selectionTools.css';

const kind = object => object.isMesh ? 'Polygon' : !object.isRebar ? 'Point'
  : !object.arraySpec ? 'Individual bar' : object.arraySpec.mode === 'line' ? 'Line array'
  : object.arraySpec.mode === 'rounded' ? 'Rounded array' : 'Rectangle array';
const materialOf = object => (object.materialData ?? object.userData.concShape?.material)?.name;
const center = item => {
  const [x, y] = item.geometry.attributes.position.array;
  return { x, y };
};

export function setupSelectionTools({ scene, tools, getSprite, selectBars }) {
  const pane = document.createElement('section');
  pane.id = 'selection-actions';
  pane.innerHTML = `<div class="draw-row">
    <button type="button" data-toggle="filter" aria-expanded="false">Filter</button>
    <button type="button" data-toggle="bulk" aria-expanded="false">Apply to all</button></div>
    <label class="draw-snap"><input type="checkbox" id="vertexSnap" checked> Snap vertices to 1 in</label>
    <small hidden>Editing an outline prevents sending this section back to Revit.</small>
    <form class="draw-panel" hidden id="filter">
      <label>Keep selected<select name="kind"></select></label>
      <label>Bar size<select name="size"></select></label>
      <label>Material<select name="mat"></select></label>
      <button type="submit">Keep matches</button>
    </form>
    <form class="draw-panel" hidden id="bulk">
      <label>Apply to<select name="target"></select></label>
      <label>Property<select name="field"></select></label>
      <label>Value<select name="choice"></select><input name="amount" type="number" step="any"></label>
      <button type="submit">Apply</button><p role="status"></p>
    </form>`;
  document.querySelector('#userSelection > div').after(pane);
  const filter = pane.querySelector('#filter'), bulk = pane.querySelector('#bulk');
  const { target, field, choice, amount } = bulk.elements;
  const { kind: type, size, mat } = filter.elements;
  const buttons = pane.querySelectorAll('[data-toggle]');
  const options = (select, list) => select.replaceChildren(...list.map(([id, label]) => new Option(label, id)));
  const objects = () => {
    const { shapes, points, bars } = selection(tools);
    return [...bars, ...points, ...shapes.map(s => s.mesh)];
  };
  function show(id) {
    filter.hidden = id !== 'filter';
    bulk.hidden = id !== 'bulk';
    for (const btn of buttons) btn.setAttribute('aria-expanded', String(btn.dataset.toggle === id));
  }
  function refresh() {
    const { shapes, bars, points } = selection(tools);
    const empty = !shapes.length && !bars.length && !points.length;
    pane.hidden = empty;
    for (const id of ['moveBtn', 'replicateBtn', 'phoneDelete', 'quickDelete']) {
      const button = document.getElementById(id);
      if (button) button.disabled = empty;
    }
    pane.querySelector('.draw-snap').hidden = !shapes.length;
    pane.querySelector('small').hidden = !shapes.length || !new URLSearchParams(location.search).has('revit');
    show();
  }
  function populateFilter() {
    const items = objects();
    for (const [select, get, title] of [[type, kind, 'All objects'], [size, b => b.isRebar && '#' + b.rebarSize, 'Any size'],
      [mat, materialOf, 'Any material']]) {
      const values = [...new Set(items.map(get).filter(Boolean))];
      options(select, [['', title], ...values.map(value => [value, value])]);
      select.parentElement.hidden = values.length === 0;
    }
    matches();
  }
  function matches() {
    const result = objects().filter(b => (!type.value || kind(b) === type.value)
      && (!size.value || (b.isRebar && '#' + b.rebarSize === size.value))
      && (!mat.value || materialOf(b) === mat.value));
    filter.querySelector('button').textContent = 'Keep ' + result.length + ' of ' + objects().length;
    filter.querySelector('button').disabled = !result.length;
    return result;
  }
  filter.onchange = matches;
  filter.onsubmit = event => {
    event.preventDefault();
    const items = matches();
    if (items.length) selectBars(items);
  };
  function populateBulk() {
    const { bars, points, shapes } = selection(tools);
    const groups = [['bars', 'Bars', bars], ['shapes', 'Polygons', shapes], ['points', 'Points', points]];
    options(target, groups.filter(([, , list]) => list.length).map(([key, name, list]) =>
      [key, name + ' (' + list.length + ')']));
    fields();
  }
  function fields() {
    const shapes = target.value === 'shapes', bars = target.value === 'bars';
    const grouped = bars && selection(tools).bars.some(b => b.arraySpec);
    options(field, [
      ...(bars ? [['size', 'Bar size']] : []),
      ...(bars || shapes ? [['material', 'Material']] : []),
      ...(shapes ? [['priority', 'Priority']] : [['dx', 'Offset X (in)'], ['dy', 'Offset Y (in)'],
        ...(grouped ? [] : [['x', 'Set X (in)'], ['y', 'Set Y (in)']])])
    ]);
    values();
  }
  function values() {
    const numeric = !['size', 'material'].includes(field.value);
    choice.hidden = numeric;
    amount.hidden = !numeric;
    amount.required = numeric;
    amount.value = '';
    if (!numeric) options(choice, field.value === 'size'
      ? Object.keys(rebarDia).map(n => [n, '#' + n]) : defaultMaterials.map(m => [m.name, m.name]));
    bulk.querySelector('p').textContent = '';
    bulk.querySelector('button').textContent = 'Apply to ' + selection(tools)[target.value].length + ' selected';
  }
  target.onchange = fields;
  field.onchange = values;
  for (const button of buttons) button.onclick = () => {
    const name = button.dataset.toggle;
    show(button.getAttribute('aria-expanded') === 'true' ? null : name);
    if (!filter.hidden) populateFilter();
    if (!bulk.hidden) populateBulk();
  };

  function modifyBars(bars, key, value) {
    const material = key === 'material' ? defaultMaterials.find(m => m.name === value) : null;
    const groups = new Map(), plans = [];
    for (const bar of bars) {
      const position = center(bar);
      if (bar.arraySpec) {
        if (!groups.has(bar.arraySpec)) groups.set(bar.arraySpec, []);
        groups.get(bar.arraySpec).push(bar);
      } else {
        if (key === 'x' || key === 'y') position[key] = value;
        if (key === 'dx' || key === 'dy') position[key[1]] += value;
        plans.push({ position, bar });
      }
    }
    for (const [spec, members] of groups) {
      const next = offsetArray(spec, key === 'dx' ? value : 0, key === 'dy' ? value : 0);
      const bar = members[0];
      const resize = key === 'size' && bar.rebarSize !== Number(value) && spec.reference && spec.reference !== 'center';
      if (resize) {
        // Changing diameter changes cover to a face. Don't silently fill intentionally vacant centers.
        const old = arrayPoints(spec, bar.rebarSize);
        const updated = arrayPoints(next, Number(value));
        if (members.length !== old.length || updated.length !== old.length)
          throw new Error('This changes array membership. Edit its size in the array card to review the new count.');
        updated.forEach(position => plans.push({ position, bar, spec: next }));
      } else {
        for (const member of members) {
          const position = center(member);
          if (key === 'dx' || key === 'dy') position[key[1]] += value;
          plans.push({ position, bar: member, spec: next });
        }
      }
    }
    const old = new Set(bars);
    const occupied = scene.children.filter(b => b.isRebar && !old.has(b)).map(center);
    for (const { position: p } of plans) {
      if (key !== 'material' && occupied.some(q => Math.hypot(q.x - p.x, q.y - p.y) < 0.001))
        throw new Error('This would overlap bars. Try an offset or narrow your selection.');
      occupied.push(p);
    }
    const replacements = plans.map(({ position, bar, spec }) => {
      const replacement = tools.addRebar(position.x, position.y, key === 'size' ? Number(value) : bar.rebarSize,
        scene, getSprite(), { material: material ?? bar.materialData, addToScene: false,
          ...(key === 'size' ? {} : { diameter: bar.rebarDiameter, area: bar.rebarArea }) });
      if (!replacement) throw new Error('Check bar size and material.');
      replacement.revitIndex = bar.revitIndex;
      if (spec) replacement.arraySpec = spec;
      return replacement;
    });
    for (const bar of bars) {
      scene.remove(bar);
      bar.geometry.dispose();
      bar.material.dispose();
    }
    for (const bar of replacements) scene.add(bar);
    return replacements;
  }
  bulk.onsubmit = event => {
    event.preventDefault();
    const key = field.value, value = choice.hidden ? amount.valueAsNumber : choice.value;
    if (choice.hidden && !Number.isFinite(value)) return;
    const { bars, shapes, points } = selection(tools);
    let selectedBars = bars;
    try {
      if (target.value === 'bars') selectedBars = modifyBars(bars, key, value);
      if (target.value === 'shapes') for (const shape of shapes) {
        if (key === 'priority') shape.priority = value;
        else {
          const auto = shape.priority === defaultPriorityForMaterial(shape.material);
          shape.material = defaultMaterials.find(m => m.name === value);
          if (auto) shape.priority = defaultPriorityForMaterial(shape.material);
        }
        Object.assign(shape.mesh.userData, { priority: shape.priority, material: shape.material });
        shape.resetAnalysisResults();
      }
      if (target.value === 'points') for (const point of points) {
        const p = center(point);
        if (key === 'dx' || key === 'dy') p[key[1]] += value;
        else p[key] = value;
        movePoint(point, p.x, p.y);
      }
      selectBars([...selectedBars, ...points, ...shapes.map(s => s.mesh)]);
    } catch (error) {
      bulk.querySelector('p').textContent = error.message;
    }
  };
  document.addEventListener('polygons:selection', refresh);
  document.addEventListener('arrays:refresh', refresh);
  refresh();
}
