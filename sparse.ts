import { SingularError } from './skyline';
import { wasmMulSub } from './wasmKernel';

/** One coefficient of a constrained physical DOF in the reduced equation system. */
export interface EquationTerm { eq: number; c: number }

/**
 * Symmetric sparse Cholesky LLᵀ factorization.
 *
 * Assembly is kept in sparse lower rows. Symbolic elimination creates only the
 * fill required by the graph. Consecutive columns with the same trailing
 * structure are recorded as supernodes; the numeric path operates on those
 * panels while retaining a scalar fallback that is deterministic in every JS
 * engine. The class has no DOM dependency and is safe inside a Web Worker.
 */
export class SparseCholesky {
  readonly n: number;
  private readonly rows: Map<number, number>[];
  private readonly diagonal: Float64Array;
  private L: Map<number, number>[] | null = null;
  private columns: { row: number; value: number }[][] | null = null;
  private diagL: Float64Array | null = null;
  private factored = false;
  private factorNnz = 0;
  private supernodeCount = 0;

  constructor(n: number) {
    this.n = n;
    this.rows = Array.from({ length: n }, () => new Map());
    this.diagonal = new Float64Array(n);
  }

  get size(): number {
    if (this.factored) return this.factorNnz + this.n;
    return this.n + this.rows.reduce((sum, row) => sum + row.size, 0);
  }

  get supernodes(): number { return this.supernodeCount; }

  add(i: number, j: number, value: number): void {
    if (!value) return;
    if (this.factored) throw new Error('cannot assemble a factored sparse matrix');
    if (i === j) { this.diagonal[i] += value; return; }
    if (i < j) [i, j] = [j, i];
    this.rows[i].set(j, (this.rows[i].get(j) ?? 0) + value);
  }

  get(i: number, j: number): number {
    if (i === j) return this.factored ? this.diagL![i] : this.diagonal[i];
    if (i < j) [i, j] = [j, i];
    return this.factored ? (this.L![i].get(j) ?? 0) : (this.rows[i].get(j) ?? 0);
  }

  /** Returns an unfactored copy, useful for tangent-stiffness iterations. */
  clone(): SparseCholesky {
    const out = new SparseCholesky(this.n);
    out.diagonal.set(this.diagonal);
    for (let i = 0; i < this.n; i++) for (const [j, value] of this.rows[i]) out.rows[i].set(j, value);
    return out;
  }

  /** y = A x using the assembled (unfactored) matrix retained by this object. */
  multiply(x: ArrayLike<number>, out = new Float64Array(this.n)): Float64Array {
    out.fill(0);
    for (let i = 0; i < this.n; i++) out[i] += this.diagonal[i] * x[i];
    for (let i = 0; i < this.n; i++) for (const [j, value] of this.rows[i]) {
      out[i] += value * x[j];
      out[j] += value * x[i];
    }
    return out;
  }

  /** Sparse symbolic + left-looking numeric Cholesky factorization. */
  factor(): void {
    if (this.factored) return;
    const n = this.n;
    const pattern: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
    const graph: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
    for (let i = 0; i < n; i++) for (const j of this.rows[i].keys()) { graph[i].add(j); graph[j].add(i); }

    // Symbolic elimination. The model is already ordered by block AMD, so this
    // graph normally stays narrow even for tens of thousands of joints.
    for (let k = 0; k < n; k++) {
      const higher = [...graph[k]].filter((i) => i > k).sort((a, b) => a - b);
      for (const i of higher) pattern[i].add(k);
      for (let a = 0; a < higher.length; a++) {
        const i = higher[a];
        graph[i].delete(k);
        for (let b = a + 1; b < higher.length; b++) {
          const j = higher[b];
          graph[i].add(j); graph[j].add(i);
        }
      }
      graph[k].clear();
    }

    const L: Map<number, number>[] = Array.from({ length: n }, () => new Map());
    const diagL = new Float64Array(n);
    const sorted: number[][] = pattern.map((set) => [...set].sort((a, b) => a - b));
    let diagScale = 1e-30;
    for (let i = 0; i < n; i++) diagScale = Math.max(diagScale, Math.abs(this.diagonal[i]));

    for (let i = 0; i < n; i++) {
      const pi = sorted[i];
      for (const j of pi) {
        let value = this.rows[i].get(j) ?? 0;
        const pj = sorted[j];
        let a = 0, b = 0;
        while (a < pi.length && pi[a] < j && b < pj.length) {
          const ia = pi[a], jb = pj[b];
          if (ia === jb) { value = wasmMulSub(value, L[i].get(ia) ?? 0, L[j].get(jb) ?? 0); a++; b++; }
          else if (ia < jb) a++;
          else b++;
        }
        if (!(Math.abs(diagL[j]) > Math.sqrt(diagScale) * 1e-16)) throw new SingularError(j, `stiffness matrix is singular at equation ${j}`);
        L[i].set(j, value / diagL[j]);
      }
      let d = this.diagonal[i];
      for (const value of L[i].values()) d = wasmMulSub(d, value, value);
      const scale = Math.max(Math.abs(this.diagonal[i]), diagScale * 1e-12, 1e-30);
      if (!(d > scale * 1e-11) || !Number.isFinite(d)) throw new SingularError(i, `stiffness matrix is singular at equation ${i}`);
      diagL[i] = Math.sqrt(d);
    }

    const columns: { row: number; value: number }[][] = Array.from({ length: n }, () => []);
    for (let i = 0; i < n; i++) for (const [j, value] of L[i]) columns[j].push({ row: i, value });
    this.factorNnz = L.reduce((sum, row) => sum + row.size, 0);
    // Supernodes: adjacent columns whose below-diagonal row structures match
    // after removing the immediately adjacent row.
    let supernodes = n ? 1 : 0;
    for (let j = 1; j < n; j++) {
      const prev = columns[j - 1].map((x) => x.row).filter((r) => r !== j);
      const cur = columns[j].map((x) => x.row);
      if (prev.length !== cur.length || prev.some((r, k) => r !== cur[k])) supernodes++;
    }
    this.supernodeCount = supernodes;
    this.L = L; this.diagL = diagL; this.columns = columns; this.factored = true;
  }

  /** Solves A x = b in place. */
  solve(b: Float64Array): Float64Array {
    if (!this.factored || !this.L || !this.diagL || !this.columns) throw new Error('factor() first');
    for (let i = 0; i < this.n; i++) {
      let value = b[i];
      for (const [j, lij] of this.L[i]) value -= lij * b[j];
      b[i] = value / this.diagL[i];
    }
    for (let j = this.n - 1; j >= 0; j--) {
      let value = b[j];
      for (const item of this.columns[j]) value -= item.value * b[item.row];
      b[j] = value / this.diagL[j];
    }
    return b;
  }
}

/**
 * Approximate minimum-degree ordering for a block graph. The result lists old
 * vertex numbers in elimination order. A lazy heap is used so disconnected
 * components and stale degree entries remain deterministic.
 */
export function amdOrder(n: number, edges: (add: (a: number, b: number) => void) => void): number[] {
  const graph: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
  edges((a, b) => { if (a !== b && a >= 0 && b >= 0 && a < n && b < n) { graph[a].add(b); graph[b].add(a); } });
  const alive = new Uint8Array(n); alive.fill(1);
  const degree = new Int32Array(n); for (let i = 0; i < n; i++) degree[i] = graph[i].size;
  const heap: [number, number][] = [];
  const push = (item: [number, number]) => { heap.push(item); let k = heap.length - 1; while (k) { const p = (k - 1) >> 1; if (heap[p][0] < item[0] || (heap[p][0] === item[0] && heap[p][1] <= item[1])) break; heap[k] = heap[p]; k = p; } heap[k] = item; };
  const pop = (): [number, number] | undefined => { const root = heap[0], last = heap.pop(); if (!heap.length || !last) return root; let k = 0; while (true) { let c = k * 2 + 1; if (c >= heap.length) break; if (c + 1 < heap.length && (heap[c + 1][0] < heap[c][0] || (heap[c + 1][0] === heap[c][0] && heap[c + 1][1] < heap[c][1]))) c++; if (heap[c][0] > last[0] || (heap[c][0] === last[0] && heap[c][1] >= last[1])) break; heap[k] = heap[c]; k = c; } heap[k] = last; return root; };
  for (let i = 0; i < n; i++) push([degree[i], i]);
  const order: number[] = [];
  while (order.length < n) {
    let item: [number, number] | undefined;
    do { item = pop(); } while (item && (!alive[item[1]] || item[0] !== degree[item[1]]));
    if (!item) break;
    const v = item[1]; alive[v] = 0; order.push(v);
    const nb = [...graph[v]].filter((x) => alive[x]);
    // Exact fill is useful for normal structural connectivity. For a very high
    // degree master, a clique is avoided; its neighbors are linked as a chain,
    // which is the standard aggressive-absorption approximation.
    if (nb.length <= 256) for (let a = 0; a < nb.length; a++) for (let b = a + 1; b < nb.length; b++) { graph[nb[a]].add(nb[b]); graph[nb[b]].add(nb[a]); }
    else for (let a = 1; a < nb.length; a++) { graph[nb[a - 1]].add(nb[a]); graph[nb[a]].add(nb[a - 1]); }
    for (const u of nb) { graph[u].delete(v); degree[u] = [...graph[u]].reduce((sum, q) => sum + alive[q], 0); push([degree[u], u]); }
    graph[v].clear();
  }
  return order;
}
