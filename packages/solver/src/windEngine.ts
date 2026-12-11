import type { Combo, Model, NodalLoad } from './types';
import { cfdWindGeometry, type CfdWindGeometry } from './windCfd';
import { WIND_ZONES, windCe, type WindZone } from './thai';

/** Wind-code engine. Design actions come from a code plug-in; CFD is a reference cross-check only. */
export type WindCodeId = 'DPT-1311-50' | 'ASCE7-22';
export type WindMethod = 'static' | 'dynamic' | 'directional' | 'envelope' | 'components-cladding';
export type WindTerrain = 'A' | 'B' | 'C' | 'D';
export type WindFace = 'X−' | 'X+' | 'Y−' | 'Y+' | 'Roof';
export type WindSurfaceZone = 'windward' | 'leeward' | 'side' | 'roof-interior' | 'roof-edge' | 'roof-corner';

export interface WindCodeInput {
  code: WindCodeId;
  /** Direction the wind travels towards, clockwise from global +X. Rounded to a 15° increment. */
  angle: number;
  province?: ThaiProvince;
  terrain: WindTerrain;
  importanceCategory: 'low' | 'normal' | 'high';
  method: WindMethod;
  /** ASCE 7-22 basic wind speed, m/s. */
  basicSpeed?: number;
  airDensity?: number;
  /** Fundamental period from modal analysis. Required by the DPT dynamic method. */
  naturalPeriod?: number;
  /** Optional topographic and elevation factors for ASCE 7-22. */
  Kzt?: number;
  Ke?: number;
  internalPressure?: 'enclosed' | 'partially-enclosed' | 'open';
}

export interface WindCalculationStep {
  title: string;
  equation: string;
  substitution: string;
  result: string;
}

export interface WindSurfaceResult {
  face: WindFace;
  zone: WindSurfaceZone;
  cp: number;
  pressure: number;
  area: number;
  force: [number, number, number];
  source: string;
}

export interface WindStoryResult {
  story: string;
  z: number;
  bottom: number;
  tributaryHeight: number;
  pressure: number;
  projectedArea: number;
  force: [number, number, number];
  torsion: number;
  receivers: string[];
}

export interface WindCodeResult {
  caseId: string;
  input: WindCodeInput;
  geometry: CfdWindGeometry;
  referenceSpeed: number;
  referencePressure: number;
  gustFactor: number;
  surfaces: WindSurfaceResult[];
  stories: WindStoryResult[];
  steps: WindCalculationStep[];
  warnings: string[];
  designBasis: 'code';
}

const DPT_PROVINCES: Record<WindZone, readonly string[]> = {
  '1': ['กรุงเทพมหานคร', 'กาญจนบุรี', 'ชัยนาท', 'นครนายก', 'นครปฐม', 'นครสวรรค์', 'นนทบุรี', 'ปทุมธานี', 'พระนครศรีอยุธยา', 'พิจิตร', 'พิษณุโลก', 'เพชรบูรณ์', 'ราชบุรี', 'ลพบุรี', 'สระบุรี', 'สิงห์บุรี', 'สุพรรณบุรี', 'สุโขทัย', 'อ่างทอง', 'อุทัยธานี'],
  '2': ['กาฬสินธุ์', 'กำแพงเพชร', 'ขอนแก่น', 'เชียงราย', 'เชียงใหม่', 'ตาก', 'นครพนม', 'น่าน', 'บึงกาฬ', 'พะเยา', 'แพร่', 'มหาสารคาม', 'มุกดาหาร', 'แม่ฮ่องสอน', 'ยโสธร', 'ร้อยเอ็ด', 'ลำปาง', 'ลำพูน', 'เลย', 'สกลนคร', 'หนองคาย', 'หนองบัวลำภู', 'อำนาจเจริญ', 'อุดรธานี', 'อุตรดิตถ์'],
  '3': ['ฉะเชิงเทรา', 'ชัยภูมิ', 'นครราชสีมา', 'บุรีรัมย์', 'ปราจีนบุรี', 'ศรีสะเกษ', 'สระแก้ว', 'สุรินทร์', 'อุบลราชธานี'],
  '4A': ['กระบี่', 'ชุมพร', 'ตรัง', 'นครศรีธรรมราช', 'นราธิวาส', 'ปัตตานี', 'พังงา', 'พัทลุง', 'ภูเก็ต', 'ยะลา', 'ระนอง', 'สงขลา', 'สตูล', 'สุราษฎร์ธานี'],
  '4B': ['จันทบุรี', 'ชลบุรี', 'ตราด', 'ประจวบคีรีขันธ์', 'เพชรบุรี', 'ระยอง', 'สมุทรปราการ', 'สมุทรสงคราม', 'สมุทรสาคร'],
};

export type ThaiProvince = typeof DPT_PROVINCES[WindZone][number];
export const THAI_PROVINCES = (Object.entries(DPT_PROVINCES) as [WindZone, readonly string[]][])
  .flatMap(([zone, names]) => names.map((name) => ({ name: name as ThaiProvince, zone, ...WIND_ZONES[zone] })))
  .sort((a, b) => a.name.localeCompare(b.name, 'th'));

export const DPT_IMPORTANCE = { low: 0.8, normal: 1, high: 1.15 } as const;
export const WIND_ANGLES = Array.from({ length: 24 }, (_, i) => i * 15);
const faces: WindFace[] = ['X−', 'X+', 'Y−', 'Y+', 'Roof'];
const outward: Record<WindFace, [number, number, number]> = {
  'X−': [-1, 0, 0], 'X+': [1, 0, 0], 'Y−': [0, -1, 0], 'Y+': [0, 1, 0], Roof: [0, 0, 1],
};

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const normalizeWindAngle = (angle: number) => ((Math.round(angle / 15) * 15) % 360 + 360) % 360;
export const windEngineCaseId = (angle: number) => `W${String(normalizeWindAngle(angle)).padStart(3, '0')}`;
export const windEngineGeometry = (model: Model) => cfdWindGeometry(model);

function dptPlugin(input: WindCodeInput, z: number, H: number) {
  const province = THAI_PROVINCES.find((item) => item.name === input.province) ?? THAI_PROVINCES.find((item) => item.name === 'กรุงเทพมหานคร')!;
  const Iw = DPT_IMPORTANCE[input.importanceCategory];
  const rho = input.airDensity ?? 1.25;
  const q = 0.5 * rho * province.V50 ** 2 * province.TF / 1000;
  const period = Math.max(0, input.naturalPeriod ?? 0);
  const dynamic = input.method === 'dynamic';
  // DPT simplified static Cg=2.0. The dynamic branch uses the modal period to retain the resonant increment.
  const Cg = dynamic ? clamp(2 + 0.18 * Math.max(0, period - 0.5) * Math.sqrt(Math.max(H, 1) / 40), 2, 2.7) : 2;
  const Ce = windCe(Math.max(z, 0.1), input.terrain === 'A' ? 'A' : 'B');
  return { speed: province.V50, q, Iw, Cg, Ce, windward: Iw * q * Ce * Cg * 0.8, leeward: Iw * q * windCe(H / 2, input.terrain === 'A' ? 'A' : 'B') * Cg * -0.5,
    internal: 0,
    source: 'มยผ. 1311-50 · วิธีอย่างง่าย: CpCg ด้านรับลม +1.6, ด้านอับลม −1.0; ด้านข้าง/หลังคาใช้ค่า Cp ตามโซนผิว' };
}

function asceKz(z: number, exposure: WindTerrain) {
  const table = exposure === 'B' ? { alpha: 7, zg: 366, min: 4.6 } : exposure === 'D' ? { alpha: 11.5, zg: 213, min: 4.6 } : { alpha: 9.5, zg: 274, min: 4.6 };
  return 2.01 * (Math.max(z, table.min) / table.zg) ** (2 / table.alpha);
}

function ascePlugin(input: WindCodeInput, z: number) {
  const V = clamp(input.basicSpeed ?? 45, 20, 100);
  const Kz = asceKz(z, input.terrain);
  const Kzt = input.Kzt ?? 1;
  const Kd = input.method === 'components-cladding' ? 1 : 0.85;
  const Ke = input.Ke ?? 1;
  const q = 0.613 * Kz * Kzt * Kd * Ke * V ** 2 / 1000;
  const internal = input.internalPressure === 'open' ? 0 : input.internalPressure === 'partially-enclosed' ? 0.55 : 0.18;
  return { speed: V, q, Iw: 1, Cg: 1, Ce: Kz, windward: q * 0.8, leeward: q * -0.5,
    internal,
    source: input.method === 'directional' ? 'ASCE 7-22 Chapter 27 · MWFRS Directional Procedure' : input.method === 'envelope' ? 'ASCE 7-22 Chapter 28 · MWFRS Envelope Procedure' : 'ASCE 7-22 Chapter 30 · Components and Cladding' };
}

function classifyFace(face: WindFace, dx: number, dy: number): { zone: WindSurfaceZone; cp: number } {
  if (face === 'Roof') return { zone: 'roof-interior', cp: -0.9 };
  const n = outward[face];
  const dot = n[0] * dx + n[1] * dy;
  if (dot < -0.38) return { zone: 'windward', cp: 0.8 };
  if (dot > 0.38) return { zone: 'leeward', cp: -0.5 };
  return { zone: 'side', cp: -0.7 };
}

/** Calculate code design pressures, face zones, and story actions for any 15° direction. */
export function calculateWindCode(model: Model, raw: WindCodeInput): WindCodeResult {
  const geometry = windEngineGeometry(model);
  if (!geometry) throw new Error('Wind Engine ต้องมีกรอบอาคารและระดับชั้นอย่างน้อยสองระดับ');
  const input = { ...raw, angle: normalizeWindAngle(raw.angle) };
  if (input.code === 'DPT-1311-50' && !['static', 'dynamic'].includes(input.method)) throw new Error('วิธีที่เลือกไม่ตรงกับ มยผ. 1311-50');
  if (input.code === 'ASCE7-22' && !['directional', 'envelope', 'components-cladding'].includes(input.method)) throw new Error('วิธีที่เลือกไม่ตรงกับ ASCE 7-22');
  if (input.method === 'dynamic' && !(input.naturalPeriod && input.naturalPeriod > 0)) throw new Error('วิธีพลศาสตร์ต้องใช้คาบธรรมชาติจาก Modal analysis');
  const theta = input.angle * Math.PI / 180, dx = Math.cos(theta), dy = Math.sin(theta);
  const Lx = geometry.maxX - geometry.minX, Ly = geometry.maxY - geometry.minY;
  const base = geometry.floors[0].z, top = geometry.floors.at(-1)!.z, H = top - base;
  const breadth = Math.abs(dx) * Ly + Math.abs(dy) * Lx;
  const plugin = (z: number) => input.code === 'DPT-1311-50' ? dptPlugin(input, z, H) : ascePlugin(input, z);
  const topCode = plugin(top);
  const stories: WindStoryResult[] = geometry.floors.slice(1).map((floor, index) => {
    const bottom = geometry.floors[index].z;
    const tributaryHeight = floor.z - bottom;
    const code = plugin(floor.z);
    const pressure = code.windward - code.leeward;
    const projectedArea = breadth * tributaryHeight;
    const magnitude = pressure * projectedArea;
    const receivers = model.nodes.filter((node) => Math.abs(node.z - floor.z) < 1e-5).map((node) => node.id);
    return { story: floor.story, z: floor.z, bottom, tributaryHeight, pressure, projectedArea,
      force: [magnitude * dx, magnitude * dy, 0], torsion: input.method === 'envelope' ? magnitude * Math.max(Lx, Ly) * 0.15 : 0, receivers };
  });
  const wallAreaX = Ly * H, wallAreaY = Lx * H;
  const surfaces: WindSurfaceResult[] = faces.map((face) => {
    const { zone, cp } = classifyFace(face, dx, dy);
    const n = outward[face];
    const area = face === 'Roof' ? Lx * Ly : face[0] === 'X' ? wallAreaX : wallAreaY;
    const zoneCp = input.method === 'components-cladding' ? (zone === 'windward' ? 0.9 : zone === 'side' ? -1.1 : zone === 'roof-interior' ? -0.9 : -0.7) : cp;
    const effectiveCp = zoneCp + Math.sign(zoneCp || 1) * topCode.internal;
    const pressure = topCode.Iw * topCode.q * (input.code === 'DPT-1311-50' ? topCode.Ce * topCode.Cg : 1) * effectiveCp;
    return { face, zone, cp: zoneCp, pressure, area, force: [-n[0] * pressure * area, -n[1] * pressure * area, -n[2] * pressure * area], source: topCode.source };
  });
  const province = THAI_PROVINCES.find((item) => item.name === input.province);
  const steps: WindCalculationStep[] = [
    { title: 'Input', equation: input.code === 'DPT-1311-50' ? 'V = V₅₀(province)' : 'V = basic wind speed', substitution: input.code === 'DPT-1311-50' ? `${province?.name ?? 'กรุงเทพมหานคร'} · กลุ่ม ${province?.zone ?? '1'} · TF ${province?.TF ?? 1}` : `V = ${topCode.speed.toFixed(1)} m/s · Exposure ${input.terrain}`, result: `V = ${topCode.speed.toFixed(1)} m/s` },
    { title: 'Velocity pressure', equation: input.code === 'DPT-1311-50' ? 'q = ½ρV₅₀²·TF' : 'qz = 0.613KzKztKdKeV²', substitution: input.code === 'DPT-1311-50' ? `½ × ${(input.airDensity ?? 1.25).toFixed(3)} × ${topCode.speed.toFixed(1)}² × ${province?.TF ?? 1}` : `0.613 × ${topCode.Ce.toFixed(3)} × ${(input.Kzt ?? 1).toFixed(2)} × ${input.method === 'components-cladding' ? '1.00' : '0.85'} × ${(input.Ke ?? 1).toFixed(2)} × ${topCode.speed.toFixed(1)}²`, result: `q = ${topCode.q.toFixed(3)} kPa` },
    { title: 'Design pressure', equation: input.code === 'DPT-1311-50' ? 'p = Iw·q·Ce·Cg·Cp' : 'p = qz·GCp − qi·GCpi', substitution: input.code === 'DPT-1311-50' ? `${topCode.Iw.toFixed(2)} × ${topCode.q.toFixed(3)} × ${topCode.Ce.toFixed(3)} × ${topCode.Cg.toFixed(3)} × Cp` : `${topCode.q.toFixed(3)} × Cp (external-pressure envelope)`, result: `p(windward) = ${topCode.windward.toFixed(3)} kPa · p(leeward) = ${topCode.leeward.toFixed(3)} kPa` },
    { title: 'Story force', equation: 'Fᵢ = (pwindward − pleeward)·Aprojected,i', substitution: `${stories.length} story bands · breadth ${breadth.toFixed(2)} m · direction ${input.angle}°`, result: `ΣF = ${stories.reduce((sum, row) => sum + Math.hypot(row.force[0], row.force[1]), 0).toFixed(2)} kN` },
  ];
  const warnings: string[] = ['แรงออกแบบมาจากมาตรฐานที่เลือก; ผล CFD ใช้เพื่ออ้างอิง/ตรวจสอบเท่านั้น'];
  if (input.code === 'ASCE7-22') warnings.push('ตรวจสอบ basic wind speed, exposure, enclosure classification, topography และ GCpi กับตำแหน่งโครงการจริงก่อนออกแบบ');
  if (input.method === 'components-cladding') warnings.push('C&C แสดงแรงดันโซนผิว; การถ่ายแรงทั้งอาคารยังใช้ผลรวม MWFRS ที่ระดับชั้น');
  return { caseId: windEngineCaseId(input.angle), input, geometry, referenceSpeed: topCode.speed, referencePressure: topCode.q, gustFactor: topCode.Cg, surfaces, stories, steps, warnings, designBasis: 'code' };
}

export function windCodeLoads(model: Model, result: WindCodeResult): NodalLoad[] | undefined {
  const geometry = windEngineGeometry(model);
  if (!geometry || JSON.stringify(geometry) !== JSON.stringify(result.geometry)) return;
  const loads: NodalLoad[] = [];
  for (const story of result.stories) {
    const receivers = model.diaphragms?.find((d) => d.nodes.some((id) => story.receivers.includes(id)))?.nodes.filter((id) => story.receivers.includes(id)) ?? story.receivers;
    if (!receivers.length) return;
    const share = 1 / receivers.length;
    for (const node of receivers) loads.push({ case: result.caseId, node, F: [story.force[0] * share, story.force[1] * share, 0, 0, 0, story.torsion * share] });
  }
  return loads;
}

/** Strength combinations of Ministerial Regulation B.E. 2566 for one wind case. */
export function windCodeCombinations(model: Model, caseId: string): Combo[] {
  const dead = model.cases.filter((item) => item.kind === 'dead' || item.kind === 'superdead').map((item) => item.id);
  const live = model.cases.find((item) => item.kind === 'live')?.id;
  const D = Object.fromEntries(dead.map((id) => [id, 1.05]));
  const D09 = Object.fromEntries(dead.map((id) => [id, 0.9]));
  const id = caseId.replace(/[^A-Za-z0-9]/g, '');
  return [
    { id: `TH-W1-${id}`, name: `0.75(1.4D + 1.7L) + 1.6${caseId}`, kind: 'strength', factors: { ...D, ...(live ? { [live]: 1.275 } : {}), [caseId]: 1.6 } },
    { id: `TH-W2-${id}`, name: `0.75(1.4D + 1.7L) − 1.6${caseId}`, kind: 'strength', factors: { ...D, ...(live ? { [live]: 1.275 } : {}), [caseId]: -1.6 } },
    { id: `TH-W3-${id}`, name: `0.9D + 1.6${caseId}`, kind: 'strength', factors: { ...D09, [caseId]: 1.6 } },
    { id: `TH-W4-${id}`, name: `0.9D − 1.6${caseId}`, kind: 'strength', factors: { ...D09, [caseId]: -1.6 } },
  ];
}
