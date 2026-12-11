// Thai loading rules: live loads and wind pressures of the Ministerial Announcement on structural design B.E. 2567 (2024),
// wind per DPT 1311-50, and equivalent static seismic forces per DPT 1301/1302-61.
// Units: kN, m, kPa. 1 kg/m² = 0.00980665 kPa.

const KG = 0.00980665;

export interface LiveLoadItem { id: string; group: string; name: string; kg: number }

/** Minimum live loads, Ministerial Announcement B.E. 2567 clause 12 (kg/m²). */
export const LIVE_LOADS: LiveLoadItem[] = [
  { id: 'res-room', group: 'ที่อยู่อาศัย', name: 'บ้าน ห้องพัก ห้องนอน', kg: 200 },
  { id: 'res-hall', group: 'ที่อยู่อาศัย', name: 'โรงแรม อาคารชุด หอพัก: โถง บันได ทางเดิน', kg: 400 },
  { id: 'res-service', group: 'ที่อยู่อาศัย', name: 'โรงแรม อาคารชุด: ห้องอาหาร ครัว ซักรีด สโมสร', kg: 400 },
  { id: 'office', group: 'สำนักงาน พาณิชย์', name: 'สำนักงาน', kg: 250 },
  { id: 'office-hall', group: 'สำนักงาน พาณิชย์', name: 'ธนาคาร สำนักงาน: โถง บันได ทางเดิน', kg: 300 },
  { id: 'retail', group: 'สำนักงาน พาณิชย์', name: 'พื้นที่ขายปลีก', kg: 400 },
  { id: 'wholesale', group: 'สำนักงาน พาณิชย์', name: 'พื้นที่ขายส่ง โถงพาณิชย์', kg: 500 },
  { id: 'shophouse', group: 'สำนักงาน พาณิชย์', name: 'ห้องแถว ตึกแถว ส่วนพาณิชย์', kg: 300 },
  { id: 'storage', group: 'สำนักงาน พาณิชย์', name: 'ห้องเก็บเอกสาร พัสดุ ห้องคอมพิวเตอร์หลัก', kg: 500 },
  { id: 'class', group: 'สถานศึกษา', name: 'ห้องเรียน', kg: 250 },
  { id: 'lecture', group: 'สถานศึกษา', name: 'ห้องเรียนรวม ห้องบรรยาย ห้องปฏิบัติการ', kg: 300 },
  { id: 'edu-hall', group: 'สถานศึกษา', name: 'โถง บันได ทางเดิน', kg: 400 },
  { id: 'hosp-private', group: 'โรงพยาบาล', name: 'ห้องคนไข้พิเศษ', kg: 200 },
  { id: 'hosp-ward', group: 'โรงพยาบาล', name: 'ห้องคนไข้รวม ห้องผ่าตัด ห้องเอกซเรย์', kg: 300 },
  { id: 'hosp-hall', group: 'โรงพยาบาล', name: 'โถง บันได ทางเดิน', kg: 400 },
  { id: 'assembly-fixed', group: 'ชุมนุมคน', name: 'ห้องประชุม หอประชุม ที่นั่งยึดตรึง', kg: 300 },
  { id: 'assembly', group: 'ชุมนุมคน', name: 'ห้องประชุม หอประชุม ที่นั่งไม่ยึดตรึง', kg: 400 },
  { id: 'assembly-hall', group: 'ชุมนุมคน', name: 'โถงชุมนุมคน บันได ทางเดิน เวที', kg: 550 },
  { id: 'library-read', group: 'ชุมนุมคน', name: 'ห้องอ่านหนังสือ', kg: 300 },
  { id: 'library-stack', group: 'ชุมนุมคน', name: 'ห้องเก็บหนังสือ', kg: 600 },
  { id: 'sport', group: 'กีฬา พิพิธภัณฑ์', name: 'โรงกีฬา พิพิธภัณฑ์ หอศิลป์ อัฒจันทร์', kg: 500 },
  { id: 'industry', group: 'อุตสาหกรรม', name: 'โรงงาน คลังสินค้า', kg: 500 },
  { id: 'park-car', group: 'อื่น ๆ', name: 'ที่จอดรถยนต์ไม่เกิน 7 ที่นั่ง จักรยานยนต์', kg: 300 },
  { id: 'park-truck', group: 'อื่น ๆ', name: 'ที่จอดรถบรรทุกเปล่า รถโดยสาร', kg: 800 },
  { id: 'fire-stair', group: 'อื่น ๆ', name: 'บันไดหนีไฟ', kg: 400 },
  { id: 'roof', group: 'หลังคา', name: 'หลังคา', kg: 50 },
  { id: 'canopy', group: 'หลังคา', name: 'กันสาด หลังคาคอนกรีต', kg: 100 },
  { id: 'roof-deck', group: 'หลังคา', name: 'ดาดฟ้า', kg: 200 },
];

export const kgToKpa = (kg: number) => kg * KG;

/**
 * Live-load reduction by number of supported floors, Ministerial Announcement B.E. 2567 clause 18, Table 4.
 * Pass 0 for roof/top floor, 1 for the floor immediately below, etc.  The top three floors are not reduced;
 * the fourth through seventh floors are reduced 10/20/30/40%, and the eighth and lower floors are capped at 50%.
 */
export function liveLoadReduction(floorsBelowRoof: number): number {
  return Math.round(Math.min(0.5, Math.max(0, Math.floor(floorsBelowRoof) - 2) * 0.1) * 10) / 10;
}

export type Terrain = 'urban' | 'open';

/** Minimum wind pressure of clause 22/Table 7 (buildings up to 40 m, height ≤ 3 × narrowest width), kPa. */
export function ministerialWind(z: number, terrain: Terrain, publicLarge = false): number {
  const t = terrain === 'urban' ? [0.6, 0.8, 1.2] : [1.0, 1.2, 1.6];
  const p = z <= 10 ? t[0] : z <= 20 ? t[1] : t[2];
  return p * (publicLarge ? 1.15 : 1);
}

export type WindZone = '1' | '2' | '3' | '4A' | '4B';
/** Reference wind speed V50 (m/s) and typhoon factor of DPT 1311-50 table 2.2. */
export const WIND_ZONES: Record<WindZone, { V50: number; TF: number; label: string }> = {
  '1': { V50: 25, TF: 1.0, label: 'กลุ่ม 1 · V50 25 m/s' },
  '2': { V50: 27, TF: 1.0, label: 'กลุ่ม 2 · V50 27 m/s' },
  '3': { V50: 29, TF: 1.0, label: 'กลุ่ม 3 · V50 29 m/s' },
  '4A': { V50: 25, TF: 1.2, label: 'กลุ่ม 4A · V50 25 m/s · TF 1.2' },
  '4B': { V50: 25, TF: 1.08, label: 'กลุ่ม 4B · V50 25 m/s · TF 1.08' },
};

export interface Dpt1311Input { zone: WindZone; exposure: 'A' | 'B'; Iw: number }

/** Exposure factor Ce of DPT 1311-50 (A: open terrain, B: suburban / urban). */
export function windCe(z: number, exposure: 'A' | 'B'): number {
  return exposure === 'A' ? Math.max(0.9, (z / 10) ** 0.2) : Math.max(0.7, 0.7 * (z / 12) ** 0.3);
}

/**
 * Static procedure of DPT 1311-50 for the main wind-force resisting system:
 * p = Iw q Ce Cg Cp, q = ½ρV50²·TF, Cg = 2.0, Cp = +0.8 windward (Ce at z) and −0.5 leeward (Ce at H/2).
 */
export function dpt1311Pressure(z: number, H: number, o: Dpt1311Input) {
  const zn = WIND_ZONES[o.zone];
  // DPT 1311-50 2.3.2: strength reference speed V = TF·V50 (TF is a speed factor, not a pressure factor).
  const q = (0.5 * 1.25 * (zn.V50 * zn.TF) ** 2) / 1000; // kPa
  const Cg = 2.0;
  const windward = o.Iw * q * windCe(Math.max(z, 0.1), o.exposure) * Cg * 0.8;
  const leeward = o.Iw * q * windCe(H / 2, o.exposure) * Cg * 0.5;
  return { q, windward, leeward, total: windward + leeward };
}

export type SiteClass = 'A' | 'B' | 'C' | 'D' | 'E';

const FA: Record<SiteClass, number[]> = { A: [0.8, 0.8, 0.8, 0.8, 0.8], B: [1, 1, 1, 1, 1], C: [1.2, 1.2, 1.1, 1.0, 1.0], D: [1.6, 1.4, 1.2, 1.1, 1.0], E: [2.5, 1.7, 1.2, 0.9, 0.9] };
const FV: Record<SiteClass, number[]> = { A: [0.8, 0.8, 0.8, 0.8, 0.8], B: [1, 1, 1, 1, 1], C: [1.7, 1.6, 1.5, 1.4, 1.3], D: [2.4, 2.0, 1.8, 1.6, 1.5], E: [3.5, 3.2, 2.8, 2.4, 2.4] };
const interp = (xs: number[], ys: number[], x: number) => {
  if (x <= xs[0]) return ys[0];
  for (let k = 1; k < xs.length; k++) if (x <= xs[k]) return ys[k - 1] + ((ys[k] - ys[k - 1]) * (x - xs[k - 1])) / (xs[k] - xs[k - 1]);
  return ys[ys.length - 1];
};

/** DPT 1301/1302-61 rev.1 Table 2.3-1. `categories` preserves the table's permitted SDC rows. */
export const SEISMIC_SYSTEMS = {
  'bearing-rc-ordinary-wall': { label: 'Bearing wall · กำแพง คสล. ธรรมดา', R: 4, Omega0: 2.5, Cd: 4, Ct: 0.02, categories: ['ข', 'ค'] },
  'bearing-rc-special-wall': { label: 'Bearing wall · กำแพง คสล. พิเศษ', R: 5, Omega0: 2.5, Cd: 5, Ct: 0.02, categories: ['ข', 'ค', 'ง'] },
  'bearing-precast-ordinary-wall': { label: 'Bearing wall · precast ธรรมดา', R: 3, Omega0: 2.5, Cd: 3, Ct: 0.02, categories: ['ข'] },
  'bearing-precast-intermediate-wall': { label: 'Bearing wall · precast เหนียวปานกลาง', R: 4, Omega0: 2.5, Cd: 4, Ct: 0.02, categories: ['ข', 'ค'] },
  'steel-ebf': { label: 'Building frame · EBF จุดต่อรับโมเมนต์', R: 8, Omega0: 2, Cd: 4, Ct: 0.03, categories: ['ข', 'ค', 'ง'] },
  'steel-ebf-nonmoment': { label: 'Building frame · EBF จุดต่อรับแรงเฉือน', R: 7, Omega0: 2, Cd: 4, Ct: 0.03, categories: ['ข', 'ค', 'ง'] },
  'steel-special-cbf': { label: 'Building frame · CBF เหล็กพิเศษ', R: 6, Omega0: 2, Cd: 5, Ct: 0.03, categories: ['ข', 'ค', 'ง'] },
  'steel-ordinary-cbf': { label: 'Building frame · CBF เหล็กธรรมดา', R: 3.5, Omega0: 2, Cd: 3.5, Ct: 0.03, categories: ['ข', 'ค'] },
  'rc-special-wall': { label: 'Building frame · กำแพง คสล. พิเศษ', R: 6, Omega0: 2.5, Cd: 5, Ct: 0.02, categories: ['ข', 'ค', 'ง'] },
  'rc-ordinary-wall': { label: 'Building frame · กำแพง คสล. ธรรมดา', R: 5, Omega0: 2.5, Cd: 4.5, Ct: 0.02, categories: ['ข', 'ค'] },
  'precast-ordinary-wall': { label: 'Building frame · precast wall ธรรมดา', R: 4, Omega0: 2.5, Cd: 4, Ct: 0.02, categories: ['ข'] },
  'precast-intermediate-wall': { label: 'Building frame · precast wall เหนียวปานกลาง', R: 5, Omega0: 2.5, Cd: 4.5, Ct: 0.02, categories: ['ข', 'ค'] },
  'steel-smf': { label: 'Moment frame · เหล็กพิเศษ', R: 8, Omega0: 3, Cd: 5.5, Ct: 0.03, categories: ['ข', 'ค', 'ง'] },
  'steel-special-truss-mf': { label: 'Moment frame · โครงถักรับโมเมนต์พิเศษ', R: 7, Omega0: 3, Cd: 5.5, Ct: 0.03, categories: ['ข', 'ค', 'ง'] },
  'steel-imf': { label: 'Moment frame · เหล็กเหนียวปานกลาง', R: 4.5, Omega0: 3, Cd: 4, Ct: 0.03, categories: ['ข', 'ค'] },
  'steel-omf': { label: 'Moment frame · เหล็กธรรมดา', R: 3.5, Omega0: 3, Cd: 3, Ct: 0.03, categories: ['ข', 'ค'] },
  'rc-smf': { label: 'Moment frame · คสล. พิเศษ', R: 8, Omega0: 3, Cd: 5.5, Ct: 0.02, categories: ['ข', 'ค', 'ง'] },
  'rc-imf': { label: 'Moment frame · คสล. เหนียวปานกลาง', R: 5, Omega0: 3, Cd: 4.5, Ct: 0.02, categories: ['ข', 'ค'] },
  'rc-omf': { label: 'Moment frame · คสล. ธรรมดา', R: 3, Omega0: 3, Cd: 2.5, Ct: 0.02, categories: ['ข'] },
  'dual-ductile-special-cbf': { label: 'Dual ductile frame + special steel CBF', R: 7, Omega0: 2.5, Cd: 5.5, Ct: 0.03, categories: ['ข', 'ค', 'ง'] },
  'dual-ductile-ebf': { label: 'Dual ductile frame + steel EBF', R: 8, Omega0: 2.5, Cd: 4, Ct: 0.03, categories: ['ข', 'ค', 'ง'] },
  'dual-ductile-special-wall': { label: 'Dual ductile frame + กำแพง คสล. พิเศษ', R: 7, Omega0: 2.5, Cd: 5.5, Ct: 0.02, categories: ['ข', 'ค', 'ง'] },
  'dual-ductile-ordinary-wall': { label: 'Dual ductile frame + กำแพง คสล. ธรรมดา', R: 6, Omega0: 2.5, Cd: 5, Ct: 0.02, categories: ['ข', 'ค'] },
  'dual-intermediate-special-cbf': { label: 'Dual intermediate frame + special steel CBF', R: 6, Omega0: 2.5, Cd: 5, Ct: 0.03, categories: ['ข', 'ค'] },
  'dual-intermediate-special-wall': { label: 'Dual intermediate frame + กำแพง คสล. พิเศษ', R: 6.5, Omega0: 2.5, Cd: 5, Ct: 0.02, categories: ['ข', 'ค', 'ง'] },
  'dual-intermediate-ordinary-wall': { label: 'Dual intermediate frame + กำแพง คสล. ธรรมดา', R: 5.5, Omega0: 2.5, Cd: 4.5, Ct: 0.02, categories: ['ข', 'ค'] },
  'wall-frame-interactive': { label: 'Shear wall-frame interactive system', R: 4.5, Omega0: 2.5, Cd: 4, Ct: 0.02, categories: ['ข'] },
  'steel-not-detailed': { label: 'ระบบเหล็กไม่ให้รายละเอียดรับแผ่นดินไหว', R: 3, Omega0: 3, Cd: 3, Ct: 0.03, categories: ['ข', 'ค'] },
} as const;
export type SeismicSystem = keyof typeof SEISMIC_SYSTEMS;
export type BangkokBasinZone = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
export type GazetteBasinZone = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type BasinSpectrumStandard = 'DPT-1301/1302-61-10-zone' | 'MOI-2564-7-zone';
export type SeismicDamping = 2.5 | 5;

/** Locations explicitly assigned to the seven Bangkok-basin zones in Annex B of the B.E. 2564 announcement. */
export const GAZETTE_BASIN_LOCATIONS: { province: string; district?: string; zone: GazetteBasinZone }[] = [
  { province: 'เพชรบุรี', district: 'ชะอำ', zone: 1 },
  ...['ปากท่อ', 'วัดเพลง', 'เมืองราชบุรี'].map((district) => ({ province: 'ราชบุรี', district, zone: 1 as const })),
  ...['ดำเนินสะดวก', 'บางแพ'].map((district) => ({ province: 'ราชบุรี', district, zone: 2 as const })),
  ...['สามพราน', 'พุทธมณฑล', 'นครชัยศรี', 'ดอนตูม', 'บางเลน', 'เมืองนครปฐม'].map((district) => ({ province: 'นครปฐม', district, zone: 2 as const })),
  { province: 'สมุทรสาคร', zone: 3 }, { province: 'สมุทรสงคราม', zone: 3 },
  { province: 'นนทบุรี', zone: 4 },
  { province: 'กรุงเทพมหานคร', zone: 5 }, { province: 'สมุทรปราการ', zone: 5 },
  ...['ลาดบัวหลวง', 'บางไทร', 'บางปะอิน', 'วังน้อย', 'เสนา', 'อุทัย', 'ผักไห่', 'บางซ้าย', 'บางบาล', 'เมืองพระนครศรีอยุธยา']
    .map((district) => ({ province: 'พระนครศรีอยุธยา', district, zone: 6 as const })),
  ...['คลองหลวง', 'ธัญบุรี', 'เมืองปทุมธานี', 'ลาดหลุมแก้ว', 'ลำลูกกา', 'สามโคก', 'หนองเสือ']
    .map((district) => ({ province: 'ปทุมธานี', district, zone: 7 as const })),
];

/** Resolve an Annex-B seven-zone assignment. Whole-province rows do not require a district. */
export function gazetteBasinZone(province?: string, district?: string): GazetteBasinZone | undefined {
  return GAZETTE_BASIN_LOCATIONS.find((item) => item.province === province && (!item.district || item.district === district))?.zone;
}

// DPT 1301/1302-61 (first revision), equivalent static spectra, Tables 1.4-4 and 1.4-5.
const basinPeriods = [0.01, 0.2, 0.5, 1, 2, 3, 4, 5, 6];
const basinSpectra: Record<SeismicDamping, number[][]> = {
  2.5: [
    [0.451, 0.451, 0.451, 0.233, 0.110, 0.053, 0.042, 0.031, 0.029],
    [0.439, 0.439, 0.439, 0.249, 0.196, 0.108, 0.058, 0.038, 0.030],
    [0.320, 0.320, 0.320, 0.353, 0.217, 0.109, 0.064, 0.044, 0.034],
    [0.330, 0.330, 0.330, 0.264, 0.218, 0.100, 0.039, 0.029, 0.027],
    [0.220, 0.220, 0.220, 0.250, 0.223, 0.126, 0.067, 0.047, 0.038],
    [0.340, 0.340, 0.340, 0.198, 0.207, 0.093, 0.053, 0.040, 0.035],
    [0.291, 0.291, 0.291, 0.231, 0.177, 0.103, 0.064, 0.046, 0.040],
    [0.210, 0.210, 0.210, 0.097, 0.055, 0.033, 0.018, 0.012, 0.011],
    [0.269, 0.269, 0.269, 0.194, 0.144, 0.061, 0.026, 0.017, 0.013],
    [0.225, 0.225, 0.225, 0.059, 0.047, 0.031, 0.017, 0.012, 0.010],
  ],
  5: [
    [0.360, 0.360, 0.360, 0.181, 0.085, 0.041, 0.034, 0.024, 0.022],
    [0.352, 0.352, 0.352, 0.193, 0.151, 0.084, 0.047, 0.030, 0.024],
    [0.262, 0.262, 0.262, 0.265, 0.166, 0.085, 0.052, 0.035, 0.026],
    [0.287, 0.287, 0.287, 0.207, 0.163, 0.078, 0.032, 0.023, 0.020],
    [0.191, 0.191, 0.191, 0.199, 0.168, 0.094, 0.053, 0.037, 0.028],
    [0.272, 0.272, 0.272, 0.154, 0.150, 0.077, 0.042, 0.031, 0.026],
    [0.246, 0.246, 0.246, 0.181, 0.132, 0.084, 0.051, 0.036, 0.030],
    [0.162, 0.162, 0.162, 0.075, 0.041, 0.025, 0.015, 0.010, 0.008],
    [0.214, 0.214, 0.214, 0.156, 0.107, 0.048, 0.022, 0.014, 0.011],
    [0.179, 0.179, 0.179, 0.049, 0.035, 0.023, 0.014, 0.010, 0.008],
  ],
};

/** Spectral acceleration (g) from the Bangkok basin ordinates of มยผ. 1301/1302-61. */
export function bangkokBasinSa(period: number, zone: BangkokBasinZone, damping: SeismicDamping = 5): number {
  if (period < basinPeriods[0] - 1e-9 || period > basinPeriods[basinPeriods.length - 1] + 1e-9) return 0;
  return interp(basinPeriods, basinSpectra[damping][zone - 1], period);
}

export interface ThaiSeismicInput {
  /** Mapped spectral accelerations (g), or legacy regional SDS/SD1 overrides. */
  Ss: number;
  S1: number;
  site: SiteClass;
  Ie: number;
  system: SeismicSystem;
  sds?: number;
  sd1?: number;
  basinZone?: BangkokBasinZone;
  basinDamping?: SeismicDamping;
  /** Explicitly distinguishes the legally promulgated 7-zone annex from the 10-zone DPT standard. */
  basinStandard?: BasinSpectrumStandard;
}

/** Equivalent static coefficients of DPT 1301/1302-61 for a building of height H (m). */
export function thaiSeismic(inp: ThaiSeismicInput, H: number) {
  const sys = SEISMIC_SYSTEMS[inp.system];
  const Fa = interp([0.25, 0.5, 0.75, 1.0, 1.25], FA[inp.site], inp.Ss);
  const Fv = interp([0.1, 0.2, 0.3, 0.4, 0.5], FV[inp.site], inp.S1);
  if (inp.basinStandard === 'MOI-2564-7-zone' && inp.basinZone && inp.basinZone > 7) {
    throw new Error('ประกาศกระทรวงมหาดไทย พ.ศ. 2564 ใช้แอ่งกรุงเทพฯ 7 โซน; เลือกโซน 1–7 เท่านั้น');
  }
  const spectrum = inp.basinZone ? basinSpectra[inp.basinDamping === 2.5 ? 2.5 : 5][inp.basinZone - 1] : undefined;
  const SDS = spectrum?.[1] ?? inp.sds ?? (2 / 3) * Fa * inp.Ss;
  const SD1 = spectrum?.[3] ?? inp.sd1 ?? (2 / 3) * Fv * inp.S1;
  const T = sys.Ct * H;
  const Ts = SD1 > SDS ? 1 : SDS > 0 ? SD1 / SDS : 0;
  const tableOutOfRange = !!spectrum && (T < basinPeriods[0] - 1e-9 || T > basinPeriods[basinPeriods.length - 1] + 1e-9);
  const Sa = spectrum ? (tableOutOfRange ? 0 : interp(basinPeriods, spectrum, T))
    : T > Ts ? SD1 / T : SD1 > SDS ? interp([0.2, 1], [SDS, SD1], T) : SDS;
  const Cs = tableOutOfRange ? 0 : Math.max((Sa * inp.Ie) / sys.R, 0.01);
  const k = T <= 0.5 ? 1 : T >= 2.5 ? 2 : 1 + (T - 0.5) / 2;
  return { Fa, Fv, SDS, SD1, T, Ts, Sa, Cs, k, R: sys.R, Omega0: sys.Omega0, Cd: sys.Cd, Ie: inp.Ie,
    basinStandard: inp.basinStandard ?? (inp.basinZone ? 'DPT-1301/1302-61-10-zone' : undefined), tableOutOfRange };
}
