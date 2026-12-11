import type { Material, NodeDef, ShellElementDef, ShellResult } from './types';

export interface PreparedShell {
  id: string;
  def: ShellElementDef;
  nodeIndices: [number, number, number, number];
  dofs: Int32Array;
  kg: Float64Array;
  kl: Float64Array;
  transform: Float64Array;
  xy: [number, number][];
  area: number;
  basis: Float64Array;
  E: number;
  G: number;
  nu: number;
}

const GP = [-1 / Math.sqrt(3), 1 / Math.sqrt(3)];
const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: number[]) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: number[]) => { const n = norm(a); if (!(n > 1e-12)) throw new Error('zero vector'); return a.map((v) => v / n); };

function shape(xi: number, eta: number) {
  const N = [
    0.25 * (1 - xi) * (1 - eta), 0.25 * (1 + xi) * (1 - eta),
    0.25 * (1 + xi) * (1 + eta), 0.25 * (1 - xi) * (1 + eta),
  ];
  const dx = [-0.25 * (1 - eta), 0.25 * (1 - eta), 0.25 * (1 + eta), -0.25 * (1 + eta)];
  const de = [-0.25 * (1 - xi), -0.25 * (1 + xi), 0.25 * (1 + xi), 0.25 * (1 - xi)];
  return { N, dx, de };
}

function derivatives(xy: [number, number][], xi: number, eta: number) {
  const s = shape(xi, eta);
  let xxi = 0, xeta = 0, yxi = 0, yeta = 0;
  for (let i = 0; i < 4; i++) {
    xxi += s.dx[i] * xy[i][0]; xeta += s.de[i] * xy[i][0];
    yxi += s.dx[i] * xy[i][1]; yeta += s.de[i] * xy[i][1];
  }
  const det = xxi * yeta - xeta * yxi;
  if (!(det > 1e-12)) throw new Error('shell node order must be counter-clockwise and non-degenerate');
  const dnx: number[] = [], dny: number[] = [];
  for (let i = 0; i < 4; i++) {
    dnx[i] = (s.dx[i] * yeta - s.de[i] * yxi) / det;
    dny[i] = (-s.dx[i] * xeta + s.de[i] * xxi) / det;
  }
  return { ...s, dnx, dny, det };
}

function addBtDB(K: Float64Array, B: Float64Array, rows: number, D: Float64Array, scale: number) {
  const n = 24;
  for (let a = 0; a < n; a++) for (let b = 0; b <= a; b++) {
    let v = 0;
    for (let i = 0; i < rows; i++) for (let j = 0; j < rows; j++) v += B[i * n + a] * D[i * rows + j] * B[j * n + b];
    if (v) { K[a * n + b] += v * scale; if (a !== b) K[b * n + a] += v * scale; }
  }
}

function matrices(xy: [number, number][], E: number, G: number, nu: number, t: number, drill: number) {
  const K = new Float64Array(24 * 24);
  const c = E / (1 - nu * nu);
  const Dm = new Float64Array([c * t, c * nu * t, 0, c * nu * t, c * t, 0, 0, 0, c * (1 - nu) * t / 2]);
  const cb = E * t ** 3 / (12 * (1 - nu * nu));
  const Db = new Float64Array([cb, cb * nu, 0, cb * nu, cb, 0, 0, 0, cb * (1 - nu) / 2]);
  let area = 0;
  for (const xi of GP) for (const eta of GP) {
    const d = derivatives(xy, xi, eta); area += d.det;
    const Bm = new Float64Array(3 * 24), Bb = new Float64Array(3 * 24), Bd = new Float64Array(24);
    for (let i = 0; i < 4; i++) {
      const q = i * 6;
      Bm[q] = d.dnx[i]; Bm[24 + q + 1] = d.dny[i]; Bm[48 + q] = d.dny[i]; Bm[48 + q + 1] = d.dnx[i];
      Bb[q + 4] = -d.dnx[i]; Bb[24 + q + 3] = d.dny[i]; Bb[48 + q + 3] = d.dnx[i]; Bb[48 + q + 4] = -d.dny[i];
      Bd[q] = 0.5 * d.dny[i]; Bd[q + 1] = -0.5 * d.dnx[i]; Bd[q + 5] = d.N[i];
    }
    addBtDB(K, Bm, 3, Dm, d.det);
    addBtDB(K, Bb, 3, Db, d.det);
    const Dd = new Float64Array([Math.max(1e-8, drill) * E * t]);
    addBtDB(K, Bd, 1, Dd, d.det);
  }
  // MITC4-style reduced integration of transverse shear avoids thin-plate locking.
  const d = derivatives(xy, 0, 0);
  const Bs = new Float64Array(2 * 24);
  for (let i = 0; i < 4; i++) {
    const q = i * 6;
    Bs[q + 2] = d.dnx[i]; Bs[q + 4] = d.N[i];
    Bs[24 + q + 2] = d.dny[i]; Bs[24 + q + 3] = -d.N[i];
  }
  const shear = (5 / 6) * G * t;
  addBtDB(K, Bs, 2, new Float64Array([shear * 0.999, 0, 0, shear * 0.999]), d.det * 4);
  // Small full-integration hourglass control; deliberately tiny to preserve the
  // thin-plate limit while removing the reduced-integration checkerboard mode.
  for (const xi of GP) for (const eta of GP) {
    const h = derivatives(xy, xi, eta), Bh = new Float64Array(2 * 24);
    for (let i = 0; i < 4; i++) {
      const q = i * 6;
      Bh[q + 2] = h.dnx[i]; Bh[q + 4] = h.N[i];
      Bh[24 + q + 2] = h.dny[i]; Bh[24 + q + 3] = -h.N[i];
    }
    addBtDB(K, Bh, 2, new Float64Array([shear * 0.001, 0, 0, shear * 0.001]), h.det);
  }
  return { K, area };
}

function transformMatrix(basis: Float64Array) {
  const T = new Float64Array(24 * 24);
  for (let n = 0; n < 4; n++) for (const offset of [0, 3]) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) T[(n * 6 + offset + r) * 24 + n * 6 + offset + c] = basis[r * 3 + c];
  return T;
}

function transformStiffness(K: Float64Array, T: Float64Array) {
  const tmp = new Float64Array(24 * 24), out = new Float64Array(24 * 24);
  for (let i = 0; i < 24; i++) for (let j = 0; j < 24; j++) {
    let s = 0; for (let k = 0; k < 24; k++) s += K[i * 24 + k] * T[k * 24 + j]; tmp[i * 24 + j] = s;
  }
  for (let i = 0; i < 24; i++) for (let j = 0; j < 24; j++) {
    let s = 0; for (let k = 0; k < 24; k++) s += T[k * 24 + i] * tmp[k * 24 + j]; out[i * 24 + j] = s;
  }
  return out;
}

export function prepareShell(def: ShellElementDef, nodes: NodeDef[], nodeIndex: Map<string, number>, material: Material): PreparedShell {
  if (!(def.thickness > 0)) throw new Error(`shell ${def.id}: thickness must be positive`);
  const ids = def.nodes.map((id) => nodeIndex.get(id));
  if (ids.some((id) => id === undefined)) throw new Error(`shell ${def.id}: node not found`);
  const ni = ids as [number, number, number, number];
  const p = ni.map((i) => nodes[i]);
  const e1 = unit([p[1].x - p[0].x, p[1].y - p[0].y, p[1].z - p[0].z]);
  let e3 = unit(cross(e1, [p[3].x - p[0].x, p[3].y - p[0].y, p[3].z - p[0].z]));
  let e2 = unit(cross(e3, e1));
  // Keep horizontal slab local axes aligned with global X/Y where possible.
  if (Math.abs(e3[2]) > 0.9 && e3[2] < 0) { e3 = e3.map((v) => -v); e2 = e2.map((v) => -v); }
  const basis = new Float64Array([...e1, ...e2, ...e3]);
  const origin = [p[0].x, p[0].y, p[0].z];
  const xy = p.map((q) => {
    const v = [q.x - origin[0], q.y - origin[1], q.z - origin[2]];
    if (Math.abs(dot(v, e3)) > Math.max(1, norm(v)) * 1e-5) throw new Error(`shell ${def.id}: nodes are not planar`);
    return [dot(v, e1), dot(v, e2)] as [number, number];
  });
  let nu = material.poisson ?? material.E / (2 * material.G) - 1;
  if (!Number.isFinite(nu) || nu <= -0.99 || nu >= 0.49) nu = 0.2;
  const { K: kl, area } = matrices(xy, material.E, material.G, nu, def.thickness, def.drillingFactor ?? 1e-3);
  const transform = transformMatrix(basis);
  const kg = transformStiffness(kl, transform);
  const dofs = new Int32Array(24);
  for (let i = 0; i < 4; i++) for (let q = 0; q < 6; q++) dofs[i * 6 + q] = ni[i] * 6 + q;
  return { id: def.id, def, nodeIndices: ni, dofs, kg, kl, transform, xy, area, basis, E: material.E, G: material.G, nu };
}

export function shellEquivalentLoad(shell: PreparedShell, q: [number, number, number]) {
  const out = new Float64Array(24);
  for (const xi of GP) for (const eta of GP) {
    const d = derivatives(shell.xy, xi, eta);
    for (let i = 0; i < 4; i++) for (let a = 0; a < 3; a++) out[i * 6 + a] += d.N[i] * q[a] * d.det;
  }
  return out;
}

export function shellInternalForce(shell: PreparedShell, globalDisplacement: Float64Array, equivalent?: Float64Array) {
  const ug = new Float64Array(24), ul = new Float64Array(24), f = new Float64Array(24);
  for (let i = 0; i < 24; i++) ug[i] = globalDisplacement[shell.dofs[i]];
  for (let i = 0; i < 24; i++) for (let j = 0; j < 24; j++) ul[i] += shell.transform[i * 24 + j] * ug[j];
  for (let i = 0; i < 24; i++) { for (let j = 0; j < 24; j++) f[i] += shell.kg[i * 24 + j] * ug[j]; f[i] -= equivalent?.[i] ?? 0; }
  return { global: f, localDisplacement: ul };
}

export function recoverShell(shell: PreparedShell, ul: Float64Array): ShellResult {
  const d = derivatives(shell.xy, 0, 0);
  const strain = [0, 0, 0], curvature = [0, 0, 0], shear = [0, 0];
  for (let i = 0; i < 4; i++) {
    const q = i * 6, u = ul[q], v = ul[q + 1], w = ul[q + 2], rx = ul[q + 3], ry = ul[q + 4];
    strain[0] += d.dnx[i] * u; strain[1] += d.dny[i] * v; strain[2] += d.dny[i] * u + d.dnx[i] * v;
    curvature[0] -= d.dnx[i] * ry; curvature[1] += d.dny[i] * rx; curvature[2] += d.dnx[i] * rx - d.dny[i] * ry;
    shear[0] += d.dnx[i] * w + d.N[i] * ry; shear[1] += d.dny[i] * w - d.N[i] * rx;
  }
  const { E, G, nu } = shell, t = shell.def.thickness;
  const c = E * t / (1 - nu * nu), cb = E * t ** 3 / (12 * (1 - nu * nu)), cs = (5 / 6) * G * t;
  const N11 = c * (strain[0] + nu * strain[1]), N22 = c * (nu * strain[0] + strain[1]), N12 = c * (1 - nu) * strain[2] / 2;
  const M11 = cb * (curvature[0] + nu * curvature[1]), M22 = cb * (nu * curvature[0] + curvature[1]), M12 = cb * (1 - nu) * curvature[2] / 2;
  const avg = (M11 + M22) / 2, radius = Math.hypot((M11 - M22) / 2, M12);
  return { N11, N22, N12, M11, M22, M12, Q13: cs * shear[0], Q23: cs * shear[1], Mmax: avg + radius, Mmin: avg - radius, angle: 0.5 * Math.atan2(2 * M12, M11 - M22) };
}

/** Public element matrix helper used by patch tests and independent verification. */
export function shellElementMatrix(def: ShellElementDef, nodes: NodeDef[], material: Material) {
  const index = new Map(nodes.map((node, i) => [node.id, i]));
  const shell = prepareShell(def, nodes, index, material);
  return { stiffness: shell.kg, area: shell.area, basis: shell.basis };
}
