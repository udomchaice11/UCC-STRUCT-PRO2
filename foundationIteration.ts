import { analyze } from './analyze';
import { designPileCap, pileLayout, type PileCapInput, type PileCapResult } from './foundations';
import { pileGroupSpring } from './springs';
import type { AnalysisResult, FoundationAssignment, LoadResult, Model } from './types';

export interface FoundationDesignAtNode {
  node: string;
  assignment: FoundationAssignment;
  input: PileCapInput;
  result: PileCapResult;
  serviceReaction: number[];
  strengthReaction: number[];
  warnings: string[];
}

export interface FoundationIterationOptions {
  maxIterations?: number;
  tolerance?: number;
  autoSize?: boolean;
}

export interface FoundationIterationResult {
  model: Model;
  analysis: AnalysisResult;
  foundations: FoundationDesignAtNode[];
  iterations: number;
  converged: boolean;
  relativeChange: number;
  warnings: string[];
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function springReaction(model: Model, result: LoadResult, node: string): number[] | undefined {
  const spring = model.springs?.find((s) => s.node === node && s.kind === 'pile-group');
  const index = model.nodes.findIndex((n) => n.id === node);
  if (!spring || index < 0) return undefined;
  return spring.k.map((k, q) => -k * result.disp[index * 6 + q]);
}

/** Reaction transferred to the foundation, whether the node is fixed or supported by a pile spring. */
export function foundationReaction(model: Model, result: LoadResult, node: string): number[] {
  return springReaction(model, result, node) ?? result.reactions[node] ?? [0, 0, 0, 0, 0, 0];
}

function envelope(model: Model, analysis: AnalysisResult, node: string) {
  const serviceCombo = model.combos.find((c) => c.kind === 'service');
  const serviceResult = serviceCombo ? analysis.combos[serviceCombo.id] : undefined;
  const service = serviceResult ? foundationReaction(model, serviceResult, node) : [0, 0, 0, 0, 0, 0];
  const strengthResults = model.combos.filter((c) => c.kind === 'strength').map((c) => analysis.combos[c.id]).filter((r): r is LoadResult => !!r);
  const strength = strengthResults.length ? Array.from({ length: 6 }, (_, q) => strengthResults.reduce((best, result) => {
    const value = foundationReaction(model, result, node)[q];
    return Math.abs(value) > Math.abs(best) ? value : best;
  }, 0)) : service.map((v) => 1.4 * v);
  return { service, strength, serviceCombo: serviceCombo?.id, usedFallbackStrength: !strengthResults.length };
}

function columnSize(model: Model, node: string, seed: FoundationAssignment) {
  const column = model.members.find((m) => m.kind === 'column' && (m.i === node || m.j === node));
  const shape = column ? model.sections.find((s) => s.id === column.section)?.shape : undefined;
  return { x: seed.columnX ?? shape?.b ?? 0.4, y: seed.columnY ?? shape?.h ?? 0.4 };
}

/** Design one cap directly from the current service/strength support-force envelopes. */
export function designPileFoundationAtNode(model: Model, analysis: AnalysisResult, node: string, seed: FoundationAssignment, autoSize = true): FoundationDesignAtNode {
  const { service, strength, serviceCombo, usedFallbackStrength } = envelope(model, analysis, node);
  const size = columnSize(model, node, seed);
  const warnings: string[] = [];
  if (!serviceCombo) warnings.push('ไม่พบ service combination; ค่า service เป็นศูนย์จนกว่าจะกำหนดชุดโหลด');
  if (usedFallbackStrength) warnings.push('ไม่พบ strength combination; ใช้ 1.4 เท่าของ service เป็นค่าชั่วคราว');
  const Pa = seed.allowableCompression ?? 500, Pt = seed.allowableUplift ?? 0;
  const fc = seed.fc ?? model.materials.find((m) => m.fc != null)?.fc ?? 28;
  const fy = seed.fy ?? model.materials.find((m) => m.fy != null)?.fy ?? 390;
  const make = (n: number): PileCapInput => ({
    id: `F-${node}`,
    P: Math.max(0, service[2]), Mx: Math.abs(service[3]), My: Math.abs(service[4]),
    Pu: Math.max(0, strength[2]), Mux: Math.abs(strength[3]), Muy: Math.abs(strength[4]),
    cx: size.x, cy: size.y, n, D: seed.diameter, s: seed.spacing,
    Pa, Pt, fc, fy, t: autoSize ? 0 : seed.thickness,
  });
  let result = designPileCap(make(seed.count));
  if (autoSize) for (let n = 1; n <= 9; n++) {
    const candidate = designPileCap(make(n));
    result = candidate;
    if (candidate.status !== 'fail') break;
  }
  const assignment: FoundationAssignment = {
    ...seed, node, count: result.input.n, thickness: result.t,
    allowableCompression: Pa, allowableUplift: Pt, fc, fy, columnX: size.x, columnY: size.y,
  };
  if (assignment.pileAxialStiffness == null || assignment.pileLateralStiffness == null)
    warnings.push('ต้องยืนยัน pile axial/lateral stiffness ก่อนส่งฐานรากกลับเข้าการวิเคราะห์');
  return { node, assignment, input: result.input, result, serviceReaction: service, strengthReaction: strength, warnings };
}

/** Replace ideal base restraints by condensed pile-group springs for assignments explicitly enabled by the user. */
export function applyFoundationSprings(source: Model): Model {
  const model = clone(source);
  const foundations = (model.meta?.foundations ?? []).filter((f) => f.useInAnalysis);
  if (!foundations.length) return model;
  const nodes = new Set(foundations.map((f) => f.node));
  model.springs = (model.springs ?? []).filter((s) => !nodes.has(s.node) || s.kind !== 'pile-group');
  for (const foundation of foundations) {
    const ka = foundation.pileAxialStiffness ?? 0, kl = foundation.pileLateralStiffness ?? 0;
    if (!(ka > 0) || !(kl > 0)) continue;
    const spring = pileGroupSpring(foundation.node, pileLayout(foundation.count, foundation.spacing), ka, kl);
    model.springs.push(spring);
    const support = model.supports.find((s) => s.node === foundation.node);
    const fix = spring.k.map((k) => !(k > 0)) as [boolean, boolean, boolean, boolean, boolean, boolean];
    if (support) support.fix = fix;
    else model.supports.push({ node: foundation.node, fix });
  }
  return model;
}

function maxPileForce(designs: FoundationDesignAtNode[]) {
  return Math.max(0, ...designs.flatMap((d) => d.result.piles.map((p) => Math.abs(p.R))));
}

/**
 * Fixed-base analysis → cap/pile sizing → pile-group spring model → repeated re-analysis.
 * The loop stops when the governing service pile force changes by less than tolerance.
 */
export function iteratePileFoundationDesign(source: Model, options: FoundationIterationOptions = {}): FoundationIterationResult {
  const maxIterations = options.maxIterations ?? 6, tolerance = options.tolerance ?? 0.02;
  const seeds = source.meta?.foundations ?? [];
  if (!seeds.length) throw new Error('ไม่พบ foundation assignment สำหรับ iterative design');
  let model = clone(source), analysis = analyze(model);
  let previous = 0, relativeChange = Number.POSITIVE_INFINITY;
  let foundations: FoundationDesignAtNode[] = [];
  const warnings: string[] = [];
  let iteration = 0;
  for (; iteration < maxIterations; iteration++) {
    foundations = seeds.map((seed) => designPileFoundationAtNode(model, analysis, seed.node, seed, options.autoSize ?? true));
    warnings.push(...foundations.flatMap((f) => f.warnings.map((w) => `${f.node}: ${w}`)));
    model.meta = { ...model.meta, foundations: foundations.map((f) => ({ ...f.assignment, useInAnalysis: true })) };
    model = applyFoundationSprings(model);
    analysis = analyze(model);
    const current = maxPileForce(foundations);
    relativeChange = iteration ? Math.abs(current - previous) / Math.max(1, current) : Number.POSITIVE_INFINITY;
    previous = current;
    if (iteration > 0 && relativeChange <= tolerance) break;
  }
  return { model, analysis, foundations, iterations: iteration + 1, converged: relativeChange <= tolerance, relativeChange, warnings: [...new Set(warnings)] };
}
