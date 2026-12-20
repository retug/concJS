import * as THREE from 'three';
import { offsetArray } from './rebarArrays.js';
import { ConcShape } from './concShape.js';

// Translate the original curves, including imported ellipses and openings.
// Sampling is only used for the dashed preview.
function translatedShape(source, x, y) {
  const outline = source.clone();
  const shift = new THREE.Vector2(x, y);
  for (const path of [outline, ...outline.holes]) {
    for (const curve of path.curves) {
      if (curve.isEllipseCurve) {
        curve.aX += x;
        curve.aY += y;
      } else if (curve.isLineCurve) {
        curve.v1.add(shift);
        curve.v2.add(shift);
      } else throw new Error('This curve type cannot be translated.');
    }
    path.currentPoint.add(shift);
    path.updateArcLengths();
  }
  return outline;
}

export function movePoint(object, x, y) {
  const geometry = object.geometry;
  geometry.attributes.position.setXYZ(0, x, y, 0);
  geometry.attributes.position.needsUpdate = true;
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
}

export function selection(tools) {
  return {
    shapes: tools.getAllSelectedConcShape(), points: tools.getAllSelectedPnts(),
    bars: tools.getAllSelectedRebar()
  };
}

export function setupCAD({ canvas, scene, tools, getSprite, selectBars, project, position, controls }) {
  const form = document.createElement('form');
  form.id = 'cad-command';
  form.hidden = true;
  form.innerHTML = `<div><strong></strong><label><input name="snap" type="checkbox" checked> Snap 1″</label>
    <button type="button" data-cancel>Cancel</button></div>
    <div><label>ΔX (in)<input type="number" step="any" name="dx" required></label>
    <label>ΔY (in)<input type="number" step="any" name="dy" required></label>
    <button type="submit"></button></div><output aria-live="polite"></output>`;
  const ghost = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  ghost.classList.add('draw-preview', 'cad-preview');
  canvas.after(ghost, form);
  const { dx, dy, snap } = form.elements;
  const status = form.querySelector('output');
  const button = form.querySelector('[type=submit]');
  let items, outlines, origin, pointer;
  function close() {
    items = origin = pointer = outlines = null;
    form.hidden = true;
    ghost.replaceChildren();
    delete document.body.dataset.cad;
  }
  function preview() {
    if (!items) return;
    const x = dx.valueAsNumber, y = dy.valueAsNumber;
    const valid = Number.isFinite(x) && Number.isFinite(y) && (x !== 0 || y !== 0);
    button.disabled = !valid;
    ghost.replaceChildren();
    if (!valid) return;
    const xy = p => project({ x: p.x + x, y: p.y + y });
    const paths = outlines.flat().map(ring => '<polygon points="' + ring.map(p => {
      const v = xy(p);
      return v.x + ',' + v.y;
    }).join(' ') + '"/>');
    for (const object of [...items.bars, ...items.points]) {
      const [x, y] = object.geometry.attributes.position.array;
      const p = xy({ x, y });
      paths.push(`<circle cx="${p.x}" cy="${p.y}" r="3"/>`);
    }
    ghost.innerHTML = paths.join('');
  }
  function start(command) {
    if (document.body.dataset.drawing || document.body.dataset.workspaceMode === 'analysis') return;
    close();
    const current = selection(tools);
    if (!current.shapes.length && !current.points.length && !current.bars.length) return;
    // Collapse first. A click outside the floating command closes an active preview.
    const mobile = document.body.hasAttribute('data-compact');
    if (mobile) document.getElementById('collapseInspector').click();
    outlines = current.shapes.map(s => [s.baseshape, ...s.baseshape.holes].map(path => path.getPoints()));
    items = current;
    form.hidden = false;
    document.body.dataset.cad = command;
    form.querySelector('strong').textContent = command + ' selection';
    button.textContent = command;
    dx.value = dy.value = 0;
    status.textContent = 'Drag on the canvas, pick two points or enter offsets.';
    preview();
    if (!mobile) dx.select();
  }

  function commit() {
    if (!items || button.disabled) return;
    const x = dx.valueAsNumber, y = dy.valueAsNumber;
    const copy = button.textContent === 'Copy';
    let translated;
    try { translated = items.shapes.map(shape => translatedShape(shape.baseshape, x, y)); } catch (error) {
      status.textContent = error.message;
      return;
    }
    const selected = [];
    items.shapes.forEach((shape, i) => {
      const path = translated[i];
      if (copy) {
        shape = new ConcShape(path, shape.material, [], { priority: shape.priority });
        shape.generateMesh();
        scene.add(shape.mesh);
      } else {
        shape.baseshape = path;
        const old = shape.mesh.geometry;
        shape.mesh.geometry = new THREE.ShapeGeometry(path);
        old.dispose();
        shape.basePolyXY = [];
        shape.holesPolyXY = [];
        shape.resetAnalysisResults();
      }
      shape.holes = [...path.holes];
      shape.basePoints = path.getPoints();
      selected.push(shape.mesh);
    });
    const specs = new Map();
    for (const source of [...items.points, ...items.bars]) {
      const [a, b] = source.geometry.attributes.position.array;
      let object = source;
      if (!copy) movePoint(source, a + x, b + y);
      else if (source.isRebar) {
        object = tools.addRebar(a + x, b + y, source.rebarSize, scene, getSprite(), {
          material: source.materialData, diameter: source.rebarDiameter, area: source.rebarArea
        });
      } else {
        object = new THREE.Points(source.geometry.clone(), source.material.clone());
        movePoint(object, a + x, b + y);
        scene.add(object);
      }
      if (source.arraySpec) {
        const key = source.arraySpec;
        if (!specs.has(key)) specs.set(key, offsetArray(key, x, y));
        object.arraySpec = specs.get(key);
      }
      selected.push(object);
    }
    close();
    selectBars(selected);
  }
  function track(event) {
    if (!items || event.button > 0) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    if (event.type === 'pointercancel' || !event.isPrimary) {
      origin = pointer = null;
      return;
    }
    const p = position(event, false);
    if (!p) return;
    if (event.type === 'pointerdown') {
      canvas.setPointerCapture(event.pointerId);
      pointer = { id: event.pointerId, second: !!origin, x: event.clientX, y: event.clientY };
      origin ??= p;
      status.textContent = 'Pick the destination or adjust the offsets.';
    }
    if (!origin || (pointer && pointer.id !== event.pointerId)) return;
    const round = v => snap.checked && !event.altKey ? Math.round(v) : +v.toFixed(5);
    dx.value = round(p.x - origin.x);
    dy.value = round(p.y - origin.y);
    preview();
    if (event.type === 'pointerup' && pointer) {
      const done = pointer.second || Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 4;
      pointer = null;
      if (done) commit();
    }
  }
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) canvas.addEventListener(type, track, true);
  form.addEventListener('input', () => { origin = pointer = null; preview(); });
  form.addEventListener('submit', event => { event.preventDefault(); commit(); });
  form.querySelector('[data-cancel]').onclick = close;
  document.getElementById('moveBtn').onclick = () => start('Move');
  document.getElementById('replicateBtn').onclick = () => start('Copy');
  controls.addEventListener('change', preview);
  new ResizeObserver(preview).observe(canvas);
  document.addEventListener('click', event => {
    if (items && !form.contains(event.target) && event.target !== canvas) close();
  }, true);
  document.addEventListener('polygons:selection', close);
  let last = '', when = 0;
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') close();
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey ||
        event.target.matches('input,select,textarea,[contenteditable]') || document.querySelector('dialog[open], .modal:not(.hidden)')) return;
    const key = event.key.toLowerCase();
    if (performance.now() - when < 650) {
      if (last + key === 'cc') start('Copy');
      if (last + key === 'mv') start('Move');
    }
    last = key;
    when = performance.now();
  });
}
