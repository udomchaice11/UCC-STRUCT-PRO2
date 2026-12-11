import { designStripForces, designStrips, type DesignStrip } from './shellMesh';
import { checkPunchingShear, type PunchingShearResult } from './punchingShear';
import {
  DEFAULT_PT_STRAND, PT_FINAL_CASE, PT_LEGACY_CASE, ptTendonForces,
  type PtTendonForceResult,
} from './ptLosses';
import type {
  AnalysisResult, LoadResult, Model, PtSlabLayout, PtTendonLayout, SlabPanel,
} from './types';

export interface PtStressCheck {
  top: number;
  bottom: number;
  compressionLimit: number;
  tensionLimit: number;
  status: 'ok' | 'fail';
}

export interface PtStripDesign extends DesignStrip {
  tendonForceTransfer: number;
  tendonForceFinal: number;
  eccentricity: number;
  transferMoment: number;
  serviceMoment: number;
  strengthMoment: number;
  transferStress: PtStressCheck;
  serviceStress: PtStressCheck;
  fps: number;
  phiMpt: number;
  bondedAs: number;
  minimumBondedAs: number;
  status: 'ok' | 'warn' | 'fail';
  calculations: { label: string; equation: string; substitution: string; result: string; criterion: string }[];
}

export interface PtPunchingCheck {
  node: string;
  column: string;
  demandBeforePt: number;
  ptVertical: number;
  demandAfterPt: number;
  result: PunchingShearResult;
}

export interface PtSlabDesignResult {
  panel: string;
  standard: 'ACI 318-19 Chapters 18, 22 and 24';
  axes: { X?: PtTendonForceResult; Y?: PtTendonForceResult };
  strips: PtStripDesign[];
  punching: PtPunchingCheck[];
  balancedLoad: { x: number; y: number; total: number; deadLoadPercent: number };
  deflection: { instantaneous: number; longTerm: number; limit: number; status: 'ok' | 'fail' };
  status: 'ok' | 'warn' | 'fail';
  notes: string[];
}

function stripValues(model: Model, result: LoadResult | undefined, panelId: string) {
  return new Map((result ? designStripForces(model, result, panelId) : []).map((r) => [r.id, r.total]));
}

function tendonShare(panel: SlabPanel, strip: DesignStrip, axis: PtTendonLayout) {
  const transverse = strip.direction === 'X' ? panel.y1 - panel.y0 : panel.x1 - panel.x0;
  if (axis.layout === 'uniform') return strip.width / transverse;
  const sameDirection = designStrips(panel).filter((s) => s.direction === strip.direction);
  const column = sameDirection.filter((s) => s.kind === 'column');
  const middle = sameDirection.filter((s) => s.kind === 'middle');
  // Banded tendons: 75% in the two column strips, 25% in the middle strip(s).
  const target = strip.kind === 'column' ? 0.75 / Math.max(1, column.length) : 0.25 / Math.max(1, middle.length);
  return target;
}

export function ptRectStress(P: number, e: number, M: number, b: number, t: number, compression: number, tension: number): PtStressCheck {
  const A = b * t, I = b * t ** 3 / 12, c = t / 2;
  const axial = -P / A / 1000;
  const pe = P * e * c / I / 1000;
  const flex = M * c / I / 1000;
  // e is positive above the centroid. Positive M is sagging: top compression, bottom tension.
  const top = axial - pe - flex, bottom = axial + pe + flex;
  const ok = Math.max(-top, -bottom) <= compression + 1e-9 && Math.max(top, bottom) <= tension + 1e-9;
  return { top, bottom, compressionLimit: compression, tensionLimit: tension, status: ok ? 'ok' : 'fail' };
}

function forceAt(result: PtTendonForceResult, station: number, stage: 'transfer' | 'final') {
  const points = result.points;
  if (station <= points[0].station) return points[0][stage];
  for (let i = 1; i < points.length; i++) if (station <= points[i].station) {
    const q = (station - points[i - 1].station) / (points[i].station - points[i - 1].station);
    return points[i - 1][stage] * (1 - q) + points[i][stage] * q;
  }
  return points.at(-1)![stage];
}

function ptMomentRemoved(model: Model, analysis: AnalysisResult, panel: SlabPanel, strip: DesignStrip, result: LoadResult | undefined, stageCase: string) {
  const total = stripValues(model, result, panel.id).get(strip.id) ?? 0;
  const factors = model.combos.find((c) => c.id === result?.id)?.factors;
  const direct = factors?.[stageCase] ?? 0, legacy = stageCase === PT_FINAL_CASE ? factors?.[PT_LEGACY_CASE] ?? 0 : 0;
  if (!direct && !legacy) return total;
  const pt = stripValues(model, analysis.cases[stageCase], panel.id).get(strip.id) ?? 0;
  const old = stripValues(model, analysis.cases[PT_LEGACY_CASE], panel.id).get(strip.id) ?? pt;
  return total - direct * pt - legacy * old;
}

function columnPunching(model: Model, analysis: AnalysisResult, panel: SlabPanel, finalForces: { X?: PtTendonForceResult; Y?: PtTendonForceResult }, fc: number) {
  const strength = model.combos.filter((c) => c.kind === 'strength')
    .map((c) => analysis.combos[c.id]).filter((r): r is LoadResult => !!r);
  if (!strength.length) return [];
  const corners = [[panel.x0, panel.y0], [panel.x1, panel.y0], [panel.x0, panel.y1], [panel.x1, panel.y1]];
  const out: PtPunchingCheck[] = [];
  for (const [x, y] of corners) {
    const node = model.nodes.find((n) => Math.abs(n.x - x) < 1e-6 && Math.abs(n.y - y) < 1e-6 && Math.abs(n.z - panel.z) < 1e-6);
    if (!node) continue;
    const column = model.members.find((m) => m.kind === 'column' && (m.i === node.id || m.j === node.id));
    if (!column) continue;
    const sec = model.sections.find((s) => s.id === column.section)?.shape;
    const c1 = (sec?.b ?? 0.4) * 1000, c2 = (sec?.h ?? 0.4) * 1000;
    const demandBeforePt = Math.max(...strength.map((r) => Math.abs(r.end[column.id]?.[column.i === node.id ? 0 : 6] ?? 0)));
    let ptVertical = 0;
    for (const [dir, axis, forces] of [['X', panel.pt?.x, finalForces.X], ['Y', panel.pt?.y, finalForces.Y]] as const) {
      if (!axis?.profile || !forces || !axis.tendons) continue;
      const atEnd = dir === 'X' ? x === panel.x1 : y === panel.y1;
      const a = atEnd ? axis.profile.at(-2)! : axis.profile[0], b = atEnd ? axis.profile.at(-1)! : axis.profile[1];
      const L = dir === 'X' ? panel.x1 - panel.x0 : panel.y1 - panel.y0;
      const dx = (b.station - a.station) * L, dz = b.height - a.height;
      const P = forceAt(forces, atEnd ? 1 : 0, 'final') * axis.tendons;
      ptVertical += Math.abs(P * dz / Math.hypot(dx, dz)) / 2;
    }
    const demandAfterPt = Math.max(0, demandBeforePt - ptVertical);
    const result = checkPunchingShear({ fc, d: Math.max(50, panel.thickness * 1000 - 35), c1, c2, Vu: demandAfterPt, location: 'interior' });
    out.push({ node: node.id, column: column.id, demandBeforePt, ptVertical, demandAfterPt, result });
  }
  return out;
}

/** Full strip-based PT post-processing. Stresses are MPa, moments kN·m and deflections m. */
export function designPtSlab(model: Model, analysis: AnalysisResult, panel: SlabPanel): PtSlabDesignResult {
  if (!panel.pt || (panel.type !== 'post-tensioned' && !panel.postTensioned)) throw new Error(`${panel.id} is not a PT slab`);
  const layout: PtSlabLayout = panel.pt;
  const mat = model.materials.find((m) => m.fc != null) ?? model.materials[0];
  const fc = mat?.fc ?? 28, fci = layout.fci ?? 0.75 * fc;
  const limits = layout.stressLimits ?? {
    transferCompression: 0.60 * fci, transferTension: 0.25 * Math.sqrt(fci),
    serviceCompression: 0.45 * fc, serviceTension: 0.50 * Math.sqrt(fc),
  };
  const axes: PtSlabDesignResult['axes'] = {};
  if (layout.x.tendons && layout.x.profile) axes.X = ptTendonForces(layout.x, layout.x.profile, panel.x1 - panel.x0);
  if (layout.y.tendons && layout.y.profile) axes.Y = ptTendonForces(layout.y, layout.y.profile, panel.y1 - panel.y0);
  const serviceCombo = model.combos.find((c) => c.kind === 'service');
  const strengthCombo = model.combos.filter((c) => c.kind === 'strength')
    .reduce<{ combo: typeof model.combos[number]; result: LoadResult; score: number } | undefined>((best, combo) => {
      const result = analysis.combos[combo.id]; if (!result) return best;
      const score = designStripForces(model, result, panel.id).reduce((s, r) => s + Math.abs(r.total), 0);
      return !best || score > best.score ? { combo, result, score } : best;
    }, undefined);
  const deadCase = model.cases.find((c) => c.kind === 'dead');
  const dead = stripValues(model, deadCase ? analysis.cases[deadCase.id] : undefined, panel.id);
  const service = serviceCombo ? analysis.combos[serviceCombo.id] : undefined;
  const notes = [...(axes.X?.warnings ?? []), ...(axes.Y?.warnings ?? [])];
  if (!service) notes.push('ไม่พบ service combination: ใช้โมเมนต์ศูนย์ในการตรวจ service จนกว่าจะกำหนดชุดโหลด');
  if (!strengthCombo) notes.push('ไม่พบ strength combination: ยังไม่มี demand สำหรับ strength design');
  const strips = designStrips(panel).map((strip): PtStripDesign => {
    const axis = strip.direction === 'X' ? layout.x : layout.y;
    const force = strip.direction === 'X' ? axes.X : axes.Y;
    const share = force ? tendonShare(panel, strip, axis) : 0;
    const station = strip.kind === 'middle' ? 0.5 : strip.id.endsWith('C2') ? 1 : 0;
    const profile = axis.profile;
    const height = profile ? (() => {
      if (station === 0) return profile[0].height; if (station === 1) return profile.at(-1)!.height;
      const mid = profile.find((p) => p.station >= 0.5) ?? profile.at(-1)!; return mid.height;
    })() : panel.thickness / 2;
    const Ptransfer = force ? forceAt(force, station, 'transfer') * axis.tendons * share : 0;
    const Pfinal = force ? forceAt(force, station, 'final') * axis.tendons * share : 0;
    const e = height - panel.thickness / 2;
    const transferMoment = dead.get(strip.id) ?? 0;
    const serviceMoment = ptMomentRemoved(model, analysis, panel, strip, service, PT_FINAL_CASE);
    const strengthMoment = ptMomentRemoved(model, analysis, panel, strip, strengthCombo?.result, PT_FINAL_CASE);
    const transferStress = ptRectStress(Ptransfer, e, transferMoment, strip.width, panel.thickness, limits.transferCompression, limits.transferTension);
    const serviceStress = ptRectStress(Pfinal, e, serviceMoment, strip.width, panel.thickness, limits.serviceCompression, limits.serviceTension);
    const strand = axis.strand ?? DEFAULT_PT_STRAND;
    const strands = Math.max(1, Math.round(axis.strandsPerTendon ?? 1));
    const Aps = axis.tendons * share * strands * strand.area;
    const fse = Aps > 0 ? Pfinal * 1000 / Aps : 0;
    const fps = Math.min(0.9 * strand.fpu, fse + 70);
    const d = Math.max(0.05, panel.thickness - height);
    const a = strip.width > 0 && fc > 0 ? Aps * fps / (0.85 * fc * strip.width * 1e6) : 0;
    const phiMpt = 0.9 * Aps * fps * Math.max(0, d - a / 2) / 1e6;
    const residual = Math.max(0, Math.abs(strengthMoment) - phiMpt);
    const lever = Math.max(0.04, 0.9 * (panel.thickness - 0.03));
    const bondedAs = residual * 1e6 / (0.9 * (mat?.fy ?? 390) * lever * 1000);
    const minimumBondedAs = 0.00075 * strip.width * panel.thickness * 1e6;
    const fail = transferStress.status === 'fail' || serviceStress.status === 'fail';
    const status = fail ? 'fail' : !strengthCombo || Aps === 0 ? 'warn' : 'ok';
    const calculations = [
      { label: 'Loss', equation: 'P(x)=Pj exp[-(μθ+Kx)]-ΔPset', substitution: `Pj=${force?.jackingForce.toFixed(1) ?? 0} kN, share=${share.toFixed(3)}`, result: `Pfinal=${Pfinal.toFixed(1)} kN`, criterion: axis.losses?.confirmed ? 'confirmed' : 'user confirmation required' },
      { label: 'Service stress', equation: 'f=-P/A ± Pec/I ∓ Mc/I', substitution: `P=${Pfinal.toFixed(1)}, e=${e.toFixed(3)}, M=${serviceMoment.toFixed(1)}, b=${strip.width.toFixed(3)}, t=${panel.thickness.toFixed(3)}`, result: `top=${serviceStress.top.toFixed(3)}, bottom=${serviceStress.bottom.toFixed(3)} MPa`, criterion: `-${limits.serviceCompression.toFixed(2)} ≤ f ≤ ${limits.serviceTension.toFixed(2)} MPa` },
      { label: 'Strength', equation: 'φMpt=0.9 Aps fps(d-a/2)', substitution: `Aps=${Aps.toFixed(0)} mm², fps=${fps.toFixed(0)} MPa, d=${d.toFixed(3)} m`, result: `φMpt=${phiMpt.toFixed(1)} kN·m, As,bonded=${Math.max(bondedAs, minimumBondedAs).toFixed(0)} mm²`, criterion: `φMpt + φMs ≥ Mu=${Math.abs(strengthMoment).toFixed(1)} kN·m` },
    ];
    return { ...strip, tendonForceTransfer: Ptransfer, tendonForceFinal: Pfinal, eccentricity: e, transferMoment, serviceMoment, strengthMoment, transferStress, serviceStress, fps, phiMpt, bondedAs, minimumBondedAs, status, calculations };
  });
  const punching = columnPunching(model, analysis, panel, axes, fc);
  const balanced = (axis: PtTendonLayout, f: PtTendonForceResult | undefined, L: number, transverse: number) => {
    if (!axis.profile || !f || axis.profile.length < 3) return 0;
    const low = Math.min(...axis.profile.map((p) => p.height)), high = Math.max(axis.profile[0].height, axis.profile.at(-1)!.height);
    return 8 * f.averageFinal * axis.tendons * Math.max(0, high - low) / (L * L * transverse);
  };
  const qx = balanced(layout.x, axes.X, panel.x1 - panel.x0, panel.y1 - panel.y0);
  const qy = balanced(layout.y, axes.Y, panel.y1 - panel.y0, panel.x1 - panel.x0);
  const deadLoad = Math.max(0, panel.dead);
  const nodes = model.nodes.map((n, i) => ({ n, i })).filter(({ n }) => n.x >= panel.x0 - 1e-8 && n.x <= panel.x1 + 1e-8 && n.y >= panel.y0 - 1e-8 && n.y <= panel.y1 + 1e-8 && Math.abs(n.z - panel.z) < 1e-6);
  const instantaneous = service ? Math.max(0, ...nodes.map(({ i }) => Math.abs(service.disp[i * 6 + 2]))) : 0;
  const longTerm = instantaneous * (1 + (layout.longTermDeflectionMultiplier ?? 2));
  const limit = Math.min(panel.x1 - panel.x0, panel.y1 - panel.y0) / 240;
  const deflection: PtSlabDesignResult['deflection'] = { instantaneous, longTerm, limit, status: longTerm <= limit ? 'ok' : 'fail' };
  if (layout.longTermDeflectionMultiplier == null) notes.push('ตัวคูณการแอ่นระยะยาวใช้ค่าเริ่มต้น 2.0 ผู้ใช้ออกแบบต้องตรวจสัดส่วน sustained load และ creep/shrinkage');
  let status: PtSlabDesignResult['status'] = strips.some((s) => s.status === 'fail') || punching.some((p) => p.result.status === 'fail') || deflection.status === 'fail' ? 'fail' : strips.some((s) => s.status === 'warn') || notes.length ? 'warn' : 'ok';
  return { panel: panel.id, standard: 'ACI 318-19 Chapters 18, 22 and 24', axes, strips, punching, balancedLoad: { x: qx, y: qy, total: qx + qy, deadLoadPercent: deadLoad ? 100 * (qx + qy) / deadLoad : 0 }, deflection, status, notes };
}

const dxfText = (x: number, y: number, h: number, text: string, layer: string) => `0\nTEXT\n8\n${layer}\n10\n${x}\n20\n${y}\n30\n0\n40\n${h}\n1\n${text}\n`;
const dxfLine = (x1: number, y1: number, x2: number, y2: number, layer: string) => `0\nLINE\n8\n${layer}\n10\n${x1}\n20\n${y1}\n30\n0\n11\n${x2}\n21\n${y2}\n31\n0\n`;

/** Tendon plan DXF with a line for every tendon and height labels at every profile point. */
export function writePtPlanDXF(model: Model, panelId: string): string {
  const panel = model.meta?.slabs?.find((p) => p.id === panelId);
  if (!panel?.pt) throw new Error(`ไม่พบผัง PT ${panelId}`);
  let body = '';
  for (const [direction, axis] of [['X', panel.pt.x], ['Y', panel.pt.y]] as const) {
    if (!axis.tendons || !axis.profile) continue;
    const layer = `PT-${direction}`;
    for (let i = 0; i < axis.tendons; i++) {
      const f = axis.layout === 'banded' ? 0.35 + 0.30 * (i + 1) / (axis.tendons + 1) : (i + 1) / (axis.tendons + 1);
      if (direction === 'X') body += dxfLine(panel.x0, panel.y0 + f * (panel.y1 - panel.y0), panel.x1, panel.y0 + f * (panel.y1 - panel.y0), layer);
      else body += dxfLine(panel.x0 + f * (panel.x1 - panel.x0), panel.y0, panel.x0 + f * (panel.x1 - panel.x0), panel.y1, layer);
    }
    const labelOffset = direction === 'X' ? 0.12 : -0.20;
    for (const point of axis.profile) {
      const x = direction === 'X' ? panel.x0 + point.station * (panel.x1 - panel.x0) : panel.x0 + (panel.x1 - panel.x0) / 2 + labelOffset;
      const y = direction === 'Y' ? panel.y0 + point.station * (panel.y1 - panel.y0) : panel.y0 + (panel.y1 - panel.y0) / 2 + labelOffset;
      body += dxfText(x, y, 0.12, `${direction} h=${(point.height * 1000).toFixed(0)}mm @${point.station.toFixed(3)}`, `${layer}-HEIGHT`);
    }
  }
  body += dxfText(panel.x0, panel.y1 + 0.25, 0.18, `${panel.id} TENDON PLAN`, 'PT-NOTE');
  return `0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n${body}0\nENDSEC\n0\nEOF\n`;
}
