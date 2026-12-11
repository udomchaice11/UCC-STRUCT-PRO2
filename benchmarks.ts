import { analyze } from './analyze';
import { solveModes } from './advanced';
import { memberStations } from './diagram';
import { defaultBuilding, generateBuilding } from './generate';
import { autoMeshSlabs } from './shellMesh';
import { SparseCholesky } from './sparse';
import type { EquationTerm } from './sparse';
import type { Material, MemberLoad, Model, Section } from './types';

export interface BenchItem {
  label: string;
  unit: string;
  expected: number;
  computed: number;
}

export interface Benchmark {
  id: string;
  title: string;
  detail: string;
  reference: string;
  phase?: number;
  tolerance?: number;
  external?: {
    status: 'pending';
    programs: string[];
    template: string;
  };
  run: () => BenchItem[];
}

export interface VerificationResult {
  id: string;
  title: string;
  tolerancePercent: number;
  passed: boolean;
  externalStatus: 'pending' | 'not-applicable';
  items: (BenchItem & { differencePercent: number; passed: boolean })[];
}

export const relErr = (computed: number, expected: number) =>
  Math.abs(computed - expected) / Math.max(Math.abs(expected), 1e-9);

export const runVerificationBenchmarks = (): VerificationResult[] => benchmarks.filter((item) => item.phase === 5).map((item) => {
  const tolerance = item.tolerance ?? 1e-4;
  const items = item.run().map((value) => ({ ...value, differencePercent: relErr(value.computed, value.expected) * 100, passed: relErr(value.computed, value.expected) <= tolerance }));
  return { id: item.id, title: item.title, tolerancePercent: tolerance * 100, passed: items.every((value) => value.passed), externalStatus: item.external?.status ?? 'not-applicable', items };
});

const steel = { id: 'S', name: 'Steel', E: 200e6, G: 77e6, gamma: 78.5 };
const sec: Section = { id: 'X', name: 'test', A: 0.01, I33: 8e-5, I22: 2e-5, J: 1e-5 };
const FIX: [boolean, boolean, boolean, boolean, boolean, boolean] = [true, true, true, true, true, true];
const PIN: [boolean, boolean, boolean, boolean, boolean, boolean] = [true, true, true, true, false, false];
const ROLLER: [boolean, boolean, boolean, boolean, boolean, boolean] = [false, true, true, false, false, false];

const base = (over: Partial<Model>): Model => ({
  version: 1, name: 'bench', units: 'kN-m', nodes: [], members: [], materials: [steel], sections: [sec], supports: [],
  cases: [{ id: 'P', name: 'P', kind: 'other' }], nodalLoads: [], memberLoads: [], combos: [], ...over,
});

const beam = (L: number, supports: Model['supports'], loads: Partial<Model>) =>
  base({ nodes: [{ id: 'a', x: 0, y: 0, z: 0 }, { id: 'b', x: L, y: 0, z: 0 }], members: [{ id: 'm', i: 'a', j: 'b', section: 'X', material: 'S' }], supports, ...loads });

const loadTotal = (m: Model, l: MemberLoad) => {
  const mem = m.members.find((x) => x.id === l.member)!;
  const a = m.nodes.find((n) => n.id === mem.i)!, b = m.nodes.find((n) => n.id === mem.j)!;
  const L = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  return ((l.w + (l.w2 ?? l.w)) / 2) * ((l.b ?? 1) - (l.a ?? 0)) * L;
};

const verificationTemplate = 'packages/solver/benchmarks/verification/actual-results-template.csv';
const pendingExternal = (programs: string[]) => ({ status: 'pending' as const, programs, template: verificationTemplate });

const shearBuildingModes = (stories: number, storyStiffness: number, floorMass: number) => {
  const K = new SparseCholesky(stories);
  for (let floor = 0; floor < stories; floor++) {
    K.add(floor, floor, floor === stories - 1 ? storyStiffness : 2 * storyStiffness);
    if (floor > 0) K.add(floor, floor - 1, -storyStiffness);
  }
  K.factor();
  const ndof = stories * 6;
  const map: EquationTerm[][] = Array.from({ length: ndof }, () => []);
  const nodeMass = new Float64Array(ndof);
  for (let floor = 0; floor < stories; floor++) {
    map[floor * 6] = [{ eq: floor, c: 1 }];
    nodeMass[floor * 6] = floorMass;
  }
  return solveModes({ stiffness: K, map, ndof, nodeMass }, stories, 1e-10, 160);
};

const timoshenkoPlate = (meshSize: number) => {
  const material: Material = { id: 'C', name: 'Concrete', E: 30e6, G: 12.5e6, poisson: 0.2, gamma: 0 };
  const a = 4, thickness = 0.2, pressure = 10;
  const model: Model = {
    version: 1, name: 'Timoshenko square plate', units: 'kN-m', nodes: [], members: [], materials: [material], sections: [], supports: [],
    cases: [{ id: 'Q', name: 'Uniform pressure', kind: 'other' }], nodalLoads: [], memberLoads: [], combos: [],
    meta: { slabs: [{ id: 'P', story: 'L1', x0: 0, y0: 0, x1: a, y1: a, z: 0, type: 'two-way', thickness, dead: pressure, live: 0,
      continuous: [false, false, false, false], cases: { dead: 'Q', sdl: 'SDL', live: 'LL' } }] },
  };
  const meshed = autoMeshSlabs(model, { maxSize: meshSize, columnHeadRefinement: false, material: material.id }).model;
  for (const node of meshed.nodes) if (Math.abs(node.x) < 1e-8 || Math.abs(node.x - a) < 1e-8 || Math.abs(node.y) < 1e-8 || Math.abs(node.y - a) < 1e-8) {
    const corner = Math.abs(node.x) < 1e-8 && Math.abs(node.y) < 1e-8;
    meshed.supports.push({ node: node.id, fix: [corner, corner, true, false, false, false] });
  }
  const result = analyze(meshed).cases.Q;
  const center = meshed.nodes.reduce((best, node, index) => {
    const distance = Math.hypot(node.x - a / 2, node.y - a / 2);
    return distance < best.distance ? { distance, index } : best;
  }, { distance: Infinity, index: -1 });
  const D = material.E * thickness ** 3 / (12 * (1 - material.poisson! ** 2));
  const shearFactor = 5 / 6;
  let expected = 0;
  for (let m = 1; m <= 101; m += 2) for (let n = 1; n <= 101; n += 2) {
    const qmn = 16 * pressure / (Math.PI ** 2 * m * n);
    const sign = Math.sin(m * Math.PI / 2) * Math.sin(n * Math.PI / 2);
    const wave2 = (m * Math.PI / a) ** 2 + (n * Math.PI / a) ** 2;
    expected += sign * qmn * (1 / (D * wave2 ** 2) + 1 / (shearFactor * material.G * thickness * wave2));
  }
  return { computed: Math.abs(result.disp[center.index * 6 + 2]) * 1000, expected: expected * 1000, shells: meshed.shells?.length ?? 0 };
};

export const benchmarks: Benchmark[] = [
  {
    id: 'cantilever', title: 'คานยื่น รับแรงจุดที่ปลาย', detail: 'L = 3 m, P = 10 kN, EI = 16,000 kN·m²', reference: 'δ = PL³/3EI, M = PL',
    run() {
      const L = 3, P = 10, EI = steel.E * sec.I33;
      const m = beam(L, [{ node: 'a', fix: FIX }], { nodalLoads: [{ case: 'P', node: 'b', F: [0, 0, -P, 0, 0, 0] }] });
      const r = analyze(m).cases.P;
      const st = memberStations(m, r, 'm');
      return [
        { label: 'ระยะแอ่นที่ปลาย', unit: 'mm', expected: ((P * L ** 3) / (3 * EI)) * 1000, computed: -r.disp[6 + 2] * 1000 },
        { label: 'โมเมนต์ที่จุดยึด', unit: 'kN·m', expected: -P * L, computed: st.M3[0] },
        { label: 'แรงปฏิกิริยา Fz', unit: 'kN', expected: P, computed: r.reactions.a[2] },
      ];
    },
  },
  {
    id: 'fixed-udl', title: 'คานยึดแน่นสองปลาย รับน้ำหนักแผ่สม่ำเสมอ', detail: 'L = 6 m, w = 12 kN/m', reference: 'M ปลาย = wL²/12, M กลาง = wL²/24, δ = wL⁴/384EI',
    run() {
      const L = 6, w = 12, EI = steel.E * sec.I33;
      const m = beam(L, [{ node: 'a', fix: FIX }, { node: 'b', fix: FIX }], { memberLoads: [{ case: 'P', member: 'm', dir: 'GZ', w: -w }] });
      const r = analyze(m).cases.P;
      const st = memberStations(m, r, 'm', 21);
      return [
        { label: 'โมเมนต์ที่ปลาย', unit: 'kN·m', expected: (-w * L * L) / 12, computed: st.M3[0] },
        { label: 'โมเมนต์กลางช่วง', unit: 'kN·m', expected: (w * L * L) / 24, computed: st.M3[10] },
        { label: 'ระยะแอ่นกลางช่วง', unit: 'mm', expected: ((w * L ** 4) / (384 * EI)) * 1000, computed: -st.defl[10][2] * 1000 },
      ];
    },
  },
  {
    id: 'simple-udl', title: 'คานช่วงเดียวแบบธรรมดา รับน้ำหนักแผ่สม่ำเสมอ', detail: 'L = 8 m, w = 20 kN/m (pin + roller)', reference: 'M = wL²/8, δ = 5wL⁴/384EI, R = wL/2',
    run() {
      const L = 8, w = 20, EI = steel.E * sec.I33;
      const m = beam(L, [{ node: 'a', fix: PIN }, { node: 'b', fix: ROLLER }], { memberLoads: [{ case: 'P', member: 'm', dir: 'GZ', w: -w }] });
      const r = analyze(m).cases.P;
      const st = memberStations(m, r, 'm', 21);
      return [
        { label: 'โมเมนต์กลางช่วง', unit: 'kN·m', expected: (w * L * L) / 8, computed: st.M3[10] },
        { label: 'ระยะแอ่นกลางช่วง', unit: 'mm', expected: ((5 * w * L ** 4) / (384 * EI)) * 1000, computed: -st.defl[10][2] * 1000 },
        { label: 'แรงปฏิกิริยา', unit: 'kN', expected: (w * L) / 2, computed: r.reactions.b[2] },
      ];
    },
  },
  {
    id: 'release', title: 'ปลดโมเมนต์ปลายคาน (propped cantilever)', detail: 'L = 6 m, w = 10 kN/m, ปลด M3 ที่ปลาย j', reference: 'M ยึด = wL²/8, M+ = 9wL²/128, R = 3wL/8 และ 5wL/8',
    run() {
      const L = 6, w = 10;
      const m = beam(L, [{ node: 'a', fix: FIX }, { node: 'b', fix: FIX }], { memberLoads: [{ case: 'P', member: 'm', dir: 'GZ', w: -w }] });
      m.members[0].releases = { j: { M3: true } };
      const r = analyze(m).cases.P;
      const st = memberStations(m, r, 'm', 17);
      return [
        { label: 'โมเมนต์ที่ปลายยึด', unit: 'kN·m', expected: (-w * L * L) / 8, computed: st.M3[0] },
        { label: 'โมเมนต์บวกสูงสุดที่ 5L/8', unit: 'kN·m', expected: (9 * w * L * L) / 128, computed: st.M3[10] },
        { label: 'แรงปฏิกิริยาปลายปลด', unit: 'kN', expected: (3 * w * L) / 8, computed: r.reactions.b[2] },
        { label: 'แรงปฏิกิริยาปลายยึด', unit: 'kN', expected: (5 * w * L) / 8, computed: r.reactions.a[2] },
      ];
    },
  },
  {
    id: 'triangle-ss', title: 'คานช่วงเดียวรับน้ำหนักสามเหลี่ยม', detail: 'L = 6 m, 0 → 12 kN/m', reference: 'R = wL/6, wL/3, Mmax = wL²/9√3',
    run() {
      const L = 6, w = 12;
      const m = beam(L, [{ node: 'a', fix: PIN }, { node: 'b', fix: ROLLER }], { memberLoads: [{ case: 'P', member: 'm', dir: 'GZ', w: 0, w2: -w }] });
      const r = analyze(m).cases.P;
      const st = memberStations(m, r, 'm', 1201, false);
      return [
        { label: 'แรงปฏิกิริยาปลายน้อย', unit: 'kN', expected: (w * L) / 6, computed: r.reactions.a[2] },
        { label: 'แรงปฏิกิริยาปลายมาก', unit: 'kN', expected: (w * L) / 3, computed: r.reactions.b[2] },
        { label: 'โมเมนต์สูงสุด', unit: 'kN·m', expected: (w * L * L) / (9 * Math.sqrt(3)), computed: Math.max(...st.M3) },
      ];
    },
  },
  {
    id: 'triangle-fixed', title: 'คานยึดแน่นรับน้ำหนักสามเหลี่ยม', detail: 'L = 6 m, 0 → 12 kN/m', reference: 'M = wL²/30 และ wL²/20',
    run() {
      const L = 6, w = 12;
      const m = beam(L, [{ node: 'a', fix: FIX }, { node: 'b', fix: FIX }], { memberLoads: [{ case: 'P', member: 'm', dir: 'GZ', w: 0, w2: -w }] });
      const st = memberStations(m, analyze(m).cases.P, 'm', 21);
      return [
        { label: 'โมเมนต์ปลายน้อย', unit: 'kN·m', expected: (-w * L * L) / 30, computed: st.M3[0] },
        { label: 'โมเมนต์ปลายมาก', unit: 'kN·m', expected: (-w * L * L) / 20, computed: st.M3[20] },
      ];
    },
  },
  {
    id: 'partial', title: 'น้ำหนักแผ่บางส่วน (ครึ่งช่วง)', detail: 'L = 8 m, w = 10 kN/m บนครึ่งซ้าย', reference: 'R = 3wL/8 และ wL/8',
    run() {
      const L = 8, w = 10;
      const m = beam(L, [{ node: 'a', fix: PIN }, { node: 'b', fix: ROLLER }], { memberLoads: [{ case: 'P', member: 'm', dir: 'GZ', w: -w, a: 0, b: 0.5 }] });
      const r = analyze(m).cases.P;
      return [
        { label: 'แรงปฏิกิริยาซ้าย', unit: 'kN', expected: (3 * w * L) / 8, computed: r.reactions.a[2] },
        { label: 'แรงปฏิกิริยาขวา', unit: 'kN', expected: (w * L) / 8, computed: r.reactions.b[2] },
      ];
    },
  },
  {
    id: 'torque', title: 'คานยื่นรับแรงบิดแผ่ (จากพื้นยื่น)', detail: 'L = 4 m, t = 5 kN·m/m, GJ = 770 kN·m²', reference: 'T = tL, φ = tL²/2GJ',
    run() {
      const L = 4, t = 5, GJ = steel.G * sec.J;
      const m = beam(L, [{ node: 'a', fix: FIX }], { memberLoads: [{ case: 'P', member: 'm', dir: 'T', w: t }] });
      const r = analyze(m).cases.P;
      return [
        { label: 'แรงบิดปฏิกิริยา', unit: 'kN·m', expected: -t * L, computed: r.reactions.a[3] },
        { label: 'มุมบิดที่ปลาย', unit: 'mrad', expected: ((t * L * L) / (2 * GJ)) * 1000, computed: r.disp[6 + 3] * 1000 },
      ];
    },
  },
  {
    id: 'portal', title: 'โครงข้อแข็ง portal ฐานยึดแน่น รับแรงด้านข้าง', detail: 'h = 3.5 m, L = 6 m, P = 50 kN, Ic = Ib', reference: 'Slope-deflection (ไม่คิดการหดตัวตามแกน)',
    phase: 5, tolerance: 1e-4, external: pendingExternal(['SAP2000', 'ETABS', 'midas Gen']),
    run() {
      const h = 3.5, L = 6, P = 50, E = 25e6, I = 5.4e-3;
      const m: Model = base({
        materials: [{ id: 'C', name: 'C', E, G: E / 2.4, gamma: 0 }],
        sections: [{ id: 'R', name: 'rigid-axial', A: 1e3, I33: I, I22: I, J: 1e-2 }],
        nodes: [{ id: 'A', x: 0, y: 0, z: 0 }, { id: 'B', x: 0, y: 0, z: h }, { id: 'C', x: L, y: 0, z: h }, { id: 'D', x: L, y: 0, z: 0 }],
        members: [
          { id: 'AB', i: 'A', j: 'B', section: 'R', material: 'C' },
          { id: 'BC', i: 'B', j: 'C', section: 'R', material: 'C' },
          { id: 'DC', i: 'D', j: 'C', section: 'R', material: 'C' },
        ],
        supports: [{ node: 'A', fix: FIX }, { node: 'D', fix: FIX }],
        nodalLoads: [{ case: 'P', node: 'B', F: [P, 0, 0, 0, 0, 0] }],
      });
      const r = analyze(m).cases.P;
      const a = (2 * E * I) / h, b = (6 * E * I) / L;
      const delta = (P * h * h * (2 * a + b)) / (6 * a * (a + 2 * b));
      const theta = (3 * a * delta) / (h * (2 * a + b));
      const st = memberStations(m, r, 'AB', 11);
      return [
        { label: 'การเคลื่อนที่ด้านข้าง', unit: 'mm', expected: delta * 1000, computed: r.disp[6] * 1000 },
        { label: 'โมเมนต์ที่ฐานเสา', unit: 'kN·m', expected: Math.abs(a * (theta - (3 * delta) / h)), computed: Math.abs(st.M3[0]) },
        { label: 'โมเมนต์ที่หัวเสา', unit: 'kN·m', expected: Math.abs(a * (2 * theta - (3 * delta) / h)), computed: Math.abs(st.M3[10]) },
      ];
    },
  },
  {
    id: 'continuous-beam', title: 'คานต่อเนื่องสองช่วงเท่ากัน รับ UDL ทุกช่วง', detail: '2 ช่วง ช่วงละ L = 6 m, w = 12 kN/m, EI คงที่',
    reference: 'Clapeyron three-moment: MB = −wL²/8, RA = RC = 3wL/8, RB = 5wL/4',
    phase: 5, tolerance: 1e-4, external: pendingExternal(['SAP2000', 'ETABS', 'midas Gen']),
    run() {
      const L = 6, w = 12;
      const model = base({
        nodes: [{ id: 'A', x: 0, y: 0, z: 0 }, { id: 'B', x: L, y: 0, z: 0 }, { id: 'C', x: 2 * L, y: 0, z: 0 }],
        members: [{ id: 'AB', i: 'A', j: 'B', section: 'X', material: 'S' }, { id: 'BC', i: 'B', j: 'C', section: 'X', material: 'S' }],
        supports: [{ node: 'A', fix: PIN }, { node: 'B', fix: ROLLER }, { node: 'C', fix: ROLLER }],
        memberLoads: [{ case: 'P', member: 'AB', dir: 'GZ', w: -w }, { case: 'P', member: 'BC', dir: 'GZ', w: -w }],
      });
      const result = analyze(model).cases.P;
      const stations = memberStations(model, result, 'AB', 17);
      return [
        { label: 'โมเมนต์เหนือจุดรองรับกลาง', unit: 'kN·m', expected: -w * L ** 2 / 8, computed: stations.M3[16] },
        { label: 'โมเมนต์บวกสูงสุดช่วงซ้าย', unit: 'kN·m', expected: 9 * w * L ** 2 / 128, computed: stations.M3[6] },
        { label: 'แรงปฏิกิริยาปลาย A', unit: 'kN', expected: 3 * w * L / 8, computed: result.reactions.A[2] },
        { label: 'แรงปฏิกิริยากลาง B', unit: 'kN', expected: 5 * w * L / 4, computed: result.reactions.B[2] },
      ];
    },
  },
  {
    id: 'shear-building-modal', title: 'Modal ของอาคาร shear building 3 ชั้น', detail: 'มวลแต่ละชั้น m = 20 kN·s²/m, stiffness แต่ละชั้น k = 12,000 kN/m',
    reference: 'ωj² = 2k/m[1 − cos((2j−1)π/(2n+1))], n = 3',
    phase: 5, tolerance: 1e-6, external: pendingExternal(['SAP2000', 'ETABS', 'midas Gen']),
    run() {
      const n = 3, k = 12_000, mass = 20;
      const result = shearBuildingModes(n, k, mass);
      return Array.from({ length: n }, (_, index) => {
        const eigenvalue = 2 * k / mass * (1 - Math.cos(((2 * (index + 1) - 1) * Math.PI) / (2 * n + 1)));
        return { label: `คาบธรรมชาติ Mode ${index + 1}`, unit: 's', expected: 2 * Math.PI / Math.sqrt(eigenvalue), computed: result.modes[index].period };
      });
    },
  },
  {
    id: 'timoshenko-plate', title: 'แผ่นสี่เหลี่ยมจัตุรัสรองรับอย่างง่าย รับแรงดันสม่ำเสมอ', detail: 'a = 4 m, t = 0.20 m, q = 10 kN/m², mesh 16×16 MITC4',
    reference: 'Timoshenko/Mindlin Navier series: flexural term 1/(Dk⁴) + shear term 1/(κGtk²), κ = 5/6',
    phase: 5, tolerance: 0.05, external: pendingExternal(['SAFE']),
    run() {
      const result = timoshenkoPlate(0.25);
      return [{ label: `ระยะแอ่นกลางแผ่น (${result.shells} shell)`, unit: 'mm', expected: result.expected, computed: result.computed }];
    },
  },
  {
    id: 'aisc-pdelta', title: 'AISC story P-Δ amplification ของ portal หนึ่งชั้น', detail: 'h = 4 m, ΣP = 15,000 kN, H = 100 kN; elastic stiffness จาก first-order drift',
    reference: 'AISC 360 Appendix 8: B2 = 1/[1 − ΣP·Δ1/(H·h)] (α = RM = 1)',
    phase: 5, tolerance: 0.02, external: pendingExternal(['SAP2000', 'ETABS', 'midas Gen']),
    run() {
      const h = 4, width = 6, axial = 15_000, lateral = 100, E = 200e6;
      const model: Model = base({
        materials: [{ id: 'ST', name: 'Steel', E, G: 77e6, gamma: 0 }],
        sections: [
          { id: 'COL', name: 'Column', A: 0.02, I33: 8e-4, I22: 8e-4, J: 2e-4 },
          { id: 'BEAM', name: 'Rigid beam', A: 2, I33: 0.8, I22: 0.8, J: 0.2 },
        ],
        nodes: [{ id: 'A', x: 0, y: 0, z: 0 }, { id: 'B', x: 0, y: 0, z: h }, { id: 'C', x: width, y: 0, z: h }, { id: 'D', x: width, y: 0, z: 0 }],
        members: [
          { id: 'AB', i: 'A', j: 'B', section: 'COL', material: 'ST', kind: 'column' },
          { id: 'BC', i: 'B', j: 'C', section: 'BEAM', material: 'ST', kind: 'beam' },
          { id: 'DC', i: 'D', j: 'C', section: 'COL', material: 'ST', kind: 'column' },
        ],
        supports: [{ node: 'A', fix: FIX }, { node: 'D', fix: FIX }],
        nodalLoads: [
          { case: 'P', node: 'B', F: [lateral, 0, -axial / 2, 0, 0, 0] },
          { case: 'P', node: 'C', F: [0, 0, -axial / 2, 0, 0, 0] },
        ],
        analysis: { dim: '3D', pDelta: { case: 'P', maxIterations: 30, tolerance: 1e-9 } },
      });
      const analysis = analyze(model);
      const first = (analysis.cases.P.disp[6] + analysis.cases.P.disp[12]) / 2;
      const second = (analysis.pDelta!.result.disp[6] + analysis.pDelta!.result.disp[12]) / 2;
      const B2 = 1 / (1 - axial * first / (lateral * h));
      return [
        { label: 'ตัวคูณ B2', unit: '-', expected: B2, computed: second / first },
        { label: 'story drift ลำดับสอง', unit: 'mm', expected: first * B2 * 1000, computed: second * 1000 },
      ];
    },
  },
  {
    id: 'building-equilibrium', title: 'อาคาร 3 มิติ: สมดุลแรงทั้งระบบ', detail: 'พื้นสองทาง (สามเหลี่ยม/คางหมู), พื้นยื่น, ผนัง, diaphragm', reference: 'ΣR = ΣP (สมดุลสถิตย์)',
    run() {
      const m = generateBuilding(defaultBuilding);
      const res = analyze(m);
      const secs = new Map(m.sections.map((x) => [x.id, x]));
      const nodes = new Map(m.nodes.map((n) => [n.id, n]));
      let wDL = 0, wSDL = 0;
      for (const mem of m.members) {
        const a = nodes.get(mem.i)!, b = nodes.get(mem.j)!;
        wDL += (m.materials.find((material) => material.id === mem.material)?.gamma ?? 24) * secs.get(mem.section)!.A * Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      }
      for (const l of m.memberLoads) {
        if (l.dir !== 'GZ') continue;
        if (l.case === 'DL') wDL -= loadTotal(m, l);
        if (l.case === 'SDL') wSDL -= loadTotal(m, l);
      }
      let fx = 0;
      for (const l of m.nodalLoads) if (l.case === 'WX') fx += l.F[0];
      const sum = (r: Record<string, number[]>, k: number) => Object.values(r).reduce((s, v) => s + v[k], 0);
      return [
        { label: 'ΣRz ของ DL', unit: 'kN', expected: wDL, computed: sum(res.cases.DL.reactions, 2) },
        { label: 'ΣRz ของ SDL', unit: 'kN', expected: wSDL, computed: sum(res.cases.SDL.reactions, 2) },
        { label: 'ΣRx ของ WX', unit: 'kN', expected: -fx, computed: sum(res.cases.WX.reactions, 0) },
      ];
    },
  },
  {
    id: 'diaphragm', title: 'Rigid diaphragm: ทุกจุดในชั้นเลื่อนเท่ากัน', detail: 'แรงลม WX บนอาคารสมมาตร', reference: 'u = Ux − (y − yc)·Rz',
    run() {
      const m = generateBuilding({ ...defaultBuilding, cantilever: { xNeg: 0, xPos: 0, yNeg: 0, yPos: 0 } });
      const r = analyze(m).cases.WX;
      const idx = (id: string) => m.nodes.findIndex((n) => n.id === id);
      const d = r.dia!['D-Roof'];
      return [
        { label: 'Ux มุม A1 เทียบ master', unit: 'mm', expected: d.ux * 1000, computed: r.disp[idx('A1-Roof') * 6] * 1000 },
        { label: 'Ux มุม D3 เทียบ master', unit: 'mm', expected: d.ux * 1000, computed: r.disp[idx('D3-Roof') * 6] * 1000 },
      ];
    },
  },
  {
    id: 'combo', title: 'การรวมน้ำหนักบรรทุก (superposition)', detail: 'U2 = 1.2(DL + SDL) + 1.6LL ที่ยอดอาคาร', reference: 'ผลรวมเชิงเส้นของ load case',
    run() {
      const m = generateBuilding(defaultBuilding);
      const res = analyze(m);
      const k = m.nodes.length - 1;
      const z = (id: string) => res.cases[id].disp[k * 6 + 2];
      return [{ label: 'Uz ยอดอาคาร (U2)', unit: 'mm', expected: (1.2 * (z('DL') + z('SDL')) + 1.6 * z('LL')) * 1000, computed: res.combos.U2.disp[k * 6 + 2] * 1000 }];
    },
  },
];
