// This is a file to contain all functionality for material defintions and shape defintions.
// Materials are a class contained in materials.js
// Shapes are a function to create a concShape base class, found in file concShape.js

import { ConcShape } from './concShape.js'; // Adjust path as needed
import * as THREE from 'three';
import { DEFAULT_PLATED_CORE_STEEL_NAME, defaultMaterials } from "./materials.js";
import { resizeThreeJsScene, setupDragAndAnalyze } from "./threeJSscenefunctions.js";
import { arrayPoints, roundedPath, templateArrays } from './rebarArrays.js';
import { skipExisting } from './drawingGeometry.js';
import { addRebar, rebarDia } from './threeJSscenefunctions.js';



export function toggleMaterialsAndShapesDiv() {
    // The workspace inspector owns this control after initialization. Keep the
    // legacy export safe for integrations that still call it directly.
    if (document.body.dataset.workspaceReady === 'true') {
        window.dispatchEvent(new Event('workspace:show-materials'));
        return;
    }
    const materialsAndShapes = document.getElementById('materialsandShapes');
    if (!materialsAndShapes) return;
    const userResults = document.getElementById('userResults');
    const middleColumn = document.getElementById('middleColumn');
    const shapeContent = document.getElementById('shapeContent');
    const button = document.querySelector('.toggle-button');
    const closedContainer = document.getElementById('materialsandShapesClosed');
    const expandedContainer = document.getElementById('materialsandShapesExpanded');

    if (shapeContent.style.display === 'none') {
        // Reopen: Reset width to exactly 16.667%
        materialsAndShapes.style.display = 'block';
        shapeContent.style.display = 'block';
        materialsAndShapes.style.width = '16.667%';
        materialsAndShapes.style.flex = '0 0 16.667%'; // Prevent flex from overriding width
        materialsAndShapes.style.overflowX = 'hidden';
        materialsAndShapes.style.overflowY = 'auto';
        middleColumn.style.flexGrow = '1'; // Reset to normal
        button.innerHTML = '&#xab;'; 
        button.setAttribute('data-tooltip', 'Close materials and shapes');

        expandedContainer.appendChild(button);
        button.style.position = 'static'; 
    } else {
        // Close: Collapse `#materialsandShapes`
        materialsAndShapes.style.display = 'none';
        shapeContent.style.display = 'none';

        materialsAndShapes.style.width = '0';
        materialsAndShapes.style.flex = '0 0 0';
        materialsAndShapes.style.overflow = 'hidden';
        userResults.style.width = '16.667%';
        userResults.style.flex = '0 0 16.667%'; // Prevent flex from overriding width
        middleColumn.style.width = '66.667%';
        middleColumn.style.flex = '0 0 66.667%'; // Prevent flex from overriding width
        middleColumn.style.flexGrow = '1'; // Prevent excessive expansion

        closedContainer.appendChild(button);
        button.style.position = 'absolute';
        button.style.top = '10px';
        button.style.right = '10px';
        button.innerHTML = '&#xbb;';
        button.setAttribute('data-tooltip', 'Show materials and shapes');
    }

    // Resize Three.js scene
    setTimeout(resizeThreeJsScene, 100);
}


export function toggleShapeButtons() {
    const rectangleButton = document.getElementById("rectangleButton");
    const barbellButton = document.getElementById("barbellButton");
    const platedCoreButton = document.getElementById("platedCoreButton");

    const layout = document.getElementById('templateLayout');
    layout.onchange = () => {
      document.getElementById('templateCountRow').hidden = layout.value !== 'count';
      document.getElementById('templatePitchRow').hidden = layout.value !== 'spacing';
    };
    const activate = activeButton => {
      for (const button of [rectangleButton, barbellButton, platedCoreButton]) {
        button?.classList.toggle("active", button === activeButton);
        button?.setAttribute('aria-pressed', String(button === activeButton));
      }
      const platedOptions = document.getElementById('platedCoreOptions');
      const rebarOptions = document.getElementById('prebuiltRebarOptions');
      if (platedOptions) platedOptions.hidden = activeButton !== platedCoreButton;
      if (rebarOptions) rebarOptions.hidden = activeButton === platedCoreButton;
      if (activeButton === platedCoreButton) {
        document.getElementById('width_input').value = '18';
        document.getElementById('length_input').value = '120';
        document.getElementById('concrete_mat').value = 'fc5ksi';
        document.getElementById('plate_mat').value = DEFAULT_PLATED_CORE_STEEL_NAME;
      }
    };
  
    rectangleButton.addEventListener("click", () => {
      activate(rectangleButton);
    });
  
    barbellButton.addEventListener("click", () => {
      activate(barbellButton);
    });
    platedCoreButton?.addEventListener("click", () => activate(platedCoreButton));
}

// Function to check which button is active
export function getActiveShape() {
    if (document.getElementById('rectangleButton').classList.contains('active')) {
        return 'rectangle';
    } else if (document.getElementById('barbellButton').classList.contains('active')) {
        return 'barbell';
    } else if (document.getElementById('platedCoreButton')?.classList.contains('active')) {
        return 'platedCore';
    }
    return null;
}

// Function to create a rectangle shape from length and width
export function createRectangleShape(length, width) {
    return [
        new THREE.Vector2(-width / 2, -length / 2),
        new THREE.Vector2(width / 2, -length / 2),
        new THREE.Vector2(width / 2, length / 2),
        new THREE.Vector2(-width / 2, length / 2),
        new THREE.Vector2(-width / 2, -length / 2) // Close the shape
    ];
}

export function addShapeToScene(scene, sprite) { 
    const activeShape = getActiveShape();
    if (!activeShape) {
        console.warn('No active shape selected');
        return;
    }

    const length = parseFloat(document.getElementById('length_input').value);
    const width = parseFloat(document.getElementById('width_input').value);
    if (isNaN(length) || isNaN(width) || length <= 0 || width <= 0) {
        console.warn('Invalid length or width');
        return;
    }

    const materialNameConc = document.getElementById("concrete_mat").value;
    const selectedMaterialConc = defaultMaterials.find(material => material.name === materialNameConc);
    if (!selectedMaterialConc) {
        console.warn(`Material "${materialNameConc}" not found in default materials.`);
        return;
    }

    const xOffset = parseFloat(document.getElementById('X_Vals').value) || 0;
    const yOffset = parseFloat(document.getElementById('Y_Vals').value) || 0;

    if (activeShape === 'platedCore') {
        return addPlatedConcreteCore(scene, {
            length,
            width,
            thickness: parseFloat(document.getElementById('plate_thickness').value),
            xOffset,
            yOffset,
            concreteMaterial: selectedMaterialConc,
            steelMaterial: defaultMaterials.find(material => material.name === document.getElementById('plate_mat').value)
        });
    }

    const segmentCount = document.getElementById('rebar_quantity').valueAsNumber;
    const pitch = document.getElementById('templatePitch').valueAsNumber;
    const usePitch = document.getElementById('templateLayout').value === 'spacing';

    const materialNameRebar = document.getElementById("rebar_mat").value;
    const selectedMaterialRebar = defaultMaterials.find(material => material.name === materialNameRebar);
    if (!selectedMaterialRebar) {
        console.warn(`Material "${materialNameRebar}" not found in default materials.`);
        return;
    }

    const cover = document.getElementById('rebar_offset').valueAsNumber;
    const size = Number(document.getElementById('rebar').value);
    if (!rebarDia[size]) throw new Error('Select a bar size.');
    const rounded = activeShape === 'barbell';
    const w = rounded ? length : width, h = rounded ? width : length;
    const start = { x: xOffset - w / 2, y: yOffset - h / 2 };
    const end = { x: xOffset + w / 2, y: yOffset + h / 2 };
    const specs = templateArrays(start, end, cover, rounded, segmentCount, usePitch ? pitch : null);
    const occupied = scene.children.filter(o => o.isRebar);
    const batch = [];
    for (const spec of specs) {
      const points = skipExisting(arrayPoints(spec, size), [...occupied, ...batch]);
      for (const p of points) {
        const bar = addRebar(p.x, p.y, size, scene, sprite, { material: selectedMaterialRebar, addToScene: false });
        bar.arraySpec = spec;
        batch.push(bar);
      }
    }
    if (!batch.length) throw new Error('All bar centers are occupied. Choose a different location.');
    const polygon = rounded ? roundedPath(start, end).outline :
      createRectangleShape(length, width).slice(0, -1).map(p => ({ x: p.x + xOffset, y: p.y + yOffset }));
    const concShape = new ConcShape(polygon.map(p => new THREE.Vector2(p.x, p.y)), selectedMaterialConc);
    concShape.generateMesh();
    scene.add(concShape.mesh);
    for (const bar of batch) scene.add(bar);
    return [concShape];
}

export function addPlatedConcreteCore(scene, options) {
    const { length, width, thickness, xOffset, yOffset, concreteMaterial, steelMaterial } = options;
    if (!Number.isFinite(thickness) || thickness <= 0) {
        throw new Error('Steel plate thickness must be greater than zero.');
    }
    if (!concreteMaterial || !steelMaterial) {
        throw new Error('Concrete and steel plate materials are required.');
    }
    if (thickness * 2 >= Math.min(length, width)) {
        throw new Error('Steel plate thickness must be less than half the wall width and length.');
    }

    const createBox = (xMin, yMin, xMax, yMax, material, priority) => {
        const points = [
            new THREE.Vector2(xMin + xOffset, yMin + yOffset),
            new THREE.Vector2(xMax + xOffset, yMin + yOffset),
            new THREE.Vector2(xMax + xOffset, yMax + yOffset),
            new THREE.Vector2(xMin + xOffset, yMax + yOffset)
        ];
        const shape = new ConcShape(points, material, [], { priority });
        shape.generateMesh();
        scene.add(shape.mesh);
        return shape;
    };

    const halfWidth = width / 2;
    const halfLength = length / 2;
    const shapes = [
        createBox(-halfWidth, -halfLength, halfWidth, halfLength, concreteMaterial, 0),
        createBox(-halfWidth, -halfLength, -halfWidth + thickness, halfLength, steelMaterial, 1),
        createBox(halfWidth - thickness, -halfLength, halfWidth, halfLength, steelMaterial, 1),
        createBox(-halfWidth, -halfLength, halfWidth, -halfLength + thickness, steelMaterial, 1),
        createBox(-halfWidth, halfLength - thickness, halfWidth, halfLength, steelMaterial, 1)
    ];
    return shapes;
}
