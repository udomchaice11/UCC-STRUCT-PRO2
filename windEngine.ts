import type { AnalysisResult, Combo, Model, NodalLoad } from './types';
import { cfdWindGeometry, type CfdWindGeometry } from './windCfd';
import { WIND_ZONES, windCe, type WindZone } from './thai';

/** Wind-code engine. Design actions come from a code plug-in; CFD is a reference cross-check only. */
export type WindCodeId = 'DPT-1311-50' | 'ASCE7-22';
export type WindMethod = 'static' | 'dynamic' | 'directional' | 'envelope' | 'components-cladding';
/** DPT 1311-50 Fig. 2.2 / ASCE directional Cases 1–4. P/M are the two torsion signs. */
export type WindLoadPattern = 'A' | 'B+' | 'B-' | 'C' | 'D+' | 'D-';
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
  /** Occupancy used only for the B.E. 2567 clause 24 peak-acceleration limit. */
  occupancy?: 'residential' | 'commercial';
  method: WindMethod;
  /** A=100%; B=75%+torsion; C=75% in both principal directions; D=56.25% in both+torsion. */
  loadPattern?: WindLoadPattern;
  /** ASCE 7-22 basic wind speed, m/s. */
  basicSpeed?: number;
  airDensity?: number;
  /** Fundamental period from modal analysis. Required by the DPT dynamic method. */
  naturalPeriod?: number;
  /** Along-wind damping ratio for DPT 1311-50 Chapter 3. Default 0.01; normally 0.005–0.015. */
  dampingRatio?: number;
  /** Across-wind fundamental period from modal analysis, seconds. When omitted for an RC building, 1/(44/H) is used. */
  acrossWindPeriod?: number;
  /** Torsional fundamental period from modal analysis, seconds. When omitted for an RC building, 1/(55/H) is used. */
  torsionalPeriod?: number;
  /** Across-wind and torsional damping ratios, normally 0.005–0.015. */
  acrossWindDampingRatio?: number;
  torsionalDampingRatio?: number;
  /** Average building mass density, kg/m³, required for the Chapter 4 peak-acceleration calculation. */
  buildingMassDensity?: number;
  /** Chapter 4.5 combination and independent response signs. */
  chapter4Combination?: 'a' | 'b';
  acrossWindSign?: -1 | 1;
  torsionSign?: -1 | 1;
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
  dynamic?: DptDynamicGustResult;
  chapter4?: DptChapter4Result;
  serviceability?: {
    importanceFactor: 0.75;
    referenceSpeed: number;
    referencePressure: number;
    gustFactor: number;
    loadScale: number;
    deflectionLimit: number;
    clause24Applicable: boolean;
    accelerationLimit: number;
    source: string;
  };
  designBasis: 'code';
}

export interface DptDynamicGustResult {
  K: number;
  CeH: number;
  B: number;
  s: number;
  F: number;
  beta: number;
  frequency: number;
  meanTopSpeed: number;
  fluctuationRate: number;
  peakFactor: number;
  sigmaOverMean: number;
  Cg: number;
}

export interface DptChapter4StoryResult {
  z: number;
  area: number;
  acrossWindForce: number;
  torsionalMoment: number;
}

export interface DptChapter4Result {
  applicable: boolean;
  reason?: string;
  HOverRootWD: number;
  depthToWidth: number;
  nW: number;
  nT: number;
  usedEstimatedFrequencies: boolean;
  CL: number;
  FL: number;
  RL: number;
  gL: number;
  CT: number;
  VT: number;
  KT: number;
  lambdaT: number;
  FT: number;
  RT: number;
  gT: number;
  combination: 'a' | 'b';
  alongWindFactor: number;
  acrossWindFactor: number;
  torsionFactor: number;
  topAcrossWindAcceleration?: number;
  stories: DptChapter4StoryResult[];
  warnings: string[];
}

export interface WindDeflectionCheck {
  caseId: string;
  topDeflectionStrength: number;
  topDeflectionService: number;
  limit: number;
  ratio: number;
  passed: boolean;
  importanceFactor: 0.75;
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
/** DPT 1311-50 Eq. (3-5), terrain roughness coefficients for the detailed/dynamic method. */
export const DPT_TERRAIN_K = { A: 0.08, B: 0.10, C: 0.14 } as const;
export const WIND_ANGLES = Array.from({ length: 24 }, (_, i) => i * 15);
const faces: WindFace[] = ['X−', 'X+', 'Y−', 'Y+', 'Roof'];
const outward: Record<WindFace, [number, number, number]> = {
  'X−': [-1, 0, 0], 'X+': [1, 0, 0], 'Y−': [0, -1, 0], 'Y+': [0, 1, 0], Roof: [0, 0, 1],
};

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const normalizeWindAngle = (angle: number) => ((Math.round(angle / 15) * 15) % 360 + 360) % 360;
export const windEngineCaseId = (angle: number, pattern: WindLoadPattern = 'A') => {
  const base = `W${String(normalizeWindAngle(angle)).padStart(3, '0')}`;
  return pattern === 'A' ? base : `${base}-${pattern.replace('+', 'P').replace('-', 'M')}`;
};
export const windEngineGeometry = (model: Model) => cfdWindGeometry(model);

/** DPT 1311-50 Eqs. (3-1)–(3-3), including the stated lower and upper bounds. */
export function dptDetailedCe(z: number, terrain: 'A' | 'B' | 'C') {
  const height = Math.max(z, 0.1);
  if (terrain === 'A') return clamp((height / 10) ** 0.28, 1, 2.5);
  if (terrain === 'B') return clamp(0.5 * (height / 12.7) ** 0.5, 0.5, 2.5);
  return clamp(0.4 * (height / 30) ** 0.72, 0.4, 2.5);
}

function simpsonIntegral(fn: (x: number) => number, a: number, b: number, segments = 2048) {
  const n = segments % 2 ? segments + 1 : segments;
  const h = (b - a) / n;
  let sum = fn(a) + fn(b);
  for (let i = 1; i < n; i++) sum += (i % 2 ? 4 : 2) * fn(a + i * h);
  return (sum * h) / 3;
}

/** DPT 1311-50 Eqs. (3-4)–(3-11), along-wind detailed/dynamic gust factor. */
export function dptDynamicGustFactor(input: {
  H: number; W: number; referenceSpeed: number; terrain: 'A' | 'B' | 'C'; period: number; dampingRatio?: number;
}): DptDynamicGustResult {
  const H = input.H, W = input.W, period = input.period;
  if (!(H > 0) || !(W > 0) || !(input.referenceSpeed > 0) || !(period > 0)) throw new Error('ข้อมูลวิธีพลศาสตร์ มยผ. 1311-50 ต้องเป็นค่าบวก');
  const beta = input.dampingRatio ?? 0.01;
  if (!(beta >= 0.005 && beta <= 0.015)) throw new Error('อัตราส่วนความหน่วงวิธีพลศาสตร์ควรอยู่ระหว่าง 0.005–0.015 ตาม มยผ. 1311-50 ข้อ 3.5');
  const K = DPT_TERRAIN_K[input.terrain];
  const CeH = dptDetailedCe(H, input.terrain);
  const frequency = 1 / period;
  const meanTopSpeed = input.referenceSpeed * Math.sqrt(CeH);
  const upper = 914 / H;
  const B = (4 / 3) * simpsonIntegral((z) => {
    const spatialH = 1 / (1 + (z * H) / 457);
    const spatialW = 1 / (1 + (z * W) / 122);
    return spatialH * spatialW * z / (1 + z * z) ** (4 / 3);
  }, 0, upper);
  const s = (Math.PI / 3) / (1 + (8 * frequency * H) / (3 * meanTopSpeed)) / (1 + (10 * frequency * W) / meanTopSpeed);
  const x0 = (1220 * frequency) / meanTopSpeed;
  const F = x0 ** 2 / (1 + x0 ** 2) ** (4 / 3);
  const resonant = s * F;
  const fluctuationRate = frequency * Math.sqrt(resonant / Math.max(resonant + beta * B, Number.EPSILON));
  const logTerm = Math.max(Math.log(Math.max(fluctuationRate * 3600, 1 + 1e-12)), Number.EPSILON);
  const peakFactor = Math.sqrt(2 * logTerm) + 0.577 / Math.sqrt(2 * logTerm);
  const sigmaOverMean = Math.sqrt((K / CeH) * (B + resonant / beta));
  const Cg = 1 + peakFactor * sigmaOverMean;
  return { K, CeH, B, s, F, beta, frequency, meanTopSpeed, fluctuationRate, peakFactor, sigmaOverMean, Cg };
}

const dptPeakFactor = (frequency: number) => {
  const log = Math.log(Math.max(3600 * frequency, 1 + 1e-12));
  return Math.sqrt(2 * log) + 0.577 / Math.sqrt(2 * log);
};

/** DPT 1311-50 Eqs. (4-3) and (4-6)–(4-10). */
export function dptAcrossWindSpectrum(depthToWidth: number, nW: number, width: number, topSpeed: number) {
  const r = depthToWidth;
  if (!(r >= 0.2 && r <= 5) || !(nW > 0 && width > 0 && topSpeed > 0)) throw new Error('ข้อมูลสเปกตรัม across-wind อยู่นอกขอบเขต มยผ. 1311-50 บทที่ 4');
  const CL = 0.0082 * r ** 3 - 0.071 * r ** 2 + 0.22 * r;
  const beta1 = (r ** 4 + 2.3 * r ** 2) / (2.4 * r ** 4 - 9.2 * r ** 3 + 18 * r ** 2 + 9.5 * r - 0.15) + 0.12 / r;
  const beta2 = 0.28 / r ** 0.34;
  const lambda1 = ((1 + 0.38 * r ** 2) ** 0.89 / 0.12) * nW * width / topSpeed;
  const lambda2 = (r ** 0.85 / 0.56) * nW * width / topSpeed;
  const term = (kappa: number, beta: number, lambda: number) =>
    (4 * kappa * (1 + 0.6 * beta) * beta / Math.PI) * lambda ** 2 / ((1 - lambda ** 2) ** 2 + 4 * beta ** 2 * lambda ** 2);
  const FL = term(0.85, beta1, lambda1) + (r >= 3 ? term(0.02, beta2, lambda2) : 0);
  return { CL, beta1, beta2, lambda1, lambda2, FL };
}

/** DPT 1311-50 Eqs. (4-13) and (4-16)–(4-21). */
export function dptTorsionalSpectrum(depth: number, width: number, nT: number, topSpeed: number) {
  const r = depth / width;
  const L = Math.max(depth, width);
  const VT = topSpeed / (nT * width * Math.sqrt(width * depth));
  if (!(r >= 0.2 && r <= 5) || !(VT > 0 && VT <= 10)) throw new Error('ข้อมูลสเปกตรัม torsion อยู่นอกขอบเขต มยผ. 1311-50 บทที่ 4');
  const CT = (0.0066 + 0.015 * r ** 2) ** 0.78;
  const constants = (v: number) => v <= 4.5 ? {
    KT: (-1.1 * r + 0.97) / (r ** 2 + 0.85 * r + 3.3) + 0.17,
    lambdaT: (r + 3.6) / (r ** 2 - 5.1 * r + 9.1) + 0.14 / r + 0.14,
  } : {
    KT: (0.077 * r - 0.16) / (r ** 2 - 0.96 * r + 0.42) + 0.35 / r + 0.095,
    lambdaT: (0.44 * r ** 2 - 0.0064) / (r ** 4 - 0.26 * r ** 2 + 0.1) + 0.2,
  };
  const direct = (v: number) => {
    const { KT, lambdaT } = constants(v);
    const FT = (0.14 * KT ** 2 * v ** (2 * lambdaT) / Math.PI) * (depth * (width ** 2 + depth ** 2) ** 2) / (L ** 2 * width ** 3);
    return { KT, lambdaT, FT };
  };
  if (VT <= 4.5 || VT >= 6) return { CT, VT, ...direct(VT) };
  const at45 = direct(4.5), at6 = direct(6);
  const FT = at45.FT * Math.exp(3.5 * Math.log(at6.FT / at45.FT) * Math.log(VT / 4.5));
  const t = (VT - 4.5) / 1.5;
  return { CT, VT, KT: at45.KT + (at6.KT - at45.KT) * t, lambdaT: at45.lambdaT + (at6.lambdaT - at45.lambdaT) * t, FT };
}

/** Full DPT 1311-50 Chapter 4 across-wind/torsional response and Clause 4.5 combination. */
export function dptChapter4Response(input: {
  H: number; width: number; depth: number; topSpeed: number; qH: number; Iw: number; Cg: number;
  stories: { z: number; area: number }[];
  acrossWindPeriod?: number; torsionalPeriod?: number; betaW?: number; betaT?: number; buildingMassDensity?: number;
  combination?: 'a' | 'b'; allowRcFrequencyEstimate?: boolean;
}): DptChapter4Result {
  const { H, width: W, depth: D } = input;
  const shape = H / Math.sqrt(W * D), r = D / W;
  const warnings: string[] = [];
  const estimated = (!input.acrossWindPeriod || !input.torsionalPeriod) && !!input.allowRcFrequencyEstimate;
  const nW = input.acrossWindPeriod && input.acrossWindPeriod > 0 ? 1 / input.acrossWindPeriod : input.allowRcFrequencyEstimate ? 44 / H : 0;
  const nT = input.torsionalPeriod && input.torsionalPeriod > 0 ? 1 / input.torsionalPeriod : input.allowRcFrequencyEstimate ? 55 / H : 0;
  const combination = input.combination ?? 'a';
  const empty = (reason: string): DptChapter4Result => ({ applicable: false, reason, HOverRootWD: shape, depthToWidth: r, nW, nT,
    usedEstimatedFrequencies: estimated, CL: 0, FL: 0, RL: 0, gL: 0, CT: 0, VT: 0, KT: 0, lambdaT: 0, FT: 0, RT: 0, gT: 0,
    combination, alongWindFactor: 1, acrossWindFactor: 0, torsionFactor: 0, stories: [], warnings });
  if (!(H > 0 && W > 0 && D > 0)) return empty('มิติอาคารต้องเป็นค่าบวก');
  if (shape < 3) return empty('บทที่ 4 ใช้เมื่อ H/√(WD) ≥ 3');
  if (shape > 6 || r < 0.2 || r > 5) return empty('รูปทรงอยู่นอกขอบเขตข้อ 4.1: H/√(WD) ≤ 6 และ 0.2 ≤ D/W ≤ 5');
  if (!(nW > 0 && nT > 0)) return empty('ต้องระบุคาบ across-wind และ torsional จาก Modal analysis');
  const vW = input.topSpeed / (nW * W * Math.sqrt(W * D));
  const vT = input.topSpeed / (nT * W * Math.sqrt(W * D));
  if (vW > 10 || vT > 10) return empty('VH/(nW·W√WD) หรือ VH/(nT·W√WD) เกิน 10');
  const betaW = input.betaW ?? 0.01, betaT = input.betaT ?? 0.01;
  if (![betaW, betaT].every((v) => v >= 0.005 && v <= 0.015)) throw new Error('βW และ βT ต้องอยู่ระหว่าง 0.005–0.015 ตาม มยผ. 1311-50');
  const across = dptAcrossWindSpectrum(r, nW, W, input.topSpeed);
  const torsion = dptTorsionalSpectrum(D, W, nT, input.topSpeed);
  const RL = Math.PI * across.FL / (4 * betaW), RT = Math.PI * torsion.FT / (4 * betaT);
  const gL = dptPeakFactor(nW), gT = dptPeakFactor(nT);
  const stories = input.stories.map(({ z, area }) => ({ z, area,
    acrossWindForce: 3 * input.Iw * input.qH * across.CL * area * (z / H) * gL * Math.sqrt(1 + RL),
    torsionalMoment: 1.8 * input.Iw * input.qH * torsion.CT * area * W * (z / H) * gT * Math.sqrt(1 + RT),
  }));
  const alongWindFactor = combination === 'a' ? 1 : 0.4 + 0.6 / Math.max(input.Cg, 1e-12);
  const acrossWindFactor = combination === 'a' ? 0.4 : 1;
  const torsionFactor = combination === 'a' ? 0.4 : 1;
  let topAcrossWindAcceleration: number | undefined;
  if (input.buildingMassDensity && input.buildingMassDensity > 0) {
    topAcrossWindAcceleration = 3 * input.Iw * input.qH * across.CL * gL * (W / (input.buildingMassDensity * W * D)) * Math.sqrt(RL) * 1000;
  } else warnings.push('ยังไม่คำนวณความเร่งยอดตามสมการ (4-11): ต้องกรอก average building mass density (kg/m³)');
  if (estimated) warnings.push('nW=44/H และ nT=55/H เป็นค่าประมาณสำหรับอาคารสูงคอนกรีตเสริมเหล็กตามข้อ 4.2/4.4; ใช้ผล Modal analysis เมื่อมี');
  return { applicable: true, HOverRootWD: shape, depthToWidth: r, nW, nT, usedEstimatedFrequencies: estimated,
    CL: across.CL, FL: across.FL, RL, gL, CT: torsion.CT, VT: torsion.VT, KT: torsion.KT, lambdaT: torsion.lambdaT,
    FT: torsion.FT, RT, gT, combination, alongWindFactor, acrossWindFactor, torsionFactor, topAcrossWindAcceleration, stories, warnings };
}

function dptPlugin(input: WindCodeInput, z: number, H: number, W: number, limitState: 'strength' | 'service' = 'strength') {
  const province = THAI_PROVINCES.find((item) => item.name === input.province) ?? THAI_PROVINCES.find((item) => item.name === 'กรุงเทพมหานคร')!;
  const Iw = limitState === 'service' ? 0.75 : DPT_IMPORTANCE[input.importanceCategory];
  const rho = input.airDensity ?? 1.25;
  // DPT 1311-50 2.3.2: V=V50 at service and V=TF·V50 at strength; q=1/2 rho V².
  const speed = province.V50 * (limitState === 'service' ? 1 : province.TF);
  const q = 0.5 * rho * speed ** 2 / 1000;
  const period = Math.max(0, input.naturalPeriod ?? 0);
  const dynamic = input.method === 'dynamic';
  const terrain = input.terrain === 'A' || input.terrain === 'C' ? input.terrain : 'B';
  const detailed = dynamic ? dptDynamicGustFactor({ H, W, referenceSpeed: speed, terrain, period, dampingRatio: input.dampingRatio }) : undefined;
  const Cg = detailed?.Cg ?? 2;
  const Ce = dynamic ? dptDetailedCe(Math.max(z, 0.1), terrain) : windCe(Math.max(z, 0.1), terrain === 'A' ? 'A' : 'B');
  const CeLee = dynamic ? dptDetailedCe(H / 2, terrain) : windCe(H / 2, terrain === 'A' ? 'A' : 'B');
  return { speed, q, Iw, Cg, Ce, dynamic: detailed, windward: Iw * q * Ce * Cg * 0.8, leeward: Iw * q * CeLee * Cg * -0.5,
    internal: 0,
    source: dynamic ? 'มยผ. 1311-50 บทที่ 3 · วิธีอย่างละเอียด/พลศาสตร์ สมการ (3-1)–(3-11)' : 'มยผ. 1311-50 บทที่ 2 · วิธีอย่างง่าย: CpCg ด้านรับลม +1.6, ด้านอับลม −1.0' };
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
  return { speed: V, q, Iw: 1, Cg: 1, Ce: Kz, dynamic: undefined, windward: q * 0.8, leeward: q * -0.5,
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

export interface WindPatternFactors {
  primary: number;
  perpendicular: number;
  torsionSign: -1 | 0 | 1;
  eccentricityRatio: 0 | 0.15;
  source: string;
}

/** DPT 1311-50 Fig. 2.2: 0.563 = 0.75×0.75; e = ±0.15B. ASCE Ch.27 uses the matching four directional cases. */
export function windPatternFactors(pattern: WindLoadPattern = 'A'): WindPatternFactors {
  if (pattern === 'A') return { primary: 1, perpendicular: 0, torsionSign: 0, eccentricityRatio: 0, source: 'Case A/1 · 100% principal wind' };
  if (pattern === 'B+' || pattern === 'B-') return { primary: 0.75, perpendicular: 0, torsionSign: pattern === 'B+' ? 1 : -1, eccentricityRatio: 0.15, source: 'Case B/2 · 75% principal wind + ±15% eccentricity torsion' };
  if (pattern === 'C') return { primary: 0.75, perpendicular: 0.75, torsionSign: 0, eccentricityRatio: 0, source: 'Case C/3 · 75% simultaneous orthogonal winds' };
  return { primary: 0.5625, perpendicular: 0.5625, torsionSign: pattern === 'D+' ? 1 : -1, eccentricityRatio: 0.15, source: 'Case D/4 · 56.25% simultaneous orthogonal winds + ±15% torsion' };
}

/** Calculate code design pressures, face zones, and story actions for any 15° direction. */
export function calculateWindCode(model: Model, raw: WindCodeInput): WindCodeResult {
  const geometry = windEngineGeometry(model);
  if (!geometry) throw new Error('Wind Engine ต้องมีกรอบอาคารและระดับชั้นอย่างน้อยสองระดับ');
  const input = { ...raw, angle: normalizeWindAngle(raw.angle) };
  if (input.code === 'DPT-1311-50' && !['static', 'dynamic'].includes(input.method)) throw new Error('วิธีที่เลือกไม่ตรงกับ มยผ. 1311-50');
  if (input.code === 'ASCE7-22' && !['directional', 'envelope', 'components-cladding'].includes(input.method)) throw new Error('วิธีที่เลือกไม่ตรงกับ ASCE 7-22');
  if (input.method === 'dynamic' && !(input.naturalPeriod && input.naturalPeriod > 0)) throw new Error('วิธีพลศาสตร์ต้องใช้คาบธรรมชาติจาก Modal analysis');
  if (input.code === 'DPT-1311-50' && input.method === 'static' && input.terrain === 'C') throw new Error('ภูมิประเทศแบบ C ใช้กับวิธีอย่างละเอียด/พลศาสตร์ตาม มยผ. 1311-50 บทที่ 3');
  if (input.code === 'DPT-1311-50' && input.terrain === 'D') throw new Error('มยผ. 1311-50 รองรับภูมิประเทศ A/B สำหรับวิธีอย่างง่าย และ A/B/C สำหรับวิธีอย่างละเอียด');
  const theta = input.angle * Math.PI / 180, dx = Math.cos(theta), dy = Math.sin(theta);
  const px = -dy, py = dx;
  const activePattern: WindLoadPattern = input.loadPattern ?? (input.method === 'envelope' ? 'B+' : 'A');
  const factors = windPatternFactors(activePattern);
  const Lx = geometry.maxX - geometry.minX, Ly = geometry.maxY - geometry.minY;
  const base = geometry.floors[0].z, top = geometry.floors.at(-1)!.z, H = top - base;
  const breadth = Math.abs(dx) * Ly + Math.abs(dy) * Lx;
  const perpendicularBreadth = Math.abs(px) * Ly + Math.abs(py) * Lx;
  const plugin = (z: number) => input.code === 'DPT-1311-50' ? dptPlugin(input, z, H, breadth) : ascePlugin(input, z);
  const topCode = plugin(top);
  const chapter4 = input.code === 'DPT-1311-50' && input.method === 'dynamic' ? dptChapter4Response({
    H, width: breadth, depth: perpendicularBreadth, topSpeed: topCode.speed, qH: topCode.q, Iw: topCode.Iw, Cg: topCode.Cg,
    stories: geometry.floors.slice(1).map((floor, index) => ({ z: floor.z - base, area: breadth * (floor.z - geometry.floors[index].z) })),
    acrossWindPeriod: input.acrossWindPeriod, torsionalPeriod: input.torsionalPeriod,
    betaW: input.acrossWindDampingRatio, betaT: input.torsionalDampingRatio, buildingMassDensity: input.buildingMassDensity,
    combination: input.chapter4Combination, allowRcFrequencyEstimate: model.materials.some((material) => material.fc != null),
  }) : undefined;
  const stories: WindStoryResult[] = geometry.floors.slice(1).map((floor, index) => {
    const bottom = geometry.floors[index].z;
    const tributaryHeight = floor.z - bottom;
    const code = plugin(floor.z);
    const pressure = code.windward - code.leeward;
    const projectedArea = breadth * tributaryHeight;
    const primary = pressure * projectedArea;
    const secondary = pressure * perpendicularBreadth * tributaryHeight;
    const c4 = chapter4?.applicable ? chapter4.stories[index] : undefined;
    const alongFactor = c4 ? chapter4!.alongWindFactor : factors.primary;
    const acrossForce = c4 ? chapter4!.acrossWindFactor * c4.acrossWindForce * (input.acrossWindSign ?? 1) : factors.perpendicular * secondary;
    const force: [number, number, number] = [
      alongFactor * primary * dx + acrossForce * px,
      alongFactor * primary * dy + acrossForce * py,
      0,
    ];
    const torsionBase = factors.primary * primary * 0.15 * breadth + factors.perpendicular * secondary * 0.15 * perpendicularBreadth;
    const torsion = c4 ? chapter4!.torsionFactor * c4.torsionalMoment * (input.torsionSign ?? 1) : factors.torsionSign * torsionBase;
    const receivers = model.nodes.filter((node) => Math.abs(node.z - floor.z) < 1e-5).map((node) => node.id);
    return { story: floor.story, z: floor.z, bottom, tributaryHeight, pressure, projectedArea, force, torsion, receivers };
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
    { title: 'Input', equation: input.code === 'DPT-1311-50' ? 'Vstrength = TF·V₅₀' : 'V = basic wind speed', substitution: input.code === 'DPT-1311-50' ? `${province?.name ?? 'กรุงเทพมหานคร'} · กลุ่ม ${province?.zone ?? '1'} · ${province?.TF ?? 1} × ${province?.V50 ?? 25}` : `V = ${topCode.speed.toFixed(1)} m/s · Exposure ${input.terrain}`, result: `V = ${topCode.speed.toFixed(1)} m/s` },
    { title: 'Velocity pressure', equation: input.code === 'DPT-1311-50' ? 'q = ½ρ(TF·V₅₀)²' : 'qz = 0.613KzKztKdKeV²', substitution: input.code === 'DPT-1311-50' ? `½ × ${(input.airDensity ?? 1.25).toFixed(3)} × ${topCode.speed.toFixed(1)}²` : `0.613 × ${topCode.Ce.toFixed(3)} × ${(input.Kzt ?? 1).toFixed(2)} × ${input.method === 'components-cladding' ? '1.00' : '0.85'} × ${(input.Ke ?? 1).toFixed(2)} × ${topCode.speed.toFixed(1)}²`, result: `q = ${topCode.q.toFixed(3)} kPa` },
    { title: 'Design pressure', equation: input.code === 'DPT-1311-50' ? 'p = Iw·q·Ce·Cg·Cp' : 'p = qz·GCp − qi·GCpi', substitution: input.code === 'DPT-1311-50' ? `${topCode.Iw.toFixed(2)} × ${topCode.q.toFixed(3)} × ${topCode.Ce.toFixed(3)} × ${topCode.Cg.toFixed(3)} × Cp` : `${topCode.q.toFixed(3)} × Cp (external-pressure envelope)`, result: `p(windward) = ${topCode.windward.toFixed(3)} kPa · p(leeward) = ${topCode.leeward.toFixed(3)} kPa` },
    { title: 'Story force', equation: 'Fᵢ = (pwindward − pleeward)·Aprojected,i', substitution: `${stories.length} story bands · breadth ${breadth.toFixed(2)} m · direction ${input.angle}°`, result: `ΣF = ${stories.reduce((sum, row) => sum + Math.hypot(row.force[0], row.force[1]), 0).toFixed(2)} kN · Σ|MT| = ${stories.reduce((sum, row) => sum + Math.abs(row.torsion), 0).toFixed(2)} kN·m` },
  ];
  if (raw.loadPattern || input.method === 'envelope') steps.splice(3, 0, {
    title: 'Directional/torsion pattern', equation: factors.source,
    substitution: `primary ${factors.primary.toFixed(4)} · perpendicular ${factors.perpendicular.toFixed(4)} · e ${factors.eccentricityRatio.toFixed(2)}B · sign ${factors.torsionSign}`,
    result: `pattern ${activePattern}`,
  });
  if (topCode.dynamic) steps.splice(2, 0, {
    title: 'Dynamic gust factor', equation: 'Cg = 1 + gp·(σ/μ);  σ/μ = √[(K/CeH)(B+sF/βD)]',
    substitution: `K ${topCode.dynamic.K.toFixed(2)} · CeH ${topCode.dynamic.CeH.toFixed(3)} · B ${topCode.dynamic.B.toFixed(3)} · s ${topCode.dynamic.s.toFixed(3)} · F ${topCode.dynamic.F.toFixed(3)} · βD ${topCode.dynamic.beta.toFixed(3)} · gp ${topCode.dynamic.peakFactor.toFixed(3)}`,
    result: `Cg = ${topCode.dynamic.Cg.toFixed(3)}`,
  });
  if (chapter4?.applicable) steps.splice(3, 0, {
    title: 'Across-wind + torsional resonance',
    equation: "Eqs. (4-1)–(4-21); CL′, FL, RL, CT′, FT, RT; Clause 4.5 combination",
    substitution: `D/W ${chapter4.depthToWidth.toFixed(3)} · nW ${chapter4.nW.toFixed(4)} Hz · nT ${chapter4.nT.toFixed(4)} Hz · FL ${chapter4.FL.toFixed(5)} · FT ${chapter4.FT.toFixed(5)}`,
    result: `case ${chapter4.combination.toUpperCase()} · along ${chapter4.alongWindFactor.toFixed(3)} · across ${chapter4.acrossWindFactor.toFixed(1)} · torsion ${chapter4.torsionFactor.toFixed(1)}${chapter4.topAcrossWindAcceleration == null ? '' : ` · aw,top ${chapter4.topAcrossWindAcceleration.toFixed(4)} m/s²`}`,
  });
  let serviceability: WindCodeResult['serviceability'];
  if (input.code === 'DPT-1311-50') {
    const service = dptPlugin(input, top, H, breadth, 'service');
    const strengthCoefficient = topCode.Iw * topCode.q * topCode.Cg;
    const serviceCoefficient = service.Iw * service.q * service.Cg;
    const clause24Applicable = H > 80 || H > 3 * breadth;
    serviceability = { importanceFactor: 0.75, referenceSpeed: service.speed, referencePressure: service.q, gustFactor: service.Cg,
      loadScale: serviceCoefficient / strengthCoefficient, deflectionLimit: H / 500,
      clause24Applicable, accelerationLimit: input.occupancy === 'residential' ? 0.15 : 0.25,
      source: `มยผ. 1311-50 ข้อ 3.7 · H/500 ที่ Iw=0.75${clause24Applicable ? ' · กฎกระทรวง พ.ศ. 2567 ข้อ 24 ใช้กับอาคารสูง/ชะลูดนี้' : ' · ข้อ 24 ไม่เข้าเกณฑ์ H>80 ม. หรือ H>3W'}` };
    if (chapter4?.applicable && input.buildingMassDensity) {
      const serviceChapter4 = dptChapter4Response({ H, width: breadth, depth: perpendicularBreadth, topSpeed: service.speed, qH: service.q, Iw: 0.75, Cg: service.Cg,
        stories: geometry.floors.slice(1).map((floor, index) => ({ z: floor.z - base, area: breadth * (floor.z - geometry.floors[index].z) })),
        acrossWindPeriod: input.acrossWindPeriod, torsionalPeriod: input.torsionalPeriod, betaW: input.acrossWindDampingRatio,
        betaT: input.torsionalDampingRatio, buildingMassDensity: input.buildingMassDensity, combination: input.chapter4Combination,
        allowRcFrequencyEstimate: model.materials.some((material) => material.fc != null) });
      chapter4.topAcrossWindAcceleration = serviceChapter4.topAcrossWindAcceleration;
    }
  }
  const warnings: string[] = ['แรงออกแบบมาจากมาตรฐานที่เลือก; ผล CFD ใช้เพื่ออ้างอิง/ตรวจสอบเท่านั้น'];
  if (input.code === 'ASCE7-22') warnings.push('ตรวจสอบ basic wind speed, exposure, enclosure classification, topography และ GCpi กับตำแหน่งโครงการจริงก่อนออกแบบ');
  if (input.method === 'components-cladding') warnings.push('C&C แสดงแรงดันโซนผิว; การถ่ายแรงทั้งอาคารยังใช้ผลรวม MWFRS ที่ระดับชั้น');
  if (input.code === 'DPT-1311-50' && input.method === 'dynamic' && input.dampingRatio == null) warnings.push('วิธีพลศาสตร์ใช้ βD = 0.010 เป็นค่าเริ่มต้น; ยืนยันจากอาคารลักษณะใกล้เคียงตามข้อ 3.5');
  if (input.code === 'DPT-1311-50') warnings.push(chapter4?.applicable
    ? `ใช้การรวมบท 4.5 กรณี ${chapter4.combination.toUpperCase()} พร้อม CT′, FT, nW และ nT; สร้างเครื่องหมาย across-wind/torsion ทั้งบวกและลบเพื่อทำ envelope`
    : `การรวมผลใช้ ${factors.source} ตาม มยผ. 1311-50 ข้อ 2.8/รูป 2.2${chapter4?.reason ? ` · บท 4 ไม่ใช้: ${chapter4.reason}` : ''}`);
  warnings.push(...(chapter4?.warnings ?? []));
  const caseId = windEngineCaseId(input.angle, input.loadPattern);
  return { caseId, input, geometry, referenceSpeed: topCode.speed, referencePressure: topCode.q, gustFactor: topCode.Cg, surfaces, stories, steps, warnings,
    dynamic: topCode.dynamic, chapter4, serviceability, designBasis: 'code' };
}

/** Linear-elastic H/500 serviceability check using the saved strength wind case scaled to DPT Iw=0.75 and service speed V50. */
export function checkWindServiceDeflection(model: Model, result: WindCodeResult, analysis: AnalysisResult): WindDeflectionCheck | undefined {
  const service = result.serviceability, loadResult = analysis.cases[result.caseId];
  if (!service || !loadResult) return;
  const theta = result.input.angle * Math.PI / 180, dx = Math.cos(theta), dy = Math.sin(theta);
  const top = result.geometry.floors.at(-1)?.z;
  if (top == null) return;
  let topDeflectionStrength = 0;
  model.nodes.forEach((node, index) => {
    if (Math.abs(node.z - top) > 1e-5) return;
    const projected = loadResult.disp[index * 6] * dx + loadResult.disp[index * 6 + 1] * dy;
    topDeflectionStrength = Math.max(topDeflectionStrength, Math.abs(projected));
  });
  const topDeflectionService = topDeflectionStrength * service.loadScale;
  const ratio = topDeflectionService / service.deflectionLimit;
  return { caseId: result.caseId, topDeflectionStrength, topDeflectionService, limit: service.deflectionLimit,
    ratio, passed: ratio <= 1 + 1e-9, importanceFactor: 0.75 };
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
