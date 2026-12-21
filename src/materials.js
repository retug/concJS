//This file contains the main class "Structural Material" for the whole project
//Constructor requires a name, normal or expected, stress Data, strain Data

export const ACI_CONCRETE_STRESS_FACTOR = 0.85;
export const ULTIMATE_COMPRESSION = -0.003;

// ACI 318-19 §22.2.2.4. The equivalent block ends at a = β₁c.
// With a linear strain plane, its inner edge has strain εcu (1 − β₁).
export function concreteCurve(model, fc) {
  if (model === 'user-defined') return null;
  if (!Number.isFinite(fc) || fc <= 0) throw new Error('Enter a positive f′c in psi.');
  const alpha = ACI_CONCRETE_STRESS_FACTOR;
  const stress = -alpha * fc;
  if (model === 'linear-constant') {
    return { alpha, strainData: [ULTIMATE_COMPRESSION, -0.002 * alpha, 0], stressData: [stress, stress, 0] };
  }
  if (model !== 'whitney') throw new Error('Unknown concrete model.');
  if (fc < 2500) throw new Error('The Whitney model requires f′c ≥ 2,500 psi.');
  const beta1 = Math.max(0.65, 0.85 - 0.05 * Math.max(0, (fc - 4000) / 1000));
  const cutoff = Number((ULTIMATE_COMPRESSION * (1 - beta1)).toPrecision(14));
  return {
    alpha, beta1, cutoff, stress,
    strainData: [ULTIMATE_COMPRESSION, cutoff, cutoff, 0],
    stressData: [stress, stress, 0, 0]
  };
}

// Draw the left-hand limit separately so a zero-stress plotting point
// cannot change the design stress at εcu or the serialized analysis data.
export function concretePlotPoints(curve) {
  const points = curve.strainData.map((x, i) => ({ x, y: curve.stressData[i] }));
  if (curve.whitney || curve.beta1) {
    points.unshift({ x: -0.0031, y: 0 }, { x: ULTIMATE_COMPRESSION, y: 0 });
  }
  return points;
}

export class StructuralMaterial {
    constructor(name, type, n_or_e, stressData, strainData, compressiveStrengthACI = null, concreteModel = 'user-defined') {
      if (!["concrete", "steel", "other"].includes(type)) {
        throw new Error(
          "Invalid material type. Valid options are: 'concrete', 'steel', or 'other'."
        );
      }
      if (!["normal", "expected"].includes(n_or_e)) {
        throw new Error("Invalid, Must be normal or expected.");
      }
      if (type === 'concrete') {
        this.concreteModel = concreteModel;
        const curve = concreteCurve(concreteModel, Number(compressiveStrengthACI));
        if (curve) {
          strainData = curve.strainData;
          stressData = curve.stressData;
          if (concreteModel === 'whitney') this.whitney = curve;
        }
      }
      if (!this.isIncreasing(strainData)) {
        throw new Error(
          "Strain data must be input from smallest to largest."
        );
      }

      const normalizedCompressiveStrength = Number(compressiveStrengthACI);
      if (
        type === "concrete"
        && (!Number.isFinite(normalizedCompressiveStrength) || normalizedCompressiveStrength <= 0)
      ) {
        throw new Error("Concrete materials require a positive f'c value in psi.");
      }
      
      this.name = name;
      this.type = type;
      this.normal_or_expected = n_or_e;
      this.strainData = strainData;
      this.stressData = stressData;
      if (type === "concrete") {
        this.compressiveStrengthACI = normalizedCompressiveStrength;
      }
    }
  
    isIncreasing(data) {
      for (let i = 1; i < data.length; i++) {
        if (data[i] < data[i - 1]) {
          return false;
        }
      }
      return true;
    }

    // ✅ Interpolates stress values based on input strain
    stress(strain) {
      if (this.whitney) {
        return strain >= ULTIMATE_COMPRESSION && strain <= this.whitney.cutoff ? this.whitney.stress : 0;
      }
      const strainData = this.strainData;
      const stressData = this.stressData;

      // ✅ If strain is out of range, return 0 stress
      if (strain < strainData[0] || strain > strainData[strainData.length - 1]) {
          return 0;
      }

      // ✅ Loop through the stress-strain data and interpolate
      for (let i = 0; i < strainData.length - 1; i++) {
          if (strain >= strainData[i] && strain <= strainData[i + 1]) {
              // Linear interpolation formula
              const interpolatedStress = stressData[i] +
                  ((strain - strainData[i]) * (stressData[i + 1] - stressData[i])) / 
                  (strainData[i + 1] - strainData[i]);
              if (this.type !== "concrete") return interpolatedStress;

              const maximumCompressiveStress = -ACI_CONCRETE_STRESS_FACTOR
                * this.compressiveStrengthACI;
              return Math.max(interpolatedStress, maximumCompressiveStress);
          }
      }

      return 0; // Should never reach here
  }
  }

export const A992_GRADE_50_MATERIAL_NAME = "A992 Grade 50";
export const DEFAULT_PLATED_CORE_STEEL_NAME = A992_GRADE_50_MATERIAL_NAME;

export function getACICompressiveStressGuide(material) {
  if (
    material?.type !== "concrete"
    || material.whitney
    || !Number.isFinite(material.compressiveStrengthACI)
    || material.compressiveStrengthACI <= 0
  ) {
    return null;
  }

  const strainData = material.strainData ?? [];
  const stressData = material.stressData ?? [];
  const limitingStress = -ACI_CONCRETE_STRESS_FACTOR * material.compressiveStrengthACI;
  const intersections = [];

  for (let index = 0; index < Math.min(strainData.length, stressData.length) - 1; index += 1) {
    const startStrain = strainData[index];
    const endStrain = strainData[index + 1];
    const startStress = stressData[index];
    const endStress = stressData[index + 1];
    const stressChange = endStress - startStress;
    if (!Number.isFinite(stressChange) || stressChange === 0) continue;

    const interpolationRatio = (limitingStress - startStress) / stressChange;
    if (interpolationRatio < 0 || interpolationRatio > 1) continue;

    const strain = startStrain + interpolationRatio * (endStrain - startStrain);
    if (Number.isFinite(strain) && strain <= 0) {
      intersections.push({ strain, descendsAsStrainIncreases: stressChange < 0 });
    }
  }

  const intersection = intersections.find(candidate => candidate.descendsAsStrainIncreases)
    ?? intersections.at(-1);
  if (!intersection || intersection.strain >= 0) return null;

  return {
    stress: limitingStress,
    intersectionStrain: intersection.strain,
    points: [
      { x: intersection.strain, y: limitingStress },
      { x: 0, y: limitingStress }
    ]
  };
}
  
export function createDefaultMaterials() {
  return [
    new StructuralMaterial(
      "fc4ksi",
      "concrete",
      "normal",
      [0, -4000, -4000, 0],
      [-2, -1, -0.002, 0.],
      4000
    ),
    new StructuralMaterial(
      "fc5ksi",
      "concrete",
      "normal",
      [0, -5000, -5000, 0],
      [-2, -1, -0.002, 0.],
      5000
    ),
    new StructuralMaterial(
      "fc6ksi",
      "concrete",
      "normal",
      [0, -6000, -6000, 0],
      [-2, -1, -0.002, 0.],
      6000
    ),
    new StructuralMaterial(
      "fce4ksi",
      "concrete",
      "expected",
      [0, -5000, -5000, 0],
      [-2, -1, -0.002, 0.],
      4000
    ),
    new StructuralMaterial(
      "fy50ksi",
      "steel",
      "normal",
      [-10, -50000, -50000, -50000, 0, 50000, 50000, 50000, 10],
      [-2, -1, -0.005, -0.001725, 0, 0.001725, 0.005, 1, 2]
    ),
    new StructuralMaterial(
      "fy60ksi",
      "steel",
      "normal",
      [-10, -60000, -60000, -60000, 0, 60000, 60000, 60000, 10],
      [-2, -1, -0.005, -0.00207, 0, 0.00207, 0.005, 1, 2]
    ),
    new StructuralMaterial(
      A992_GRADE_50_MATERIAL_NAME,
      "steel",
      "normal",
      [-10, -50000, -50000, -50000, 0, 50000, 50000, 50000, 10],
      [-2, -1, -0.005, -0.001725, 0, 0.001725, 0.005, 1, 2]
    ),
    new StructuralMaterial(
      "fye75ksi",
      "steel",
      "expected",
      [-10, -75000, -75000, -60000, 0, 60000, 75000, 75000, 10],
      [-2, -1, -0.005, -0.00207, 0, 0.00207, 0.005, 1, 2]
    ),
  ];

}

export const defaultMaterials = createDefaultMaterials();

export function serializeMaterial(material, id) {
  return {
    id,
    name: material.name,
    type: material.type,
    strengthBasis: material.normal_or_expected,
    ...(material.concreteModel && material.concreteModel !== 'user-defined'
      ? { concreteModel: material.concreteModel } : {}),
    ...(material.type === 'concrete'
      ? { compressiveStrengthACI: material.compressiveStrengthACI }
      : {}),
    stressStrain: material.strainData.map((strain, i) => ({ strain, stress: material.stressData[i] }))
  };
}
