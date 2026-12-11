import type { PtLossParameters, PtProfilePoint, PtStrandDefinition, PtTendonLayout } from './types';

export const PT_TRANSFER_CASE = 'PT-Transfer';
export const PT_FINAL_CASE = 'PT-Final';
/** Backward-compatible final-force alias retained for old projects and combinations. */
export const PT_LEGACY_CASE = 'PT';

export const DEFAULT_PT_STRAND: PtStrandDefinition = {
  name: '12.7 mm low-relaxation', area: 98.7, fpu: 1860, Eps: 195000,
};

export const DEFAULT_PT_LOSSES: PtLossParameters = {
  frictionMu: 0.20, wobbleK: 0.0066, anchorSet: 6, longTermPercent: 15, confirmed: false,
};

export interface PtForcePoint {
  station: number;
  pathLength: number;
  cumulativeAngle: number;
  transfer: number;
  final: number;
}

export interface PtTendonForceResult {
  jackingForce: number;
  points: PtForcePoint[];
  averageTransfer: number;
  averageFinal: number;
  transferLossPercent: number;
  finalLossPercent: number;
  warnings: string[];
}

const mean = (values: number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

function geometry(profile: readonly PtProfilePoint[], span: number) {
  const seg = profile.slice(1).map((p, i) => {
    const a = profile[i];
    const dx = (p.station - a.station) * span, dz = p.height - a.height;
    return { length: Math.hypot(dx, dz), angle: Math.atan2(dz, dx) };
  });
  const fromStart = [0], fromEnd = new Array(profile.length).fill(0);
  const thetaStart = [0], thetaEnd = new Array(profile.length).fill(0);
  for (let i = 0; i < seg.length; i++) {
    fromStart.push(fromStart[i] + seg[i].length);
    thetaStart.push(thetaStart[i] + (i ? Math.abs(seg[i].angle - seg[i - 1].angle) : Math.abs(seg[i].angle)));
  }
  for (let i = seg.length - 1; i >= 0; i--) {
    fromEnd[i] = fromEnd[i + 1] + seg[i].length;
    thetaEnd[i] = thetaEnd[i + 1] + (i < seg.length - 1 ? Math.abs(seg[i].angle - seg[i + 1].angle) : Math.abs(seg[i].angle));
  }
  return { fromStart, fromEnd, thetaStart, thetaEnd, total: fromStart.at(-1) ?? span };
}

/** Force after curvature/wobble, anchorage seating and long-term loss at every profile point. */
export function ptTendonForces(axis: PtTendonLayout, profile: readonly PtProfilePoint[], span: number): PtTendonForceResult {
  const warnings: string[] = [];
  const strand = axis.strand ?? DEFAULT_PT_STRAND;
  const strands = Math.max(1, Math.round(axis.strandsPerTendon ?? 1));
  const hasDetailedInput = !!axis.strand || axis.strandsPerTendon != null || axis.jackingRatio != null || !!axis.losses;
  if (!hasDetailedInput) {
    const force = Math.max(0, axis.force);
    const g = geometry(profile, span);
    return {
      jackingForce: force,
      points: profile.map((p, i) => ({ station: p.station, pathLength: g.fromStart[i], cumulativeAngle: g.thetaStart[i], transfer: force, final: force })),
      averageTransfer: force, averageFinal: force, transferLossPercent: 0, finalLossPercent: 0,
      warnings: ['ใช้แรงประสิทธิผลเดิมแบบคงที่ เพราะยังไม่ได้กำหนด strand/jacking/loss'],
    };
  }
  const losses = axis.losses ?? DEFAULT_PT_LOSSES;
  const ratio = clamp(axis.jackingRatio ?? 0.75, 0, 1);
  const P0 = strands * strand.area * strand.fpu * ratio / 1000;
  const g = geometry(profile, span);
  const twoEnd = axis.stressing === 'two-end';
  const seatingEnds = twoEnd ? 2 : 1;
  const seatingStress = g.total > 0 ? strand.Eps * losses.anchorSet * seatingEnds / (g.total * 1000) : 0;
  const seatingForce = strands * strand.area * seatingStress / 1000;
  const points = profile.map((p, i): PtForcePoint => {
    const attenuate = (x: number, theta: number) => P0 * Math.exp(-(losses.frictionMu * theta + losses.wobbleK * x));
    const start = attenuate(g.fromStart[i], g.thetaStart[i]);
    const end = attenuate(g.fromEnd[i], g.thetaEnd[i]);
    const friction = twoEnd ? Math.max(start, end) : start;
    const transfer = Math.max(0, friction - seatingForce);
    return {
      station: p.station, pathLength: g.fromStart[i], cumulativeAngle: g.thetaStart[i], transfer,
      final: transfer * (1 - clamp(losses.longTermPercent, 0, 100) / 100),
    };
  });
  if (!losses.confirmed) warnings.push('ค่า μ, K, anchor set และ long-term loss เป็นค่าเริ่มต้น ผู้ใช้ออกแบบต้องยืนยันก่อนใช้ผล');
  if (axis.force > 0) warnings.push('ละเว้นค่าแรงประสิทธิผลเดิม เพราะมี strand/jacking/loss แบบละเอียดแล้ว');
  const averageTransfer = mean(points.map((p) => p.transfer));
  const averageFinal = mean(points.map((p) => p.final));
  return {
    jackingForce: P0, points, averageTransfer, averageFinal,
    transferLossPercent: P0 ? 100 * (1 - averageTransfer / P0) : 0,
    finalLossPercent: P0 ? 100 * (1 - averageFinal / P0) : 0,
    warnings,
  };
}
