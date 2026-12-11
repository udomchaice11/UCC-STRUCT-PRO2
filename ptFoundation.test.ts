import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PT_LOSSES, DEFAULT_PT_STRAND, PT_FINAL_CASE, PT_TRANSFER_CASE,
  analyze, applyFoundationSprings, autoMeshSlabs, designPileFoundationAtNode, designPtSlab,
  iteratePileFoundationDesign, ptTendonForces, rectSection, writePtPlanDXF,
  type AnalysisResult, type LoadResult, type Model, type ShellResult,
} from '../src';

const material = { id: 'C', name: 'Concrete', E: 30e6, G: 12.5e6, poisson: 0.2, gamma: 24, fc: 30, fy: 420 };
const profile = [{ station: 0, height: 0.16 }, { station: 0.5, height: 0.04 }, { station: 1, height: 0.16 }];

describe('PT slab design workflow', () => {
  const axis = {
    layout: 'banded' as const, tendons: 6, force: 0, profile,
    strand: DEFAULT_PT_STRAND, strandsPerTendon: 4, jackingRatio: 0.75,
    stressing: 'one-end' as const, losses: { ...DEFAULT_PT_LOSSES, confirmed: true },
  };

  it('calculates position-dependent transfer and final force from confirmed losses', () => {
    const force = ptTendonForces(axis, profile, 8);
    expect(force.jackingForce).toBeGreaterThan(force.averageTransfer);
    expect(force.averageTransfer).toBeGreaterThan(force.averageFinal);
    expect(force.points[0].transfer).toBeGreaterThan(force.points.at(-1)!.transfer);
    expect(force.finalLossPercent).toBeGreaterThan(force.transferLossPercent);
    expect(force.warnings).toEqual([]);
  });

  it('creates staged shell cases, strip checks, calculation steps and a tendon DXF', () => {
    const panel = {
      id: 'PT1', story: 'L1', x0: 0, y0: 0, x1: 8, y1: 6, z: 0,
      type: 'post-tensioned' as const, thickness: 0.22, dead: 6, live: 3,
      continuous: [false, false, false, false] as [boolean, boolean, boolean, boolean],
      pt: { applyShellLoads: true, system: 'flat-plate' as const, x: axis, y: { ...axis, layout: 'uniform' as const, tendons: 4 } },
    };
    const base: Model = {
      version: 1, name: 'pt', units: 'kN-m', nodes: [], members: [], materials: [material], sections: [], supports: [],
      cases: [{ id: 'DL', name: 'DL', kind: 'dead' }, { id: 'LL', name: 'LL', kind: 'live' }], nodalLoads: [], memberLoads: [], combos: [
        { id: 'S', name: 'Service', kind: 'service', factors: { DL: 1, LL: 1, [PT_FINAL_CASE]: 1 } },
        { id: 'U', name: 'Strength', kind: 'strength', factors: { DL: 1.2, LL: 1.6, [PT_FINAL_CASE]: 1 } },
      ], meta: { slabs: [panel] },
    };
    const model = autoMeshSlabs(base, { maxSize: 2, columnHeadRefinement: false }).model;
    expect(model.cases.some((c) => c.id === PT_TRANSFER_CASE)).toBe(true);
    expect(model.cases.some((c) => c.id === PT_FINAL_CASE)).toBe(true);
    const l1 = (id: string) => model.nodalLoads.filter((l) => l.case === id).reduce((s, l) => s + l.F.reduce((q, v) => q + Math.abs(v), 0), 0);
    expect(l1(PT_TRANSFER_CASE)).toBeGreaterThan(l1(PT_FINAL_CASE));
    const shell = (m11: number, m22: number): Record<string, ShellResult> => Object.fromEntries(model.shells!.map((s) => [s.id, { N11: 0, N22: 0, N12: 0, M11: m11, M22: m22, M12: 0, Q13: 0, Q23: 0, Mmax: Math.max(m11, m22), Mmin: Math.min(m11, m22), angle: 0 }]));
    const result = (id: string, m11: number, m22: number): LoadResult => ({ id, name: id, disp: new Float64Array(model.nodes.length * 6), reactions: {}, end: {}, local: {}, segs: {}, shell: shell(m11, m22) });
    const analysis: AnalysisResult = {
      cases: { DL: result('DL', 3, 4), [PT_TRANSFER_CASE]: result(PT_TRANSFER_CASE, -1, -1), [PT_FINAL_CASE]: result(PT_FINAL_CASE, -0.8, -0.8) },
      combos: { S: result('S', 7, 8), U: result('U', 12, 14) },
      stats: { nodes: model.nodes.length, members: 0, shells: model.shells!.length, dof: model.nodes.length * 6, equations: 0, profile: 0, ms: 0, warnings: [] },
    };
    const designed = designPtSlab(model, analysis, panel);
    expect(designed.strips).toHaveLength(6);
    expect(designed.strips.every((s) => s.calculations.length === 3)).toBe(true);
    expect(designed.balancedLoad.total).toBeGreaterThan(0);
    expect(writePtPlanDXF(model, panel.id)).toContain('PT-X-HEIGHT');
    expect(writePtPlanDXF(model, panel.id)).toContain('h=');
  });
});

describe('reaction-driven pile foundation feedback', () => {
  const model = (): Model => ({
    version: 1, name: 'foundation-loop', units: 'kN-m',
    nodes: [{ id: 'A', x: 0, y: 0, z: 0 }, { id: 'B', x: 0, y: 0, z: 3 }],
    members: [{ id: 'C1', i: 'A', j: 'B', section: 'C', material: 'M', kind: 'column' }],
    materials: [{ id: 'M', name: 'Concrete', E: 25e6, G: 10e6, gamma: 0, fc: 28, fy: 390 }],
    sections: [rectSection('C', 'C', 0.4, 0.4)], supports: [{ node: 'A', fix: [true, true, true, true, true, true] }],
    cases: [{ id: 'D', name: 'D', kind: 'dead' }], nodalLoads: [{ case: 'D', node: 'B', F: [20, 0, -1000, 0, 0, 0] }], memberLoads: [],
    combos: [{ id: 'S', name: 'S', kind: 'service', factors: { D: 1 } }, { id: 'U', name: 'U', kind: 'strength', factors: { D: 1.4 } }],
    meta: { foundations: [{ node: 'A', count: 4, diameter: 0.35, spacing: 1.05, thickness: 0.7, pileLength: 12, allowableCompression: 400, allowableUplift: 50, pileAxialStiffness: 150000, pileLateralStiffness: 20000, fc: 28, fy: 390 }] },
  });

  it('sizes the cap from analysis reactions and replaces the fixed base by pile stiffness', () => {
    const source = model(), analysis = analyze(source), seed = source.meta!.foundations![0];
    const design = designPileFoundationAtNode(source, analysis, 'A', seed, true);
    expect(design.serviceReaction[2]).toBeCloseTo(1000, 6);
    expect(design.result.piles.reduce((s, p) => s + p.R, 0)).toBeCloseTo(design.input.P + design.result.Wcap, 6);
    const sprung = applyFoundationSprings({ ...source, meta: { ...source.meta, foundations: [{ ...design.assignment, useInAnalysis: true }] } });
    expect(sprung.springs?.some((s) => s.node === 'A' && s.kind === 'pile-group')).toBe(true);
    expect(sprung.supports[0].fix[2]).toBe(false);
    expect(analyze(sprung).combos.S.disp[2]).toBeLessThan(0);
  });

  it('runs the complete fixed-base → foundation → spring → re-analysis loop to convergence', () => {
    const out = iteratePileFoundationDesign(model(), { autoSize: false, maxIterations: 4, tolerance: 0.01 });
    expect(out.converged).toBe(true);
    expect(out.iterations).toBeGreaterThanOrEqual(2);
    expect(out.model.meta!.foundations!.every((f) => f.useInAnalysis)).toBe(true);
    expect(out.analysis.combos.S).toBeDefined();
  });
});
