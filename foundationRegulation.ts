// Ministerial Regulation on building foundations and supporting soil B.E. 2566.

export type PresumptiveSoil = 'sound-rock' | 'dense-gravel-hardpan' | 'stiff-clay-dense-sand-medium-gravel' | 'medium-clay-medium-sand-loose-gravel' | 'soft-clay';

/** Maximum presumptive allowable bearing pressures without a geotechnical report, clause 7 (kPa). */
export const PRESUMPTIVE_SOIL_BEARING_KPA: Record<PresumptiveSoil, number> = {
  'sound-rock': 250,
  'dense-gravel-hardpan': 200,
  'stiff-clay-dense-sand-medium-gravel': 100,
  'medium-clay-medium-sand-loose-gravel': 50,
  'soft-clay': 20,
};

export type PileResistanceBasis = 'geotechnical-calculation' | 'static-load-test' | 'dynamic-test-calibrated-to-static';

/** Clause 24 allowable pile resistance from ultimate resistance. */
export function allowablePileResistance(ultimateResistance: number, basis: PileResistanceBasis) {
  if (!(ultimateResistance >= 0) || !Number.isFinite(ultimateResistance)) throw new Error('แรงต้านทานสูงสุดของเสาเข็มต้องเป็นค่าที่ไม่ติดลบ');
  const factor = basis === 'static-load-test' ? 0.5 : 0.4;
  return { factor, allowable: factor * ultimateResistance };
}

export interface FoundationRegulationCheckInput {
  count: number;
  diameter: number;
  spacing: number;
  capThickness: number;
  pileType: 'friction' | 'other';
  headEmbedment: number;
  edgeDistance: number;
}

/** Geometric minimums of clauses 21–22. Values are in metres. */
export function checkFoundationRegulation(input: FoundationRegulationCheckInput) {
  const requirements = {
    spacing: input.count > 1 ? 3 * input.diameter : 0,
    capThickness: input.pileType === 'friction' ? 0.20 : 0.35,
    headEmbedment: input.count === 1 ? 0.15 : 0.075,
    edgeDistance: 0.5 * input.diameter,
  };
  const failures: string[] = [];
  if (input.count > 1 && input.spacing + 1e-9 < requirements.spacing) failures.push(`ข้อ 21 ระยะเข็มต้องไม่น้อยกว่า 3D = ${requirements.spacing.toFixed(3)} ม.`);
  if (input.capThickness + 1e-9 < requirements.capThickness) failures.push(`ข้อ 22 ความหนาฐานต้องไม่น้อยกว่า ${requirements.capThickness.toFixed(3)} ม.`);
  if (input.headEmbedment + 1e-9 < requirements.headEmbedment) failures.push(`ข้อ 22 ระยะหุ้มหัวเสาเข็มต้องไม่น้อยกว่า ${requirements.headEmbedment.toFixed(3)} ม.`);
  if (input.edgeDistance + 1e-9 < requirements.edgeDistance) failures.push(`ข้อ 22 ระยะหุ้มขอบต้องไม่น้อยกว่า 0.5D = ${requirements.edgeDistance.toFixed(3)} ม.`);
  return { passed: failures.length === 0, requirements, failures };
}

/** Clause 28 minimum installation eccentricity to be included in design. */
export function pileInstallationEccentricity(alignedSingleRow = false) {
  return alignedSingleRow ? 0.050 : 0.075;
}
