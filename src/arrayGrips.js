import { moveGrip, referenceCorners } from './rebarArrays.js';

export function setupArrayGrips({ canvas, controls, project, position }) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('array-grips');
  svg.setAttribute('aria-label', 'Rebar array references');
  canvas.after(svg);
  const hint = document.createElement('output');
  hint.className = 'grip-hint';
  hint.hidden = true;
  svg.after(hint);
  let editors = [], drag = null;

  function render() {
    if (!editors.length) {
      if (svg.firstChild) svg.replaceChildren();
      return;
    }
    if (document.body.dataset.workspaceMode === 'analysis') return;
    const paths = [], handles = [];
    editors.forEach((editor, group) => {
      const active = drag?.editor === editor;
      const spec = active ? drag.next : editor.spec;
      const corners = referenceCorners(spec).map(project);
      const path = corners.map(p => p.x + ',' + p.y).join(' L');
      paths.push(`<path class="reference" d="M${path}${corners.length === 4 ? ' Z' : ''}"/>`);
      corners.forEach(({ x, y }, index) => {
        const label = corners.length === 4 ? 'Corner ' + (index + 1) : index ? 'End' : 'Start';
        handles.push(`<g transform="translate(${x},${y})" data-group="${group}" data-index="${index}">
          <title>${label} · Drag to resize</title>
          <circle class="grip-hit" r="11"/>
          <rect x="-5" y="-5" width="10" height="10" rx="2"/>
          <circle r="2" fill="#12677b"/>
        </g>`);
      });
      if (active && drag.preview) {
        for (const point of drag.preview.points) {
          const { x, y } = project(point);
          paths.push(`<circle class="grip-preview" cx="${x}" cy="${y}" r="4"/>`);
        }
      }
    });
    svg.innerHTML = paths.join('') + handles.join('');
  }

  function finish() {
    if (drag && svg.hasPointerCapture(drag.id)) svg.releasePointerCapture(drag.id);
    drag = null;
    hint.hidden = true;
    svg.classList.remove('dragging', 'invalid');
    render();
  }

  svg.addEventListener('pointerdown', event => {
    const target = event.target.closest('[data-group]');
    if (!target || event.button !== 0 || !event.isPrimary || drag) return;
    event.preventDefault();
    const editor = editors[Number(target.dataset.group)];
    drag = { editor, index: Number(target.dataset.index), id: event.pointerId, next: editor.spec,
      x: event.clientX, y: event.clientY };
    svg.setPointerCapture(event.pointerId);
    svg.classList.add('dragging');
  });
  function move(event) {
    if (event.pointerId !== drag?.id) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 3) return;
    const point = position(event, drag.editor.snap.checked);
    if (!point) return;
    drag.moved = true;
    drag.next = moveGrip(drag.editor.spec, drag.index, point);
    hint.hidden = false;
    try {
      drag.preview = drag.editor.read(drag.next);
      hint.textContent = '(' + +point.x.toFixed(3) + ', ' + +point.y.toFixed(3) + ') in · '
        + drag.preview.points.length + ' bars';
    } catch (error) {
      drag.preview = null;
      hint.textContent = error.message;
    }
    svg.classList.toggle('invalid', !drag.preview);
    render();
  }
  svg.addEventListener('pointermove', move);
  svg.addEventListener('pointerup', event => {
    if (event.pointerId !== drag?.id) return;
    move(event);
    if (drag.preview) drag.editor.commit(drag.next);
    finish();
  });
  for (const type of ['lostpointercapture', 'pointercancel']) {
    svg.addEventListener(type, event => { if (event.pointerId === drag?.id) finish(); });
  }
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && drag) finish();
  });
  document.addEventListener('arrays:selection', event => {
    editors = event.detail;
    finish();
  });
  document.addEventListener('arrays:refresh', render);
  controls.addEventListener('change', render);
  new ResizeObserver(render).observe(canvas);
}
