import { describe, expect, it } from 'vitest';
import {
  analyze, checkDuctility, checkStoryDrift, defaultBuilding, designAll, generateBuilding, momentMagnification,
  type AnalysisResult, type Model,
} from '../src';

describe('Phase 3 column slenderness', () => {
  it('applies ACI 318-19 6.6.4 moment magnification', () => {
    const r = momentMagnification({ Pu: 1200, M1: -40, M2: 80, E: 25e6, I: 0.002, kLu: 3.5, braced: true });
    expect(r.Pc).toBeGreaterThan(0);
    expect(r.Cm).toBeCloseTo(0.8, 10);
    expect(r.delta).toBeGreaterThanOrEqual(1);
    expect(r.magnifiedMoment).toBeCloseTo(80 * r.delta, 10);
    expect(r.stable).toBe(true);
  });

  it('flags a member beyond the Euler stability denominator', () => {
    const r = momentMagnification({ Pu: 1e9, M1: 10, M2: 20, E: 25e6, I: 0.001, kLu: 4, braced: false });
    expect(r.stable).toBe(false);
    expect(r.delta).toBe(Number.POSITIVE_INFINITY);
  });

  it('uses converged Phase 1 P-Delta combinations as ACI 6.7 design forces', () => {
    const model = generateBuilding({ ...defaultBuilding, xSpans: [5], ySpans: [4], storyHeights: [3.2] });
    model.analysis = { dim: '3D', pDelta: { case: 'DL', maxIterations: 12, tolerance: 1e-5 } };
    const result = analyze(model);
    const design = designAll(model, result);
    expect(result.pDelta?.converged).toBe(true);
    expect(design.columns.length).toBeGreaterThan(0);
    expect(design.columns.every((column) => column.slenderness?.method === 'second-order')).toBe(true);
    expect(design.columns.every((column) => (column.slenderness?.delta2 ?? 0) >= 1 && (column.slenderness?.delta3 ?? 0) >= 1)).toBe(true);
  });
});

describe('Phase 3 drift and stability coefficient', () => {
  const model: Model = {
    version: 1, name: 'drift', units: 'kN-m',
    nodes: [{ id: 'B', x: 0, y: 0, z: 0 }, { id: 'T', x: 0, y: 0, z: 3 }],
    members: [], materials: [], sections: [], supports: [],
    cases: [{ id: 'EX', name: 'EX', kind: 'seismic' }],
    nodalLoads: [{ case: 'EX', node: 'T', F: [100, 0, 0, 0, 0, 0] }], memberLoads: [], combos: [],
    meta: { stories: [{ name: 'ฐาน', z: 0 }, { name: 'ชั้น 1', z: 3 }], seismicWeight: [0, 1000], lateral: { combos: '', seismic: { method: 'thai', Cs: 0.1, k: 1, W: 1000, V: 100, H: 3, Cd: 4, Ie: 1, levels: [] } } },
  };
  const result = { id: 'EX', name: 'EX', disp: new Float64Array([0, 0, 0, 0, 0, 0, 0.003, 0, 0, 0, 0, 0]), reactions: {}, end: {}, local: {}, segs: {} };
  const analysis = { cases: { EX: result }, combos: {}, stats: { nodes: 2, members: 0, dof: 12, equations: 0, profile: 0, ms: 0, warnings: [] } } as AnalysisResult;

  it('computes amplified design drift and theta for every seismic story', () => {
    const rows = checkStoryDrift(model, analysis);
    expect(rows).toHaveLength(1);
    expect(rows[0].elasticDrift).toBeCloseTo(0.003, 12);
    expect(rows[0].designDrift).toBeCloseTo(0.012, 12);
    expect(rows[0].driftRatio).toBeCloseTo(0.004, 12);
    expect(rows[0].theta).toBeCloseTo(0.01, 12);
    expect(rows[0].status).toBe('ok');
  });
});

describe('Phase 3 ductility and calculation reports', () => {
  it('checks every seismic frame member and produces a five-column audit trail for every design item', () => {
    const model = generateBuilding({ ...defaultBuilding, xSpans: [5], ySpans: [4], storyHeights: [3.2] });
    const analysis = analyze(model);
    const design = designAll(model, analysis);
    expect(design.ductility.required).toBe(true);
    expect(design.ductility.members.length).toBe(design.beams.length + design.columns.length);
    expect(design.ductility.joints.length).toBeGreaterThan(0);
    expect(design.calculations.length).toBe(design.beams.length + design.columns.length + design.slabs.length + design.footings.length);
    expect(design.calculations.every((item) => item.steps.length > 0 && item.steps.every((step) => step.input && step.equation && step.substitution && step.result && step.criteria))).toBe(true);
  });

  it('does not require Chapter 18 detailing when the model has no seismic case', () => {
    const summary = checkDuctility({ ...modelWithoutSeismic(), cases: [{ id: 'DL', name: 'DL', kind: 'dead' }] }, [], []);
    expect(summary.required).toBe(false);
    expect(summary.status).toBe('ok');
  });
});

function modelWithoutSeismic(): Model {
  return { version: 1, name: 'gravity', units: 'kN-m', nodes: [], members: [], materials: [], sections: [], supports: [], cases: [], nodalLoads: [], memberLoads: [], combos: [] };
}
