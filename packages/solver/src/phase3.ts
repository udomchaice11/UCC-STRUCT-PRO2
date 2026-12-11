// Phase 3 — code-complete concrete design checks.
// Analysis units are kN, m and kN·m. Reinforcement calculations use N, mm and MPa.
import type { AnalysisResult, LoadResult, Model } from './types';
import type { BeamDesign, ColumnDesign, FootingDesign, SlabDesign, Status } from './design';

const EPS = 1e-12;
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const floor25 = (value: number) => Math.max(25, Math.floor(value / 25) * 25);

export interface MomentMagnificationInput {
  Pu: number;
  M1: number;
  M2: number;
  E: number;
  I: number;
  kLu: number;
  braced: boolean;
  betaDns?: number;
}

export interface MomentMagnificationResult {
  Pc: number;
  Cm: number;
  delta: number;
  magnifiedMoment: number;
  stable: boolean;
}

/** ACI 318-19 6.6.4 member moment magnification. E is kN/m², I is m⁴, forces are kN. */
export function momentMagnification(input: MomentMagnificationInput): MomentMagnificationResult {
  const { Pu, M1, M2, E, I, kLu, braced } = input;
  const betaDns = Math.max(0, input.betaDns ?? 0);
  const EI = (0.4 * E * I) / (1 + betaDns);
  const Pc = kLu > EPS ? Math.PI ** 2 * EI / kLu ** 2 : Number.POSITIVE_INFINITY;
  const signedRatio = Math.abs(M2) > EPS ? clamp(M1 / M2, -1, 1) : 0;
  const Cm = braced ? clamp(0.6 - 0.4 * signedRatio, 0.4, 1) : 1;
  const denominator = 1 - Math.max(0, Pu) / Math.max(0.75 * Pc, EPS);
  const stable = denominator > 0;
  const delta = stable ? Math.max(1, Cm / denominator) : Number.POSITIVE_INFINITY;
  return { Pc, Cm, delta, magnifiedMoment: Math.abs(M2) * delta, stable };
}

export interface ColumnSlendernessResult {
  standard: 'ACI 318-19 6.6.4/6.7';
  method: 'moment-magnification' | 'second-order';
  braced: boolean;
  lu: number;
  k: number;
  lambda2: number;
  lambda3: number;
  limit2: number;
  limit3: number;
  slender2: boolean;
  slender3: boolean;
  Pc2: number;
  Pc3: number;
  delta2: number;
  delta3: number;
  firstOrderM2: number;
  firstOrderM3: number;
  designM2: number;
  designM3: number;
  status: Status;
  notes: string[];
}

export interface StoryDriftCheck {
  caseId: string;
  story: string;
  axis: 'X' | 'Y';
  h: number;
  elasticDrift: number;
  designDrift: number;
  driftRatio: number;
  driftLimit: number;
  P: number;
  V: number;
  theta: number;
  thetaLimit: number;
  usedSecondOrder: boolean;
  status: Status;
}

function averageDisplacement(model: Model, result: LoadResult) {
  const sums = new Map<number, { ux: number; uy: number; n: number }>();
  model.nodes.forEach((node, index) => {
    const row = sums.get(node.z) ?? { ux: 0, uy: 0, n: 0 };
    row.ux += result.disp[index * 6];
    row.uy += result.disp[index * 6 + 1];
    row.n++;
    sums.set(node.z, row);
  });
  return sums;
}

/** Story drift and stability coefficient θ per DPT 1301/1302-61 seismic design workflow. */
export function checkStoryDrift(model: Model, analysis: AnalysisResult): StoryDriftCheck[] {
  const stories = [...(model.meta?.stories ?? [])].sort((a, b) => a.z - b.z);
  if (stories.length < 2) return [];
  const seismic = model.meta?.lateral?.seismic;
  const Cd = Math.max(1, seismic?.Cd ?? 1);
  const Ie = Math.max(EPS, seismic?.Ie ?? 1);
  // Ordinary Risk Category I/II limit. A project-specific stricter limit remains the engineer's responsibility.
  const driftLimit = 0.02;
  const thetaLimit = Math.min(0.25, 0.5 / Cd);
  const weight = model.meta?.seismicWeight ?? [];
  const nodeZ = new Map(model.nodes.map((node) => [node.id, node.z]));
  const cases = model.cases.filter((item) => item.kind === 'seismic' || item.id === 'EX' || item.id === 'EY');
  const rows: StoryDriftCheck[] = [];
  for (const loadCase of cases) {
    const axis: 'X' | 'Y' = loadCase.id.toUpperCase().includes('Y') ? 'Y' : 'X';
    const secondOrder = !!analysis.pDelta?.converged;
    const result = (secondOrder ? analysis.pDelta?.cases[loadCase.id] : undefined) ?? analysis.cases[loadCase.id];
    if (!result) continue;
    const avg = averageDisplacement(model, result);
    for (let index = 1; index < stories.length; index++) {
      const top = stories[index], bottom = stories[index - 1];
      const a = avg.get(top.z), b = avg.get(bottom.z);
      if (!a || !b || !a.n || !b.n) continue;
      const elasticDrift = Math.abs(axis === 'X' ? a.ux / a.n - b.ux / b.n : a.uy / a.n - b.uy / b.n);
      const designDrift = Cd * elasticDrift / Ie;
      const h = top.z - bottom.z;
      const P = weight.length ? weight.slice(index).reduce((sum, value) => sum + Math.max(0, value ?? 0), 0) : 0;
      const V = model.nodalLoads.reduce((sum, load) => {
        if (load.case !== loadCase.id || (nodeZ.get(load.node) ?? -Infinity) < top.z - 1e-9) return sum;
        return sum + Math.abs(load.F[axis === 'X' ? 0 : 1]);
      }, 0);
      const theta = V > EPS && h > EPS ? (P * designDrift * Ie) / (V * h * Cd) : 0;
      const driftRatio = h > EPS ? designDrift / h : Number.POSITIVE_INFINITY;
      const status: Status = driftRatio > driftLimit + 1e-12 || theta > thetaLimit + 1e-12 ? 'fail'
        : theta > 0.1 + 1e-12 && !secondOrder ? 'warn' : 'ok';
      rows.push({ caseId: loadCase.id, story: top.name, axis, h, elasticDrift, designDrift, driftRatio, driftLimit, P, V, theta, thetaLimit, usedSecondOrder: secondOrder, status });
    }
  }
  return rows;
}

export interface JointDuctilityCheck {
  node: string;
  beams: string[];
  columns: string[];
  sumBeamMn: number;
  sumColumnMn: number;
  requiredColumnMn: number;
  ratio: number;
  status: Status;
}

export interface MemberDuctilityCheck {
  id: string;
  kind: 'beam' | 'column';
  capacityShear: number;
  analysisShear: number;
  designShear: number;
  providedShearCapacity: number;
  plasticHingeLength: number;
  hoopSpacingMax: number;
  hoopSpacingProvided: number;
  status: Status;
}

export interface DuctilitySummary {
  standard: 'ACI 318-19 Chapter 18';
  required: boolean;
  joints: JointDuctilityCheck[];
  members: MemberDuctilityCheck[];
  status: Status;
  notes: string[];
}

function beamNominalMoment(As: number, b: number, d: number, fc: number, fy: number, overstrength = 1) {
  const fs = overstrength * fy;
  const a = (As * fs) / Math.max(0.85 * fc * b, EPS);
  return Math.max(0, As * fs * (d - a / 2) / 1e6);
}

function capacityAt(points: { P: number; M: number }[], Pu: number) {
  let best = 0;
  for (let index = 0; index < points.length - 1; index++) {
    const a = points[index], b = points[index + 1];
    const low = Math.min(a.P, b.P), high = Math.max(a.P, b.P);
    if (Pu >= low && Pu <= high && high > low) best = Math.max(best, a.M + (b.M - a.M) * (Pu - a.P) / (b.P - a.P));
  }
  return best;
}

/** Strong-column/weak-beam, capacity-design shear and plastic-hinge transverse reinforcement checks. */
export function checkDuctility(model: Model, beams: BeamDesign[], columns: ColumnDesign[]): DuctilitySummary {
  const required = model.cases.some((item) => item.kind === 'seismic') || !!model.meta?.lateral?.seismic;
  if (!required) return { standard: 'ACI 318-19 Chapter 18', required: false, joints: [], members: [], status: 'ok', notes: ['โมเดลไม่มีกรณีแผ่นดินไหว จึงไม่บังคับรายละเอียดกรอบต้านแรงแผ่นดินไหว'] };
  const beamMap = new Map(beams.map((item) => [item.id, item]));
  const columnMap = new Map(columns.map((item) => [item.id, item]));
  const material = new Map(model.materials.map((item) => [item.id, item]));
  const nodes = new Map(model.nodes.map((item) => [item.id, item]));
  const members: MemberDuctilityCheck[] = [];
  for (const member of model.members) {
    const mat = material.get(member.material);
    const fc = mat?.fc ?? 24, fy = mat?.fy ?? 390;
    if (member.kind === 'beam') {
      const beam = beamMap.get(member.id);
      if (!beam) continue;
      const mprI = Math.max(beamNominalMoment(beam.barsTopI.As, beam.b, beam.d, fc, fy, 1.25), beamNominalMoment(beam.barsBot.As, beam.b, beam.d, fc, fy, 1.25));
      const mprJ = Math.max(beamNominalMoment(beam.barsTopJ.As, beam.b, beam.d, fc, fy, 1.25), beamNominalMoment(beam.barsBot.As, beam.b, beam.d, fc, fy, 1.25));
      const capacityShear = beam.L > EPS ? (mprI + mprJ) / beam.L : Number.POSITIVE_INFINITY;
      const designShear = Math.max(beam.Vu, capacityShear);
      const spacingMax = floor25(Math.min(beam.d / 4, 6 * Math.min(beam.barsTopI.d, beam.barsTopJ.d, beam.barsBot.d), 150));
      const status: Status = beam.phiVn + 1e-9 < designShear || beam.s > spacingMax + 1e-9 ? 'fail' : 'ok';
      members.push({ id: member.id, kind: 'beam', capacityShear, analysisShear: beam.Vu, designShear, providedShearCapacity: beam.phiVn, plasticHingeLength: 2 * beam.h, hoopSpacingMax: spacingMax, hoopSpacingProvided: beam.s, status });
    } else if (member.kind === 'column') {
      const column = columnMap.get(member.id);
      if (!column) continue;
      const ni = nodes.get(member.i), nj = nodes.get(member.j);
      const length = ni && nj ? Math.hypot(nj.x - ni.x, nj.y - ni.y, nj.z - ni.z) : 0;
      const nominal = Math.max(capacityAt(column.curve2, column.Pu), capacityAt(column.curve3, column.Pu)) / 0.65;
      const capacityShear = length > EPS ? 2 * nominal / length : Number.POSITIVE_INFINITY;
      const designShear = Math.max(column.Vu, capacityShear);
      const hx = Math.max(column.b, column.h) - 80;
      const s0 = clamp(100 + (350 - hx) / 3, 100, 150);
      const spacingMax = floor25(Math.min(Math.min(column.b, column.h) / 4, 6 * column.bars.d, s0));
      const hingeLength = Math.max(Math.max(column.b, column.h), length * 1000 / 6, 450);
      const provided = column.phiVn;
      const status: Status = provided + 1e-9 < designShear || column.s > spacingMax + 1e-9 ? 'fail' : 'ok';
      members.push({ id: member.id, kind: 'column', capacityShear, analysisShear: column.Vu, designShear, providedShearCapacity: provided, plasticHingeLength: hingeLength, hoopSpacingMax: spacingMax, hoopSpacingProvided: column.s, status });
    }
  }

  const joints: JointDuctilityCheck[] = [];
  for (const node of model.nodes) {
    const connected = model.members.filter((member) => member.i === node.id || member.j === node.id);
    const columnIds = connected.filter((member) => member.kind === 'column' && columnMap.has(member.id)).map((member) => member.id);
    if (!columnIds.length) continue;
    const byAxis = new Map<'X' | 'Y', string[]>();
    for (const member of connected.filter((item) => item.kind === 'beam' && beamMap.has(item.id))) {
      const a = nodes.get(member.i), b = nodes.get(member.j);
      const axis: 'X' | 'Y' = a && b && Math.abs(b.y - a.y) > Math.abs(b.x - a.x) ? 'Y' : 'X';
      const list = byAxis.get(axis) ?? []; list.push(member.id); byAxis.set(axis, list);
    }
    for (const [axis, beamIds] of byAxis) {
      if (!beamIds.length) continue;
      const sumBeamMn = beamIds.reduce((sum, id) => {
        const beam = beamMap.get(id)!;
        const member = model.members.find((item) => item.id === id)!;
        const mat = material.get(member.material);
        const top = member.i === node.id ? beam.barsTopI : beam.barsTopJ;
        return sum + Math.max(beamNominalMoment(top.As, beam.b, beam.d, mat?.fc ?? 24, mat?.fy ?? 390), beamNominalMoment(beam.barsBot.As, beam.b, beam.d, mat?.fc ?? 24, mat?.fy ?? 390));
      }, 0);
      const sumColumnMn = columnIds.reduce((sum, id) => {
        const column = columnMap.get(id)!;
        const curve = axis === 'X' ? column.curve3 : column.curve2;
        return sum + capacityAt(curve, column.Pu) / 0.65;
      }, 0);
      const requiredColumnMn = 1.2 * sumBeamMn;
      const ratio = requiredColumnMn > EPS ? sumColumnMn / requiredColumnMn : Number.POSITIVE_INFINITY;
      joints.push({ node: `${node.id}/${axis}`, beams: beamIds, columns: columnIds, sumBeamMn, sumColumnMn, requiredColumnMn, ratio, status: ratio + 1e-9 >= 1 ? 'ok' : 'fail' });
    }
  }
  const status: Status = [...joints, ...members].some((item) => item.status === 'fail') ? 'fail' : 'ok';
  return {
    standard: 'ACI 318-19 Chapter 18', required, joints, members, status,
    notes: ['ตรวจ ΣMnc ≥ 1.2ΣMnb ที่จุดต่อ', 'แรงเฉือนออกแบบไม่น้อยกว่าแรงจากกำลังดัด probable (ใช้ 1.25fy)', 'เขตบานพับพลาสติกตรวจระยะปลอกตาม ACI 318-19 Chapter 18'],
  };
}

export interface CalculationStep {
  title: string;
  input: string;
  equation: string;
  substitution: string;
  result: string;
  criteria: string;
  status: Status;
}

export interface MemberCalculation {
  id: string;
  kind: 'beam' | 'column' | 'slab' | 'footing';
  status: Status;
  steps: CalculationStep[];
}

const n = (value: number, digits = 2) => Number.isFinite(value) ? value.toFixed(digits) : '∞';

/** Produces auditable Input → equation → substitution → result → criteria rows for every designed item. */
export function buildCalculationReport(beams: BeamDesign[], columns: ColumnDesign[], slabs: SlabDesign[], footings: FootingDesign[]): MemberCalculation[] {
  const rows: MemberCalculation[] = [];
  for (const beam of beams) {
    rows.push({ id: beam.id, kind: 'beam', status: beam.status, steps: [
      { title: 'ข้อมูลหน้าตัดและแรงออกแบบ', input: `b=${beam.b} mm, h=${beam.h} mm, d=${n(beam.d, 0)} mm, L=${n(beam.L)} m`, equation: 'ใช้ envelope จากชุดกำลังทุกชุด', substitution: `Mu−i=${n(beam.top.i)}, Mu−j=${n(beam.top.j)}, Mu+=${n(beam.bot)} kN·m`, result: `Vu=${n(beam.Vu)} kN`, criteria: 'ใช้ค่าที่ให้ผลร้ายที่สุดของชิ้นส่วน', status: beam.status },
      { title: 'กำลังดัด', input: `As บน i/j=${n(beam.barsTopI.As, 0)}/${n(beam.barsTopJ.As, 0)} mm²; As ล่าง=${n(beam.barsBot.As, 0)} mm²`, equation: 'φMn = 0.9 As fy(d−a/2)', substitution: `${beam.barsTopI.label}; ${beam.barsTopJ.label}; ${beam.barsBot.label}`, result: `อัตราส่วนรวม=${n(beam.ratio, 3)}`, criteria: 'Mu/φMn ≤ 1.00', status: beam.ratio <= 1 ? 'ok' : 'fail' },
      { title: 'แรงเฉือนและรายละเอียดความเหนียว', input: `Vu,analysis=${n(beam.Vu)} kN`, equation: 'Ve=(Mpr,i+Mpr,j)/L; Vu,design=max(Vu,analysis,Ve)', substitution: beam.ductility ? `Ve=${n(beam.ductility.capacityShear)}; smax=${n(beam.ductility.hoopSpacingMax, 0)} mm` : 'ไม่มีกรณีแผ่นดินไหว', result: `φVn=${n(beam.phiVn)} kN; ปลอก ${beam.stirrup}@${beam.s} mm`, criteria: beam.ductility ? 'φVn ≥ Vu,design และ s ≤ smax' : 'φVn ≥ Vu', status: beam.ductility?.status ?? (beam.phiVn >= beam.Vu ? 'ok' : 'fail') },
      { title: 'การแอ่นตัว', input: `Δ=${n(beam.defl * 1000)} mm, L=${n(beam.L)} m`, equation: 'Δallow=L/240', substitution: `${n(beam.L * 1000, 0)}/240`, result: `Δallow=${n(beam.deflAllow * 1000)} mm`, criteria: 'Δ ≤ Δallow', status: beam.defl <= beam.deflAllow ? 'ok' : 'fail' },
    ] });
  }
  for (const column of columns) {
    const sl = column.slenderness;
    rows.push({ id: column.id, kind: 'column', status: column.status, steps: [
      { title: 'ข้อมูลหน้าตัดและแรงออกแบบ', input: `b×h=${column.b}×${column.h} mm; ${column.bars.label}; ρ=${n(column.rho * 100)}%`, equation: 'เลือก envelope Pu, Mu2, Mu3 และ Vu', substitution: `Pu=${n(column.Pu)} kN; Mu2=${n(column.Mu2)}; Mu3=${n(column.Mu3)} kN·m`, result: `ชุดวิกฤต: ${column.governing || '—'}`, criteria: '1% ≤ ρ ≤ 6%', status: column.rho >= 0.01 && column.rho <= 0.06 ? 'ok' : 'fail' },
      { title: 'ความชะลูด', input: sl ? `lu=${n(sl.lu)} m; k=${n(sl.k)}; kLu/r2=${n(sl.lambda2)}; kLu/r3=${n(sl.lambda3)}` : 'ไม่มีความยาว/สภาพยึดรั้งจากโมเดล', equation: sl?.method === 'second-order' ? 'ใช้ผล second-order elastic analysis ตาม ACI 6.7' : 'Pc=π²(0.4EcIg)/(kLu)²; δ=Cm/[1−Pu/(0.75Pc)]', substitution: sl ? `Pc2=${n(sl.Pc2)} kN; Pc3=${n(sl.Pc3)} kN; δ2=${n(sl.delta2, 3)}; δ3=${n(sl.delta3, 3)}` : '—', result: sl ? `Mu2=${n(sl.designM2)}; Mu3=${n(sl.designM3)} kN·m` : 'ไม่ได้ประเมินในโมดูลเดี่ยว', criteria: sl ? 'รวมผลความชะลูดในโมเมนต์ออกแบบแล้ว' : 'ต้องกำหนด lu, k และ Ec ก่อนใช้จริง', status: sl?.status ?? 'warn' },
      { title: 'ปฏิสัมพันธ์แรงอัด–ดัดสองแกน', input: `Pu=${n(column.Pu)} kN; Mu2=${n(column.Mu2)}; Mu3=${n(column.Mu3)} kN·m`, equation: 'Mu3/φMn3 + Mu2/φMn2 ≤ 1.0', substitution: `เส้นปฏิสัมพันธ์จาก strain compatibility ของ ${column.bars.label}`, result: `อัตราส่วน=${n(column.ratio, 3)}`, criteria: 'อัตราส่วน ≤ 1.00', status: column.ratio <= 1 ? 'ok' : 'fail' },
      { title: 'แรงเฉือนและปลอกเขตบานพับพลาสติก', input: `Vu,analysis=${n(column.Vu)} kN`, equation: 'Ve=(Mpr,top+Mpr,bottom)/lu; Vu,design=max(Vu,analysis,Ve)', substitution: column.ductility ? `Ve=${n(column.ductility.capacityShear)} kN; lo=${n(column.ductility.plasticHingeLength, 0)} mm` : 'ไม่มีกรณีแผ่นดินไหว', result: `${column.tie}@${column.s} mm`, criteria: column.ductility ? `s ≤ ${n(column.ductility.hoopSpacingMax, 0)} mm และ φVn ≥ Vu,design` : 'ตรวจแรงเฉือนตาม ACI Chapter 22', status: column.ductility?.status ?? (column.shearRatio <= 1 ? 'ok' : 'fail') },
    ] });
  }
  for (const slab of slabs) rows.push({ id: slab.id, kind: 'slab', status: slab.status, steps: [{ title: 'ออกแบบแผงพื้น', input: `lx×ly=${n(slab.lx)}×${n(slab.ly)} m; t=${n(slab.t * 1000, 0)} mm; wu=${n(slab.wu)} kN/m²`, equation: 'Mu=αwuL² และ As จาก strength design', substitution: `ทางสั้น ${slab.short.bars}/${slab.short.barsNeg}; ทางยาว ${slab.long.bars}/${slab.long.barsNeg}`, result: `tmin=${n(slab.tmin * 1000, 0)} mm`, criteria: 'กำลังดัด/เฉือนผ่านและ t ≥ tmin หรือมีการตรวจการแอ่นตัว', status: slab.status }] });
  for (const footing of footings) rows.push({ id: footing.node, kind: 'footing', status: footing.status, steps: [{ title: 'ออกแบบฐานราก', input: `Ps=${n(footing.Ps)} kN; Pu=${n(footing.Pu)} kN; B=${n(footing.B)} m`, equation: 'qu=Pu/B²; ตรวจ punching, one-way shear และ flexure', substitution: `qu=${n(footing.qu)} kN/m²; h=${n(footing.h)} m`, result: `${footing.bars}`, criteria: 'Vu ≤ φVc ทั้งสองกลไก และ Mu ≤ φMn', status: footing.status }] });
  return rows;
}
