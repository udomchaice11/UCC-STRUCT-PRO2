import { PT_FINAL_CASE, PT_LEGACY_CASE, PT_TRANSFER_CASE, ptTendonForces } from './ptLosses';
import { slabLoadForCase } from './slabs';
import type { LoadResult, Model, NodalLoad, ShellElementDef, ShellLoad, SlabPanel } from './types';

export interface ShellMeshOptions {
  maxSize?: number;
  columnHeadRefinement?: boolean;
  headRadius?: number;
  headSize?: number;
  material?: string;
  panelIds?: string[];
}

const key = (x: number, y: number, z: number) => `${x.toFixed(7)}|${y.toFixed(7)}|${z.toFixed(7)}`;
const uniqueSorted = (values: number[]) => [...new Set(values.map((v) => +v.toFixed(9)))].sort((a, b) => a - b);

function splitRange(a: number, b: number, size: number) {
  const n = Math.max(1, Math.ceil((b - a) / Math.max(size, 0.05)));
  return Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
}

function meshAxis(a: number, b: number, base: number[], columns: number[], maxSize: number, refine: boolean, radius: number, fine: number) {
  let cuts = uniqueSorted([a, b, ...base.filter((x) => x > a && x < b)]);
  if (refine) for (const c of columns) if (c >= a - 1e-6 && c <= b + 1e-6) cuts.push(Math.max(a, c - radius), c, Math.min(b, c + radius));
  cuts = uniqueSorted(cuts);
  const out: number[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const mid = (cuts[i] + cuts[i + 1]) / 2;
    const near = refine && columns.some((c) => Math.abs(mid - c) <= radius + 1e-9);
    const part = splitRange(cuts[i], cuts[i + 1], near ? fine : maxSize);
    out.push(...(i ? part.slice(1) : part));
  }
  return uniqueSorted(out);
}

function addPtShellLoads(model: Model, panel: SlabPanel, xs: number[], ys: number[], nodeAt: Map<string, string>) {
  const layout = panel.pt;
  if (!layout || (!layout.applyShellLoads && !layout.applyFrameLoads)) return [];
  const errors: string[] = [];
  for (const [id, name] of [[PT_TRANSFER_CASE, 'PT Transfer · หลัง friction/anchor set'], [PT_FINAL_CASE, 'PT Final · หลัง long-term loss'], [PT_LEGACY_CASE, 'PT · alias ของ PT-Final']] as const)
    if (!model.cases.some((c) => c.id === id)) model.cases.push({ id, name, kind: 'other' });
  const loads: NodalLoad[] = [];
  const add = (caseId: string, axisX: boolean, station: number, Faxis: number, Fz: number, eccentricity: number, banded: boolean) => {
    const along = axisX ? xs : ys, across = axisX ? ys : xs;
    const target = (axisX ? panel.x0 : panel.y0) + station * ((axisX ? panel.x1 - panel.x0 : panel.y1 - panel.y0));
    let hi = along.findIndex((v) => v >= target - 1e-10); if (hi < 0) hi = along.length - 1;
    const lo = Math.max(0, hi - 1), span = along[hi] - along[lo];
    const aw = lo === hi || span < 1e-12 ? [[hi, 1]] : [[lo, (along[hi] - target) / span], [hi, (target - along[lo]) / span]];
    const raw = across.map((_, i) => banded ? Math.exp(-(((i / Math.max(1, across.length - 1) - 0.5) / 0.18) ** 2)) : 1);
    const total = raw.reduce((s, v) => s + v, 0);
    for (const [ia, wa] of aw) for (let ib = 0; ib < across.length; ib++) {
      const x = axisX ? along[ia] : across[ib], y = axisX ? across[ib] : along[ia];
      const id = nodeAt.get(key(x, y, panel.z)); if (!id) continue;
      const w = wa * raw[ib] / total;
      const F: [number, number, number, number, number, number] = [0, 0, Fz * w, 0, 0, 0];
      F[axisX ? 0 : 1] = Faxis * w;
      F[axisX ? 4 : 3] = (axisX ? -1 : 1) * eccentricity * Faxis * w;
      loads.push({ case: caseId, node: id, F, ...(caseId === PT_LEGACY_CASE ? { ptPanel: panel.id } : { ptStage: panel.id }) });
    }
  };
  ([['x', layout.x], ['y', layout.y]] as const).forEach(([axis, tendon]) => {
    if (!tendon.tendons) return;
    const pts = tendon.profile;
    const detailed = tendon.strandsPerTendon != null || tendon.jackingRatio != null || !!tendon.losses;
    if (!pts || pts.length < 2 || (!detailed && tendon.force <= 0)) { errors.push(`${panel.id}: PT ${axis.toUpperCase()} profile ไม่ครบ`); return; }
    const L = axis === 'x' ? panel.x1 - panel.x0 : panel.y1 - panel.y0;
    const dirs = pts.slice(1).map((p, i) => {
      const a = pts[i], dx = (p.station - a.station) * L, dz = p.height - a.height, l = Math.hypot(dx, dz);
      return [dx / l, dz / l] as const;
    });
    const force = ptTendonForces(tendon, pts, L);
    for (const [caseId, stage] of [[PT_TRANSFER_CASE, 'transfer'], [PT_FINAL_CASE, 'final'], [PT_LEGACY_CASE, 'final']] as const) {
      for (let i = 0; i < pts.length; i++) {
        const P = force.points[i][stage] * tendon.tendons;
        const fx = P * (i === 0 ? dirs[0][0] : i === pts.length - 1 ? -dirs.at(-1)![0] : dirs[i][0] - dirs[i - 1][0]);
        const fz = P * (i === 0 ? dirs[0][1] : i === pts.length - 1 ? -dirs.at(-1)![1] : dirs[i][1] - dirs[i - 1][1]);
        add(caseId, axis === 'x', pts[i].station, fx, fz, pts[i].height - panel.thickness / 2, tendon.layout === 'banded');
      }
    }
  });
  model.nodalLoads.push(...loads);
  return errors;
}

/** Mesh axis-aligned slab panels into connected four-node shell elements. */
export function autoMeshSlabs(source: Model, options: ShellMeshOptions = {}): { model: Model; warnings: string[] } {
  const model = JSON.parse(JSON.stringify(source)) as Model;
  model.shells ??= []; model.shellLoads ??= [];
  const selected = new Set(options.panelIds ?? (model.meta?.slabs ?? []).map((p) => p.id));
  const panels = (model.meta?.slabs ?? []).filter((p) => selected.has(p.id) && p.type !== 'cantilever');
  const old = new Set(panels.map((p) => p.id));
  model.shells = model.shells.filter((s) => !s.sourcePanel || !old.has(s.sourcePanel));
  model.shellLoads = model.shellLoads.filter((s) => !s.src || !old.has(s.src));
  model.memberLoads = model.memberLoads.filter((l) => !l.src || !old.has(l.src));
  model.nodalLoads = model.nodalLoads.filter((l) => (!l.ptPanel || !old.has(l.ptPanel)) && (!l.ptStage || !old.has(l.ptStage)));
  const material = options.material ?? model.materials.find((m) => m.fc != null)?.id ?? model.materials[0]?.id;
  if (!material) return { model, warnings: ['ไม่พบวัสดุสำหรับ shell'] };
  const nodes = new Map(model.nodes.map((n) => [key(n.x, n.y, n.z), n.id]));
  const warnings: string[] = [];
  const maxSize = options.maxSize ?? 1.5, fine = options.headSize ?? Math.min(0.5, maxSize / 2), radius = options.headRadius ?? 1;
  const gx = model.meta?.gridX?.map((g) => g.x) ?? [], gy = model.meta?.gridY?.map((g) => g.y) ?? [];
  const columnNodes = new Set(model.members.filter((m) => m.kind === 'column').flatMap((m) => [m.i, m.j]));
  const columns = model.nodes.filter((n) => columnNodes.has(n.id));
  let serial = 1;
  const getNode = (x: number, y: number, z: number) => {
    const k = key(x, y, z); const found = nodes.get(k); if (found) return found;
    let id = `SHN-${serial++}`; while (model.nodes.some((n) => n.id === id)) id = `SHN-${serial++}`;
    model.nodes.push({ id, x, y, z }); nodes.set(k, id); return id;
  };
  for (const panel of panels) {
    const atLevel = columns.filter((n) => Math.abs(n.z - panel.z) < 1e-6);
    const xs = meshAxis(panel.x0, panel.x1, gx, atLevel.map((n) => n.x), maxSize, options.columnHeadRefinement ?? true, radius, fine);
    const ys = meshAxis(panel.y0, panel.y1, gy, atLevel.map((n) => n.y), maxSize, options.columnHeadRefinement ?? true, radius, fine);
    const nodeAt = new Map<string, string>();
    for (const y of ys) for (const x of xs) nodeAt.set(key(x, y, panel.z), getNode(x, y, panel.z));
    for (let j = 0; j < ys.length - 1; j++) for (let i = 0; i < xs.length - 1; i++) {
      const id = `SH-${panel.id}-${i + 1}-${j + 1}`;
      const shell: ShellElementDef = { id, nodes: [nodeAt.get(key(xs[i], ys[j], panel.z))!, nodeAt.get(key(xs[i + 1], ys[j], panel.z))!, nodeAt.get(key(xs[i + 1], ys[j + 1], panel.z))!, nodeAt.get(key(xs[i], ys[j + 1], panel.z))!], material, thickness: panel.thickness, kind: 'slab', sourcePanel: panel.id, selfWeight: false };
      model.shells.push(shell);
      for (const c of model.cases) {
        const q = slabLoadForCase(panel, c.id);
        if (q) model.shellLoads.push({ case: c.id, shell: id, q: [0, 0, -q], src: panel.id, kind: 'area' });
      }
    }
    warnings.push(...addPtShellLoads(model, panel, xs, ys, nodeAt));
  }
  return { model, warnings };
}

export interface DesignStrip {
  id: string; direction: 'X' | 'Y'; kind: 'column' | 'middle'; x0: number; y0: number; x1: number; y1: number; width: number;
}

/** SAFE-style column/middle strips. Column-strip total width is half the transverse panel span. */
export function designStrips(panel: SlabPanel): DesignStrip[] {
  const lx = panel.x1 - panel.x0, ly = panel.y1 - panel.y0;
  const wx = Math.min(lx, ly) / 4, wy = wx;
  return [
    { id: `${panel.id}-X-C1`, direction: 'X', kind: 'column', x0: panel.x0, x1: panel.x1, y0: panel.y0, y1: panel.y0 + wy, width: wy },
    { id: `${panel.id}-X-M`, direction: 'X', kind: 'middle', x0: panel.x0, x1: panel.x1, y0: panel.y0 + wy, y1: panel.y1 - wy, width: Math.max(0, ly - 2 * wy) },
    { id: `${panel.id}-X-C2`, direction: 'X', kind: 'column', x0: panel.x0, x1: panel.x1, y0: panel.y1 - wy, y1: panel.y1, width: wy },
    { id: `${panel.id}-Y-C1`, direction: 'Y', kind: 'column', x0: panel.x0, x1: panel.x0 + wx, y0: panel.y0, y1: panel.y1, width: wx },
    { id: `${panel.id}-Y-M`, direction: 'Y', kind: 'middle', x0: panel.x0 + wx, x1: panel.x1 - wx, y0: panel.y0, y1: panel.y1, width: Math.max(0, lx - 2 * wx) },
    { id: `${panel.id}-Y-C2`, direction: 'Y', kind: 'column', x0: panel.x1 - wx, x1: panel.x1, y0: panel.y0, y1: panel.y1, width: wx },
  ].filter((s) => s.width > 1e-9) as DesignStrip[];
}

export function designStripForces(model: Model, result: LoadResult, panelId: string) {
  const panel = model.meta?.slabs?.find((p) => p.id === panelId); if (!panel) return [];
  const nodeMap = new Map(model.nodes.map((n) => [n.id, n]));
  return designStrips(panel).map((strip) => {
    let weighted = 0, area = 0;
    for (const shell of model.shells ?? []) {
      if (shell.sourcePanel !== panelId) continue;
      const pts = shell.nodes.map((id) => nodeMap.get(id)!); const cx = pts.reduce((s, p) => s + p.x, 0) / 4, cy = pts.reduce((s, p) => s + p.y, 0) / 4;
      if (cx < strip.x0 - 1e-8 || cx > strip.x1 + 1e-8 || cy < strip.y0 - 1e-8 || cy > strip.y1 + 1e-8) continue;
      const a = Math.abs((pts[1].x - pts[0].x) * (pts[3].y - pts[0].y) - (pts[1].y - pts[0].y) * (pts[3].x - pts[0].x));
      const value = strip.direction === 'X' ? result.shell?.[shell.id]?.M11 : result.shell?.[shell.id]?.M22;
      if (value != null) { weighted += value * a; area += a; }
    }
    const average = area ? weighted / area : 0;
    return { ...strip, average, total: average * strip.width };
  });
}
