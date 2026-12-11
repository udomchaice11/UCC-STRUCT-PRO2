import { describe, expect, it } from 'vitest';
import {
  analyze, autoMeshSlabs, checkPunchingShear, designStripForces, designStrips, prepareShell, recoverShell, shellElementMatrix,
  type Material, type Model, type ShellElementDef,
} from '../src';

const material: Material = { id: 'C', name: 'Concrete', E: 30e6, G: 12.5e6, poisson: 0.2, gamma: 24, fc: 30 };
const shell: ShellElementDef = { id: 'S', nodes: ['1', '2', '3', '4'], material: 'C', thickness: 0.2, kind: 'slab' };
const nodes = [{ id: '1', x: 0, y: 0, z: 0 }, { id: '2', x: 2, y: 0, z: 0 }, { id: '3', x: 2, y: 1, z: 0 }, { id: '4', x: 0, y: 1, z: 0 }];

describe('Phase 2 DKMQ/MITC4 shell verification', () => {
  it('passes rigid-body and constant membrane patch tests', () => {
    const K = shellElementMatrix(shell, nodes, material).stiffness;
    const rigid = new Float64Array(24); for (let i = 0; i < 4; i++) { rigid[i * 6] = 0.01; rigid[i * 6 + 1] = -0.02; rigid[i * 6 + 2] = 0.03; }
    let energy = 0; for (let i = 0; i < 24; i++) for (let j = 0; j < 24; j++) energy += rigid[i] * K[i * 24 + j] * rigid[j];
    expect(Math.abs(energy)).toBeLessThan(1e-6);
    const prepared = prepareShell(shell, nodes, new Map(nodes.map((n, i) => [n.id, i])), material);
    const u = new Float64Array(24), ex = 1e-4, ey = -2e-5, gxy = 6e-5;
    nodes.forEach((n, i) => { u[i * 6] = ex * n.x + gxy * n.y / 2; u[i * 6 + 1] = ey * n.y + gxy * n.x / 2; });
    const r = recoverShell(prepared, u), c = material.E * shell.thickness / (1 - material.poisson! ** 2);
    expect(r.N11).toBeCloseTo(c * (ex + material.poisson! * ey), 7);
    expect(r.N22).toBeCloseTo(c * (material.poisson! * ex + ey), 7);
    expect(r.N12).toBeCloseTo(material.G * shell.thickness * gxy, 7);
  });

  it('orients vertical wall/core shells in their own local plane', () => {
    const wallNodes = [{ id: '1', x: 0, y: 0, z: 0 }, { id: '2', x: 4, y: 0, z: 0 }, { id: '3', x: 4, y: 0, z: 3 }, { id: '4', x: 0, y: 0, z: 3 }];
    const wall = shellElementMatrix({ ...shell, kind: 'core' }, wallNodes, material);
    expect(wall.area).toBeCloseTo(12, 10);
    expect(Math.abs(wall.basis[7])).toBeCloseTo(1, 10);
  });

  const plate = (h: number) => {
    const base: Model = { version: 1, name: 'plate', units: 'kN-m', nodes: [], members: [], materials: [material], sections: [], supports: [], cases: [{ id: 'Q', name: 'Q', kind: 'other' }], nodalLoads: [], memberLoads: [], combos: [], meta: { slabs: [{ id: 'P', story: 'L1', x0: 0, y0: 0, x1: 4, y1: 4, z: 0, type: 'two-way', thickness: 0.2, dead: 10, live: 0, continuous: [false, false, false, false], cases: { dead: 'Q', sdl: 'SDL', live: 'LL' } }] } };
    const m = autoMeshSlabs(base, { maxSize: h, columnHeadRefinement: false, material: 'C' }).model;
    for (const n of m.nodes) if (Math.abs(n.x) < 1e-8 || Math.abs(n.x - 4) < 1e-8 || Math.abs(n.y) < 1e-8 || Math.abs(n.y - 4) < 1e-8) m.supports.push({ node: n.id, fix: [n.x === 0 && n.y === 0, n.x === 0 && n.y === 0, true, false, false, false] });
    const a = analyze(m), center = m.nodes.reduce((best, n, i) => Math.hypot(n.x - 2, n.y - 2) < best[0] ? [Math.hypot(n.x - 2, n.y - 2), i] : best, [Infinity, -1]);
    return { m, a, w: Math.abs(a.cases.Q.disp[center[1] * 6 + 2]) };
  };

  it('matches a simply-supported square plate textbook solution and converges with mesh refinement', () => {
    const coarse = plate(1), fine = plate(0.5);
    const D = material.E * 0.2 ** 3 / (12 * (1 - material.poisson! ** 2));
    const exact = 0.00406 * 10 * 4 ** 4 / D;
    expect(Math.abs(fine.w - exact) / exact).toBeLessThan(0.25);
    expect(Math.abs(fine.w - exact)).toBeLessThan(Math.abs(coarse.w - exact));
    expect(fine.a.stats.shells).toBe(64);
  });

  it('meshes on grid/column-head cuts and transfers PT loads to shell nodes with equilibrium', () => {
    const base: Model = { version: 1, name: 'pt', units: 'kN-m', nodes: [{ id: 'C0', x: 0, y: 0, z: -3 }, { id: 'C', x: 0, y: 0, z: 0 }], members: [{ id: 'COL', i: 'C0', j: 'C', material: 'C', section: 'X', kind: 'column' }], materials: [material], sections: [], supports: [], cases: [{ id: 'DL', name: 'DL', kind: 'dead' }], nodalLoads: [], memberLoads: [], combos: [], meta: { gridX: [{ label: 'A', x: 0 }, { label: 'B', x: 6 }], gridY: [{ label: '1', y: 0 }, { label: '2', y: 6 }], slabs: [{ id: 'PT1', story: 'L1', x0: 0, y0: 0, x1: 6, y1: 6, z: 0, type: 'post-tensioned', thickness: 0.2, dead: 4.8, live: 2.5, continuous: [false, false, false, false], pt: { applyShellLoads: true, system: 'flat-plate', x: { layout: 'banded', tendons: 4, force: 150, profile: [{ station: 0, height: 0.1 }, { station: 0.5, height: 0.03 }, { station: 1, height: 0.1 }] }, y: { layout: 'uniform', tendons: 0, force: 0 } } }] } };
    const out = autoMeshSlabs(base, { maxSize: 1.5, headSize: 0.5, material: 'C' }).model;
    expect(out.shells!.length).toBeGreaterThan(16);
    expect(out.cases.some((c) => c.id === 'PT')).toBe(true);
    const total = out.nodalLoads.filter((l) => l.case === 'PT').reduce((s, l) => s + l.F[2], 0);
    expect(total).toBeCloseTo(0, 8);
  });
});

describe('Phase 2 slab design post-processing', () => {
  it('checks ACI 318-19 22.6 punching shear with the governing capacity equation', () => {
    const r = checkPunchingShear({ fc: 30, d: 180, c1: 400, c2: 500, Vu: 300, location: 'interior' });
    expect(r.standard).toBe('ACI 318-19 22.6');
    expect(r.phiVc).toBeGreaterThan(0);
    expect(r.ratio).toBeCloseTo(r.vuMax / (0.75 * r.vc * 1000 / (r.b0 * 180)), 10);
  });

  it('creates SAFE-style column/middle strips and integrates M11/M22', () => {
    const panel = { id: 'P', story: 'L1', x0: 0, y0: 0, x1: 6, y1: 5, z: 0, type: 'two-way' as const, thickness: 0.2, dead: 5, live: 3, continuous: [false, false, false, false] as [boolean, boolean, boolean, boolean] };
    expect(designStrips(panel)).toHaveLength(6);
    const m = autoMeshSlabs({ version: 1, name: 's', units: 'kN-m', nodes: [], members: [], materials: [material], sections: [], supports: [], cases: [], nodalLoads: [], memberLoads: [], combos: [], meta: { slabs: [panel] } }, { maxSize: 1, columnHeadRefinement: false }).model;
    const shellResult = Object.fromEntries(m.shells!.map((s) => [s.id, { N11: 0, N22: 0, N12: 0, M11: 10, M22: 20, M12: 0, Q13: 0, Q23: 0, Mmax: 20, Mmin: 10, angle: 0 }]));
    const rows = designStripForces(m, { id: 'U', name: 'U', disp: new Float64Array(m.nodes.length * 6), reactions: {}, end: {}, local: {}, segs: {}, shell: shellResult }, 'P');
    expect(rows.find((r) => r.direction === 'X')!.average).toBeCloseTo(10, 8);
    expect(rows.find((r) => r.direction === 'Y')!.average).toBeCloseTo(20, 8);
  });
});
