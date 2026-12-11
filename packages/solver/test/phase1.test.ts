import { describe, expect, it } from 'vitest';
import {
  SparseCholesky, amdOrder, analyze, defaultBuilding, generateBuilding, pileGroupSpring, rectSection, wasmKernelAvailable, winklerSpring,
} from '../src';
import type { Model } from '../src';

describe('Phase 1 sparse analysis core', () => {
  it('solves an SPD system through the sparse WASM numeric path', () => {
    const A = [
      [6, -2, 0, 0], [-2, 7, -1, 0], [0, -1, 5, -1], [0, 0, -1, 4],
    ];
    const K = new SparseCholesky(4);
    for (let i = 0; i < 4; i++) for (let j = 0; j <= i; j++) K.add(i, j, A[i][j]);
    const expected = [1, 2, 3, 4];
    const b = new Float64Array(A.map((row) => row.reduce((sum, value, j) => sum + value * expected[j], 0)));
    K.factor(); K.solve(b);
    expect(wasmKernelAvailable).toBe(true);
    b.forEach((value, index) => expect(value).toBeCloseTo(expected[index], 10));
  });

  it('returns every vertex exactly once from AMD ordering', () => {
    const order = amdOrder(100, (add) => { for (let i = 0; i < 99; i++) add((i * 37) % 100, ((i + 1) * 37) % 100); });
    expect(order).toHaveLength(100);
    expect(new Set(order).size).toBe(100);
  });

  it('preserves the default static-analysis model while reporting sparse statistics', () => {
    const result = analyze(generateBuilding(defaultBuilding));
    expect(result.stats).toMatchObject({ solver: 'sparse-supernodal-cholesky', ordering: 'AMD', numericBackend: 'WASM' });
    expect(result.stats.factorNonzeros).toBeGreaterThan(result.stats.equations);
  });
});

describe('Phase 1 modal, spectrum and second order', () => {
  it('computes periods, mass participation, scaled spectrum and converged P-Delta', () => {
    const model = generateBuilding({ ...defaultBuilding, xSpans: [6], ySpans: [5], storyHeights: [3.5, 3.5] });
    model.analysis = { dim: '3D', modal: { modes: 4, tolerance: 1e-6 }, responseSpectrum: { enabled: true, method: 'CQC', damping: 0.05 }, pDelta: { case: 'DL', maxIterations: 12, tolerance: 1e-5 } };
    const result = analyze(model);
    expect(result.modal?.modes).toHaveLength(4);
    expect(result.modal!.modes.every((mode) => mode.period > 0 && mode.shape.length === model.nodes.length * 6)).toBe(true);
    expect(result.modal!.modes.some((mode) => mode.effectiveMassRatio[0] > 0.1 || mode.effectiveMassRatio[1] > 0.1)).toBe(true);
    expect(result.spectrum!.directions.X.baseShear).toBeGreaterThanOrEqual(model.meta!.baseShear! - 1e-8);
    expect(result.spectrum!.directions.Y.baseShear).toBeGreaterThanOrEqual(model.meta!.baseShear! - 1e-8);
    expect(result.pDelta).toMatchObject({ case: 'DL', converged: true });
  });
});

describe('Phase 1 six-DOF springs', () => {
  const cantilever = (): Model => {
    const section = rectSection('S', 'S', 0.3, 0.5);
    return {
      version: 1, name: 'spring', units: 'kN-m',
      nodes: [{ id: 'A', x: 0, y: 0, z: 0 }, { id: 'B', x: 3, y: 0, z: 0 }],
      members: [{ id: 'M', i: 'A', j: 'B', section: 'S', material: 'M', kind: 'beam' }],
      materials: [{ id: 'M', name: 'steel', E: 2e8, G: 7.7e7, gamma: 0 }], sections: [section],
      supports: [{ node: 'A', fix: [true, true, true, true, true, true] }],
      cases: [{ id: 'P', name: 'P', kind: 'other' }], nodalLoads: [{ case: 'P', node: 'B', F: [0, 0, -10, 0, 0, 0] }], memberLoads: [], combos: [],
    };
  };

  it('assembles a joint spring directly into K', () => {
    const base = cantilever();
    const free = Math.abs(analyze(base).cases.P.disp[8]);
    base.springs = [{ node: 'B', kind: 'general', k: [0, 0, 1e5, 0, 0, 0] }];
    const sprung = Math.abs(analyze(base).cases.P.disp[8]);
    expect(sprung).toBeLessThan(free);
  });

  it('creates Winkler and pile-group six-DOF condensations', () => {
    expect(winklerSpring('N', 4, 10_000, 500).k).toEqual([2000, 2000, 40_000, 0, 0, 0]);
    const group = pileGroupSpring('N', [[-1, -1], [1, -1], [-1, 1], [1, 1]], 20_000, 2000);
    expect(group.k[2]).toBe(80_000);
    expect(group.k[3]).toBe(80_000);
    expect(group.k[5]).toBe(16_000);
  });
});
