import { memberEnds } from './frame';
import type { EquationTerm } from './sparse';
import type { Model, ModalAnalysisResult, ModalMode, ResponseSpectrumResult, SpectrumDirectionResult } from './types';
import type { SparseCholesky } from './sparse';
import { bangkokBasinSa } from './thai';

const G = 9.80665;

/** Build a lumped nodal mass from the saved Mass Source (or its load factors). */
export function buildNodalMass(model: Model): Float64Array {
  const mass = new Float64Array(model.nodes.length * 6);
  const byNode = new Map(model.nodes.map((node, index) => [node.id, index]));
  const levels = model.meta?.lateral?.seismic?.levels;
  if (levels?.some((level) => level.W > 0)) {
    for (const level of levels) {
      const ids = model.nodes.map((node, index) => ({ node, index })).filter(({ node }) => Math.abs(node.z - level.z) < 1e-6);
      if (!ids.length) continue;
      const m = level.W / G / ids.length;
      for (const { index } of ids) for (let q = 0; q < 3; q++) mass[index * 6 + q] += m;
    }
    return mass;
  }

  const factors = model.analysis?.modal?.massSource ?? model.meta?.lateral?.seismic?.massSource ?? { DL: 1, SDL: 1, LL: 0.25 };
  const sections = new Map(model.sections.map((section) => [section.id, section]));
  const materials = new Map(model.materials.map((material) => [material.id, material]));
  const cases = new Map(model.cases.map((item) => [item.id, item]));
  const nodes = new Map(model.nodes.map((node) => [node.id, node]));
  const addWeight = (node: string, weight: number) => {
    const index = byNode.get(node);
    if (index === undefined || !(weight > 0)) return;
    for (let q = 0; q < 3; q++) mass[index * 6 + q] += weight / G;
  };
  for (const member of model.members) {
    const a = nodes.get(member.i), b = nodes.get(member.j);
    const section = sections.get(member.section), material = materials.get(member.material);
    if (!a || !b || !section || !material) continue;
    const [i, j] = memberEnds(a, b, member.offset);
    const length = Math.hypot(j[0] - i[0], j[1] - i[1], j[2] - i[2]);
    let factor = 0;
    for (const loadCase of model.cases) factor += (factors[loadCase.id] ?? 0) * (loadCase.selfWeight ?? 0);
    const weight = material.gamma * section.A * length * factor;
    addWeight(member.i, weight / 2); addWeight(member.j, weight / 2);
  }
  for (const load of model.memberLoads) {
    const factor = factors[load.case] ?? 0;
    const member = model.members.find((item) => item.id === load.member);
    const a = member && nodes.get(member.i), b = member && nodes.get(member.j);
    if (!member || !a || !b || !factor || load.dir !== 'GZ' || ['wind', 'seismic'].includes(cases.get(load.case)?.kind ?? '')) continue;
    const [i, j] = memberEnds(a, b, member.offset);
    const length = Math.hypot(j[0] - i[0], j[1] - i[1], j[2] - i[2]) * ((load.b ?? 1) - (load.a ?? 0));
    const weight = Math.max(0, -0.5 * (load.w + (load.w2 ?? load.w)) * length * factor);
    addWeight(member.i, weight / 2); addWeight(member.j, weight / 2);
  }
  for (const load of model.nodalLoads) {
    const factor = factors[load.case] ?? 0;
    if (factor && !['wind', 'seismic'].includes(cases.get(load.case)?.kind ?? '')) addWeight(load.node, Math.max(0, -load.F[2] * factor));
  }
  return mass;
}

export interface ModalSystem {
  stiffness: SparseCholesky;
  map: EquationTerm[][];
  ndof: number;
  nodeMass: Float64Array;
  progress?: (message: string) => void;
}

const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => { let sum = 0; for (let i = 0; i < a.length; i++) sum += a[i] * b[i]; return sum; };
const norm2 = (a: ArrayLike<number>) => Math.sqrt(Math.max(0, dot(a, a)));

function modalVectors(system: ModalSystem) {
  const { map, nodeMass, stiffness } = system;
  const multiplyMass = (x: ArrayLike<number>, out = new Float64Array(stiffness.n)) => {
    out.fill(0);
    for (let d = 0; d < map.length; d++) {
      const m = nodeMass[d]; if (!m) continue;
      let physical = 0; for (const term of map[d]) physical += term.c * x[term.eq];
      for (const term of map[d]) out[term.eq] += term.c * m * physical;
    }
    return out;
  };
  const massDot = (a: ArrayLike<number>, b: ArrayLike<number>) => dot(a, multiplyMass(b));
  const rotationalEquations = new Set<number>();
  for (let d = 3; d < map.length; d += 6) for (let q = 0; q < 3; q++) for (const term of map[d + q]) rotationalEquations.add(term.eq);
  const influence = (axis: 0 | 1 | 2) => {
    const r = new Float64Array(stiffness.n);
    for (let d = axis; d < map.length; d += 6) for (const term of map[d]) if (!rotationalEquations.has(term.eq) && Math.abs(term.c - 1) < 1e-12) r[term.eq] = 1;
    return r;
  };
  return { multiplyMass, massDot, influence };
}

/** Deterministic inverse subspace iteration for the lowest flexible modes. */
export function solveModes(system: ModalSystem, requested: number, tolerance = 1e-7, maxIterations = 80): ModalAnalysisResult {
  const { stiffness: K, map, ndof, nodeMass, progress } = system;
  const n = K.n;
  const count = Math.max(1, Math.min(requested, n, 60));
  const { multiplyMass, massDot, influence } = modalVectors(system);
  const shapes: Float64Array[] = [];
  const modes: ModalMode[] = [];
  const rx = influence(0), ry = influence(1), rz = influence(2);
  const total: [number, number, number] = [massDot(rx, rx), massDot(ry, ry), massDot(rz, rz)];
  progress?.(`Modal · inverse subspace iteration ${count} modes`);

  for (let mode = 0; mode < count; mode++) {
    let x = new Float64Array(n);
    const axis = mode % 3;
    for (let i = 0; i < n; i++) x[i] = Math.sin((i + 1) * (mode + 1) * 0.61803398875) + (axis === 0 ? rx[i] : axis === 1 ? ry[i] : rz[i]);
    let lambda = 0, converged = false, iterations = 0;
    for (; iterations < maxIterations; iterations++) {
      const b = multiplyMass(x);
      K.solve(b);
      for (const previous of shapes) {
        const c = massDot(previous, b);
        for (let i = 0; i < n; i++) b[i] -= c * previous[i];
      }
      const mn = Math.sqrt(Math.max(0, massDot(b, b)));
      if (!(mn > 1e-16) || !Number.isFinite(mn)) break;
      for (let i = 0; i < n; i++) b[i] /= mn;
      const Kb = K.multiply(b);
      const next = dot(b, Kb) / Math.max(massDot(b, b), 1e-30);
      let delta = 0; for (let i = 0; i < n; i++) delta = Math.max(delta, Math.abs(b[i] - x[i]));
      x = b;
      if (lambda > 0 && Math.abs(next - lambda) / next < tolerance && delta < Math.sqrt(tolerance)) { lambda = next; converged = true; break; }
      lambda = next;
    }
    if (!(lambda > 0) || !Number.isFinite(lambda)) continue;
    shapes.push(x);
    const omega = Math.sqrt(lambda), period = 2 * Math.PI / omega;
    const generalizedMass = massDot(x, x);
    const numerators = [massDot(x, rx), massDot(x, ry), massDot(x, rz)];
    const participation = numerators.map((value) => value / generalizedMass) as [number, number, number];
    const effectiveMass = numerators.map((value) => value * value / generalizedMass) as [number, number, number];
    const effectiveMassRatio = effectiveMass.map((value, axisIndex) => total[axisIndex] > 0 ? value / total[axisIndex] : 0) as [number, number, number];
    const shape = new Float64Array(ndof);
    for (let d = 0; d < ndof; d++) for (const term of map[d]) shape[d] += term.c * x[term.eq];
    let maxTranslation = 0; for (let d = 0; d < ndof; d++) if (d % 6 < 3) maxTranslation = Math.max(maxTranslation, Math.abs(shape[d]));
    if (maxTranslation > 0) for (let d = 0; d < ndof; d++) shape[d] /= maxTranslation;
    // Participation factors correspond to the exported, max-normalized shape.
    const scale = maxTranslation || 1;
    modes.push({ mode: modes.length + 1, eigenvalue: lambda, omega, frequency: omega / (2 * Math.PI), period,
      iterations: iterations + 1, converged, participation: participation.map((value) => value * scale) as [number, number, number],
      effectiveMass, effectiveMassRatio, generalizedMass: generalizedMass / (scale * scale), shape });
  }
  return { method: 'inverse-subspace', modes, totalMass: total, requested: count, converged: modes.filter((mode) => mode.converged).length };
}

function spectralAcceleration(model: Model, period: number): number {
  const seismic = model.meta?.lateral?.seismic;
  if (!seismic) return 0;
  let elastic = 0;
  if (seismic.basinZone) elastic = bangkokBasinSa(period, seismic.basinZone as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10, (seismic.basinDamping === 2.5 ? 2.5 : 5));
  else {
    const sds = seismic.SDS ?? seismic.Sa ?? 0, sd1 = seismic.SD1 ?? sds;
    if (!(sds > 0)) return seismic.Cs;
    const ts = sds > 0 ? sd1 / sds : 0;
    const t0 = 0.2 * ts;
    elastic = period <= t0 && t0 > 0 ? sds * (0.4 + 0.6 * period / t0) : period <= ts ? sds : period > 0 ? sd1 / period : sds;
  }
  return elastic * (seismic.Ie ?? 1) / Math.max(seismic.R ?? 1, 1e-9);
}

function cqcCorrelation(wi: number, wj: number, damping: number) {
  if (wi === wj) return 1;
  const r = wj / wi, z2 = damping * damping;
  return (8 * z2 * (1 + r) * Math.pow(r, 1.5)) / ((1 - r * r) ** 2 + 4 * z2 * r * (1 + r) ** 2);
}

export function modalCombine(values: number[], modes: ModalMode[], method: 'CQC' | 'SRSS', damping: number) {
  if (method === 'SRSS') return Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
  let sum = 0;
  for (let i = 0; i < values.length; i++) for (let j = 0; j < values.length; j++) sum += values[i] * values[j] * cqcCorrelation(modes[i].omega, modes[j].omega, damping);
  return Math.sqrt(Math.max(0, sum));
}

export function responseSpectrum(model: Model, modal: ModalAnalysisResult, method: 'CQC' | 'SRSS' = 'CQC', damping = 0.05): ResponseSpectrumResult {
  const seismic = model.meta?.lateral?.seismic;
  const staticBaseShear = model.meta?.baseShear ?? seismic?.V ?? 0;
  const direction = (axis: 0 | 1): SpectrumDirectionResult => {
    const baseShears = modal.modes.map((mode) => spectralAcceleration(model, mode.period) * G * mode.effectiveMass[axis]);
    const raw = modalCombine(baseShears, modal.modes, method, damping);
    const scale = raw > 0 && staticBaseShear > raw ? staticBaseShear / raw : 1;
    const displacement = new Float64Array(model.nodes.length * 6);
    for (let d = 0; d < displacement.length; d++) {
      const values = modal.modes.map((mode) => {
        const sa = spectralAcceleration(model, mode.period);
        const sd = mode.omega > 0 ? sa * G / (mode.omega * mode.omega) : 0;
        return mode.shape[d] * mode.participation[axis] * sd;
      });
      displacement[d] = modalCombine(values, modal.modes, method, damping) * scale;
    }
    return { axis: axis === 0 ? 'X' : 'Y', method, damping, baseShearRaw: raw, scale, baseShear: raw * scale, staticBaseShear, displacement,
      modal: modal.modes.map((mode, index) => ({ mode: mode.mode, period: mode.period, Sa: spectralAcceleration(model, mode.period), baseShear: baseShears[index] * scale })) };
  };
  return { standard: 'มยผ. 1301/1302-61', method, damping, directions: { X: direction(0), Y: direction(1) } };
}
