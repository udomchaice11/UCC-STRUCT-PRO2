import { describe, expect, it } from 'vitest';
import {
  DPT_TERRAIN_K, PRESUMPTIVE_SOIL_BEARING_KPA, SEISMIC_REGULATION_PROVINCES,
  allowablePileResistance, analyze, applyOps, calculateWindCode, checkFoundationRegulation,
  checkWindServiceDeflection, defaultBuilding, dptDetailedCe, dptDynamicGustFactor,
  generateBuilding, pileInstallationEccentricity, seismicRegulation,
} from '../src';

const model = () => generateBuilding({ ...defaultBuilding, xSpans: [6, 5], ySpans: [4, 4], storyHeights: [3.5, 3.5, 3.5] });

describe('DPT 1311-50 detailed wind and serviceability', () => {
  it('implements terrain A/B/C equations and K values from Chapter 3', () => {
    expect(DPT_TERRAIN_K).toEqual({ A: 0.08, B: 0.10, C: 0.14 });
    expect(dptDetailedCe(10, 'A')).toBeCloseTo(1.0, 12);
    expect(dptDetailedCe(20, 'B')).toBeCloseTo(0.5 * (20 / 12.7) ** 0.5, 12);
    expect(dptDetailedCe(40, 'C')).toBeCloseTo(0.4 * (40 / 30) ** 0.72, 12);
  });

  it('calculates the Chapter 3 dynamic gust factor from modal period and damping', () => {
    const gust = dptDynamicGustFactor({ H: 120, W: 30, referenceSpeed: 25, terrain: 'C', period: 3, dampingRatio: 0.01 });
    expect(gust.K).toBe(0.14);
    expect(gust.CeH).toBeCloseTo(0.4 * (120 / 30) ** 0.72, 12);
    expect(gust.frequency).toBeCloseTo(1 / 3, 12);
    expect(gust.Cg).toBeCloseTo(2.623208, 6);
  });

  it('uses TF as a speed factor and checks H/500 with service Iw=0.75', () => {
    const base = model();
    const wind = calculateWindCode(base, { code: 'DPT-1311-50', angle: 0, province: 'สงขลา', terrain: 'A', importanceCategory: 'normal', method: 'static' });
    expect(wind.referenceSpeed).toBeCloseTo(30, 12);
    expect(wind.referencePressure).toBeCloseTo(0.5 * 1.25 * 30 ** 2 / 1000, 12);
    expect(wind.serviceability?.referenceSpeed).toBe(25);
    expect(wind.serviceability?.loadScale).toBeCloseTo(0.75 / 1.2 ** 2, 12);
    expect(wind.serviceability?.deflectionLimit).toBeCloseTo(10.5 / 500, 12);
    const edited = applyOps(base, [{ op: 'codeWind', caseId: wind.caseId, value: wind }]).model;
    const check = checkWindServiceDeflection(edited, wind, analyze(edited));
    expect(check).toBeDefined();
    expect(check?.importanceFactor).toBe(0.75);
    expect(check?.topDeflectionService).toBeCloseTo((check?.topDeflectionStrength ?? 0) * (wind.serviceability?.loadScale ?? 0), 12);
  });
});

describe('Thai legal screening and foundation regulation', () => {
  it('lists all 77 provinces and reports seismic zone or outside-zone status', () => {
    expect(SEISMIC_REGULATION_PROVINCES).toHaveLength(77);
    expect(new Set(SEISMIC_REGULATION_PROVINCES.map((item) => item.province)).size).toBe(77);
    expect(seismicRegulation({ province: 'กรุงเทพมหานคร', height: 15, stories: 5, uses: ['other'] }).zone).toBe(2);
    expect(seismicRegulation({ province: 'ขอนแก่น' }).zone).toBe(0);
  });

  it('implements foundation clauses 7, 21, 22, 24 and 28', () => {
    expect(PRESUMPTIVE_SOIL_BEARING_KPA['sound-rock']).toBe(250);
    expect(PRESUMPTIVE_SOIL_BEARING_KPA['soft-clay']).toBe(20);
    expect(allowablePileResistance(1000, 'geotechnical-calculation')).toEqual({ factor: 0.4, allowable: 400 });
    expect(allowablePileResistance(1000, 'static-load-test')).toEqual({ factor: 0.5, allowable: 500 });
    const check = checkFoundationRegulation({ count: 4, diameter: 0.30, spacing: 0.90, capThickness: 0.35, pileType: 'other', headEmbedment: 0.075, edgeDistance: 0.15 });
    expect(check.passed).toBe(true);
    expect(check.requirements.spacing).toBeCloseTo(0.90, 12);
    expect(pileInstallationEccentricity()).toBe(0.075);
    expect(pileInstallationEccentricity(true)).toBe(0.050);
  });
});
