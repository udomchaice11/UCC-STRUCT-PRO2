import { analyze } from '../analyze';
import type { Model } from '../types';
import { writeE2K } from './e2k';
import { writeF2K } from './f2k';
import { writeMGT } from './mgt';
import { writeS2K } from './s2k';

export interface ConnectivityBenchmarkMetric {
  id: string;
  label: string;
  unit: string;
  expected: number;
  tolerancePercent: number;
  note?: string;
}

export interface ConnectivityBenchmarkCase {
  id: string;
  title: string;
  model: Model;
  metrics: ConnectivityBenchmarkMetric[];
  exports: Record<string, string>;
}

const fix = [true, true, true, true, true, true] as const;

function portalModel(): Model {
  return {
    version: 1, name: 'UCC connectivity benchmark - portal', units: 'kN-m',
    nodes: [
      { id: 'A', x: 0, y: 0, z: 0 }, { id: 'B', x: 0, y: 0, z: 3.5 },
      { id: 'C', x: 6, y: 0, z: 3.5 }, { id: 'D', x: 6, y: 0, z: 0 },
    ],
    members: [
      { id: 'COL-L', i: 'A', j: 'B', section: 'R400x400', material: 'C30', kind: 'column' },
      { id: 'BEAM', i: 'B', j: 'C', section: 'R300x600', material: 'C30', kind: 'beam' },
      { id: 'COL-R', i: 'D', j: 'C', section: 'R400x400', material: 'C30', kind: 'column' },
    ],
    materials: [{ id: 'C30', name: 'Concrete C30', E: 25_742_960, G: 10_726_233.333333, gamma: 24, fc: 30, fy: 400, fys: 240 }],
    sections: [
      { id: 'R400x400', name: '400x400', A: 0.16, I33: 0.002133333333, I22: 0.002133333333, J: 0.003605333333, shape: { kind: 'rect', b: 0.4, h: 0.4 } },
      { id: 'R300x600', name: '300x600', A: 0.18, I33: 0.0054, I22: 0.00135, J: 0.003708, shape: { kind: 'rect', b: 0.3, h: 0.6 } },
    ],
    supports: [{ node: 'A', fix: [...fix] }, { node: 'D', fix: [...fix] }],
    cases: [{ id: 'DL', name: 'Dead', kind: 'dead', selfWeight: 1 }, { id: 'WX', name: 'Wind X', kind: 'wind' }],
    nodalLoads: [{ case: 'WX', node: 'B', F: [50, 0, 0, 0, 0, 0] }],
    memberLoads: [{ case: 'DL', member: 'BEAM', dir: 'GZ', w: -12 }],
    combos: [{ id: 'U1', name: '1.2D+1.0W', factors: { DL: 1.2, WX: 1 }, kind: 'strength' }],
    analysis: { dim: '3D' },
  };
}

function slabModel(): Model {
  return {
    version: 1, name: 'UCC connectivity benchmark - SAFE slab', units: 'kN-m',
    nodes: [{ id: 'P1', x: 0, y: 0, z: 0 }, { id: 'P2', x: 6, y: 0, z: 0 }, { id: 'P3', x: 6, y: 6, z: 0 }, { id: 'P4', x: 0, y: 6, z: 0 }],
    members: [], shells: [{ id: 'SLAB1', nodes: ['P1', 'P2', 'P3', 'P4'], material: 'C30', thickness: 0.25, kind: 'slab', sourcePanel: 'SLAB1', selfWeight: false }],
    materials: [{ id: 'C30', name: 'Concrete C30', E: 25_742_960, G: 10_726_233.333333, gamma: 24, fc: 30, fy: 400, fys: 240 }], sections: [],
    supports: ['P1', 'P2', 'P3', 'P4'].map((node) => ({ node, fix: [true, true, false, true, true, true] })),
    springs: ['P1', 'P2', 'P3', 'P4'].map((node) => ({ node, kind: 'winkler' as const, k: [0, 0, 90_000, 0, 0, 0] as [number, number, number, number, number, number], note: 'ks=10,000 kN/m3 × 9 m2 tributary' })),
    cases: [{ id: 'SDL', name: 'Uniform surface load', kind: 'superdead' }], nodalLoads: [], memberLoads: [],
    shellLoads: [{ case: 'SDL', shell: 'SLAB1', q: [0, 0, -10], src: 'SLAB1', kind: 'area' }],
    combos: [{ id: 'S1', name: 'Service', factors: { SDL: 1 }, kind: 'service' }], analysis: { dim: '3D' },
    meta: { mode: 'general', slabs: [{ id: 'SLAB1', story: 'Datum', x0: 0, y0: 0, x1: 6, y1: 6, z: 0, type: 'two-way', thickness: 0.25, dead: 0, live: 0, continuous: [false, false, false, false] }] },
  };
}

const reactionSum = (r: Record<string, number[]>, dof: number) => Object.values(r).reduce((sum, x) => sum + x[dof], 0);

/** Deterministic files and UCC reference values for checking imports in real SAP2000/ETABS/midas/SAFE. */
export function connectivityBenchmarks(): ConnectivityBenchmarkCase[] {
  const portal = portalModel(), pr = analyze(portal);
  const slab = slabModel(), sr = analyze(slab);
  const pWX = pr.cases.WX, pDL = pr.cases.DL, sSDL = sr.cases.SDL;
  const bIndex = portal.nodes.findIndex((n) => n.id === 'B');
  const slabUz = slab.nodes.map((_, i) => sSDL.disp[i * 6 + 2]);
  const springRz = (slab.springs ?? []).reduce((sum, s) => sum - s.k[2] * sSDL.disp[slab.nodes.findIndex((n) => n.id === s.node) * 6 + 2], 0);
  return [
    {
      id: 'frame-portal', title: 'Portal frame: SAP2000 / ETABS / midas', model: portal,
      metrics: [
        { id: 'WX_B_UX_MM', label: 'WX displacement at B, UX', unit: 'mm', expected: pWX.disp[bIndex * 6] * 1000, tolerancePercent: 0.5 },
        { id: 'WX_SUM_RX_KN', label: 'WX support reaction sum, RX force', unit: 'kN', expected: reactionSum(pWX.reactions, 0), tolerancePercent: 0.1, note: 'Sign follows global reaction convention.' },
        { id: 'DL_SUM_RZ_KN', label: 'DL support reaction sum, vertical', unit: 'kN', expected: reactionSum(pDL.reactions, 2), tolerancePercent: 0.1 },
      ],
      exports: { 'frame-portal.s2k': writeS2K(portal), 'frame-portal.e2k': writeE2K(portal).text, 'frame-portal.mgt': writeMGT(portal) },
    },
    {
      id: 'safe-slab', title: 'Slab on point springs: SAFE', model: slab,
      metrics: [
        { id: 'SDL_MIN_UZ_MM', label: 'SDL maximum downward displacement', unit: 'mm', expected: Math.min(...slabUz) * 1000, tolerancePercent: 1 },
        { id: 'SDL_SUM_RZ_KN', label: 'SDL vertical point-spring force sum', unit: 'kN', expected: springRz, tolerancePercent: 0.1 },
      ],
      exports: { 'safe-slab.f2k': writeF2K(slab) },
    },
  ];
}

export function benchmarkManifest() {
  return {
    schema: 1,
    generatedBy: 'UCC STRUCT Phase 4',
    units: 'kN-m',
    instructions: [
      'Open each exported file in the named program and run linear static analysis.',
      'Enter measured values in actual-results-template.csv without changing metric_id.',
      'Compare absolute magnitudes when a target program reports reactions with the opposite sign convention.',
      'Record program name/version, import warnings, and any manual edits required.',
    ],
    cases: connectivityBenchmarks().map(({ id, title, metrics, exports }) => ({ id, title, files: Object.keys(exports), metrics })),
  };
}
