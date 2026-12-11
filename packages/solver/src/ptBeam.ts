// Standalone post-tensioned beam design using the same tendon-loss engine as PT slabs.
// Units: kN, m, MPa and mm unless noted. ACI 318-19 Chapters 18, 20, 22 and 24.
import { DEFAULT_PT_LOSSES, DEFAULT_PT_STRAND, ptTendonForces, type PtTendonForceResult } from './ptLosses';
import type { PtLossParameters, PtProfilePoint, PtStrandDefinition, PtStressLimits, PtTendonLayout } from './types';

export interface PtBeamInput {
  name: string;
  span: number;
  b: number;
  h: number;
  fc: number;
  fci: number;
  fy: number;
  transferLoad: number;
  deadLoad: number;
  liveLoad: number;
  tendons: number;
  strandsPerTendon: number;
  strand: PtStrandDefinition;
  jackingRatio: number;
  stressing: 'one-end' | 'two-end';
  losses: PtLossParameters;
  profile: PtProfilePoint[];
  stressLimits?: PtStressLimits;
  cover: number;
  bondedBar: number;
  /** Project/code-required minimum bonded reinforcement. Zero leaves final design data-gated. */
  minimumBondedAs: number;
  /** Optional verified factored shear capacity including prestress and stirrups, kN. */
  verifiedShearCapacity?: number;
}

export const defaultPtBeam: PtBeamInput = {
  name: 'PTB1', span: 10, b: 400, h: 800, fc: 40, fci: 30, fy: 420,
  transferLoad: 14, deadLoad: 18, liveLoad: 8,
  tendons: 2, strandsPerTendon: 6, strand: { ...DEFAULT_PT_STRAND },
  jackingRatio: 0.75, stressing: 'one-end', losses: { ...DEFAULT_PT_LOSSES },
  profile: [{ station: 0, height: 0.55 }, { station: 0.5, height: 0.12 }, { station: 1, height: 0.55 }],
  cover: 40, bondedBar: 20, minimumBondedAs: 0, verifiedShearCapacity: 0,
};

export interface PtBeamStressCheck {
  top: number;
  bottom: number;
  compressionLimit: number;
  tensionLimit: number;
  status: 'ok' | 'fail';
}

export interface PtBeamStationResult {
  station: number;
  height: number;
  transferForce: number;
  finalForce: number;
  transferMoment: number;
  serviceMoment: number;
  transferStress: PtBeamStressCheck;
  serviceStress: PtBeamStressCheck;
}

export interface PtBeamDesignResult {
  input: PtBeamInput;
  force: PtTendonForceResult;
  stations: PtBeamStationResult[];
  Mu: number;
  Vu: number;
  fps: number;
  phiMnPt: number;
  strengthRatio: number;
  bondedAsRequired: number;
  bondedAsUsed: number;
  bondedBars: string;
  phiVcScreen: number;
  requiredAvsPerS: number;
  shearRatio: number;
  status: 'ok' | 'warn' | 'fail';
  calculations: { label: string; equation: string; substitution: string; result: string; criterion: string }[];
  notes: string[];
}

const barArea = (diameter: number) => Math.PI * diameter * diameter / 4;

function stress(P: number, e: number, M: number, b: number, h: number, compression: number, tension: number): PtBeamStressCheck {
  const A = b * h, I = b * h ** 3 / 12, c = h / 2;
  const axial = -P / A / 1000;
  const pe = P * e * c / I / 1000;
  const flex = M * c / I / 1000;
  // e is positive above the centroid. Positive M is sagging: top compression, bottom tension.
  const top = axial - pe - flex;
  const bottom = axial + pe + flex;
  const ok = Math.max(-top, -bottom) <= compression + 1e-9 && Math.max(top, bottom) <= tension + 1e-9;
  return { top, bottom, compressionLimit: compression, tensionLimit: tension, status: ok ? 'ok' : 'fail' };
}

const uniformMoment = (w: number, L: number, station: number) => w * L * L * station * (1 - station) / 2;

export function designPtBeam(input: PtBeamInput): PtBeamDesignResult {
  if (!(input.span > 0 && input.b > 0 && input.h > 0 && input.fc > 0 && input.fci > 0)) throw new Error('PT beam geometry and concrete strengths must be positive');
  if (input.profile.length < 2 || input.profile[0].station !== 0 || input.profile.at(-1)!.station !== 1) throw new Error('PT beam profile must start at station 0 and end at station 1');
  for (let index = 0; index < input.profile.length; index++) {
    const point = input.profile[index];
    if (point.station < 0 || point.station > 1 || point.height <= 0 || point.height >= input.h / 1000 || (index && point.station <= input.profile[index - 1].station)) {
      throw new Error('PT beam profile stations/heights are outside the beam envelope');
    }
  }
  const limits = input.stressLimits ?? {
    transferCompression: 0.60 * input.fci,
    transferTension: 0.25 * Math.sqrt(input.fci),
    serviceCompression: 0.45 * input.fc,
    serviceTension: 0.50 * Math.sqrt(input.fc),
  };
  const axis: PtTendonLayout = {
    layout: 'banded', tendons: input.tendons, force: 0, profile: input.profile,
    strand: input.strand, strandsPerTendon: input.strandsPerTendon,
    jackingRatio: input.jackingRatio, stressing: input.stressing, losses: input.losses,
  };
  const force = ptTendonForces(axis, input.profile, input.span);
  const b = input.b / 1000, h = input.h / 1000;
  const stations = input.profile.map((point, index): PtBeamStationResult => {
    const transferForce = force.points[index].transfer * input.tendons;
    const finalForce = force.points[index].final * input.tendons;
    const transferMoment = uniformMoment(input.transferLoad, input.span, point.station);
    const serviceMoment = uniformMoment(input.deadLoad + input.liveLoad, input.span, point.station);
    const e = point.height - h / 2;
    return {
      station: point.station, height: point.height, transferForce, finalForce, transferMoment, serviceMoment,
      transferStress: stress(transferForce, e, transferMoment, b, h, limits.transferCompression, limits.transferTension),
      serviceStress: stress(finalForce, e, serviceMoment, b, h, limits.serviceCompression, limits.serviceTension),
    };
  });
  const criticalIndex = input.profile.reduce((best, point, index) => Math.abs(point.station - 0.5) < Math.abs(input.profile[best].station - 0.5) ? index : best, 0);
  const critical = stations[criticalIndex];
  const strandArea = input.tendons * input.strandsPerTendon * input.strand.area;
  const fse = strandArea > 0 ? critical.finalForce * 1000 / strandArea : 0;
  // Preliminary unbonded-tendon screen retained consistently with the PT slab workflow.
  const fps = Math.min(0.9 * input.strand.fpu, fse + 70);
  const d = Math.max(50, input.h - critical.height * 1000);
  const a = input.b > 0 && input.fc > 0 ? strandArea * fps / (0.85 * input.fc * input.b) : 0;
  const phiMnPt = 0.9 * strandArea * fps * Math.max(0, d - a / 2) / 1e6;
  const wu = 1.2 * input.deadLoad + 1.6 * input.liveLoad;
  const Mu = wu * input.span ** 2 / 8;
  const Vu = wu * input.span / 2;
  const residualMoment = Math.max(0, Mu - phiMnPt);
  const bondedLever = Math.max(40, 0.9 * (input.h - input.cover - input.bondedBar / 2));
  const bondedAsRequired = residualMoment * 1e6 / (0.9 * input.fy * bondedLever);
  const bondedAsUsed = Math.max(bondedAsRequired, input.minimumBondedAs);
  const bondedCount = Math.max(0, Math.ceil(bondedAsUsed / Math.max(barArea(input.bondedBar), 1e-9)));
  const bondedBars = bondedCount ? `${bondedCount}-DB${input.bondedBar}` : 'data required';
  const phiMnBonded = 0.9 * bondedCount * barArea(input.bondedBar) * input.fy * bondedLever / 1e6;
  const strengthRatio = Mu / Math.max(phiMnPt + phiMnBonded, 1e-9);
  // Conservative nonprestressed concrete screen. Final PT shear resistance is a required verified input.
  const phiVcScreen = 0.75 * 0.17 * Math.sqrt(input.fc) * input.b * d / 1000;
  const requiredAvsPerS = Math.max(0, Vu - phiVcScreen) * 1000 / (0.75 * input.fy * d);
  const shearCapacity = input.verifiedShearCapacity && input.verifiedShearCapacity > 0 ? input.verifiedShearCapacity : phiVcScreen;
  const shearRatio = Vu / Math.max(shearCapacity, 1e-9);
  const notes = [...force.warnings];
  if (!(input.minimumBondedAs > 0)) notes.push('minimum bonded reinforcement ยังไม่ถูกยืนยัน: กรอกค่าตามระบบ tendon และข้อกำหนดโครงการก่อนออกแบบขั้นสุดท้าย');
  if (!(input.verifiedShearCapacity && input.verifiedShearCapacity > 0)) notes.push('แรงเฉือนใช้เพียง conservative nonprestressed φVc screen ตาม ACI 318-19 §22.5.5.1; ต้องกรอก verified PT shear capacity ตาม §22.5.8 และรายละเอียดปลอก');
  notes.push('ยังไม่รวม secondary moments จาก restraint, anchorage-zone bursting/spalling, camber/deflection ระยะยาว, fire และ tendon detailing');
  const stressFail = stations.some((station) => station.transferStress.status === 'fail' || station.serviceStress.status === 'fail');
  let status: PtBeamDesignResult['status'] = stressFail || strengthRatio > 1 || ((input.verifiedShearCapacity ?? 0) > 0 && shearRatio > 1) ? 'fail' : 'ok';
  if (status === 'ok' && (notes.length || !(input.losses.confirmed))) status = 'warn';
  const calculations = [
    { label: 'Tendon loss', equation: 'P(x)=Pj exp[-(μθ+Kx)]-ΔPset', substitution: `Pj=${force.jackingForce.toFixed(1)} kN/tendon, n=${input.tendons}`, result: `Ptransfer,avg=${(force.averageTransfer * input.tendons).toFixed(1)} kN; Pfinal,avg=${(force.averageFinal * input.tendons).toFixed(1)} kN`, criterion: input.losses.confirmed ? 'project values confirmed' : 'confirmation required' },
    { label: 'Service stress', equation: 'f=-P/A ∓ Pec/I ∓ Mc/I', substitution: `P=${critical.finalForce.toFixed(1)} kN, e=${(critical.height - h / 2).toFixed(3)} m, M=${critical.serviceMoment.toFixed(1)} kN·m`, result: `top=${critical.serviceStress.top.toFixed(3)}, bottom=${critical.serviceStress.bottom.toFixed(3)} MPa`, criterion: `-${limits.serviceCompression.toFixed(2)} ≤ f ≤ ${limits.serviceTension.toFixed(2)} MPa` },
    { label: 'Flexural strength', equation: 'φMn=0.9Aps fps(d-a/2)+φMs', substitution: `Aps=${strandArea.toFixed(0)} mm², fps=${fps.toFixed(0)} MPa, d=${d.toFixed(0)} mm`, result: `φMpt=${phiMnPt.toFixed(1)} kN·m; bonded=${bondedBars}; R=${strengthRatio.toFixed(3)}`, criterion: `φMn ≥ Mu=${Mu.toFixed(1)} kN·m` },
    { label: 'Shear screen', equation: "φVc=0.75·0.17√f'c·bwd", substitution: `b=${input.b} mm, d=${d.toFixed(0)} mm, Vu=${Vu.toFixed(1)} kN`, result: `φVc,screen=${phiVcScreen.toFixed(1)} kN; Av/s=${requiredAvsPerS.toFixed(3)} mm²/mm`, criterion: input.verifiedShearCapacity ? `verified φVn=${input.verifiedShearCapacity.toFixed(1)} kN` : 'verified PT shear capacity required' },
  ];
  return { input, force, stations, Mu, Vu, fps, phiMnPt, strengthRatio, bondedAsRequired, bondedAsUsed, bondedBars,
    phiVcScreen, requiredAvsPerS, shearRatio, status, calculations, notes };
}
