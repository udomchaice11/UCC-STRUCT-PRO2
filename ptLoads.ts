import { validPtProfile } from './ptProfile';
import { PT_FINAL_CASE, PT_LEGACY_CASE, PT_TRANSFER_CASE, ptTendonForces } from './ptLosses';
import type { Model, NodalLoad, SlabPanel } from './types';

/** Legacy alias. New work should use PT_TRANSFER_CASE and PT_FINAL_CASE. */
export const PT_CASE = PT_LEGACY_CASE;

/** Static transfer of the tendon wrench to the four supporting frame joints. */
export function panelPtLoads(model: Model, panel: SlabPanel, stage: 'transfer' | 'final' = 'final', caseId = PT_CASE): { loads: NodalLoad[]; error?: string } {
  const layout = panel.pt;
  if (!layout?.applyFrameLoads) return { loads: [] };
  const fail = (error: string) => ({ loads: [], error: `${panel.id}: ${error}` });
  const lx = panel.x1 - panel.x0, ly = panel.y1 - panel.y0;
  if (!(lx > 0 && ly > 0)) return fail('ขนาดแผงพื้นไม่ถูกต้อง');
  const directions = [layout.x, layout.y];
  if (!directions.some((axis) => axis.tendons > 0)
    || directions.some((axis) => !Number.isInteger(axis.tendons) || axis.tendons < 0 ||
      (axis.tendons > 0 && ((axis.strandsPerTendon == null && axis.jackingRatio == null && !axis.losses && (!Number.isFinite(axis.force) || axis.force <= 0))
        || !axis.profile || !validPtProfile(axis.profile, panel.thickness))))) {
    return fail('ระบุจำนวนลวด แรงประสิทธิผล และ Profile ที่ถูกต้องทุกแนวที่มีลวด');
  }

  const columnJoints = new Set(model.members.filter((member) => member.kind === 'column').flatMap((member) => [member.i, member.j]));
  const corners = [[panel.x0, panel.y0], [panel.x1, panel.y0], [panel.x0, panel.y1], [panel.x1, panel.y1]]
    .map(([x, y]) => model.nodes.find((node) => Math.abs(node.x - x) < 1e-6 && Math.abs(node.y - y) < 1e-6 && Math.abs(node.z - panel.z) < 1e-6));
  if (!corners.every((node) => node && columnJoints.has(node.id))) return fail('การถ่ายแรงแบบโครงต้องมีจุดต่อเสาที่มุมแผงครบสี่มุม');
  const edgeKeys = new Set(model.members.filter((member) => member.kind !== 'column' && !member.offset
    && ![member.releases?.i, member.releases?.j].some((release) => release && Object.values(release).some(Boolean))).flatMap((member) => [
    JSON.stringify([member.i, member.j]), JSON.stringify([member.j, member.i]),
  ]));
  if (!([[0, 1], [1, 3], [3, 2], [2, 0]] as const).every(([a, b]) => edgeKeys.has(JSON.stringify([corners[a]!.id, corners[b]!.id]))))
    return fail('การถ่ายแรงแบบโครงต้องมีคานต่อมุมแผงโดยตรงครบสี่ด้าน และคานขอบต้องไม่มี rigid offset หรือ end release');

  const loads: NodalLoad[] = corners.map((node) => ({
    case: caseId, node: node!.id, F: [0, 0, 0, 0, 0, 0],
    ...(caseId === PT_CASE ? { ptPanel: panel.id } : { ptStage: panel.id }),
  }));
  const transfer = (axisX: boolean, t: number, z: number, horizontal: number, vertical: number) => {
    const length = axisX ? lx : ly;
    const t2 = t * t, t3 = t2 * t;
    const shape = [1 - 3 * t2 + 2 * t3, length * (t - 2 * t2 + t3),
      3 * t2 - 2 * t3, length * (-t2 + t3)];
    const eccentricity = z - panel.thickness;
    const bending = axisX ? 4 : 3;
    const rotationSign = axisX ? -1 : 1;
    // Half of the centerline load goes to each parallel edge. Bending forces use the
    // Euler–Bernoulli Hermite shape functions so an interior vertical force also loads end rotations.
    for (const [start, end] of axisX ? [[0, 1], [2, 3]] : [[0, 2], [1, 3]]) {
      const a = loads[start].F, b = loads[end].F;
      a[axisX ? 0 : 1] += horizontal * (1 - t) / 2;
      b[axisX ? 0 : 1] += horizontal * t / 2;
      a[2] += vertical * shape[0] / 2;
      b[2] += vertical * shape[2] / 2;
      a[bending] += rotationSign * (vertical * shape[1] - eccentricity * horizontal * (1 - t)) / 2;
      b[bending] += rotationSign * (vertical * shape[3] - eccentricity * horizontal * t) / 2;
    }
  };
  directions.forEach((axis, i) => {
    if (!axis.tendons || !axis.profile) return;
    const points = axis.profile;
    const x = i === 0;
    const forces = ptTendonForces(axis, points, x ? lx : ly);
    for (let j = 1; j < points.length; j++) {
      const a = points[j - 1], b = points[j];
      const distance = (b.station - a.station) * (x ? lx : ly);
      const rise = b.height - a.height;
      const length = Math.hypot(distance, rise);
      const Pa = axis.tendons * forces.points[j - 1][stage];
      const Pb = axis.tendons * forces.points[j][stage];
      const horizontalA = Pa * distance / length, verticalA = Pa * rise / length;
      const horizontalB = Pb * distance / length, verticalB = Pb * rise / length;
      // A tensioned segment pulls the concrete toward the other end at both endpoints.
      transfer(x, a.station, a.height, horizontalA, verticalA);
      transfer(x, b.station, b.height, -horizontalB, -verticalB);
    }
  });
  return { loads };
}

export function applyPtFrameLoads(model: Model): string[] {
  const requested = (model.meta?.slabs ?? []).filter((panel) => panel.type === 'post-tensioned' && panel.pt?.applyFrameLoads);
  if (!requested.length) return [];
  for (const id of [PT_TRANSFER_CASE, PT_FINAL_CASE, PT_CASE]) {
    const existing = model.cases.find((loadCase) => loadCase.id === id);
    if (existing && (existing.kind !== 'other' || existing.selfWeight)) return [`กรณีโหลด ${id} สำหรับแรงลวดต้องเป็นประเภทอื่น ๆ และมีตัวคูณน้ำหนักตัวเองเป็นศูนย์`];
  }
  const stages = [[PT_TRANSFER_CASE, 'transfer'], [PT_FINAL_CASE, 'final'], [PT_CASE, 'final']] as const;
  const results = stages.flatMap(([id, stage]) => requested.map((panel) => panelPtLoads(model, panel, stage, id)));
  const errors = results.flatMap((item) => item.error ? [item.error] : []);
  if (errors.length) return errors;
  for (const [id, name] of [[PT_TRANSFER_CASE, 'PT Transfer · หลัง friction/anchor set'], [PT_FINAL_CASE, 'PT Final · หลัง long-term loss'], [PT_CASE, 'PT · alias ของ PT-Final']] as const)
    if (!model.cases.some((c) => c.id === id)) model.cases.push({ id, name, kind: 'other' });
  model.nodalLoads = [...model.nodalLoads.filter((load) => !load.ptPanel && !load.ptStage), ...results.flatMap((item) => item.loads)];
  return [];
}
