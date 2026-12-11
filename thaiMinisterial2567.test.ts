import { describe, expect, it } from 'vitest';
import {
  GAZETTE_BASIN_LOCATIONS, MIN_PARTITION_SEISMIC_WEIGHT_KPA, SEISMIC_IMPORTANCE_FACTORS,
  SEISMIC_IRREGULARITY_LIMITS, STRUCTURAL_MATERIAL_UNIT_WEIGHTS, allowableDeflection,
  defaultBuilding, effectiveBuildingWidth, equivalentStaticPermitted, gazetteBasinZone, generateBuilding, governingLiveLoadReduction,
  liveLoadAreaReduction, liveLoadReduction, seismicColumnDetailing, seismicDesignCategory,
  seismicLoadCombinations, simplifiedWindCheck, tallBuildingWindCheck, thaiSeismic, windTunnelMinimum,
} from '../src';

describe('ประกาศโครงสร้างอาคาร พ.ศ. 2567', () => {
  it('uses Table 1 deflection limits and doubles cantilever length', () => {
    expect(allowableDeflection(6, 'roof-plastered', 'live')).toBeCloseTo(6 / 360, 12);
    expect(allowableDeflection(2, 'floor', 'dead-live', true)).toBeCloseTo(4 / 240, 12);
  });

  it('uses Table 2 material unit weights', () => {
    expect(STRUCTURAL_MATERIAL_UNIT_WEIGHTS).toEqual({ reinforcedConcrete: 23.5, structuralSteel: 77 });
    expect(generateBuilding(defaultBuilding).materials[0].gamma).toBe(23.5);
  });

  it('implements clauses 18–20 without combining reduction methods', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(liveLoadReduction)).toEqual([0, 0, 0, 0.1, 0.2, 0.3, 0.4, 0.5]);
    expect(liveLoadAreaReduction(249)).toBe(0.20);
    expect(governingLiveLoadReduction({ floorReduction: 0.30, area: 300, occupancy: 'general', unreducedKpa: 4 })).toEqual({ reduction: 0.30, method: 'floors' });
    expect(governingLiveLoadReduction({ floorReduction: 0.50, area: 300, occupancy: 'hospital', unreducedKpa: 3 })).toEqual({ reduction: 0, method: 'not-permitted' });
    expect(governingLiveLoadReduction({ floorReduction: 0.50, area: 300, occupancy: 'general', unreducedKpa: 5.01 })).toEqual({ reduction: 0, method: 'not-permitted' });
  });

  it('checks Table 7 applicability and the 15% increase', () => {
    expect(simplifiedWindCheck({ height: 20, narrowWidth: 8, terrain: 'urban' }).pressure).toBe(0.8);
    expect(simplifiedWindCheck({ height: 20, narrowWidth: 8, terrain: 'open', publicArea: 1000 }).pressure).toBeCloseTo(1.38, 12);
    expect(simplifiedWindCheck({ height: 41, narrowWidth: 20, terrain: 'urban' }).eligible).toBe(false);
    expect(simplifiedWindCheck({ height: 31, narrowWidth: 10, terrain: 'urban' }).eligible).toBe(false);
  });

  it('checks clauses 23–24 wind envelopes and effective width', () => {
    expect(windTunnelMinimum(30, 100)).toMatchObject({ minimumReferenceSpeed: 25.5, minimumPrincipalForce: 80, minimumMainSystemFraction: 0.5, minimumCladdingFraction: 0.65 });
    expect(effectiveBuildingWidth([{ height: 3, width: 20 }, { height: 4, width: 30 }])).toBeCloseTo(180 / 7, 12);
    const tall = tallBuildingWindCheck({ height: 90, effectiveWidth: 30, occupancy: 'residential', topDeflection: 0.17, peakAcceleration: 0.16 });
    expect(tall).toMatchObject({ applicable: true, deflectionLimit: 0.18, accelerationLimit: 0.15, deflectionPassed: true, accelerationPassed: false });
  });
});

describe('ประกาศต้านทานแผ่นดินไหว พ.ศ. 2564', () => {
  it('assigns categories from Tables 1–2 and honors basin T=0.5 s exception', () => {
    expect(seismicDesignCategory({ SDS: 0.20, SD1: 0.15, importance: 'II' }).category).toBe('ค');
    expect(seismicDesignCategory({ SDS: 0.20, SD1: 0.15, importance: 'II', T: 0.5, bangkokBasin: true }).category).toBe('ข');
    expect(seismicDesignCategory({ SDS: 0.34, SD1: 0.14, importance: 'IV' }).category).toBe('ง');
  });

  it('screens equivalent-static analysis for category ง', () => {
    expect(equivalentStaticPermitted({ category: 'ง', height: 9, stories: 3, importance: 'II', regular: false, bangkokBasin: true, T: 1, Ts: 0.5 }).permitted).toBe(true);
    expect(equivalentStaticPermitted({ category: 'ง', height: 40, stories: 12, importance: 'III', regular: false, bangkokBasin: true, T: 1, Ts: 0.5 }).permitted).toBe(false);
  });

  it('creates 10 signed combinations for E and 10 for Ω0E', () => {
    const normal = seismicLoadCombinations('rc-smf');
    const omega = seismicLoadCombinations('rc-smf', true);
    expect(normal).toHaveLength(10);
    expect(omega).toHaveLength(10);
    expect(omega[0].omega).toBe(3);
    expect(omega[0].E).toBe(3);
    expect(omega[1].E).toBe(-3);
  });

  it('uses importance, partition and irregularity values from the announcement', () => {
    expect(SEISMIC_IMPORTANCE_FACTORS).toEqual({ I: 1, II: 1, III: 1.25, IV: 1.5 });
    expect(MIN_PARTITION_SEISMIC_WEIGHT_KPA).toBe(0.48);
    expect(SEISMIC_IRREGULARITY_LIMITS).toEqual({ torsionalIrregularity: 1.2, extremeTorsionalIrregularity: 1.4, softStory: 0.70, extremeSoftStory: 0.60 });
  });

  it('checks Figure 2 column detailing', () => {
    const check = seismicColumnDetailing({ db: 0.02, dh: 0.01, c1: 0.5, c2: 0.4, storyHeight: 3, tieSpacing: 0.15, confinementLength: 0.5, As: 0.0032, Ag: 0.16 });
    expect(check.s0).toBeCloseTo(0.16, 12);
    expect(check.l0).toBeCloseTo(0.5, 12);
    expect(check).toMatchObject({ spacingPassed: true, lengthPassed: true, steelRatioPassed: true });
  });

  it('maps the legal seven-zone Bangkok basin separately from the DPT ten-zone standard', () => {
    expect(GAZETTE_BASIN_LOCATIONS.length).toBeGreaterThan(30);
    expect(gazetteBasinZone('กรุงเทพมหานคร')).toBe(5);
    expect(gazetteBasinZone('นนทบุรี')).toBe(4);
    expect(gazetteBasinZone('ปทุมธานี', 'คลองหลวง')).toBe(7);
    expect(() => thaiSeismic({ Ss: 0, S1: 0, site: 'D', Ie: 1, system: 'rc-smf', basinZone: 8, basinStandard: 'MOI-2564-7-zone' }, 20)).toThrow(/7 โซน/);
    expect(thaiSeismic({ Ss: 0, S1: 0, site: 'D', Ie: 1, system: 'rc-smf', basinZone: 5, basinStandard: 'MOI-2564-7-zone' }, 37.5).Sa).toBeCloseTo(0.195, 12);
  });
});
