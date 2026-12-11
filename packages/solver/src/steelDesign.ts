import { memberStations } from './diagram';
import type { AnalysisResult, Model } from './types';

const EPS = 1e-12;
export type SteelDesignStatus = 'ok' | 'fail' | 'blocked';

export interface AiscSteelInput {
  id: string;
  Fy: number;
  E?: number;
  A: number;
  I2: number;
  I3: number;
  L: number;
  K2?: number;
  K3?: number;
  Pu: number;
  Mu2?: number;
  Mu3?: number;
  Vu2?: number;
  Vu3?: number;
  /** Plastic section moduli, m³. Required before flexural design can be completed. */
  Z2?: number;
  Z3?: number;
  /** Set true only after local slenderness and lateral-torsional buckling have been checked. */
  flexureQualified?: boolean;
  /** Gross web shear area, m²; webNonSlender confirms Chapter G yielding governs. */
  Aw2?: number;
  Aw3?: number;
  webNonSlender?: boolean;
  /** Optional tension rupture data. */
  Fu?: number;
  An?: number;
}

export interface AiscSteelResult {
  id: string;
  standard: 'AISC 360-22 Chapters D/E/F/G/H';
  phiPnCompression: number;
  phiPnTension: number;
  phiMn2?: number;
  phiMn3?: number;
  phiVn2?: number;
  phiVn3?: number;
  slenderness2: number;
  slenderness3: number;
  Fcr: number;
  axialRatio: number;
  flexureRatio?: number;
  shearRatio?: number;
  interactionRatio?: number;
  governingRatio: number;
  status: SteelDesignStatus;
  warnings: string[];
}

/** AISC 360-22 E3 flexural buckling, D2 tension yielding/rupture, and H1 interaction. */
export function designAiscSteel(input: AiscSteelInput): AiscSteelResult {
  const E = input.E ?? 200000;
  if (![input.Fy, E, input.A, input.I2, input.I3, input.L].every((value) => Number.isFinite(value) && value > 0)) throw new Error('AISC steel design requires positive Fy, E, A, I2, I3 and L');
  const r2 = Math.sqrt(input.I2 / input.A), r3 = Math.sqrt(input.I3 / input.A);
  const slenderness2 = (input.K2 ?? 1) * input.L / r2, slenderness3 = (input.K3 ?? 1) * input.L / r3;
  const slenderness = Math.max(slenderness2, slenderness3);
  const Fe = Math.PI ** 2 * E / slenderness ** 2;
  const transition = 4.71 * Math.sqrt(E / input.Fy);
  const Fcr = slenderness <= transition ? Math.pow(0.658, input.Fy / Fe) * input.Fy : 0.877 * Fe;
  const phiPnCompression = 0.9 * Fcr * input.A * 1000;
  const yielding = 0.9 * input.Fy * input.A * 1000;
  const rupture = input.Fu && input.An ? 0.75 * input.Fu * input.An * 1000 : Number.POSITIVE_INFINITY;
  const phiPnTension = Math.min(yielding, rupture);
  const Pu = Math.abs(input.Pu);
  const axialCapacity = input.Pu >= 0 ? phiPnCompression : phiPnTension;
  const axialRatio = Pu / Math.max(axialCapacity, EPS);
  const warnings: string[] = [];
  if (!(input.Fu && input.An)) warnings.push('Tension rupture ยังไม่ตรวจ: ต้องกรอก Fu และ net area An');

  const flexureDemand = Math.abs(input.Mu2 ?? 0) + Math.abs(input.Mu3 ?? 0);
  let phiMn2: number | undefined, phiMn3: number | undefined, flexureRatio: number | undefined;
  if (flexureDemand > EPS) {
    if (input.Z2 && input.Z3 && input.flexureQualified) {
      phiMn2 = 0.9 * input.Fy * input.Z2 * 1000;
      phiMn3 = 0.9 * input.Fy * input.Z3 * 1000;
      flexureRatio = Math.abs(input.Mu2 ?? 0) / phiMn2 + Math.abs(input.Mu3 ?? 0) / phiMn3;
    } else warnings.push('Flexure ถูกบล็อก: ต้องกรอก Z2/Z3 และยืนยัน compactness + LTB ตาม AISC Chapter F');
  } else flexureRatio = 0;

  const shearDemand = Math.max(Math.abs(input.Vu2 ?? 0), Math.abs(input.Vu3 ?? 0));
  let phiVn2: number | undefined, phiVn3: number | undefined, shearRatio: number | undefined;
  if (shearDemand > EPS) {
    if (input.Aw2 && input.Aw3 && input.webNonSlender) {
      phiVn2 = 0.6 * input.Fy * input.Aw2 * 1000;
      phiVn3 = 0.6 * input.Fy * input.Aw3 * 1000;
      shearRatio = Math.max(Math.abs(input.Vu2 ?? 0) / phiVn2, Math.abs(input.Vu3 ?? 0) / phiVn3);
    } else warnings.push('Shear ถูกบล็อก: ต้องกรอก Aw2/Aw3 และยืนยัน web slenderness ตาม AISC Chapter G');
  } else shearRatio = 0;

  let interactionRatio: number | undefined;
  if (flexureRatio != null) interactionRatio = axialRatio >= 0.2 ? axialRatio + (8 / 9) * flexureRatio : axialRatio / 2 + flexureRatio;
  const requiredBlocked = (flexureDemand > EPS && flexureRatio == null) || (shearDemand > EPS && shearRatio == null);
  const governingRatio = Math.max(axialRatio, flexureRatio ?? 0, shearRatio ?? 0, interactionRatio ?? 0);
  const status: SteelDesignStatus = requiredBlocked ? 'blocked' : governingRatio <= 1 + 1e-9 ? 'ok' : 'fail';
  return { id: input.id, standard: 'AISC 360-22 Chapters D/E/F/G/H', phiPnCompression, phiPnTension, phiMn2, phiMn3, phiVn2, phiVn3,
    slenderness2, slenderness3, Fcr, axialRatio, flexureRatio, shearRatio, interactionRatio, governingRatio, status, warnings };
}

export function designSteelMembers(model: Model, analysis: AnalysisResult): AiscSteelResult[] {
  const materials = new Map(model.materials.map((item) => [item.id, item]));
  const sections = new Map(model.sections.map((item) => [item.id, item]));
  const nodes = new Map(model.nodes.map((item) => [item.id, item]));
  return model.members.flatMap((member) => {
    const material = materials.get(member.material), section = sections.get(member.section), a = nodes.get(member.i), b = nodes.get(member.j);
    if (!material || material.fc != null || !material.fy || !section || !a || !b) return [];
    let Pu = 0, Mu2 = 0, Mu3 = 0, Vu2 = 0, Vu3 = 0;
    for (const combo of model.combos.filter((item) => item.kind !== 'service')) {
      const result = (analysis.pDelta?.converged ? analysis.pDelta.combos[combo.id] : undefined) ?? analysis.combos[combo.id];
      if (!result) continue;
      const stations = memberStations(model, result, member.id, 9, false);
      Pu = Math.max(Pu, ...stations.N.map(Math.abs)); Mu2 = Math.max(Mu2, ...stations.M2.map(Math.abs)); Mu3 = Math.max(Mu3, ...stations.M3.map(Math.abs));
      Vu2 = Math.max(Vu2, ...stations.V2.map(Math.abs)); Vu3 = Math.max(Vu3, ...stations.V3.map(Math.abs));
    }
    for (const axis of ['X', 'Y'] as const) {
      const force = analysis.spectrum?.directions[axis].result?.end[member.id];
      if (!force) continue;
      Pu = Math.max(Pu, Math.abs(force[0]), Math.abs(force[6])); Mu2 = Math.max(Mu2, Math.abs(force[4]), Math.abs(force[10]));
      Mu3 = Math.max(Mu3, Math.abs(force[5]), Math.abs(force[11])); Vu2 = Math.max(Vu2, Math.abs(force[1]), Math.abs(force[7])); Vu3 = Math.max(Vu3, Math.abs(force[2]), Math.abs(force[8]));
    }
    const L = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const steel = section.steel;
    // Section Designer supplies Z/Aw, but compactness/LTB/web slenderness remain explicit confirmations.
    return [designAiscSteel({ id: member.id, Fy: material.fy, E: material.E / 1000, A: section.A, I2: section.I22, I3: section.I33, L,
      Pu, Mu2, Mu3, Vu2, Vu3, Z2: steel?.Z2, Z3: steel?.Z3,
      Aw2: steel?.Aw2, Aw3: steel?.Aw3,
      flexureQualified: steel?.compactnessConfirmed === true && steel?.ltbConfirmed === true,
      webNonSlender: steel?.webNonSlenderConfirmed === true })];
  });
}
