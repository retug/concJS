import { analyzeProjectAtAngle } from '../../src/analysis/headlessProject.js';
import { buildPMMCapacitySurface, checkDemand } from '../../src/analysis/demandCapacity.js';

// Recompute the worked example with the calculator's PMM sweep and demand ray.
export function concreteModelStudy(project) {
  const { demandCases: [demand], dcrMethod } = project.analysisConfiguration;
  const shape = project.concreteShapes[0];
  const whitney = project.materials.find(material => material.concreteModel === 'whitney');
  function run(materialId) {
    const input = { ...project, concreteShapes: [{ ...shape, materialId }] };
    const { section } = analyzeProjectAtAngle(input, 0);
    for (let angle = 15; angle <= 180; angle += 15) {
      section.transformCoordinatesAtAngle(angle, false);
      section.generateStrains(angle);
      section.generatePMM(angle);
    }
    const result = checkDemand(buildPMMCapacitySurface(section.PMMXYresults), demand, dcrMethod);
    if (!Number.isFinite(result.dcr)) throw new Error(result.message);
    return { dcr: result.dcr, ...result.capacity };
  }
  const linear = run(shape.materialId);
  const block = run(whitney.id);
  const delta = block.dcr - linear.dcr;
  return { linear, block, delta, reduction: -100 * delta / linear.dcr };
}
