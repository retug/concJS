import {
  DEFAULT_PLATED_CORE_STEEL_NAME,
  defaultMaterials
} from "./materials.js";
import Chart from 'chart.js/auto';
import { resolveSectionResultPoint } from './analysis/resultSelection.js';
import {
  initializeMaterialEditor,
  openMaterialEditor,
  addMaterialEditorRow,
  saveMaterialEditor,
  updateMaterialCopyAction
} from './materialEditor.js';

import { renderResponse, responseOptions } from './responsePlot.js';

export function populateMaterialDropdown() {
  const materialDropdown = document.getElementById("materialDropdown");
  const previousSelection = materialDropdown.value;
  materialDropdown.innerHTML = '<option disabled selected>Select a material</option>';

  defaultMaterials.forEach(material => {
    const option = document.createElement("option");
    option.value = material.name;
    option.textContent = material.name;
    materialDropdown.appendChild(option);
  });

  if (defaultMaterials.some(material => material.name === previousSelection)) {
    materialDropdown.value = previousSelection;
  }
  initializeMaterialEditor(material => {
    defaultMaterials.push(material);
    populateMaterialDropdown();
    populateRebarDropdown();
    materialDropdown.value = material.name;
    updateChartAndTable({ target: materialDropdown });
  });
  const current = defaultMaterials.find(m => m.name === materialDropdown.value) ?? defaultMaterials[0];
  if (current) {
    materialDropdown.value = current.name;
    updateChartAndTable({ target: materialDropdown });
  } else updateMaterialCopyAction();
}

export function populateRebarDropdown() {
  const rebarDropdown = document.getElementById("rebar_mat");
  const concDropdown = document.getElementById("concrete_mat");
  const plateDropdown = document.getElementById("plate_mat");
  const previousRebar = rebarDropdown.value;
  const previousConcrete = concDropdown.value;
  const previousPlate = plateDropdown?.value;

  rebarDropdown.innerHTML = "";
  concDropdown.innerHTML = "";
  if (plateDropdown) plateDropdown.innerHTML = "";

  const sortedRebarMaterials = [
    ...defaultMaterials.filter(material => material.type === "steel"),
    ...defaultMaterials.filter(material => material.type !== "steel")
  ];
  const sortedConcreteMaterials = [
    ...defaultMaterials.filter(material => material.type === "concrete"),
    ...defaultMaterials.filter(material => material.type !== "concrete")
  ];

  sortedRebarMaterials.forEach(material => {
    const rebarOption = document.createElement("option");
    rebarOption.value = material.name;
    rebarOption.textContent = material.name;
    rebarDropdown.appendChild(rebarOption);
    if (plateDropdown) plateDropdown.appendChild(rebarOption.cloneNode(true));
  });

  sortedConcreteMaterials.forEach(material => {
    const concOption = document.createElement("option");
    concOption.value = material.name;
    concOption.textContent = material.name;
    concDropdown.appendChild(concOption);
  });

  const hasMaterial = name => defaultMaterials.some(material => material.name === name);
  if (hasMaterial(previousRebar)) rebarDropdown.value = previousRebar;
  if (hasMaterial(previousConcrete)) concDropdown.value = previousConcrete;
  else if (hasMaterial('fc5ksi')) concDropdown.value = 'fc5ksi';
  if (plateDropdown && hasMaterial(previousPlate)) plateDropdown.value = previousPlate;
  else if (
    plateDropdown
    && defaultMaterials.some(material => material.name === DEFAULT_PLATED_CORE_STEEL_NAME)
  ) {
    plateDropdown.value = DEFAULT_PLATED_CORE_STEEL_NAME;
  }
}

export const stressStrainChart = new Chart(document.getElementById('stressStrainChart'), {
  type: 'line', data: { datasets: [] }, options: responseOptions
});
let chartMaterial, selectedPoint, fullRange = false;
function redraw() {
  if (chartMaterial) renderResponse(stressStrainChart, chartMaterial, selectedPoint, fullRange);
}

function setChartMaterial(material) {
  chartMaterial = material;
  selectedPoint = null;
  redraw();
}

document.getElementById('chartRange').addEventListener('click', () => {
  fullRange = !fullRange;
  redraw();
});

export function updateChartAndTable(event) {
  const selectedMaterialName = event.target.value;
  const selectedMaterial = defaultMaterials.find(
    material => material.name === selectedMaterialName
  );
  if (selectedMaterialName === "Custom Material") {
    openMaterialEditor();
    return;
  }
  updateMaterialCopyAction();
  if (!selectedMaterial) return;

  setChartMaterial(selectedMaterial);

  const tableBody = document.getElementById("stressStrainTable").querySelector("tbody");
  tableBody.innerHTML = "";
  selectedMaterial.strainData.forEach((strain, index) => {
    const row = document.createElement("tr");
    row.innerHTML = `<td>${strain}</td><td>${selectedMaterial.stressData[index]}</td>`;
    tableBody.appendChild(row);
  });
}

export function updateCustomConcreteStrengthVisibility() {
  const materialType = document.getElementById("materialType")?.value;
  const field = document.getElementById("compressiveStrengthACIField");
  const input = document.getElementById("compressiveStrengthACI");
  if (!field || !input) return;

  const isConcrete = materialType === "concrete";
  field.style.display = isConcrete ? "flex" : "none";
  input.required = isConcrete;
  if (!isConcrete) input.value = "";
}

export function addUserDefinedRow() {
  addMaterialEditorRow();
}

export function saveUserDefinedMaterial() {
  saveMaterialEditor();
}

export function updateStressStrainChart(materialData) {
  if (materialData) setChartMaterial(materialData);
}

export function plotSelectedPoint(clickedObject) {
  const point = clickedObject && resolveSectionResultPoint(clickedObject, window.activeAnalysisSection);
  if (point) updateMaterialDropdown(clickedObject);
  selectedPoint = point ? { x: point.strain, y: point.stress } : null;
  redraw();
}

function updateMaterialDropdown(clickedObject) {
  const materialDropdown = document.getElementById("materialDropdown");
  if (!materialDropdown) {
    console.error("Material dropdown not found.");
    return;
  }

  let selectedMaterial = null;
  if (clickedObject.userData?.concShape) {
    selectedMaterial = clickedObject.userData.material
      ?? clickedObject.userData.concShape.material;
  } else if (clickedObject.materialData) {
    selectedMaterial = clickedObject.materialData;
  } else {
    console.warn("No valid material found for the selected object.");
    return;
  }

  for (const option of materialDropdown.options) {
    if (option.value === selectedMaterial.name) {
      option.selected = true;
      updateChartAndTable({ target: materialDropdown });
      return;
    }
  }

  materialDropdown.selectedIndex = 0;
  updateMaterialCopyAction();
}
