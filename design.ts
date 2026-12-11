// Reinforced concrete design, strength method (ACI 318 basis, same flexure/shear basis as the EIT strength method).
// Units inside: N, mm, MPa. Inputs from analysis in kN, m.
import { memberStations, type Stations } from './diagram';
import { lookup } from './lookup';
import { slabLoadForCase } from './slabs';
import { designStripForces } from './shellMesh';
import { checkPunchingShear } from './punchingShear';
import { designPtSlab, type PtSlabDesignResult } from './ptDesign';
import type { AnalysisResult, Model, SlabPanel } from './types';
import {
  buildCalculationReport, checkDuctility, checkStoryDrift, momentMagnification,
  type ColumnSlendernessResult, type MemberDuctilityCheck,
  type DuctilitySummary, type StoryDriftCheck, type MemberCalculation,
} from './phase3';

export const ES = 200000;
const area = (d: number) => (Math.PI * d * d) / 4;
export const beta1 = (fc: number) => (fc <= 28 ? 0.85 : Math.max(0.65, 0.85 - (0.05 * (fc - 28)) / 7));
const floor25 = (v: number) => Math.floor(v / 25) * 25;

export interface Bars { n: number; d: number; layers: number; As: number; label: string }
export type Status = 'ok' | 'warn' | 'fail';
export const CONCRETE_DESIGN_CODES = { eit: 'วสท. วิธีกำลัง — Partial (สูตรที่ยังไม่แยกใช้ฐาน ACI)', aci: 'ACI 318-19' } as const;
export type ConcreteDesignCode = keyof typeof CONCRETE_DESIGN_CODES;

export function flexureAs(MukNm: number, b: number, d: number, fc: number, fy: number) {
  const Mu = Math.abs(MukNm) * 1e6;
  const phi = 0.9;
  const Rn = Mu / (phi * b * d * d);
  const disc = 1 - (2 * Rn) / (0.85 * fc);
  const rhoMin = Math.max((0.25 * Math.sqrt(fc)) / fy, 1.4 / fy);
  const rhoTC = ((0.85 * beta1(fc) * fc) / fy) * (0.003 / 0.008);
  if (disc < 0) return { As: NaN, rho: NaN, ok: false, msg: 'หน้าตัดรับโมเมนต์ไม่พอ ต้องเพิ่มความลึก' };
  const rho = ((0.85 * fc) / fy) * (1 - Math.sqrt(disc));
  if (rho > rhoTC) return { As: rho * b * d, rho, ok: false, msg: 'เหล็กเกินขีดควบคุมด้วยแรงดึง ต้องเพิ่มความลึกหรือใช้เหล็กรับแรงอัด' };
  const Asreq = rho * b * d;
  const As = Mu > 0 ? Math.max(Asreq, Math.min(rhoMin * b * d, (4 / 3) * Asreq)) : 0;
  return { As, rho, ok: true, msg: '' };
}

export function phiMn(As: number, b: number, d: number, fc: number, fy: number): number {
  const a = (As * fy) / (0.85 * fc * b);
  return (0.9 * As * fy * (d - a / 2)) / 1e6; // kN·m
}

export function chooseBars(As: number, width: number, cover: number, ds: number, sizes = [16, 20, 25]): Bars {
  const need = Math.max(As, 0);
  for (const db of sizes) {
    const n = Math.max(2, Math.ceil(need / area(db)));
    const room = width - 2 * (cover + ds);
    if (n * db + (n - 1) * Math.max(25, db) <= room) return { n, d: db, layers: 1, As: n * area(db), label: `${n}-DB${db}` };
  }
  const db = sizes[sizes.length - 1];
  const n = Math.max(2, Math.ceil(need / area(db)));
  return { n, d: db, layers: 2, As: n * area(db), label: `${n}-DB${db} (2 ชั้น)` };
}

const stirrupDia = (fys: number) => (fys <= 300 ? 9 : 10);
const stirrupName = (fys: number) => (fys <= 300 ? 'RB9' : 'DB10');

// ───────────────────────── Beams ─────────────────────────
export interface BeamDesign {
  id: string;
  b: number; h: number; d: number; L: number;
  top: { i: number; j: number; mid: number };
  bot: number;
  barsTopI: Bars; barsTopJ: Bars; barsBot: Bars;
  Vu: number; phiVn: number; stirrup: string; s: number;
  Tu: number; Tth: number;
  defl: number; deflAllow: number;
  ratio: number; status: Status; notes: string[];
  ductility?: MemberDuctilityCheck;
  /** Design group mark (B1, …) when designed together with other beams */
  mark?: string;
}

/** Section, materials and design forces of one beam (or of a design group's envelope). b, h mm; L m; moments kN·m; forces kN; defl m. */
export interface BeamInput {
  id: string;
  b: number; h: number; L: number;
  fc: number; fy: number; fys: number;
  mTopI: number; mTopJ: number; mTopMid: number; mBot: number;
  Vu: number; Tu: number; defl: number;
}

/** Collects the strength-combination envelope and service deflection of a beam from the analysis. */
export function beamDemands(model: Model, a: AnalysisResult, id: string): BeamInput {
  const lk = lookup(model);
  const mem = lk.member.get(id)!;
  const sec = lk.section.get(mem.section)!;
  const mat = lk.material.get(mem.material)!;
  const fc = mat.fc ?? 24, fy = mat.fy ?? 390, fys = mat.fys ?? 235;
  const b = (sec.shape?.b ?? 0.3) * 1000, h = (sec.shape?.h ?? 0.6) * 1000;
  const d = h - 40 - stirrupDia(fys) - 10;
  let mTopI = 0, mTopJ = 0, mTopMid = 0, mBot = 0, Vu = 0, Tu = 0, L = 0;
  for (const cb of model.combos) {
    if (cb.kind === 'service') continue;
    const r = (a.pDelta?.converged ? a.pDelta.combos[cb.id] : undefined) ?? a.combos[cb.id];
    if (!r) continue;
    const st = memberStations(model, r, id, 21, false);
    L = st.L;
    st.s.forEach((s, k) => {
      const M = st.M3[k];
      if (M < 0) {
        if (s <= 0.25 * L) mTopI = Math.max(mTopI, -M);
        else if (s >= 0.75 * L) mTopJ = Math.max(mTopJ, -M);
        else mTopMid = Math.max(mTopMid, -M);
      } else mBot = Math.max(mBot, M);
      if (s >= d / 1000 - 1e-9 && s <= L - d / 1000 + 1e-9) Vu = Math.max(Vu, Math.abs(st.V2[k]));
      Tu = Math.max(Tu, Math.abs(st.T[k]));
    });
  }
  for (const axis of ['X', 'Y'] as const) {
    const spectrum = a.spectrum?.directions[axis].result?.end[id];
    if (!spectrum) continue;
    const seismicIds = new Set(model.cases.filter((item) => item.kind === 'seismic' && item.id.toUpperCase().includes(axis)).map((item) => item.id));
    const factor = Math.max(0, ...model.combos.filter((combo) => combo.kind !== 'service')
      .map((combo) => Math.max(0, ...Object.entries(combo.factors).filter(([caseId]) => seismicIds.has(caseId)).map(([, value]) => Math.abs(value)))));
    const m3i = factor * Math.abs(spectrum[5]), m3j = factor * Math.abs(spectrum[11]);
    mTopI = Math.max(mTopI, m3i); mTopJ = Math.max(mTopJ, m3j); mTopMid = Math.max(mTopMid, 0.5 * (m3i + m3j)); mBot = Math.max(mBot, m3i, m3j);
    Vu = Math.max(Vu, factor * Math.abs(spectrum[1]), factor * Math.abs(spectrum[7]));
    Tu = Math.max(Tu, factor * Math.abs(spectrum[3]), factor * Math.abs(spectrum[9]));
  }
  let defl = 0;
  const S = model.combos.find((c) => c.kind === 'service');
  const serviceResult = S ? ((a.pDelta?.converged ? a.pDelta.combos[S.id] : undefined) ?? a.combos[S.id]) : undefined;
  if (S && serviceResult) {
    const st = memberStations(model, serviceResult, id, 21, true);
    L = st.L;
    const z0 = st.defl[0][2], z1 = st.defl[st.defl.length - 1][2];
    st.defl.forEach((dd, k) => { defl = Math.max(defl, Math.abs(dd[2] - (z0 + ((z1 - z0) * k) / (st.defl.length - 1)))); });
  }
  return { id, b, h, L, fc, fy, fys, mTopI, mTopJ, mTopMid, mBot, Vu, Tu, defl };
}

/** Reinforcement of a rectangular beam from its design forces (ACI 318 strength design). */
export function designBeamSection(inp: BeamInput): BeamDesign {
  const { id, b, h, L, fc, fy, fys, mTopI, mTopJ, mTopMid, mBot, Vu, Tu, defl } = inp;
  const cover = 40, ds = stirrupDia(fys);
  const d = h - cover - ds - 10;
  const notes: string[] = [];
  const req = (M: number) => flexureAs(M, b, d, fc, fy);
  const fTi = req(Math.max(mTopI, mTopMid)), fTj = req(Math.max(mTopJ, mTopMid)), fB = req(mBot);
  let status: Status = 'ok';
  for (const f of [fTi, fTj, fB]) if (!f.ok) { status = 'fail'; notes.push(f.msg); }
  const asMin = Math.max((0.25 * Math.sqrt(fc)) / fy, 1.4 / fy) * b * d;
  const barsTopI = chooseBars(Math.max(fTi.As || 0, asMin * 0.5), b, cover, ds);
  const barsTopJ = chooseBars(Math.max(fTj.As || 0, asMin * 0.5), b, cover, ds);
  const barsBot = chooseBars(Math.max(fB.As || 0, asMin), b, cover, ds);
  // shear
  const Vc = 0.17 * Math.sqrt(fc) * b * d;
  const VuN = Vu * 1000;
  const Vs = Math.max(0, VuN / 0.75 - Vc);
  const Av = 2 * area(ds);
  let s = Math.min(Vs <= 0.33 * Math.sqrt(fc) * b * d ? Math.min(d / 2, 600) : Math.min(d / 4, 300));
  if (Vs > 0) s = Math.min(s, (Av * fys * d) / Vs);
  if (VuN > 0.5 * 0.75 * Vc) s = Math.min(s, Av / Math.max((0.062 * Math.sqrt(fc) * b) / fys, (0.35 * b) / fys));
  s = floor25(s);
  if (Vs > 0.66 * Math.sqrt(fc) * b * d) { status = 'fail'; notes.push('แรงเฉือนเกินกำลังหน้าตัด ต้องขยายหน้าตัด'); }
  if (s < 75) { status = 'fail'; notes.push('ระยะเหล็กปลอกน้อยกว่า 75 mm ต้องขยายหน้าตัด'); s = 75; }
  const phiVn = (0.75 * (Vc + (Av * fys * d) / s)) / 1000;
  // torsion threshold
  const Acp = b * h, pcp = 2 * (b + h);
  const Tth = (0.75 * 0.083 * Math.sqrt(fc) * (Acp * Acp) / pcp) / 1e6;
  if (Tu > Tth) { if (status === 'ok') status = 'warn'; notes.push(`แรงบิด ${Tu.toFixed(1)} kN·m เกินค่าที่ละเลยได้ ${Tth.toFixed(1)} kN·m ต้องเสริมเหล็กรับแรงบิด (ยังไม่ออกแบบอัตโนมัติ)`); }
  const deflAllow = L / 240;
  const ratio = Math.max(
    mTopI / phiMn(barsTopI.As, b, d, fc, fy),
    mTopJ / phiMn(barsTopJ.As, b, d, fc, fy),
    mBot / phiMn(barsBot.As, b, d, fc, fy),
    Vu / phiVn,
    deflAllow > 0 ? defl / deflAllow : 0,
  );
  if (status === 'ok' && ratio > 1) status = 'fail';
  return { id, b, h, d, L, top: { i: mTopI, j: mTopJ, mid: mTopMid }, bot: mBot, barsTopI, barsTopJ, barsBot, Vu, phiVn, stirrup: stirrupName(fys), s, Tu, Tth, defl, deflAllow, ratio, status, notes };
}

export function designBeam(model: Model, a: AnalysisResult, id: string): BeamDesign {
  const result = designBeamSection(beamDemands(model, a, id));
  if (a.spectrum) result.notes.push('รวม Response Spectrum member-force envelope (CQC/SRSS) ใน Mu, Vu และ Tu แล้ว');
  return result;
}

// ───────────────────────── Columns ─────────────────────────
export interface PMPoint { P: number; M: number }
export interface ColumnDesign {
  id: string;
  b: number; h: number;
  Pu: number; Mu3: number; Mu2: number; Vu: number;
  bars: Bars; rho: number;
  tie: string; s: number;
  ratio: number; status: Status; notes: string[];
  curve3: PMPoint[]; curve2: PMPoint[];
  governing: string;
  /** Vu/φVn from the ordinary column shear check. */
  shearRatio: number;
  phiVn: number;
  slenderness?: ColumnSlendernessResult;
  ductility?: MemberDuctilityCheck;
  mark?: string;
}

function barLayout(b: number, h: number, nt: number, cc: number): [number, number][] {
  const per = nt / 4 + 1; // bars per face incl. corners
  const xs: [number, number][] = [];
  const x0 = b / 2 - cc, y0 = h / 2 - cc;
  for (let k = 0; k < per; k++) {
    const t = per === 1 ? 0 : k / (per - 1);
    xs.push([-x0 + 2 * x0 * t, -y0], [-x0 + 2 * x0 * t, y0]);
  }
  for (let k = 1; k < per - 1; k++) {
    const t = k / (per - 1);
    xs.push([-x0, -y0 + 2 * y0 * t], [x0, -y0 + 2 * y0 * t]);
  }
  return xs;
}

/** Interaction curve (φPn, φMn) in kN, kN·m for bending that compresses the +y face; depth along y = h. */
const pmCache = new Map<string, { pts: PMPoint[]; Pmax: number; Pt: number }>();
export function interaction(b: number, h: number, bars: [number, number][], Ab: number, fc: number, fy: number): { pts: PMPoint[]; Pmax: number; Pt: number } {
  const key = `${b}|${h}|${Ab}|${fc}|${fy}|${bars.map((p) => p.join(',')).join(';')}`;
  const hit = pmCache.get(key);
  if (hit) return hit;
  const r = interactionCurve(b, h, bars, Ab, fc, fy);
  if (pmCache.size > 2000) pmCache.clear();
  pmCache.set(key, r);
  return r;
}

function interactionCurve(b: number, h: number, bars: [number, number][], Ab: number, fc: number, fy: number): { pts: PMPoint[]; Pmax: number; Pt: number } {
  const b1 = beta1(fc);
  const Ast = bars.length * Ab;
  const P0 = 0.85 * fc * (b * h - Ast) + fy * Ast;
  const Pmax = 0.8 * 0.65 * P0;
  const Pt = -0.9 * fy * Ast;
  const ey = fy / ES;
  const pts: PMPoint[] = [{ P: Pt / 1000, M: 0 }];
  const dt = Math.max(...bars.map(([, y]) => h / 2 - y));
  for (let k = 1; k <= 80; k++) {
    const c = (k / 80) * 1.6 * h;
    const a = Math.min(b1 * c, h);
    let P = 0.85 * fc * a * b, M = 0.85 * fc * a * b * (h / 2 - a / 2);
    for (const [, y] of bars) {
      const di = h / 2 - y;
      const es = (0.003 * (c - di)) / c;
      let fs = Math.max(-fy, Math.min(fy, ES * es));
      if (di < a) fs -= 0.85 * fc;
      P += fs * Ab;
      M += fs * Ab * (h / 2 - di);
    }
    const et = (0.003 * (dt - c)) / c;
    const phi = et <= ey ? 0.65 : et >= ey + 0.003 ? 0.9 : 0.65 + (0.25 * (et - ey)) / 0.003;
    pts.push({ P: Math.min(phi * P, Pmax) / 1000, M: Math.max(0, (phi * M) / 1e6) });
  }
  pts.push({ P: Pmax / 1000, M: 0 });
  return { pts, Pmax: Pmax / 1000, Pt: Pt / 1000 };
}

/** φMn available at axial load Pu (kN) from an interaction curve. */
export function mCapacity(pts: PMPoint[], Pu: number): number {
  let best = 0;
  for (let k = 0; k < pts.length - 1; k++) {
    const p = pts[k], q = pts[k + 1];
    const lo = Math.min(p.P, q.P), hi = Math.max(p.P, q.P);
    if (Pu >= lo && Pu <= hi && hi > lo) best = Math.max(best, p.M + ((q.M - p.M) * (Pu - p.P)) / (q.P - p.P));
  }
  return best;
}

const COLUMN_OPTIONS: [number, number][] = [[4, 16], [4, 20], [8, 16], [4, 25], [8, 20], [12, 16], [8, 25], [12, 20], [16, 20], [12, 25], [16, 25], [20, 25], [16, 28], [20, 28], [24, 28]];

export interface ColumnDemand { Pu: number; M3: number; M2: number; name: string }
/** Section, materials and demands of one column (or a design group's members together). b, h mm. */
export interface ColumnInput { id: string; b: number; h: number; fc: number; fy: number; fys: number; demands: ColumnDemand[]; Vu: number; slenderness?: ColumnSlendernessResult }

export function columnDemands(model: Model, a: AnalysisResult, id: string): ColumnInput {
  const lk = lookup(model);
  const mem = lk.member.get(id)!;
  const sec = lk.section.get(mem.section)!;
  const mat = lk.material.get(mem.material)!;
  const fc = mat.fc ?? 24, fy = mat.fy ?? 390, fys = mat.fys ?? 235;
  const b = (sec.shape?.b ?? 0.4) * 1000, h = (sec.shape?.h ?? 0.4) * 1000;
  const demands: ColumnDemand[] = [];
  let Vu = 0;
  const ni = lk.node.get(mem.i)!, nj = lk.node.get(mem.j)!;
  const lu = Math.hypot(nj.x - ni.x, nj.y - ni.y, nj.z - ni.z);
  const k = 1;
  const braced = !!model.shells?.some((shell) => shell.kind === 'wall' || shell.kind === 'core');
  const r2 = Math.sqrt(Math.max(sec.I22, 0) / Math.max(sec.A, 1e-12));
  const r3 = Math.sqrt(Math.max(sec.I33, 0) / Math.max(sec.A, 1e-12));
  const lambda2 = r2 > 0 ? k * lu / r2 : Number.POSITIVE_INFINITY;
  const lambda3 = r3 > 0 ? k * lu / r3 : Number.POSITIVE_INFINITY;
  let limit2 = braced ? 40 : 22, limit3 = limit2;
  let Pc2 = Number.POSITIVE_INFINITY, Pc3 = Number.POSITIVE_INFINITY;
  let delta2 = 1, delta3 = 1, firstOrderM2 = 0, firstOrderM3 = 0, designM2 = 0, designM3 = 0;
  let stable = true;
  const useSecondOrder = !!a.pDelta?.converged;
  const endPair = (values: number[]) => {
    const ends = [values[0] ?? 0, values.at(-1) ?? 0];
    return Math.abs(ends[0]) <= Math.abs(ends[1]) ? { M1: ends[0], M2: ends[1] } : { M1: ends[1], M2: ends[0] };
  };
  for (const cb of model.combos) {
    if (cb.kind === 'service') continue;
    const first = a.combos[cb.id];
    if (!first) continue;
    const firstSt: Stations = memberStations(model, first, id, 5, false);
    const source = (useSecondOrder ? a.pDelta?.combos[cb.id] : undefined) ?? first;
    const st: Stations = memberStations(model, source, id, 5, false);
    const Pu = Math.max(0, -firstSt.N[0], -(firstSt.N.at(-1) ?? 0));
    const pair2 = endPair(firstSt.M2), pair3 = endPair(firstSt.M3);
    const first2 = Math.max(Math.abs(pair2.M1), Math.abs(pair2.M2));
    const first3 = Math.max(Math.abs(pair3.M1), Math.abs(pair3.M2));
    let dm2 = Math.max(Math.abs(st.M2[0]), Math.abs(st.M2.at(-1) ?? 0));
    let dm3 = Math.max(Math.abs(st.M3[0]), Math.abs(st.M3.at(-1) ?? 0));
    if (useSecondOrder) {
      delta2 = Math.max(delta2, first2 > 1e-12 ? dm2 / first2 : 1);
      delta3 = Math.max(delta3, first3 > 1e-12 ? dm3 / first3 : 1);
    } else {
      const m2 = momentMagnification({ Pu, M1: pair2.M1, M2: pair2.M2, E: mat.E, I: sec.I22, kLu: k * lu, braced });
      const m3 = momentMagnification({ Pu, M1: pair3.M1, M2: pair3.M2, E: mat.E, I: sec.I33, kLu: k * lu, braced });
      Pc2 = Math.min(Pc2, m2.Pc); Pc3 = Math.min(Pc3, m3.Pc);
      delta2 = Math.max(delta2, m2.delta); delta3 = Math.max(delta3, m3.delta);
      stable = stable && m2.stable && m3.stable;
      dm2 = m2.magnifiedMoment; dm3 = m3.magnifiedMoment;
      if (braced) {
        limit2 = Math.min(limit2, Math.min(40, Math.max(22, 34 - 12 * (Math.abs(pair2.M2) > 1e-12 ? pair2.M1 / pair2.M2 : 0))));
        limit3 = Math.min(limit3, Math.min(40, Math.max(22, 34 - 12 * (Math.abs(pair3.M2) > 1e-12 ? pair3.M1 / pair3.M2 : 0))));
      }
    }
    firstOrderM2 = Math.max(firstOrderM2, first2); firstOrderM3 = Math.max(firstOrderM3, first3);
    designM2 = Math.max(designM2, dm2); designM3 = Math.max(designM3, dm3);
    for (const at of [0, st.s.length - 1]) demands.push({ Pu: Math.max(0, -st.N[at]), M3: dm3, M2: dm2, name: `${cb.name}${useSecondOrder ? ' · P-Delta' : ' · δ'}` });
    Vu = Math.max(Vu, ...st.V2.map(Math.abs), ...st.V3.map(Math.abs));
  }
  if (a.spectrum) {
    const basePu = Math.max(0, ...demands.map((item) => item.Pu));
    for (const axis of ['X', 'Y'] as const) {
      const spectrum = a.spectrum.directions[axis].result?.end[id];
      if (!spectrum) continue;
      const seismicIds = new Set(model.cases.filter((item) => item.kind === 'seismic' && item.id.toUpperCase().includes(axis)).map((item) => item.id));
      const factor = Math.max(0, ...model.combos.filter((combo) => combo.kind !== 'service')
        .map((combo) => Math.max(0, ...Object.entries(combo.factors).filter(([caseId]) => seismicIds.has(caseId)).map(([, value]) => Math.abs(value)))));
      const N = factor * Math.max(Math.abs(spectrum[0]), Math.abs(spectrum[6]));
      const M2 = factor * Math.max(Math.abs(spectrum[4]), Math.abs(spectrum[10]));
      const M3 = factor * Math.max(Math.abs(spectrum[5]), Math.abs(spectrum[11]));
      designM2 = Math.max(designM2, M2); designM3 = Math.max(designM3, M3);
      demands.push({ Pu: basePu + N, M2, M3, name: `Response Spectrum ${axis} ${a.spectrum.method} envelope` });
      Vu = Math.max(Vu, factor * Math.abs(spectrum[1]), factor * Math.abs(spectrum[2]), factor * Math.abs(spectrum[7]), factor * Math.abs(spectrum[8]));
    }
  }
  if (useSecondOrder) {
    // Euler loads are still reported for traceability even though ACI 6.7 second-order forces govern.
    Pc2 = Math.PI ** 2 * 0.4 * mat.E * sec.I22 / Math.max((k * lu) ** 2, 1e-12);
    Pc3 = Math.PI ** 2 * 0.4 * mat.E * sec.I33 / Math.max((k * lu) ** 2, 1e-12);
  }
  const notes = [braced ? 'จัดเป็นโครงยึดรั้งเพราะมี wall/core shell' : 'จัดเป็นโครงไม่ยึดรั้งแบบอนุรักษ์'];
  if (model.analysis?.pDelta && !a.pDelta?.converged) notes.push('ผล P-Delta ไม่ลู่เข้า จึงย้อนใช้ moment magnification');
  const slenderness: ColumnSlendernessResult = {
    standard: 'ACI 318-19 6.6.4/6.7', method: useSecondOrder ? 'second-order' : 'moment-magnification', braced, lu, k,
    lambda2, lambda3, limit2, limit3, slender2: lambda2 > limit2, slender3: lambda3 > limit3,
    Pc2, Pc3, delta2, delta3, firstOrderM2, firstOrderM3, designM2, designM3,
    status: stable ? 'ok' : 'fail', notes,
  };
  return { id, b, h, fc, fy, fys, demands, Vu, slenderness };
}

export function designColumn(model: Model, a: AnalysisResult, id: string): ColumnDesign {
  const result = designColumnSection(columnDemands(model, a, id));
  if (a.spectrum) result.notes.push('รวม Response Spectrum member-force envelope (CQC/SRSS) กับแรงอัดมากสุดแบบอนุรักษ์แล้ว');
  return result;
}

/** Longitudinal bars (P–M interaction, both axes) and ties of a rectangular column. */
export function designColumnSection(inp: ColumnInput): ColumnDesign {
  const { id, b, h, fc, fy, fys, demands, Vu, slenderness } = inp;
  const notes: string[] = [];
  const tieD = stirrupDia(fys);
  type Choice = { bars: Bars; ratio: number; curve3: PMPoint[]; curve2: PMPoint[]; gov: string };
  let chosen: Choice | null = null;
  let last: Choice | null = null;
  for (const [nt, db] of COLUMN_OPTIONS) {
    const As = nt * area(db);
    const rho = As / (b * h);
    if (rho < 0.01 - 1e-9) continue;
    if (rho > 0.06) break;
    const cc = 40 + tieD + db / 2;
    const lay = barLayout(b, h, nt, cc);
    const c3 = interaction(b, h, lay, area(db), fc, fy);
    const c2 = interaction(h, b, lay.map(([x, y]) => [y, x]), area(db), fc, fy);
    let worst = 0, gov = '';
    for (const dm of demands) {
      let r: number;
      if (dm.Pu > c3.Pmax) r = dm.Pu / c3.Pmax;
      else if (dm.Pu < c3.Pt) r = dm.Pu / c3.Pt;
      else {
        const m3 = mCapacity(c3.pts, dm.Pu), m2 = mCapacity(c2.pts, dm.Pu);
        r = (m3 > 0 ? dm.M3 / m3 : dm.M3 > 0 ? 9 : 0) + (m2 > 0 ? dm.M2 / m2 : dm.M2 > 0 ? 9 : 0);
        r = Math.max(r, dm.Pu / c3.Pmax);
      }
      if (r > worst) { worst = r; gov = dm.name; }
    }
    last = { bars: { n: nt, d: db, layers: 1, As, label: `${nt}-DB${db}` }, ratio: worst, curve3: c3.pts, curve2: c2.pts, gov };
    if (worst <= 1) { chosen = last; break; }
  }
  let status: Status = 'ok';
  if (!chosen) {
    chosen = last ?? { bars: { n: 4, d: 16, layers: 1, As: 4 * area(16), label: '4-DB16' }, ratio: 9, curve3: [], curve2: [], gov: '' };
    status = 'fail';
    notes.push('เหล็กยืนเกิน 6% แล้วยังไม่พอ ต้องขยายหน้าตัดเสา');
  }
  const s = floor25(Math.min(16 * chosen.bars.d, 48 * tieD, Math.min(b, h)));
  const Pmin = Math.max(0, Math.min(...demands.map((d) => d.Pu)));
  const dcol = Math.min(b, h) - 40 - tieD - chosen.bars.d / 2;
  const Vc = 0.17 * (1 + (Pmin * 1000) / (14 * b * h)) * Math.sqrt(fc) * Math.min(b, h) * dcol;
  const phiVn = (0.75 * (Vc + (2 * area(tieD) * fys * dcol) / s)) / 1000;
  if (Vu > phiVn) { status = 'fail'; notes.push(`แรงเฉือน ${Vu.toFixed(1)} kN เกินกำลัง ${phiVn.toFixed(1)} kN ต้องลดระยะเหล็กปลอก`); }
  if (slenderness) notes.push(`${slenderness.method === 'second-order' ? 'ใช้ผล P-Delta ตาม ACI 6.7' : 'ขยายโมเมนต์ตาม ACI 6.6.4'}: δ2=${slenderness.delta2.toFixed(3)}, δ3=${slenderness.delta3.toFixed(3)}`);
  else notes.push('โมดูลเดี่ยวไม่ได้รับ lu/k/EI จึงยังไม่ตรวจความชะลูด');
  const worst = demands.reduce((p, q) => (q.Pu > p.Pu ? q : p), demands[0] ?? { Pu: 0, M3: 0, M2: 0, name: '' });
  if (status === 'ok' && chosen.ratio > 1) status = 'fail';
  return {
    id, b, h, Pu: worst.Pu, Mu3: Math.max(...demands.map((d) => d.M3)), Mu2: Math.max(...demands.map((d) => d.M2)), Vu,
    bars: chosen.bars, rho: chosen.bars.As / (b * h), tie: stirrupName(fys), s, ratio: chosen.ratio, status, notes,
    curve3: chosen.curve3, curve2: chosen.curve2, governing: chosen.gov, phiVn, shearRatio: phiVn > 0 ? Vu / phiVn : Number.POSITIVE_INFINITY, slenderness,
  };
}

// ───────────────────────── Slabs (approximate) ─────────────────────────
export interface SlabDesign {
  id: string; type: SlabPanel['type']; story: string;
  lx: number; ly: number; t: number; tmin: number;
  wu: number;
  loadCombo?: string;
  oneWayShear?: { Vu: number; phiVc: number };
  punching?: { node: string; Vu: number; ratio: number; status: Status; source: 'shell-Q-envelope' }[];
  short: { neg: number; pos: number; bars: string; barsNeg: string };
  long: { neg: number; pos: number; bars: string; barsNeg: string };
  status: Status; notes: string[];
  pt?: PtSlabDesignResult;
}

function slabBars(MkNm: number, t: number, fc: number, fy: number, maxS: number) {
  const tmm = t * 1000;
  const db = tmm <= 120 ? 10 : 12;
  const d = tmm - 20 - db / 2;
  const f = flexureAs(MkNm, 1000, d, fc, fy);
  const As = Math.max(f.As || 0, 0.0018 * 1000 * tmm);
  const s = Math.max(75, Math.min(floor25((1000 * area(db)) / As), floor25(maxS)));
  return { label: `DB${db} @ ${s} mm`, ok: f.ok && (1000 * area(db)) / s >= As - 1e-8, d, provided: (1000 * area(db)) / s };
}

export function designSlab(model: Model, p: SlabPanel, code: ConcreteDesignCode = 'eit', analysis?: AnalysisResult): SlabDesign {
  const mat = model.materials[0];
  const fc = mat.fc ?? 24, fy = mat.fy ?? 390;
  const lx = p.x1 - p.x0, ly = p.y1 - p.y0;
  const factors = model.combos.filter((combo) => combo.kind === 'strength');
  const governing = factors.reduce<{ id: string; q: number } | undefined>((best, combo) => {
    const q = Object.entries(combo.factors).reduce((sum, [id, factor]) => sum + factor * slabLoadForCase(p, id), 0);
    return !best || q > best.q ? { id: combo.id, q } : best;
  }, undefined);
  const wu = governing ? Math.max(0, governing.q) : 1.2 * p.dead + 1.6 * p.live;
  if (p.type === 'post-tensioned' || p.postTensioned) {
    const unchecked = { neg: 0, pos: 0, bars: '—', barsNeg: '—' };
    const pt = analysis && p.pt ? designPtSlab(model, analysis, p) : undefined;
    return {
      id: p.id, type: p.type, story: p.story, lx, ly, t: p.thickness, tmin: Number.NaN, wu,
      loadCombo: governing?.id, short: unchecked, long: { ...unchecked }, status: pt?.status ?? 'warn', pt,
      notes: pt ? [`PT strip design: ${pt.strips.length} strips · balanced load ${pt.balancedLoad.total.toFixed(2)} kN/m²`, ...pt.notes]
        : ['พื้นโพสเทนชัน: ต้องรันวิเคราะห์ shell ก่อนจึงจะตรวจ loss, stress, strength, punching และ deflection ได้'],
    };
  }
  const notes: string[] = [];
  const beamB = (model.sections.find((s) => s.id === 'BEAM')?.shape?.b ?? 0.3);
  const hasExtraLoads = Object.keys(p.extraLoads ?? {}).length > 0;
  const unusedLoads = hasExtraLoads ? Object.keys(p.extraLoads ?? {}).filter((id) => !factors.some((combo) => combo.factors[id])) : [];
  let status: Status = unusedLoads.length ? 'warn' : 'ok';
  if (unusedLoads.length) notes.unshift(`ชุดกำลังไม่ได้รวมน้ำหนักพื้นกรณี ${unusedLoads.join(', ')}`);
  const coef = (c0: boolean, c1: boolean) => ({ pos: c0 && c1 ? 1 / 16 : c0 || c1 ? 1 / 14 : 1 / 8, neg: c0 || c1 ? 1 / 10 : 1 / 24 });
  const [cx0, cx1, cy0, cy1] = p.continuous;
  let short = { neg: 0, pos: 0, bars: '', barsNeg: '' }, long = { neg: 0, pos: 0, bars: '', barsNeg: '' };
  let tmin = 0.09;
  if (p.type === 'cantilever') {
    const c = Math.min(lx, ly);
    short.neg = (wu * c * c) / 2;
    tmin = c / 10;
  } else {
    const xShort = lx <= ly;
    const Ls = Math.min(lx, ly), Ll = Math.max(lx, ly);
    let ws = wu, wl = 0;
    if (p.type === 'two-way') { ws = (wu * Ll ** 4) / (Ls ** 4 + Ll ** 4); wl = wu - ws; }
    const cs = xShort ? coef(cx0, cx1) : coef(cy0, cy1);
    const cl = xShort ? coef(cy0, cy1) : coef(cx0, cx1);
    const spanS = p.type === 'one-way-x' ? lx : p.type === 'one-way-y' ? ly : Ls;
    short = { neg: cs.neg * ws * spanS ** 2, pos: cs.pos * ws * spanS ** 2, bars: '', barsNeg: '' };
    long = { neg: cl.neg * wl * Ll ** 2, pos: cl.pos * wl * Ll ** 2, bars: '', barsNeg: '' };
    if (p.type === 'two-way') {
      const ln = (Ll - beamB) * 1000;
      tmin = Math.max(0.09, (ln * (0.8 + fy / 1400)) / (36 + (9 * (Ll - beamB)) / (Ls - beamB)) / 1000);
    } else {
      const both = (p.type === 'one-way-x' ? cx0 && cx1 : cy0 && cy1), one = (p.type === 'one-way-x' ? cx0 || cx1 : cy0 || cy1);
      tmin = (spanS / (both ? 28 : one ? 24 : 20)) * (0.4 + fy / 700);
    }
    if (p.type === 'plank') notes.push('แผ่นพื้นสำเร็จรูป: ตรวจแผ่นตามผู้ผลิต ส่วน topping ใช้เหล็กตะแกรง ρ = 0.0018');
  }
  const shellCombos = analysis ? factors.flatMap((combo) => {
    const result = (analysis.pDelta?.converged ? analysis.pDelta.combos[combo.id] : undefined) ?? analysis.combos[combo.id];
    return result?.shell && Object.keys(result.shell).length ? [{ combo: combo.id, rows: designStripForces(model, result, p.id) }] : [];
  }) : [];
  if (shellCombos.length) {
    const envelope = (direction: 'X' | 'Y') => {
      const values = shellCombos.flatMap(({ rows }) => rows.filter((row) => row.direction === direction).map((row) => row.average));
      return { pos: Math.max(0, ...values), neg: Math.max(0, ...values.map((value) => -value)) };
    };
    const x = envelope('X'), y = envelope('Y');
    const xShort = lx <= ly;
    short = xShort ? { ...short, ...x } : { ...short, ...y };
    long = xShort ? { ...long, ...y } : { ...long, ...x };
    notes.unshift(`ใช้ FEM shell design-strip envelope จาก ${shellCombos.length} ชุดกำลัง; M11/M22 เฉลี่ยตาม column/middle strips`);
  } else notes.unshift('Partial: ยังไม่มีผล shell ที่ตรงกับแผง/ชุดกำลัง จึงใช้วิธีสัมประสิทธิ์ประมาณแทน');
  const maxS = (p.type === 'two-way' ? 2 : 3) * p.thickness * 1000;
  const sb = slabBars(short.pos, p.thickness, fc, fy, maxS), sn = slabBars(short.neg, p.thickness, fc, fy, maxS);
  const lb = slabBars(long.pos, p.thickness, fc, fy, maxS), ln2 = slabBars(long.neg, p.thickness, fc, fy, maxS);
  short.bars = sb.label; short.barsNeg = sn.label; long.bars = lb.label; long.barsNeg = ln2.label;
  if (!sb.ok || !sn.ok || !lb.ok || !ln2.ok) { status = 'fail'; notes.push('ความหนาพื้นหรือปริมาณเหล็กรับโมเมนต์ไม่พอ'); }
  if (p.thickness + 1e-9 < tmin && p.type !== 'plank') { if (status === 'ok') status = 'warn'; notes.push(`ความหนา ${(p.thickness * 100).toFixed(0)} cm น้อยกว่าค่าต่ำสุดเพื่อควบคุมการแอ่นตัว ${(tmin * 100).toFixed(1)} cm`); }
  let oneWayShear: SlabDesign['oneWayShear'];
  if (p.type === 'one-way-x' || p.type === 'one-way-y' || p.type === 'cantilever') {
    const span = p.type === 'one-way-x' ? lx : p.type === 'one-way-y' ? ly : Math.min(lx, ly);
    const continuous = p.type === 'one-way-x' ? cx0 || cx1 : cy0 || cy1;
    const Vu = wu * span * (p.type === 'cantilever' ? 1 : continuous ? 0.625 : 0.5);
    const d = Math.max(0, sn.d), rho = d > 0 ? Math.min(sb.provided, sn.provided) / (1000 * d) : 0;
    // ACI 318-19 Table 22.5.5.1(c), normal-weight concrete without shear reinforcement and with Nu = 0.
    const sizeFactor = Math.min(1, Math.sqrt(2 / (1 + 0.004 * d)));
    const vcFactor = code === 'aci' ? Math.min(0.42, 0.66 * sizeFactor * Math.cbrt(rho)) : 0.17;
    const phiVc = 0.75 * vcFactor * Math.sqrt(fc) * d;
    oneWayShear = { Vu, phiVc };
    if (Vu > phiVc) { status = 'fail'; notes.unshift('แรงเฉือนประมาณที่แนวรองรับเกินกำลังเฉือนของแถบพื้น 1 ม.'); }
  }
  let punching: SlabDesign['punching'];
  if (shellCombos.length) {
    const nodeMap = new Map(model.nodes.map((node) => [node.id, node]));
    const columns = model.members.filter((member) => member.kind === 'column').flatMap((member) => {
      const top = nodeMap.get(member.j), bottom = nodeMap.get(member.i), node = top && Math.abs(top.z - p.z) < 1e-6 ? top : bottom && Math.abs(bottom.z - p.z) < 1e-6 ? bottom : undefined;
      const section = model.sections.find((item) => item.id === member.section);
      return node && node.x >= p.x0 - 1e-6 && node.x <= p.x1 + 1e-6 && node.y >= p.y0 - 1e-6 && node.y <= p.y1 + 1e-6
        ? [{ node: node.id, x: node.x, y: node.y, c1: (section?.shape?.b ?? 0.4) * 1000, c2: (section?.shape?.h ?? 0.4) * 1000 }] : [];
    });
    const d = Math.max(1, p.thickness * 1000 - 20 - 6);
    punching = columns.map((column) => {
      let maxQ13 = 0, maxQ23 = 0;
      for (const { combo } of shellCombos) {
        const result = (analysis!.pDelta?.converged ? analysis!.pDelta.combos[combo] : undefined) ?? analysis!.combos[combo];
        for (const shell of model.shells ?? []) if (shell.sourcePanel === p.id) {
          const force = result?.shell?.[shell.id]; if (!force) continue;
          maxQ13 = Math.max(maxQ13, Math.abs(force.Q13)); maxQ23 = Math.max(maxQ23, Math.abs(force.Q23));
        }
      }
      const Vu = 2 * ((column.c2 + d) / 1000) * maxQ13 + 2 * ((column.c1 + d) / 1000) * maxQ23;
      const edgeX = Math.min(column.x - p.x0, p.x1 - column.x), edgeY = Math.min(column.y - p.y0, p.y1 - column.y);
      const location = edgeX < (column.c1 / 2 + d) / 1000 && edgeY < (column.c2 / 2 + d) / 1000 ? 'corner'
        : edgeX < (column.c1 / 2 + d) / 1000 || edgeY < (column.c2 / 2 + d) / 1000 ? 'edge' : 'interior';
      const check = checkPunchingShear({ fc, d, c1: column.c1, c2: column.c2, Vu, location });
      return { node: column.node, Vu, ratio: check.ratio, status: check.status, source: 'shell-Q-envelope' as const };
    });
    if (punching.some((item) => item.status === 'fail')) { status = 'fail'; notes.push('Punching shear จาก shell Q-envelope ไม่ผ่านอย่างน้อยหนึ่งจุดต่อเสา'); }
    else if (punching.length) notes.push(`ตรวจ punching ${punching.length} จุดจาก Q13/Q23 shell envelope`);
  }
  return { id: p.id, type: p.type, story: p.story, lx, ly, t: p.thickness, tmin, wu, loadCombo: governing?.id, oneWayShear, punching, short, long, status, notes };
}

// ───────────────────────── Footings ─────────────────────────
export interface FootingDesign {
  node: string;
  Ps: number; Pu: number;
  B: number; h: number; d: number;
  qu: number;
  punch: { Vu: number; phiVc: number };
  oneWay: { Vu: number; phiVc: number };
  Mu: number; bars: string;
  status: Status; notes: string[];
}

export function designFooting(model: Model, a: AnalysisResult, node: string): FootingDesign | null {
  const col = model.members.find((m) => m.kind === 'column' && m.i === node);
  if (!col) return null;
  const sec = model.sections.find((s) => s.id === col.section)!;
  const mat = model.materials.find((material) => material.id === col.material) ?? model.materials[0];
  const S = model.combos.find((c) => c.kind === 'service');
  const service = S ? ((a.pDelta?.converged ? a.pDelta.combos[S.id] : undefined) ?? a.combos[S.id]) : undefined;
  const Ps = service?.reactions[node]?.[2] ?? 0;
  let Pu = 0;
  for (const cb of model.combos) if (cb.kind !== 'service') {
    const result = (a.pDelta?.converged ? a.pDelta.combos[cb.id] : undefined) ?? a.combos[cb.id];
    if (result?.reactions[node]) Pu = Math.max(Pu, result.reactions[node][2]);
  }
  return designFootingSection({ node, Ps, Pu, c: Math.max(sec.shape?.b ?? 0.4, sec.shape?.h ?? 0.4) * 1000, fc: mat.fc ?? 24, fy: mat.fy ?? 390, qa: model.meta?.qa ?? 150 });
}

/** Square isolated footing from service and factored column loads (kN); column size c in mm. */
export function designFootingSection(inp: { node: string; Ps: number; Pu: number; c: number; fc: number; fy: number; qa: number }): FootingDesign {
  const { node, Ps, Pu, c, fc, fy, qa } = inp;
  const notes: string[] = ['คิดเฉพาะแรงตามแนวดิ่ง ยังไม่รวมโมเมนต์ที่ฐานเสา'];
  const B = Math.max(1, Math.ceil(Math.sqrt((Ps * 1.1) / qa) / 0.05 - 1e-9) / 20);
  const Bmm = B * 1000;
  const qu = Pu / (B * B); // kN/m²
  let h = 300, d = 0, punch = { Vu: 0, phiVc: 0 }, one = { Vu: 0, phiVc: 0 };
  for (; h <= 2000; h += 50) {
    d = h - 75 - 16;
    const b0 = 4 * (c + d);
    const VuP = (Pu - (qu * ((c + d) / 1000) ** 2)) * 1000;
    const phiVcP = 0.75 * 0.33 * Math.sqrt(fc) * b0 * d;
    const Vu1 = qu * B * Math.max(0, B / 2 - c / 2000 - d / 1000) * 1000;
    const phiVc1 = 0.75 * 0.17 * Math.sqrt(fc) * Bmm * d;
    punch = { Vu: VuP / 1000, phiVc: phiVcP / 1000 };
    one = { Vu: Vu1 / 1000, phiVc: phiVc1 / 1000 };
    if (VuP <= phiVcP && Vu1 <= phiVc1) break;
  }
  const arm = B / 2 - c / 2000;
  const Mu = (qu * B * arm * arm) / 2;
  const f = flexureAs(Mu, Bmm, d, fc, fy);
  const As = Math.max(f.As || 0, 0.0018 * Bmm * h);
  const db = 16;
  const n = Math.max(4, Math.ceil(As / area(db)));
  const sp = floor25((Bmm - 150) / (n - 1));
  let status: Status = 'ok';
  if (B > 4) { status = 'warn'; notes.push('ฐานรากกว้างเกิน 4 m ควรพิจารณาฐานรากเสาเข็ม'); }
  if (h > 2000) { status = 'fail'; notes.push('ความหนาเกิน 2 m'); }
  return { node, Ps, Pu, B, h: h / 1000, d, qu, punch, oneWay: one, Mu, bars: `${n}-DB${db} @ ${sp} mm ทั้งสองทาง`, status, notes };
}

// ───────────────────────── Whole model ─────────────────────────
export interface DesignGroupResult {
  name: string;
  kind: 'beam' | 'column';
  members: string[];
  beam?: BeamDesign;
  column?: ColumnDesign;
}

export interface DesignSummary {
  code: ConcreteDesignCode;
  beams: BeamDesign[];
  columns: ColumnDesign[];
  slabs: SlabDesign[];
  footings: FootingDesign[];
  groups: DesignGroupResult[];
  drift: StoryDriftCheck[];
  ductility: DuctilitySummary;
  calculations: MemberCalculation[];
  ms: number;
}

/** One layout for every member of a design group: envelope of the members' demands. */
function designGroups(model: Model, a: AnalysisResult, beams: Map<string, BeamDesign>, columns: Map<string, ColumnDesign>): DesignGroupResult[] {
  const out: DesignGroupResult[] = [];
  const kindOf = new Map(model.members.map((m) => [m.id, m.kind === 'column' ? 'column' : 'beam'] as const));
  for (const g of model.designGroups ?? []) {
    const ids = g.members.filter((id) => kindOf.has(id));
    if (!ids.length) continue;
    const kind = kindOf.get(ids[0])!;
    const same = ids.filter((id) => kindOf.get(id) === kind);
    const notes: string[] = [];
    if (same.length < ids.length) notes.push('กลุ่มมีทั้งคานและเสา ออกแบบเฉพาะชนิดแรก');
    if (kind === 'beam') {
      const ins = same.map((id) => beamDemands(model, a, id));
      if (new Set(ins.map((x) => `${x.b}x${x.h}`)).size > 1) notes.push('หน้าตัดในกลุ่มไม่เท่ากัน ใช้หน้าตัดเล็กสุดออกแบบ');
      const sec = ins.reduce((p, q) => (q.b * q.h < p.b * p.h ? q : p));
      const neg = Math.max(...ins.map((x) => Math.max(x.mTopI, x.mTopJ)));
      const env: BeamInput = {
        ...sec, id: g.name,
        L: Math.max(...ins.map((x) => x.L)),
        mTopI: neg, mTopJ: neg,
        mTopMid: Math.max(...ins.map((x) => x.mTopMid)),
        mBot: Math.max(...ins.map((x) => x.mBot)),
        Vu: Math.max(...ins.map((x) => x.Vu)),
        Tu: Math.max(...ins.map((x) => x.Tu)),
        defl: Math.max(...ins.map((x) => (x.L > 0 ? x.defl / x.L : 0))) * Math.max(...ins.map((x) => x.L)),
      };
      const d = designBeamSection(env);
      d.notes.push(...notes, `ออกแบบร่วม ${same.length} ชิ้น ใช้ค่ามากสุดของทุกชิ้น`);
      if (notes.length && d.status === 'ok') d.status = 'warn';
      d.mark = g.name;
      for (const id of same) beams.set(id, { ...d, id, mark: g.name });
      out.push({ name: g.name, kind, members: same, beam: d });
    } else {
      const ins = same.map((id) => columnDemands(model, a, id));
      if (new Set(ins.map((x) => `${x.b}x${x.h}`)).size > 1) notes.push('หน้าตัดในกลุ่มไม่เท่ากัน ใช้หน้าตัดเล็กสุดออกแบบ');
      const sec = ins.reduce((p, q) => (q.b * q.h < p.b * p.h ? q : p));
      const slenderness = ins.map((x) => x.slenderness).filter((x): x is ColumnSlendernessResult => !!x).sort((p, q) => Math.max(q.delta2, q.delta3) - Math.max(p.delta2, p.delta3))[0];
      const d = designColumnSection({ ...sec, id: g.name, demands: ins.flatMap((x) => x.demands.map((dm) => ({ ...dm, name: `${x.id}: ${dm.name}` }))), Vu: Math.max(...ins.map((x) => x.Vu)), slenderness });
      d.notes.push(...notes, `ออกแบบร่วม ${same.length} ชิ้น ใช้ค่ามากสุดของทุกชิ้น`);
      if (notes.length && d.status === 'ok') d.status = 'warn';
      d.mark = g.name;
      for (const id of same) columns.set(id, { ...d, id, mark: g.name });
      out.push({ name: g.name, kind, members: same, column: d });
    }
  }
  return out;
}

export function designAll(model: Model, a: AnalysisResult, code: ConcreteDesignCode = 'eit'): DesignSummary {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const grouped = new Set((model.designGroups ?? []).flatMap((g) => g.members));
  const beams = new Map<string, BeamDesign>();
  const columns = new Map<string, ColumnDesign>();
  const rect = new Set(model.sections.filter((s) => s.shape?.kind === 'rect').map((s) => s.id));
  for (const m of model.members) {
    if (grouped.has(m.id) || !rect.has(m.section)) continue;
    if (m.kind === 'column') columns.set(m.id, designColumn(model, a, m.id));
    else if (m.kind === 'beam') beams.set(m.id, designBeam(model, a, m.id));
  }
  const groups = designGroups(model, a, beams, columns);
  const order = (kind: string) => model.members.filter((m) => m.kind === kind).map((m) => m.id);
  const slabs = (model.meta?.slabs ?? []).map((p) => designSlab(model, p, code, a));
  const footings = model.supports.map((s) => designFooting(model, a, s.node)).filter((x): x is FootingDesign => !!x);
  const beamRows = order('beam').map((id) => beams.get(id)).filter((x): x is BeamDesign => !!x);
  const columnRows = order('column').map((id) => columns.get(id)).filter((x): x is ColumnDesign => !!x);
  const drift = checkStoryDrift(model, a);
  let ductility = checkDuctility(model, beamRows, columnRows);
  // Detail transverse reinforcement for the capacity-design demand before the final Chapter 18 check.
  if (ductility.required) for (const check of ductility.members) {
    const member = model.members.find((item) => item.id === check.id);
    const mat = member ? model.materials.find((item) => item.id === member.material) : undefined;
    const fc = mat?.fc ?? 24, fys = mat?.fys ?? 235;
    if (check.kind === 'beam') {
      const item = beams.get(check.id); if (!item) continue;
      const ds = item.stirrup === 'RB9' ? 9 : 10;
      const Av = 2 * area(ds), Vc = 0.17 * Math.sqrt(fc) * item.b * item.d;
      const VsNeed = Math.max(0, check.designShear * 1000 / 0.75 - Vc);
      const strengthSpacing = VsNeed > 0 ? (Av * fys * item.d) / VsNeed : Number.POSITIVE_INFINITY;
      item.s = Math.max(75, floor25(Math.min(item.s, check.hoopSpacingMax, strengthSpacing)));
      item.phiVn = (0.75 * (Vc + (Av * fys * item.d) / item.s)) / 1000;
    } else {
      const item = columns.get(check.id); if (!item) continue;
      const tieD = item.tie === 'RB9' ? 9 : 10;
      const dcol = Math.min(item.b, item.h) - 40 - tieD - item.bars.d / 2;
      const Vc = 0.17 * Math.sqrt(fc) * Math.min(item.b, item.h) * dcol;
      const Av = 2 * area(tieD), VsNeed = Math.max(0, check.designShear * 1000 / 0.75 - Vc);
      const strengthSpacing = VsNeed > 0 ? (Av * fys * dcol) / VsNeed : Number.POSITIVE_INFINITY;
      item.s = Math.max(75, floor25(Math.min(item.s, check.hoopSpacingMax, strengthSpacing)));
      item.phiVn = (0.75 * (Vc + (Av * fys * dcol) / item.s)) / 1000;
      item.shearRatio = item.phiVn > 0 ? item.Vu / item.phiVn : Number.POSITIVE_INFINITY;
    }
  }
  ductility = checkDuctility(model, beamRows, columnRows);
  for (const check of ductility.members) {
    if (check.kind === 'beam') {
      const item = beams.get(check.id); if (!item) continue;
      item.ductility = check;
      if (check.status === 'fail') { item.status = 'fail'; item.notes.push(`Capacity-design shear/ระยะปลอกเขตบานพับไม่ผ่าน: Ve=${check.capacityShear.toFixed(1)} kN, smax=${check.hoopSpacingMax.toFixed(0)} mm`); }
    } else {
      const item = columns.get(check.id); if (!item) continue;
      item.ductility = check;
      if (check.status === 'fail') { item.status = 'fail'; item.notes.push(`Capacity-design shear/ระยะปลอกเขตบานพับไม่ผ่าน: Ve=${check.capacityShear.toFixed(1)} kN, smax=${check.hoopSpacingMax.toFixed(0)} mm`); }
    }
  }
  for (const joint of ductility.joints.filter((item) => item.status === 'fail')) for (const id of joint.columns) {
    const item = columns.get(id); if (!item) continue;
    item.status = 'fail'; item.notes.push(`Strong-column/weak-beam ไม่ผ่านที่จุดต่อ ${joint.node}: ΣMnc/(1.2ΣMnb)=${joint.ratio.toFixed(3)}`);
  }
  const calculations = buildCalculationReport(beamRows, columnRows, slabs, footings);
  return {
    code,
    beams: beamRows, columns: columnRows,
    slabs, footings, groups, drift, ductility, calculations,
    ms: (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0,
  };
}
