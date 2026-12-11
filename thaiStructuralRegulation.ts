/** Ministerial Announcement on structural design and material properties, B.E. 2567 (30 Aug 2024). */

export const STRUCTURAL_MATERIAL_UNIT_WEIGHTS = {
  reinforcedConcrete: 23.5,
  structuralSteel: 77.0,
} as const;

export type DeflectionMember = 'roof-plastered' | 'roof-unplastered' | 'roof-no-ceiling' | 'floor' | 'beam';
export type DeflectionEffect = 'live' | 'wind' | 'dead-live';

/** Clause 8, Table 1. Returns the L/divisor limit; multiply L by 2 for a cantilever before applying it. */
export function allowableDeflectionDivisor(member: DeflectionMember, effect: DeflectionEffect): number | undefined {
  const table: Record<DeflectionMember, Partial<Record<DeflectionEffect, number>>> = {
    'roof-plastered': { live: 360, wind: 360, 'dead-live': 240 },
    'roof-unplastered': { live: 240, wind: 240, 'dead-live': 180 },
    'roof-no-ceiling': { live: 180, wind: 180, 'dead-live': 120 },
    floor: { live: 360, 'dead-live': 240 },
    beam: { live: 360, 'dead-live': 240 },
  };
  return table[member][effect];
}

export function allowableDeflection(span: number, member: DeflectionMember, effect: DeflectionEffect, cantilever = false) {
  const divisor = allowableDeflectionDivisor(member, effect);
  if (!divisor || !(span > 0)) return undefined;
  return (span * (cantilever ? 2 : 1)) / divisor;
}

export type LiveLoadOccupancy = 'general' | 'hotel' | 'assembly' | 'library' | 'museum' | 'archive' | 'factory' | 'school' | 'hospital' | 'parking' | 'high-load';

/** Clause 19, Table 5: reduction by tributary area. */
export function liveLoadAreaReduction(area: number): number {
  if (!(area > 50)) return 0;
  if (area <= 100) return 0.05;
  if (area <= 150) return 0.10;
  if (area <= 200) return 0.15;
  if (area <= 250) return 0.20;
  return 0.25;
}

/** Clause 20: occupancies and live loads above 5.00 kN/m² may not use clauses 18–19 reductions. */
export function mayReduceLiveLoad(occupancy: LiveLoadOccupancy, unreducedKpa: number): boolean {
  return occupancy === 'general' && unreducedKpa <= 5.0;
}

/** Clauses 18–20 prohibit combining floor-count and tributary-area reductions. */
export function governingLiveLoadReduction(input: { floorReduction: number; area: number; occupancy: LiveLoadOccupancy; unreducedKpa: number }) {
  if (!mayReduceLiveLoad(input.occupancy, input.unreducedKpa)) return { reduction: 0, method: 'not-permitted' as const };
  const areaReduction = liveLoadAreaReduction(input.area);
  return input.floorReduction >= areaReduction
    ? { reduction: Math.min(0.5, Math.max(0, input.floorReduction)), method: 'floors' as const }
    : { reduction: areaReduction, method: 'area' as const };
}

export interface SimplifiedWindInput {
  height: number;
  narrowWidth: number;
  terrain: 'urban' | 'open';
  publicArea?: number;
  importance?: 'low' | 'normal' | 'high' | 'very-high';
}

/** Clause 22 and Table 7. This method is only for rectangular buildings H≤40 m and H≤3B. */
export function simplifiedWindCheck(input: SimplifiedWindInput) {
  const eligible = input.height > 0 && input.narrowWidth > 0 && input.height <= 40 && input.height <= 3 * input.narrowWidth;
  const base = input.terrain === 'urban'
    ? input.height <= 10 ? 0.6 : input.height <= 20 ? 0.8 : 1.2
    : input.height <= 10 ? 1.0 : input.height <= 20 ? 1.2 : 1.6;
  const increase = (input.publicArea ?? 0) >= 1000 || input.importance === 'high' || input.importance === 'very-high' ? 1.15 : 1;
  return { eligible, pressure: eligible ? base * increase : undefined, basePressure: base, importanceMultiplier: increase,
    reason: eligible ? undefined : input.height > 40 ? 'สูงเกิน 40 ม.' : input.height > 3 * input.narrowWidth ? 'สูงเกิน 3 เท่าของด้านแคบ' : 'ข้อมูลรูปทรงไม่ครบ' };
}

/** Clause 23 minimum wind-tunnel envelopes. */
export function windTunnelMinimum(referenceSpeed: number, clause22Force: number) {
  return { minimumReferenceSpeed: 0.85 * referenceSpeed, minimumPrincipalForce: 0.80 * clause22Force,
    minimumMainSystemFraction: 0.50, minimumCladdingFraction: 0.65, maximumTerrain: 'B' as const };
}

/** Clause 24 applicability and serviceability limits for tall/slender buildings. */
export function tallBuildingWindCheck(input: { height: number; effectiveWidth: number; occupancy: 'residential' | 'commercial'; topDeflection?: number; peakAcceleration?: number }) {
  const applicable = input.height > 80 || (input.effectiveWidth > 0 && input.height > 3 * input.effectiveWidth);
  const deflectionLimit = input.height / 500;
  const accelerationLimit = input.occupancy === 'residential' ? 0.15 : 0.25;
  return { applicable, deflectionLimit, accelerationLimit, deflectionPassed: input.topDeflection == null ? undefined : input.topDeflection <= deflectionLimit,
    accelerationPassed: input.peakAcceleration == null ? undefined : input.peakAcceleration <= accelerationLimit,
    deflectionImportance: 0.75 as const, accelerationImportance: 1 as const, accelerationReturnPeriodYears: 10 as const };
}

/** Clause 24 effective width W = ΣhiWi / Σhi. */
export function effectiveBuildingWidth(stories: { height: number; width: number }[]) {
  const denominator = stories.reduce((sum, story) => sum + story.height, 0);
  return denominator > 0 ? stories.reduce((sum, story) => sum + story.height * story.width, 0) / denominator : 0;
}