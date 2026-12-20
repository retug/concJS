import { setupCAD } from './CADfunctions.js';
import { setupSelectionTools } from './selectionTools.js';
import * as THREE from 'three';
import { arrayPoints, referenceCorners } from './rebarArrays.js';
import { coverControls, readCover } from './arrayInspector.js';
import { setupArrayGrips } from './arrayGrips.js';
import { applyPolygon, readPolygon, skipExisting } from './drawingGeometry.js';
import './drawingTools.css';

const markup = `
  <div class="draw-row draw-tools">
    <button type="button" data-tool="line" title="Linear rebar array">
      <svg viewBox="0 0 28 18"><path d="M4 14L24 4"/><circle cx="4" cy="14" r="2.5"/><circle cx="14" cy="9" r="2.5"/><circle cx="24" cy="4" r="2.5"/></svg>Line array</button>
    <button type="button" data-tool="rectangle" title="Rectangular rebar array">
      <svg viewBox="0 0 28 18"><path d="M4 4H24V14H4Z"/><circle cx="4" cy="4" r="2"/><circle cx="14" cy="4" r="2"/><circle cx="24" cy="4" r="2"/><circle cx="4" cy="14" r="2"/><circle cx="14" cy="14" r="2"/><circle cx="24" cy="14" r="2"/></svg>Rectangle</button>
    <button type="button" data-tool="polygon" title="Edit polygon vertices">
      <svg viewBox="0 0 28 18"><path d="M4 14L9 4L24 7V14Z"/><rect x="2" y="12" width="4" height="4"/><rect x="7" y="2" width="4" height="4"/><rect x="22" y="5" width="4" height="4"/><rect x="22" y="12" width="4" height="4"/></svg>Vertices</button>
  </div>
  <div class="draw-panel" hidden>
    <div id="array-controls">
      <label id="array-layout">Layout<select id="array-kind"><option value="perimeter">Perimeter</option><option value="grid">Filled grid</option></select></label>
      <div class="draw-row">
        <label><span id="pitch-label">Spacing (in)</span><input id="pitch-x" type="number" min="0.001" step="any" value="6"></label>
        <label id="pitch-y-label">Max Y (in)<input id="pitch-y" type="number" min="0.001" step="any" value="6"></label>
      </div>
      <label>Bar material<select id="array-material"></select></label>
      ${coverControls}
    </div>
    <div id="polygon-controls">
      <label>Polygon<select id="polygon-picker"></select></label>
      <div class="draw-row">
        <label>Vertex X (in)<input id="vertex-x" type="number" step="any"></label>
        <label>Vertex Y (in)<input id="vertex-y" type="number" step="any"></label>
      </div>
      <div class="draw-row"><button type="button" id="set-vertex">Set point</button><button type="button" id="remove-vertex">Remove point</button></div>
    </div>
    <label class="draw-snap"><input id="draw-snap" type="checkbox" checked> Snap to 1 in</label>
    <p id="draw-help"></p>
    <p id="draw-status" role="status"></p>
    <div class="draw-row"><button type="button" id="draw-close">Cancel</button><button type="button" id="draw-apply">Apply polygon</button></div>
  </div>`;

export function setupDrawingTools({ canvas, scene, controls, getCamera, getDesignModel, getSprite, tools, selectBars }) {
  const root = document.getElementById('userBtns');
  root.insertAdjacentHTML('beforeend', markup);
  const el = id => document.getElementById(id);
  const buttons = root.querySelectorAll('[data-tool]');
  const panel = root.querySelector('.draw-panel');
  const picker = el('polygon-picker');
  const status = el('draw-status');
  const overlay = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  overlay.classList.add('draw-preview');
  overlay.setAttribute('aria-hidden', 'true');
  canvas.after(overlay);
  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  let mode, start, end, gesture, shape, rings, selected, dirty;
  const editing = () => mode === 'polygon';
  const message = (text = '', error = false) => {
    status.textContent = text;
    status.classList.toggle('draw-error', error);
  };

  function project(p) {
    const v = new THREE.Vector3(p.x, p.y, 0).project(getCamera());
    return { x: (1 + v.x) * canvas.clientWidth / 2, y: (1 - v.y) * canvas.clientHeight / 2 };
  }

  const context = { canvas, controls, project, position, scene, getSprite, tools, selectBars };
  setupArrayGrips(context);
  setupCAD(context);
  setupSelectionTools(context);

  function position(event, snapEnabled = el('draw-snap').checked) {
    const rect = canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    ray.setFromCamera(new THREE.Vector2(x * 2 - 1, 1 - y * 2), getCamera());
    const p = ray.ray.intersectPlane(plane, new THREE.Vector3());
    if (!p) return null;
    const snap = snapEnabled && !event.altKey ? Math.round : value => value;
    return { x: snap(p.x), y: snap(p.y) };
  }

  function close() {
    mode = start = end = gesture = shape = rings = selected = null;
    dirty = false;
    delete document.body.dataset.drawing;
    panel.hidden = true;
    canvas.style.cursor = '';
    overlay.replaceChildren();
    buttons.forEach(button => button.setAttribute('aria-pressed', 'false'));
  }

  function chooseShape(index) {
    shape = getDesignModel().concreteShapes[index];
    picker.selectedIndex = index;
    rings = null;
    selected = null;
    message();
    try {
      if (shape) rings = readPolygon(shape);
      else message('Add a polygon first.', true);
    } catch (error) {
      message(error.message, true);
    }
    refreshVertices();
  }

  function open(next) {
    if (dirty) return message('Apply or cancel your polygon edits first.', true);
    const toggle = mode === next;
    close();
    if (toggle) return;
    mode = next;
    document.body.dataset.drawing = mode;
    panel.hidden = false;
    canvas.style.cursor = 'crosshair';
    buttons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.tool === mode)));
    const rect = mode === 'rectangle';
    el('array-controls').hidden = editing();
    el('polygon-controls').hidden = el('draw-apply').hidden = !editing();
    el('array-layout').hidden = el('pitch-y-label').hidden = !rect;
    panel.querySelector('[data-side]').hidden = rect;
    el('pitch-label').textContent = rect ? 'Max X (in)' : 'Spacing (in)';
    el('draw-close').textContent = editing() ? 'Cancel' : 'Done';
    message();
    if (editing()) {
      el('draw-help').textContent = 'Drag a vertex or click + to insert one. Select a point to edit or delete it. Esc cancels.';
      if (new URLSearchParams(location.search).has('revit')) {
        el('draw-help').textContent += ' Changed outlines prevent sending bars back to Revit.';
      }
      const shapes = getDesignModel().concreteShapes;
      picker.replaceChildren(...shapes.map((s, i) => new Option((i + 1) + ' / ' + s.material.name, i)));
      chooseShape(Math.max(0, shapes.indexOf(tools.getAllSelectedConcShape()[0])));
    } else {
      const material = el('rebar_mat');
      el('array-material').replaceChildren(...Array.from(material.options, option => option.cloneNode(true)));
      el('array-material').value = material.value;
      el('draw-help').textContent = rect
        ? 'Pick opposite corners. Cover runs inward. Bars fit evenly within each spacing limit.'
        : 'Pick two ends. Left and right follow the drawing direction. Bars stop at the last full spacing.';
    }
    panel.scrollIntoView({ block: 'nearest' });
  }

  function currentArray() {
    return {
      mode: mode === 'line' ? 'line' : el('array-kind').value, start, end,
      spacing: el('pitch-x').valueAsNumber,
      ...readCover(panel, mode === 'line'),
      ...(mode === 'line' ? {} : { vertical: el('pitch-y').valueAsNumber })
    };
  }

  function place() {
    try {
      const spec = currentArray();
      const size = el('rebar_Vals').value;
      const all = arrayPoints(spec, size);
      const fresh = skipExisting(all, getDesignModel().reinforcement);
      if (!getSprite()) throw new Error('Wait for the bar texture to load.');
      el('rebar_mat').value = el('array-material').value;
      const batch = fresh.map(p => tools.addRebar(p.x, p.y, size, scene, getSprite(), { addToScene: false }));
      if (batch.some(bar => !bar)) throw new Error('Choose a valid bar size and material.');
      if (!batch.length) throw new Error('All centers are occupied. Choose a different location.');
      for (const bar of batch) {
        bar.arraySpec = spec;
        scene.add(bar);
      }
      close();
      selectBars(batch);
      const skipped = all.length - batch.length;
      if (skipped) el('arrayEditors').querySelector('[role="status"]').textContent = skipped + ' occupied centers skipped.';
    } catch (error) {
      message(error.message, true);
    }
    start = end = null;
    draw();
  }

  function handles() {
    const vertices = [], midpoints = [];
    rings?.forEach((ring, r) => ring.forEach((p, i) => {
      vertices.push({ r, i, p });
      const q = ring[(i + 1) % ring.length];
      midpoints.push({ r, i: i + 1, insert: true, p: { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 } });
    }));
    return vertices.concat(midpoints);
  }

  function draw() {
    if (!mode) return;
    const xy = p => {
      const { x, y } = project(p);
      return x + ',' + y;
    };
    let svg = '';
    if (editing() && rings) {
      svg = rings.map(r => '<polygon points="' + r.map(xy).join(' ') + '"/>').join('');
      for (const h of handles()) {
        const active = !h.insert && selected?.r === h.r && selected.i === h.i;
        svg += '<g transform="translate(' + xy(h.p) + ')">' + (h.insert
          ? '<circle r="7" fill="white"/><path d="M-4 0H4M0 -4V4"/>'
          : '<circle r="6" fill="' + (active ? '#ff8c69' : 'white') + '"/>') + '</g>';
      }
    } else if (start && end) {
      const spec = currentArray();
      const corners = referenceCorners(spec);
      if (spec.mode !== 'line') corners.push(start);
      svg = '<polyline points="' + corners.map(xy).join(' ') + '"/>';
      try {
        const bars = arrayPoints(spec, el('rebar_Vals').value);
        svg += bars.map(p => '<circle transform="translate(' + xy(p) + ')" r="4" fill="#ff8c69"/>').join('');
        message(bars.length + ' centers / end (' + +end.x.toFixed(3) + ', ' + +end.y.toFixed(3) + ') in');
      } catch (error) {
        message(error.message, true);
      }
    }
    overlay.innerHTML = svg;
  }

  function refreshVertices() {
    const ring = selected && rings[selected.r];
    const p = ring && ring[selected.i];
    picker.disabled = dirty || !picker.options.length;
    el('vertex-x').value = p ? p.x : '';
    el('vertex-y').value = p ? p.y : '';
    el('vertex-x').disabled = el('vertex-y').disabled = el('set-vertex').disabled = !p;
    el('remove-vertex').disabled = !p || ring.length <= 3;
    el('draw-apply').disabled = !dirty;
    draw();
  }

  function changeVertex(p) {
    if (!selected || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return message('Enter both coordinates.', true);
    rings[selected.r][selected.i] = p;
    dirty = true;
    message();
    refreshVertices();
  }

  function removeVertex() {
    if (!selected || el('remove-vertex').disabled) return;
    rings[selected.r].splice(selected.i, 1);
    selected = null;
    dirty = true;
    message();
    refreshVertices();
  }

  function pick(event) {
    const box = canvas.getBoundingClientRect();
    let nearest, radius = event.pointerType === 'touch' ? 16 : 10;
    for (const h of handles()) {
      const { x, y } = project(h.p);
      const d = Math.hypot(x + box.left - event.clientX, y + box.top - event.clientY);
      if (d < radius) {
        nearest = h;
        radius = d;
      }
    }
    if (!nearest) {
      if (!dirty) {
        const shapes = getDesignModel().concreteShapes;
        const hit = ray.intersectObjects(shapes.map(s => s.mesh), false)[0];
        if (hit) chooseShape(shapes.indexOf(hit.object.userData.concShape));
      }
      return;
    }
    const { r, i, insert, p } = nearest;
    if (insert) {
      rings[r].splice(i, 0, p);
      dirty = true;
    }
    selected = { r, i };
    gesture.vertex = true;
    message();
    refreshVertices();
  }

  function pointer(event) {
    if (!mode) return;
    // A second finger must never start selection or complete an array.
    if (event.pointerType === 'touch' && !event.isPrimary) {
      event.stopImmediatePropagation();
      if (event.type === 'pointerdown') {
        gesture = start = end = null;
        message('Use one finger to draw.');
        draw();
      }
      return;
    }
    if (!event.isPrimary || (gesture && gesture.id !== event.pointerId)) return;
    const down = event.type === 'pointerdown', up = event.type === 'pointerup';
    if (down && event.button !== 0) return;
    if (!down && !gesture && (event.buttons || up)) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    if (event.type === 'pointercancel') {
      gesture = start = end = null;
      return draw();
    }
    if (!gesture && !start && !down) return;
    const p = position(event);
    if (!p) return;
    if (down) {
      canvas.setPointerCapture(event.pointerId);
      gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, second: Boolean(start) };
      if (editing()) return pick(event);
      if (!start) start = p;
    }
    const moved = gesture && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > (event.pointerType === 'touch' ? 8 : 3);
    if (editing()) {
      if (gesture?.vertex && moved) changeVertex(p);
    } else {
      end = p;
      if (up && (moved || gesture.second)) place();
      else if (up || down) message('Pick the second point.');
      else draw();
    }
    if (up) gesture = null;
  }

  for (const name of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
    canvas.addEventListener(name, pointer, true);
  }
  buttons.forEach(button => button.addEventListener('click', () => open(button.dataset.tool)));
  picker.addEventListener('change', () => chooseShape(picker.selectedIndex));
  el('array-controls').addEventListener('input', draw);
  el('rebar_Vals').addEventListener('change', draw);
  el('draw-close').addEventListener('click', close);
  el('set-vertex').addEventListener('click', () => changeVertex({
    x: el('vertex-x').valueAsNumber, y: el('vertex-y').valueAsNumber
  }));
  el('remove-vertex').addEventListener('click', removeVertex);
  el('draw-apply').addEventListener('click', () => {
    try {
      applyPolygon(shape, rings);
      document.dispatchEvent(new Event('arrays:refresh'));
      close();
    } catch (error) {
      message(error.message, true);
    }
  });
  document.addEventListener('keydown', event => {
    if (!mode) return;
    if (event.key === 'Escape') close();
    if (event.key === 'Delete' && !event.target.matches('input, textarea')) removeVertex();
    if (['Escape', 'Delete', 'c', 'v', 'm'].includes(event.key)) event.stopPropagation();
  }, true);
  document.addEventListener('click', event => {
    if (!mode || !event.target.closest('#sendToRevit, #saveProjectButton, #generatePMM-button, #addShapestoScene, #addPointBtn, #addPolyBtn, #addHoleBtn, #addRebarBtn, #moveBtn, #replicateBtn, #phoneDelete, #selection-actions button, [data-inspector-tab]')) return;
    if (dirty) {
      event.stopImmediatePropagation();
      message('Apply or cancel your polygon edits first.', true);
      panel.scrollIntoView({ block: 'nearest' });
    } else close();
  }, true);
  controls.addEventListener('change', draw);
  new ResizeObserver(draw).observe(canvas);
  return { close, active: () => Boolean(mode) };
}
