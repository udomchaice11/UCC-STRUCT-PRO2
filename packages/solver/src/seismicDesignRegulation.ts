import { SEISMIC_SYSTEMS, type SeismicSystem } from './thai';

export type SeismicImportanceCategory = 'I' | 'II' | 'III' | 'IV';
export type SeismicDesignCategory = 'ก' | 'ข' | 'ค' | 'ง';

const rank: Record<SeismicDesignCategory, number> = { ก: 0, ข: 1, ค: 2, ง: 3 };
const severe = (a: SeismicDesignCategory, b: SeismicDesignCategory) => rank[a] >= rank[b] ? a : b;

function categoryFrom(value: number, thresholds: [number, number, number], importance: SeismicImportanceCategory): SeismicDesignCategory {
  if (value < thresholds[0]) return 'ก';
  if (value < thresholds[1]) return importance === 'IV' ? 'ค' : 'ข';
  if (value < thresholds[2]) return importance === 'IV' ? 'ง' : 'ค';
  return 'ง';
}

/** Tables 1–2, including the T<0.8Ts and Bangkok-basin T=0.5 s exceptions stated below the tables. */
export function seismicDesignCategory(input: { SDS: number; SD1: number; importance: SeismicImportanceCategory; T?: number; Ts?: number; bangkokBasin?: boolean }) {
  const bySDS = categoryFrom(input.SDS, [0.167, 0.33, 0.50], input.importance);
  const bySD1 = categoryFrom(input.SD1, [0.067, 0.133, 0.20], input.importance);
  const useSdsOnly = input.bangkokBasin ? input.T !== undefined && input.T <= 0.5
    : input.T !== undefined && input.Ts !== undefined && input.T < 0.8 * input.Ts;
  return { category: useSdsOnly ? bySDS : severe(bySDS, bySD1), bySDS, bySD1, controlling: useSdsOnly ? 'SDS' as const : rank[bySDS] >= rank[bySD1] ? 'SDS' as const : 'SD1' as const };
}

/** Clauses 9–11 screening for equivalent-static analysis. */
export function equivalentStaticPermitted(input: { category: SeismicDesignCategory; height: number; stories: number; importance: SeismicImportanceCategory; regular: boolean; bangkokBasin: boolean; T: number; Ts: number }) {
  if (input.category === 'ก') return { permitted: true, reason: 'ประเภท ก ใช้แรงขั้นต่ำ/รายละเอียดตามประกาศ' };
  if (input.category === 'ข' || input.category === 'ค') return { permitted: true, reason: 'ข้อ 11 อนุญาตวิธีแรงสถิตเทียบเท่าสำหรับประเภท ข และ ค' };
  const lowRise = input.stories <= 3 && (input.importance === 'I' || input.importance === 'II');
  const short = input.height <= 10;
  const regularOutsideBasin = !input.bangkokBasin && input.regular && input.T < 3.5 * input.Ts;
  const permitted = lowRise || short || regularOutsideBasin;
  return { permitted, reason: permitted ? 'ประเภท ง เข้าเงื่อนไขยกเว้นข้อ 11' : 'ประเภท ง ต้องใช้ response spectrum หรือ time history ตามข้อ 9–11' };
}

/** Clause 12: five E combinations and five Ω0E combinations; each row is evaluated for ± seismic sign. */
export function seismicLoadCombinations(system: SeismicSystem, overstrength = false) {
  const omega = overstrength ? SEISMIC_SYSTEMS[system].Omega0 : 1;
  const label = overstrength ? 'Ω0E' : 'E';
  const rows = [
    { method: 'strength', D: 1.05, L: 1.275, E: omega, equation: `0.75(1.4D+1.7L) ± ${label}` },
    { method: 'strength', D: 0.9, L: 0, E: omega, equation: `0.9D ± ${label}` },
    { method: 'asd', D: 1, L: 0, E: 0.7 * omega, equation: `1.0D ± 0.7${label}` },
    { method: 'asd', D: 1, L: 0.75, E: 0.525 * omega, equation: `1.0D + 0.75L ± 0.525${label}` },
    { method: 'asd', D: 0.6, L: 0, E: 0.7 * omega, equation: `0.6D ± 0.7${label}` },
  ] as const;
  return rows.flatMap((row) => ([1, -1] as const).map((sign) => ({ ...row, E: row.E * sign, sign, omega })));
}

export const SEISMIC_IMPORTANCE_FACTORS: Record<SeismicImportanceCategory, number> = { I: 1, II: 1, III: 1.25, IV: 1.5 };
export const SEISMIC_IRREGULARITY_LIMITS = {
  torsionalIrregularity: 1.2,
  extremeTorsionalIrregularity: 1.4,
  softStory: 0.70,
  extremeSoftStory: 0.60,
} as const;

/** Clause 20 minimum partition allowance in effective seismic weight. */
export const MIN_PARTITION_SEISMIC_WEIGHT_KPA = 0.48;

/** Figure 2 column confinement and longitudinal-steel checks. Dimensions are in metres. */
export function seismicColumnDetailing(input: { db: number; dh: number; c1: number; c2: number; storyHeight: number; tieSpacing: number; confinementLength: number; As: number; Ag: number }) {
  const s0 = Math.min(8 * input.db, 24 * input.dh, input.c2 / 2, 0.30);
  const l0 = Math.max(input.storyHeight / 6, input.c1, 0.50);
  const ratio = input.Ag > 0 ? input.As / input.Ag : Infinity;
  return { s0, l0, steelRatio: ratio, spacingPassed: input.tieSpacing <= s0, lengthPassed: input.confinementLength >= l0,
    steelRatioPassed: ratio >= 0.01 && ratio <= 0.06 };
}