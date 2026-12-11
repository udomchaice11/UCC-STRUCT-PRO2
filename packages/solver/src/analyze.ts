import { globalStiffness, localGeometricStiffness, localStiffness, memberAxes, memberEnds, mulT, offsetT, toGlobal, toLocal, transformK, type Vec3 } from './frame';
import { segEquivalent } from './loads';
import { SingularError } from './skyline';
import { amdOrder, SparseCholesky } from './sparse';
import { buildNodalMass, modalCombine, responseSpectrum, solveModes } from './advanced';
import { wasmKernelAvailable } from './wasmKernel';
import { prepareShell, recoverShell, shellEquivalentLoad, shellInternalForce, type PreparedShell } from './shell';
import type { AnalysisResult, LoadResult, MemberDef, Model, Seg } from './types';

const DOF_NAMES = ['UX', 'UY', 'UZ', 'RX', 'RY', 'RZ'];

export class ModelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModelError';
  }
}

interface Elem {
  id: string;
  ni: number;
  nj: number;
  L: number;
  R: Float64Array;
  /** Local stiffness after condensing released DOFs */
  k: Float64Array;
  /** Full local stiffness (for recovering released rotations) */
  kFull: Float64Array;
  kg: Float64Array;
  dofs: Int32Array;
  rel: number[];
  kccInv: Float64Array | null;
  /** Rigid-link transformation (node → member end), null without offsets */
  T: Float64Array | null;
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function invertSmall(A: Float64Array, n: number): Float64Array | null {
  const M = new Float64Array(n * 2 * n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) M[r * 2 * n + c] = A[r * n + c];
    M[r * 2 * n + n + r] = 1;
  }
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r * 2 * n + c]) > Math.abs(M[p * 2 * n + c])) p = r;
    const piv = M[p * 2 * n + c];
    if (Math.abs(piv) < 1e-12 * Math.max(1, Math.abs(A[c * n + c]))) return null;
    if (p !== c) for (let k = 0; k < 2 * n; k++) [M[c * 2 * n + k], M[p * 2 * n + k]] = [M[p * 2 * n + k], M[c * 2 * n + k]];
    for (let k = 0; k < 2 * n; k++) M[c * 2 * n + k] /= piv;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r * 2 * n + c];
      if (f) for (let k = 0; k < 2 * n; k++) M[r * 2 * n + k] -= f * M[c * 2 * n + k];
    }
  }
  const out = new Float64Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) out[r * n + c] = M[r * 2 * n + n + c];
  return out;
}

function releasedDofs(m: MemberDef): number[] {
  const out: number[] = [];
  const r = m.releases;
  if (!r) return out;
  if (r.i?.T) out.push(3);
  if (r.i?.M2) out.push(4);
  if (r.i?.M3) out.push(5);
  if (r.j?.T) out.push(9);
  if (r.j?.M2) out.push(10);
  if (r.j?.M3) out.push(11);
  return out;
}

/** Static condensation: k* = k − k[:,c] Kcc⁻¹ k[c,:] */
function condense(k: Float64Array, rel: number[], id: string): { k: Float64Array; inv: Float64Array | null } {
  if (!rel.length) return { k, inv: null };
  const m = rel.length;
  const Kcc = new Float64Array(m * m);
  for (let p = 0; p < m; p++) for (let q = 0; q < m; q++) Kcc[p * m + q] = k[rel[p] * 12 + rel[q]];
  const inv = invertSmall(Kcc, m);
  if (!inv) throw new ModelError(`ชิ้นส่วน ${id}: การปลดแรงทำให้ไม่เสถียร (เช่น ปลด torsion ทั้งสองปลาย)`);
  const out = new Float64Array(k);
  for (let a = 0; a < 12; a++) {
    for (let b = 0; b < 12; b++) {
      let s = 0;
      for (let p = 0; p < m; p++) {
        const kap = k[a * 12 + rel[p]];
        if (!kap) continue;
        for (let q = 0; q < m; q++) s += kap * inv[p * m + q] * k[rel[q] * 12 + b];
      }
      out[a * 12 + b] -= s;
    }
  }
  for (const c of rel) for (let b = 0; b < 12; b++) { out[c * 12 + b] = 0; out[b * 12 + c] = 0; }
  return { k: out, inv };
}

function condenseLoad(e: Elem, f: Float64Array): Float64Array {
  if (!e.rel.length || !e.kccInv) return f;
  const m = e.rel.length;
  const out = new Float64Array(f);
  for (let a = 0; a < 12; a++) {
    let s = 0;
    for (let p = 0; p < m; p++) {
      const kap = e.kFull[a * 12 + e.rel[p]];
      if (!kap) continue;
      for (let q = 0; q < m; q++) s += kap * e.kccInv[p * m + q] * f[e.rel[q]];
    }
    out[a] -= s;
  }
  for (const c of e.rel) out[c] = 0;
  return out;
}

/** Builds the local load segments of every member for one load case. */
export function caseSegments(model: Model, caseId: string, selfWeight: number, axes: Map<string, { L: number; R: Float64Array }>): Record<string, Seg[]> {
  const secs = new Map(model.sections.map((s) => [s.id, s]));
  const mats = new Map(model.materials.map((m) => [m.id, m]));
  const segs: Record<string, Seg[]> = {};
  for (const m of model.members) segs[m.id] = [];
  const toLocalVec = (R: Float64Array, g: Vec3): [number, number, number] => [
    R[0] * g[0] + R[1] * g[1] + R[2] * g[2],
    R[3] * g[0] + R[4] * g[1] + R[5] * g[2],
    R[6] * g[0] + R[7] * g[1] + R[8] * g[2],
  ];
  if (selfWeight) {
    for (const m of model.members) {
      const ax = axes.get(m.id)!;
      const w = selfWeight * mats.get(m.material)!.gamma * secs.get(m.section)!.A;
      const l = toLocalVec(ax.R, [0, 0, -w]);
      segs[m.id].push({ a: 0, b: ax.L, wa: [l[0], l[1], l[2], 0], wb: [l[0], l[1], l[2], 0] });
    }
  }
  for (const ld of model.memberLoads) {
    if (ld.case !== caseId) continue;
    const ax = axes.get(ld.member);
    if (!ax) throw new ModelError(`member load: ไม่พบชิ้นส่วน ${ld.member}`);
    const a = Math.max(0, Math.min(1, ld.a ?? 0)) * ax.L;
    const b = Math.max(0, Math.min(1, ld.b ?? 1)) * ax.L;
    if (b <= a) continue;
    const w1 = ld.w, w2 = ld.w2 ?? ld.w;
    const vec = (w: number): [number, number, number, number] => {
      switch (ld.dir) {
        case 'GX': { const l = toLocalVec(ax.R, [w, 0, 0]); return [l[0], l[1], l[2], 0]; }
        case 'GY': { const l = toLocalVec(ax.R, [0, w, 0]); return [l[0], l[1], l[2], 0]; }
        case 'GZ': { const l = toLocalVec(ax.R, [0, 0, w]); return [l[0], l[1], l[2], 0]; }
        case 'L1': return [w, 0, 0, 0];
        case 'L2': return [0, w, 0, 0];
        case 'L3': return [0, 0, w, 0];
        default: return [0, 0, 0, w];
      }
    };
    segs[ld.member].push({ a, b, wa: vec(w1), wb: vec(w2) });
  }
  return segs;
}

/** Reverse Cuthill–McKee ordering of an undirected graph with n vertices (all components). */
export function rcmOrder(n: number, edges: (add: (a: number, b: number) => void) => void): number[] {
  const deg = new Int32Array(n);
  edges((a, b) => { if (a !== b) { deg[a]++; deg[b]++; } });
  const ptr = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) ptr[i + 1] = ptr[i] + deg[i];
  const adj = new Int32Array(ptr[n]);
  const fill = ptr.slice(0, n);
  edges((a, b) => { if (a !== b) { adj[fill[a]++] = b; adj[fill[b]++] = a; } });
  const seen = new Uint8Array(n);
  const order: number[] = [];
  /** Breadth-first levels from s inside its component; returns the vertices of the last level. */
  const lastLevel = (s: number): number[] => {
    const mark = new Uint8Array(n);
    let cur = [s];
    mark[s] = 1;
    for (;;) {
      const next: number[] = [];
      for (const v of cur) for (let p = ptr[v]; p < ptr[v + 1]; p++) { const w = adj[p]; if (!mark[w] && !seen[w]) { mark[w] = 1; next.push(w); } }
      if (!next.length) return cur;
      cur = next;
    }
  };
  const byDeg = Array.from({ length: n }, (_, i) => i).sort((a, b) => deg[a] - deg[b]);
  for (const s0 of byDeg) {
    if (seen[s0]) continue;
    // pseudo-peripheral start: lowest degree vertex of the farthest level, twice
    let s = s0;
    for (let k = 0; k < 2; k++) {
      const far = lastLevel(s);
      let best = far[0];
      for (const v of far) if (deg[v] < deg[best]) best = v;
      if (best === s) break;
      s = best;
    }
    const start = order.length;
    order.push(s);
    seen[s] = 1;
    for (let h = start; h < order.length; h++) {
      const v = order[h];
      const nb: number[] = [];
      for (let p = ptr[v]; p < ptr[v + 1]; p++) { const w = adj[p]; if (!seen[w]) { seen[w] = 1; nb.push(w); } }
      nb.sort((a, b) => deg[a] - deg[b]);
      for (const w of nb) order.push(w);
    }
  }
  return order.reverse();
}

export function analyze(model: Model, progress?: (message: string) => void): AnalysisResult {
  const staleCfdWind = Object.entries(model.meta?.cfdWind ?? {}).find(([, item]) => item.stale);
  if (staleCfdWind) throw new ModelError(`${staleCfdWind[0]}: คำนวณ CFD ใหม่ให้ตรงกับกรอบอาคารและระดับชั้นก่อน Run`);
  const staleCodeWind = Object.entries(model.meta?.windEngine ?? {}).find(([, item]) => item.stale);
  if (staleCodeWind) throw new ModelError(`${staleCodeWind[0]}: คำนวณ Wind Engine ใหม่ให้ตรงกับกรอบอาคารและระดับชั้นก่อน Run`);
  if (model.meta?.lateral?.seismicInputError) throw new ModelError(model.meta.lateral.seismicInputError);
  const t0 = now();
  const warnings: string[] = [];
  const nodeIndex = new Map<string, number>();
  model.nodes.forEach((n, i) => {
    if (nodeIndex.has(n.id)) throw new ModelError(`node id ซ้ำ: ${n.id}`);
    nodeIndex.set(n.id, i);
  });
  const mats = new Map(model.materials.map((m) => [m.id, m]));
  const secs = new Map(model.sections.map((s) => [s.id, s]));
  const nn = model.nodes.length;
  const ndof = nn * 6;
  if (model.members.length === 0 && !(model.shells?.length)) throw new ModelError('ยังไม่มีชิ้นส่วนในโมเดล');
  progress?.(`เตรียมแบบจำลอง ${model.analysis?.dim ?? '3D'} · ${nn} จุดต่อ · ${model.members.length} frame · ${model.shells?.length ?? 0} shell`);

  const connected = new Uint8Array(nn);
  const axes = new Map<string, { L: number; R: Float64Array }>();
  const elems: Elem[] = model.members.map((m) => {
    const ni = nodeIndex.get(m.i);
    const nj = nodeIndex.get(m.j);
    if (ni === undefined || nj === undefined) throw new ModelError(`ชิ้นส่วน ${m.id}: ไม่พบ node`);
    const mat = mats.get(m.material);
    const sec = secs.get(m.section);
    if (!mat) throw new ModelError(`ชิ้นส่วน ${m.id}: ไม่พบวัสดุ ${m.material}`);
    if (!sec) throw new ModelError(`ชิ้นส่วน ${m.id}: ไม่พบหน้าตัด ${m.section}`);
    const a = model.nodes[ni], b = model.nodes[nj];
    const [pi, pj] = memberEnds(a, b, m.offset);
    let L: number, R: Float64Array;
    try {
      ({ L, R } = memberAxes(pi, pj, m.angle ?? 0));
    } catch {
      throw new ModelError(`ชิ้นส่วน ${m.id}: ความยาวเป็นศูนย์`);
    }
    axes.set(m.id, { L, R });
    const kFull = localStiffness(mat.E, mat.G, sec.A, sec.I33, sec.I22, sec.J, L);
    const rel = releasedDofs(m);
    const { k, inv } = condense(kFull, rel, m.id);
    const oi = m.offset?.i && m.offset.i.some((v) => v !== 0) ? (m.offset.i as Vec3) : null;
    const oj = m.offset?.j && m.offset.j.some((v) => v !== 0) ? (m.offset.j as Vec3) : null;
    const T = oi || oj ? offsetT(oi, oj) : null;
    const kg = T ? transformK(globalStiffness(k, R), T) : globalStiffness(k, R);
    const dofs = new Int32Array(12);
    for (let q = 0; q < 6; q++) {
      dofs[q] = ni * 6 + q;
      dofs[6 + q] = nj * 6 + q;
    }
    connected[ni] = 1;
    connected[nj] = 1;
    return { id: m.id, ni, nj, L, R, k, kFull, kg, dofs, rel, kccInv: inv, T };
  });
  const shells: PreparedShell[] = (model.shells ?? []).map((s) => {
    const mat = mats.get(s.material);
    if (!mat) throw new ModelError(`shell ${s.id}: ไม่พบวัสดุ ${s.material}`);
    try {
      const prepared = prepareShell(s, model.nodes, nodeIndex, mat);
      for (const n of prepared.nodeIndices) connected[n] = 1;
      return prepared;
    } catch (error) {
      throw new ModelError(error instanceof Error ? error.message : String(error));
    }
  });

  // Restraints (supports, analysis dimension, unconnected nodes)
  const restrained = new Uint8Array(ndof);
  for (const s of model.supports) {
    const n = nodeIndex.get(s.node);
    if (n === undefined) throw new ModelError(`จุดรองรับ: ไม่พบ node ${s.node}`);
    s.fix.forEach((f, q) => { if (f) restrained[n * 6 + q] = 1; });
  }
  const dim = model.analysis?.dim ?? '3D';
  const planeFix = dim === 'XZ' ? [1, 3, 5] : dim === 'XY' ? [0, 1, 5] : [];
  for (let n = 0; n < nn; n++) {
    for (const q of planeFix) restrained[n * 6 + q] = 1;
    if (!connected[n]) for (let q = 0; q < 6; q++) restrained[n * 6 + q] = 1;
  }

  // Rigid diaphragms: the in-plane DOFs (UX, UY, RZ) of their nodes follow a master at the centroid
  const diaOf = new Int32Array(nn).fill(-1);
  const dias: { id: string; x: number; y: number; ids: number[] }[] = [];
  for (const d of model.diaphragms ?? []) {
    const ids = d.nodes.map((id) => nodeIndex.get(id)).filter((v): v is number => v !== undefined && connected[v] === 1 && diaOf[v] < 0);
    if (ids.length < 2) continue;
    const x = ids.reduce((s, i) => s + model.nodes[i].x, 0) / ids.length;
    const y = ids.reduce((s, i) => s + model.nodes[i].y, 0) / ids.length;
    for (const i of ids) diaOf[i] = dias.length;
    dias.push({ id: d.id, x, y, ids });
  }

  // Block approximate-minimum-degree ordering over joints and diaphragm masters.
  const order = amdOrder(nn + dias.length, (add) => {
    for (const e of elems) add(e.ni, e.nj);
    for (const s of shells) for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) add(s.nodeIndices[i], s.nodeIndices[j]);
    dias.forEach((d, k) => { for (const i of d.ids) add(i, nn + k); });
  });
  const isDiaDof = (n: number, q: number) => diaOf[n] >= 0 && (q === 0 || q === 1 || q === 5) && !restrained[n * 6 + q];
  const eqOf = new Int32Array(ndof).fill(-1);
  const masterEq: [number, number, number][] = dias.map(() => [0, 0, 0]);
  let neq = 0;
  for (const u of order) {
    if (u >= nn) { masterEq[u - nn] = [neq++, neq++, neq++]; continue; }
    for (let q = 0; q < 6; q++) if (!restrained[u * 6 + q] && !isDiaDof(u, q)) eqOf[u * 6 + q] = neq++;
  }
  const map: { eq: number; c: number }[][] = Array.from({ length: ndof }, (_, d) => (eqOf[d] >= 0 ? [{ eq: eqOf[d], c: 1 }] : []));
  const diaInfo = dias.map((d, k) => ({ id: d.id, x: d.x, y: d.y, eq: masterEq[k] }));
  dias.forEach((di, k) => {
    const eq = masterEq[k];
    for (const i of di.ids) {
      const { x, y } = model.nodes[i];
      const b = i * 6;
      if (isDiaDof(i, 0)) map[b] = [{ eq: eq[0], c: 1 }, { eq: eq[2], c: -(y - di.y) }];
      if (isDiaDof(i, 1)) map[b + 1] = [{ eq: eq[1], c: 1 }, { eq: eq[2], c: x - di.x }];
      if (isDiaDof(i, 5)) map[b + 5] = [{ eq: eq[2], c: 1 }];
    }
  });

  const assembleElement = (matrix: SparseCholesky, dofs: Int32Array, kg: Float64Array) => {
    const n = dofs.length;
    for (let a = 0; a < n; a++) {
      const ma = map[dofs[a]];
      if (!ma.length) continue;
      for (let b = 0; b < n; b++) {
        const kab = kg[a * n + b];
        if (!kab) continue;
        for (const p of map[dofs[b]]) for (const q of ma) if (q.eq <= p.eq) matrix.add(q.eq, p.eq, q.c * p.c * kab);
      }
    }
  };
  const Kbase = new SparseCholesky(neq);
  progress?.(`ประกอบ sparse stiffness K · ${neq} สมการ · AMD ordering`);
  for (const e of elems) assembleElement(Kbase, e.dofs, e.kg);
  for (const s of shells) assembleElement(Kbase, s.dofs, s.kg);
  for (const spring of model.springs ?? []) {
    const n = nodeIndex.get(spring.node);
    if (n === undefined) throw new ModelError(`spring: ไม่พบ node ${spring.node}`);
    spring.k.forEach((value, q) => {
      if (!(value >= 0) || !Number.isFinite(value)) throw new ModelError(`spring ${spring.node}: stiffness ต้องเป็นค่าจำกัดและไม่ติดลบ`);
      for (const a of map[n * 6 + q]) for (const b of map[n * 6 + q]) if (a.eq <= b.eq) Kbase.add(a.eq, b.eq, a.c * b.c * value);
    });
  }
  // DOFs with no stiffness at all (e.g. a rotation where every member is released) are fixed with a unit spring
  let kmax = 0;
  for (let j = 0; j < neq; j++) kmax = Math.max(kmax, Math.abs(Kbase.get(j, j)));
  const zeroEq = new Set<number>();
  for (let j = 0; j < neq; j++) {
    if (Math.abs(Kbase.get(j, j)) <= kmax * 1e-14) {
      Kbase.add(j, j, kmax || 1);
      zeroEq.add(j);
    }
  }
  if (zeroEq.size) warnings.push(`ล็อก ${zeroEq.size} องศาอิสระที่ไม่มีความแข็ง (เช่น จุดต่อที่ปลดโมเมนต์ทุกชิ้นส่วน)`);
  const K = Kbase.clone();
  progress?.(`Sparse Cholesky LLᵀ factorization · ${K.size.toLocaleString('en-US')} nonzeros ก่อน fill`);
  try {
    K.factor();
  } catch (err) {
    if (err instanceof SingularError) {
      const d = map.findIndex((ts) => ts.some((t) => t.eq === err.equation));
      const di = diaInfo.find((x) => x.eq.includes(err.equation));
      const where = di ? `diaphragm ${di.id}` : `node ${model.nodes[Math.floor(d / 6)]?.id ?? '?'} ทิศ ${DOF_NAMES[d % 6]}`;
      throw new ModelError(`โครงสร้างไม่เสถียร (เป็นกลไก) ที่ ${where} — ตรวจจุดรองรับ การปลดแรง หรือการต่อชิ้นส่วน`);
    }
    throw err;
  }

  const solveCase = (caseId: string, name: string, selfWeight: number, solver: SparseCholesky = K): LoadResult => {
    const F = new Float64Array(ndof);
    const Pnode = new Float64Array(ndof);
    for (const l of model.nodalLoads) {
      if (l.case !== caseId) continue;
      const n = nodeIndex.get(l.node);
      if (n === undefined) throw new ModelError(`แรงที่ node: ไม่พบ node ${l.node}`);
      for (let q = 0; q < 6; q++) { F[n * 6 + q] += l.F[q]; Pnode[n * 6 + q] += l.F[q]; }
    }
    const segs = caseSegments(model, caseId, selfWeight, axes);
    const feq: Record<string, Float64Array> = {};
    for (const e of elems) {
      const list = segs[e.id];
      if (!list.length) continue;
      const f = new Float64Array(12);
      for (const s of list) segEquivalent(s, e.L, f);
      const fc = condenseLoad(e, f);
      feq[e.id] = fc;
      const fg0 = toGlobal(e.R, fc);
      const fg = e.T ? mulT(e.T, fg0, true) : fg0;
      for (let a = 0; a < 12; a++) F[e.dofs[a]] += fg[a];
    }
    const shellFeq: Record<string, Float64Array> = {};
    const shellDefs = new Map((model.shells ?? []).map((s) => [s.id, s]));
    for (const s of shells) {
      const q: [number, number, number] = [0, 0, 0];
      if (selfWeight && s.def.selfWeight) q[2] -= selfWeight * mats.get(s.def.material)!.gamma * s.def.thickness;
      for (const load of model.shellLoads ?? []) if (load.case === caseId && load.shell === s.id) {
        q[0] += load.q[0]; q[1] += load.q[1]; q[2] += load.q[2];
      }
      if (!q.some((v) => v)) continue;
      const fe = shellEquivalentLoad(s, q); shellFeq[s.id] = fe;
      for (let a = 0; a < 24; a++) F[s.dofs[a]] += fe[a];
    }
    const b = new Float64Array(neq);
    for (let d = 0; d < ndof; d++) for (const t of map[d]) b[t.eq] += t.c * F[d];
    for (const z of zeroEq) b[z] = 0;
    solver.solve(b);
    const disp = new Float64Array(ndof);
    for (let d = 0; d < ndof; d++) { let v = 0; for (const t of map[d]) v += t.c * b[t.eq]; disp[d] = v; }

    const end: Record<string, Float64Array> = {};
    const local: Record<string, Float64Array> = {};
    const Racc = new Float64Array(ndof);
    const ug0 = new Float64Array(12);
    for (const e of elems) {
      for (let a = 0; a < 12; a++) ug0[a] = disp[e.dofs[a]];
      const ug = e.T ? mulT(e.T, ug0, false) : ug0;
      const ul = toLocal(e.R, ug, new Float64Array(12));
      const fe = feq[e.id];
      const f = new Float64Array(12);
      for (let r = 0; r < 12; r++) {
        let s = 0;
        for (let c = 0; c < 12; c++) s += e.k[r * 12 + c] * ul[c];
        f[r] = s - (fe ? fe[r] : 0);
      }
      if (e.rel.length && e.kccInv) {
        // recover member rotations at released ends: u_c = Kcc⁻¹ (f_c − K_cr u_r)
        const fFull = new Float64Array(12);
        for (const s of segs[e.id]) segEquivalent(s, e.L, fFull);
        const m = e.rel.length;
        const rhs = e.rel.map((c) => {
          let s = fFull[c];
          for (let a = 0; a < 12; a++) if (!e.rel.includes(a)) s -= e.kFull[c * 12 + a] * ul[a];
          return s;
        });
        e.rel.forEach((c, p) => { let v = 0; for (let q = 0; q < m; q++) v += e.kccInv![p * m + q] * rhs[q]; ul[c] = v; });
      }
      end[e.id] = f;
      local[e.id] = ul;
      const fg0 = toGlobal(e.R, f);
      const fg = e.T ? mulT(e.T, fg0, true) : fg0;
      for (let a = 0; a < 12; a++) Racc[e.dofs[a]] += fg[a];
    }
    const shellResult: NonNullable<LoadResult['shell']> = {};
    for (const s of shells) {
      if (!shellDefs.has(s.id)) continue;
      const internal = shellInternalForce(s, disp, shellFeq[s.id]);
      shellResult[s.id] = recoverShell(s, internal.localDisplacement);
      for (let a = 0; a < 24; a++) Racc[s.dofs[a]] += internal.global[a];
    }
    const reactions: Record<string, number[]> = {};
    for (const s of model.supports) {
      const n = nodeIndex.get(s.node)!;
      if (!connected[n]) continue;
      const r = [0, 0, 0, 0, 0, 0];
      for (let q = 0; q < 6; q++) if (s.fix[q]) r[q] = Racc[n * 6 + q] - Pnode[n * 6 + q];
      reactions[s.node] = r;
    }
    const dia: LoadResult['dia'] = {};
    for (const di of diaInfo) dia[di.id] = { x: di.x, y: di.y, ux: b[di.eq[0]], uy: b[di.eq[1]], rz: b[di.eq[2]] };
    return { id: caseId, name, disp, reactions, end, local, segs, shell: shellResult, dia };
  };

  /** Recover frame/shell actions from a prescribed physical displacement vector (used by modal response-spectrum envelopes). */
  const recoverDisplacement = (id: string, name: string, disp: Float64Array): LoadResult => {
    const end: Record<string, Float64Array> = {}, local: Record<string, Float64Array> = {}, segs: Record<string, Seg[]> = {};
    const Racc = new Float64Array(ndof), ug0 = new Float64Array(12);
    for (const e of elems) {
      for (let a = 0; a < 12; a++) ug0[a] = disp[e.dofs[a]];
      const ug = e.T ? mulT(e.T, ug0, false) : ug0;
      const ul = toLocal(e.R, ug, new Float64Array(12));
      const f = new Float64Array(12);
      for (let r = 0; r < 12; r++) for (let c = 0; c < 12; c++) f[r] += e.k[r * 12 + c] * ul[c];
      end[e.id] = f; local[e.id] = ul; segs[e.id] = [];
      const fg0 = toGlobal(e.R, f), fg = e.T ? mulT(e.T, fg0, true) : fg0;
      for (let a = 0; a < 12; a++) Racc[e.dofs[a]] += fg[a];
    }
    const shell: NonNullable<LoadResult['shell']> = {};
    for (const s of shells) {
      const internal = shellInternalForce(s, disp);
      shell[s.id] = recoverShell(s, internal.localDisplacement);
      for (let a = 0; a < 24; a++) Racc[s.dofs[a]] += internal.global[a];
    }
    const reactions: Record<string, number[]> = {};
    for (const support of model.supports) {
      const n = nodeIndex.get(support.node)!;
      reactions[support.node] = support.fix.map((fixed, q) => fixed ? Racc[n * 6 + q] : 0);
    }
    return { id, name, disp, reactions, end, local, segs, shell, dia: {} };
  };

  const modalEnvelope = (id: string, name: string, displacement: Float64Array, modalResults: LoadResult[], method: 'CQC' | 'SRSS', damping: number): LoadResult => {
    const combineValues = (values: number[]) => modalCombine(values, modal!.modes, method, damping);
    const end: Record<string, Float64Array> = {}, local: Record<string, Float64Array> = {}, segs: Record<string, Seg[]> = {};
    for (const e of elems) {
      end[e.id] = Float64Array.from({ length: 12 }, (_, q) => combineValues(modalResults.map((result) => result.end[e.id]?.[q] ?? 0)));
      local[e.id] = Float64Array.from({ length: 12 }, (_, q) => combineValues(modalResults.map((result) => result.local[e.id]?.[q] ?? 0)));
      segs[e.id] = [];
    }
    const reactions: Record<string, number[]> = {};
    for (const support of model.supports) reactions[support.node] = Array.from({ length: 6 }, (_, q) => combineValues(modalResults.map((result) => result.reactions[support.node]?.[q] ?? 0)));
    const shell: NonNullable<LoadResult['shell']> = {};
    for (const s of shells) {
      const fields = Object.fromEntries((['N11', 'N22', 'N12', 'M11', 'M22', 'M12', 'Q13', 'Q23'] as const)
        .map((field) => [field, combineValues(modalResults.map((result) => result.shell?.[s.id]?.[field] ?? 0))])) as Pick<(typeof shell)[string], 'N11' | 'N22' | 'N12' | 'M11' | 'M22' | 'M12' | 'Q13' | 'Q23'>;
      const avg = (fields.M11 + fields.M22) / 2, radius = Math.hypot((fields.M11 - fields.M22) / 2, fields.M12);
      shell[s.id] = { ...fields, Mmax: avg + radius, Mmin: avg - radius, angle: 0.5 * Math.atan2(2 * fields.M12, fields.M11 - fields.M22) };
    }
    return { id, name, disp: displacement, reactions, end, local, segs, shell, dia: {} };
  };

  const caseIds = new Set(model.cases.map((c) => c.id));
  const cases: Record<string, LoadResult> = {};
  for (const c of model.cases) {
    progress?.(`แก้ K·u = F และหาแรงภายใน/แรงปฏิกิริยา · Load Case ${c.id}`);
    cases[c.id] = solveCase(c.id, c.name, c.selfWeight ?? 0);
  }
  const combos: Record<string, LoadResult> = {};
  for (const cb of model.combos) {
    if (!Object.keys(cb.factors).length) throw new ModelError(`combo ${cb.name}: ต้องมี Load Case อย่างน้อยหนึ่งรายการ`);
    for (const k of Object.keys(cb.factors)) if (!caseIds.has(k)) throw new ModelError(`combo ${cb.name}: ไม่พบ load case ${k}`);
    combos[cb.id] = combine(cb.id, cb.name, Object.entries(cb.factors).map(([k, f]) => [cases[k], f]));
  }
  if (model.combos.length) progress?.(`รวมผลเชิงเส้น ${model.combos.length} Load Combinations`);
  let pDelta: AnalysisResult['pDelta'];
  const pd = model.analysis?.pDelta;
  if (pd) {
    const loadCase = model.cases.find((item) => item.id === pd.case);
    if (!loadCase) throw new ModelError(`P-Delta: ไม่พบ load case ${pd.case}`);
    const maxIterations = Math.max(1, Math.min(pd.maxIterations ?? 20, 60));
    const tolerance = pd.tolerance ?? 1e-5;
    let current = cases[pd.case];
    let relativeChange = Infinity;
    let converged = false;
    let iterations = 0;
    let finalTangent: SparseCholesky | null = null;
    progress?.(`P-Δ/P-δ · case ${pd.case} · iterative geometric stiffness`);
    for (; iterations < maxIterations; iterations++) {
      const tangent = Kbase.clone();
      for (const e of elems) {
        const f = current.end[e.id];
        const compression = f ? Math.max(0, 0.5 * (f[0] - f[6])) : 0;
        if (!compression) continue;
        const klocal = localGeometricStiffness(compression, e.L);
        const global = e.T ? transformK(globalStiffness(klocal, e.R), e.T) : globalStiffness(klocal, e.R);
        assembleElement(tangent, e.dofs, global);
      }
      try { tangent.factor(); }
      catch (error) {
        if (error instanceof SingularError) throw new ModelError(`P-Delta ไม่เสถียรที่ iteration ${iterations + 1} · tangent stiffness สูญเสีย positive definiteness`);
        throw error;
      }
      finalTangent = tangent;
      const next = solveCase(loadCase.id, `${loadCase.name} · P-Delta`, loadCase.selfWeight ?? 0, tangent);
      let change = 0, scale = 0;
      for (let d = 0; d < ndof; d++) { change = Math.max(change, Math.abs(next.disp[d] - current.disp[d])); scale = Math.max(scale, Math.abs(next.disp[d])); }
      relativeChange = change / Math.max(scale, 1e-12);
      current = next;
      progress?.(`P-Delta iteration ${iterations + 1} · Δu/u = ${relativeChange.toExponential(2)}`);
      if (relativeChange <= tolerance) { converged = true; iterations++; break; }
    }
    if (!converged) warnings.push(`P-Delta case ${pd.case} ยังไม่ลู่เข้าภายใน ${maxIterations} iterations`);
    const secondCases: Record<string, LoadResult> = {};
    if (finalTangent) for (const c of model.cases) secondCases[c.id] = solveCase(c.id, `${c.name} · P-Delta`, c.selfWeight ?? 0, finalTangent);
    const secondCombos: Record<string, LoadResult> = {};
    for (const cb of model.combos) secondCombos[cb.id] = combine(cb.id, `${cb.name} · P-Delta`, Object.entries(cb.factors).map(([id, factor]) => [secondCases[id], factor]));
    pDelta = { case: pd.case, iterations, converged, relativeChange, result: secondCases[pd.case] ?? current, cases: secondCases, combos: secondCombos };
  }

  let modal: AnalysisResult['modal'];
  let spectrum: AnalysisResult['spectrum'];
  if (model.analysis?.modal || model.analysis?.responseSpectrum?.enabled) {
    const nodeMass = buildNodalMass(model);
    const totalMass = nodeMass.reduce((sum, value, d) => sum + (d % 6 === 0 ? value : 0), 0);
    if (!(totalMass > 0)) warnings.push('Modal: Mass Source ให้มวลรวมเป็นศูนย์ จึงข้าม modal/response spectrum');
    else {
      modal = solveModes({ stiffness: K, map, ndof, nodeMass, progress }, model.analysis?.modal?.modes ?? 12, model.analysis?.modal?.tolerance ?? 1e-7);
      if (modal.converged < modal.modes.length) warnings.push(`Modal: ลู่เข้า ${modal.converged}/${modal.modes.length} modes`);
      if (model.analysis?.responseSpectrum?.enabled && model.meta?.lateral?.seismic) {
        progress?.(`Response Spectrum · ${model.analysis.responseSpectrum.method ?? 'CQC'} · มยผ. 1301/1302-61`);
        spectrum = responseSpectrum(model, modal, model.analysis.responseSpectrum.method ?? 'CQC', model.analysis.responseSpectrum.damping ?? 0.05);
        for (const axis of ['X', 'Y'] as const) {
          const direction = spectrum.directions[axis], axisIndex = axis === 'X' ? 0 : 1;
          const modes = modal.modes.map((mode, index) => {
            const sa = direction.modal[index]?.Sa ?? 0;
            const sd = mode.omega > 0 ? sa * 9.80665 / mode.omega ** 2 : 0;
            const disp = Float64Array.from(mode.shape, (value) => value * mode.participation[axisIndex] * sd * direction.scale);
            return recoverDisplacement(`RS-${axis}-M${mode.mode}`, `Response Spectrum ${axis} mode ${mode.mode}`, disp);
          });
          direction.result = modalEnvelope(`RS-${axis}`, `Response Spectrum ${axis} · ${direction.method}`, direction.displacement, modes, direction.method, direction.damping);
        }
      } else if (model.analysis?.responseSpectrum?.enabled) warnings.push('Response Spectrum: ยังไม่มี seismic spectrum ใน model.meta.lateral');
    }
  }
  return { cases, combos, modal, spectrum, pDelta,
    stats: { nodes: nn, members: elems.length, shells: shells.length, dof: ndof, equations: neq, profile: K.size, ms: now() - t0, warnings,
      solver: 'sparse-supernodal-cholesky', ordering: 'AMD', factorNonzeros: K.size, supernodes: K.supernodes,
      numericBackend: wasmKernelAvailable ? 'WASM' : 'JavaScript' } };
}

export function combine(id: string, name: string, parts: [LoadResult, number][]): LoadResult {
  const first = parts[0][0];
  const disp = new Float64Array(first.disp.length);
  const end: Record<string, Float64Array> = {};
  const local: Record<string, Float64Array> = {};
  const segs: Record<string, Seg[]> = {};
  const reactions: Record<string, number[]> = {};
  const shell: NonNullable<LoadResult['shell']> = {};
  const dia: NonNullable<LoadResult['dia']> = {};
  for (const k of Object.keys(first.end)) { end[k] = new Float64Array(12); local[k] = new Float64Array(12); segs[k] = []; }
  for (const k of Object.keys(first.reactions)) reactions[k] = [0, 0, 0, 0, 0, 0];
  for (const [k, v] of Object.entries(first.dia ?? {})) dia[k] = { x: v.x, y: v.y, ux: 0, uy: 0, rz: 0 };
  for (const k of Object.keys(first.shell ?? {})) shell[k] = { N11: 0, N22: 0, N12: 0, M11: 0, M22: 0, M12: 0, Q13: 0, Q23: 0, Mmax: 0, Mmin: 0, angle: 0 };
  for (const [r, f] of parts) {
    for (let i = 0; i < disp.length; i++) disp[i] += f * r.disp[i];
    for (const k in r.end) {
      const a = end[k], b = r.end[k], la = local[k], lb = r.local[k];
      for (let i = 0; i < 12; i++) { a[i] += f * b[i]; la[i] += f * lb[i]; }
      const out = segs[k];
      for (const s of r.segs[k]) out.push({ a: s.a, b: s.b, wa: [s.wa[0] * f, s.wa[1] * f, s.wa[2] * f, s.wa[3] * f], wb: [s.wb[0] * f, s.wb[1] * f, s.wb[2] * f, s.wb[3] * f] });
    }
    for (const k in r.reactions) for (let i = 0; i < 6; i++) reactions[k][i] += f * r.reactions[k][i];
    for (const k in r.shell ?? {}) {
      const a = shell[k], b = r.shell![k];
      for (const field of ['N11', 'N22', 'N12', 'M11', 'M22', 'M12', 'Q13', 'Q23'] as const) a[field] += f * b[field];
    }
    for (const k in r.dia ?? {}) { const d = r.dia![k]; dia[k].ux += f * d.ux; dia[k].uy += f * d.uy; dia[k].rz += f * d.rz; }
  }
  for (const s of Object.values(shell)) {
    const avg = (s.M11 + s.M22) / 2, radius = Math.hypot((s.M11 - s.M22) / 2, s.M12);
    s.Mmax = avg + radius; s.Mmin = avg - radius; s.angle = 0.5 * Math.atan2(2 * s.M12, s.M11 - s.M22);
  }
  return { id, name, disp, reactions, end, local, segs, shell, dia };
}
