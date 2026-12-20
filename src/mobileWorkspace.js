// Keep one set of project actions, inspector fields and result controls across layouts.
const byId = id => document.getElementById(id);
const icons = {
  draw: 'M4 4h16v16H4z M8 8h.5v.5H8z M15 8h.5v.5H15z M8 15h.5v.5H8z M15 15h.5v.5H15z',
  selection: 'M9 4H4v5m0 6v5h5m6-16h5v5m-9 2 10 4-4 2-2 4z',
  materials: 'm12 3 10 5-10 5L2 8z M2 12l10 5 10-5M2 16l10 5 10-5',
  analysis: 'M4 3v17h17M7 15l4-5 4 2 5-7',
  fit: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6 M8 8h8v8H8z',
  all: 'M8 4H4v4m0 8v4h4m8-16h4v4m0 8v4h-4M8 12l3 3 5-6',
  file: 'M3 6h7l2 2h9v11H3z',
  cube: 'm12 2 9 5v10l-9 5-9-5V7z M3 7l9 5 9-5m-9 5v10',
  edit: 'm4 15 12-12 5 5L9 20H4z M13 6l5 5',
  data: 'M3 5h18v14H3z M3 10h18m-18 5h18M10 10v9'
};
const icon = name => `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" aria-hidden="true" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name]}"/></svg>`;
const action = (id, label, glyph) => `<button type="button" id="${id}">${glyph ? icon(glyph) : ''}${label}</button>`;

export function setupMobileWorkspace({ compact, openPanel, collapse, resizePlots, fit, selectAll, remove, scene }) {
  const column = byId('middleColumn');
  const body = document.body;
  column.insertAdjacentHTML('afterbegin', `
    <header class="phone-only" id="phoneHeader">
      <span class="app-wordmark">concrete<span>JS</span></span>
      <div id="phoneDiagrams" aria-label="Jump to diagram">
        ${action('phonePMM', 'P-M-M')}
        ${action('phoneMM', 'M-M')}
      </div>
      ${action('phoneAbout', 'About')}
      <button type="button" id="phoneFile" aria-expanded="false" aria-controls="workflowTabs">${icon('file')}Project ▾</button>
    </header>`);
  column.insertAdjacentHTML('beforeend', `
    <nav class="phone-only" id="phoneDock" aria-label="Workspace tools">
      <div class="phone-design">
        ${action('phoneSection', 'Section', 'draw')}
        ${action('phoneSelection', 'Selection<sup hidden></sup>', 'selection')}
        ${action('phoneMaterials', 'Materials', 'materials')}
        ${action('phoneGenerate', 'Generate PM', 'analysis')}
      </div>
      <div class="phone-results">
        ${action('phoneModel', '3D view', 'cube')}
        ${action('phonePlots', 'Plots', 'analysis')}
        ${action('phoneDetails', 'Details', 'data')}
        ${action('phoneEdit', 'Edit section', 'edit')}
      </div>
      <div class="phone-drawing">
        <span id="phoneHint" role="status"></span>
        ${action('phoneSettings', 'Settings')}
        ${action('phoneCancel', 'Cancel')}
        ${action('phoneApply', 'Apply')}
      </div>
    </nav>`);
  byId('concGui').insertAdjacentHTML('beforeend', `
    <div class="phone-only" id="phoneTools">
      ${action('phoneStart', 'Prebuilt shapes', 'draw')}
      ${action('phoneFit', 'Fit', 'fit')}
      ${action('phoneAll', 'Select all', 'all')}
      <button type="button" id="phoneMulti" aria-pressed="false">Multi-select</button>
      <button type="button" id="quickDelete" aria-label="Delete selected objects" title="Delete selected objects" disabled>
        <svg width="18" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/></svg>
      </button>
    </div>`);
  byId('inspectorFooter').insertAdjacentHTML('beforeend', `
    <button type="button" class="phone-only" id="phoneDraw">Draw on canvas</button>`);
  byId('commands').insertAdjacentHTML('beforeend', `
    <button type="button" id="phoneDelete" aria-label="Delete selected objects">Delete</button>`);

  const file = byId('phoneFile');
  const menu = byId('workflowTabs');
  const toggleMenu = open => {
    file.setAttribute('aria-expanded', String(open));
    menu.classList.toggle('phone-open', open);
  };
  file.onclick = () => toggleMenu(!menu.classList.contains('phone-open'));
  document.addEventListener('click', event => {
    if (menu.classList.contains('phone-open') && !file.contains(event.target)) toggleMenu(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menu.classList.contains('phone-open')) {
      toggleMenu(false);
      file.focus();
    }
  });
  byId('phoneAbout').onclick = () => document.querySelector('#modalAbout button').click();

  const tools = byId('phoneTools');
  let frame = null;
  function updateTools() {
    frame = null;
    const empty = !scene.children.some(child => (child.isPoints && !child.isReference) || child.userData?.concShape);
    tools.classList.toggle('empty', empty);
    if (empty) byId('phoneMulti').setAttribute('aria-pressed', 'false');
  }
  function sceneChanged() {
    if (!frame && compact.matches) frame = requestAnimationFrame(updateTools);
  }
  scene.addEventListener('childadded', sceneChanged);
  scene.addEventListener('childremoved', sceneChanged);
  byId('phoneStart').onclick = () => {
    byId('shapeTemplates').open = true;
    openPanel('section');
  };
  const multi = byId('phoneMulti');
  multi.onclick = () => multi.setAttribute('aria-pressed', String(multi.getAttribute('aria-pressed') !== 'true'));

  const short = window.matchMedia('(max-height: 500px)');
  const response = byId('sectionResponseControl');
  const responseAnchor = document.createComment('response controls');
  response.before(responseAnchor);
  const props = byId('windowProps');
  const anchor = document.createComment('selection tools');
  props.before(anchor);
  function adapt() {
    toggleMenu(false);
    updateTools();
    multi.setAttribute('aria-pressed', 'false');
    if (compact.matches && short.matches) byId('phoneHeader').prepend(response);
    else responseAnchor.after(response);
    if (compact.matches) byId('userSelection').prepend(props);
    else anchor.after(props);
  }
  short.addEventListener('change', adapt);
  compact.addEventListener('change', adapt);
  window.matchMedia('(orientation: portrait)').addEventListener('change', () => {
    if (compact.matches && body.dataset.workspaceMode === 'design') requestAnimationFrame(fit);
  });
  adapt();

  const badge = document.querySelector('#phoneSelection sup');
  const counters = ['pointsSelected', 'rebarSelected', 'concSelected'].map(byId);
  const updateSelection = () => {
    const total = counters.reduce((n, c) => n + Number(c.textContent), 0);
    badge.hidden = !total;
    badge.textContent = total;
    byId('quickDelete').disabled = byId('phoneDelete').disabled = !total;
  };
  new MutationObserver(updateSelection).observe(counters[0].parentNode, { childList: true, subtree: true, characterData: true });
  updateSelection();
  byId('quickDelete').onclick = byId('phoneDelete').onclick = () => {
    if (confirm('Delete the selected elements?')) remove();
  };
  byId('phoneFit').onclick = fit;
  byId('phoneAll').onclick = selectAll;
  byId('phoneSection').onclick = () => openPanel('section');
  byId('phoneSelection').onclick = () => openPanel('section', 'userSelection');
  byId('phoneMaterials').onclick = () => openPanel('materials');
  byId('phoneGenerate').onclick = () => byId('generatePMM-button').click();
  byId('phoneDetails').onclick = () => openPanel('analysis');
  byId('phoneEdit').onclick = () => byId('designModeTab').click();

  function showPlots(show) {
    body.dataset.showPlots = String(show);
    byId('phonePlots').setAttribute('aria-pressed', String(show));
    byId('phoneModel').setAttribute('aria-pressed', String(!show));
    resizePlots();
  }
  // Plotly captures drags on plots. Provide jumps that don't require a scroll gesture.
  for (const [button, panel] of [['phonePMM', 'pmmPlotPanel'], ['phoneMM', 'mmPlotPanel']]) {
    byId(button).onclick = () => byId(panel)?.closest('.analysis-plot-card')?.scrollIntoView({ block: 'start' });
  }
  byId('phonePlots').onclick = () => showPlots(true);
  byId('phoneModel').onclick = () => showPlots(false);
  showPlots(false);

  byId('phoneSettings').onclick = () => openPanel('section', 'userBtns');
  byId('phoneDraw').onclick = collapse;
  byId('phoneCancel').onclick = () => byId('draw-close').click();
  byId('phoneApply').onclick = () => byId('draw-apply').click();
  const status = byId('draw-status');
  const updateHint = () => {
    const tool = body.dataset.drawing;
    const hint = { line: 'Tap two ends or drag', rectangle: 'Tap opposite corners or drag', polygon: 'Drag a point or tap +' };
    byId('phoneHint').textContent = status.textContent || hint[tool] || '';
  };
  const observer = new MutationObserver(updateHint);
  observer.observe(status, { childList: true, characterData: true, subtree: true });
  observer.observe(body, { attributes: true, attributeFilter: ['data-drawing'] });
  return () => showPlots(false);
}
