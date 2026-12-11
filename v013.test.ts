import { describe, expect, it } from 'vitest';
import {
  LIVE_LOADS, cfdWindAngle, cfdWindCaseId, defaultBuilding, designAiscSteel, dptAcrossWindSpectrum,
  dptChapter4Response, dptTorsionalSpectrum, generateBuilding,
} from '../src';

describe('v0.13 verified completion work', () => {
  it('implements DPT 1311-50 Chapter 4 across-wind equations 4-3 and 4-6 to 4-10', () => {
    const r = dptAcrossWindSpectrum(1, 0.5, 20, 40);
    const beta1 = (1 + 2.3) / (2.4 - 9.2 + 18 + 9.5 - 0.15) + 0.12;
    const lambda1 = (1.38 ** 0.89 / 0.12) * 0.5 * 20 / 40;
    const expected = (4 * 0.85 * (1 + 0.6 * beta1) * beta1 / Math.PI) * lambda1 ** 2
      / ((1 - lambda1 ** 2) ** 2 + 4 * beta1 ** 2 * lambda1 ** 2);
    expect(r.CL).toBeCloseTo(0.1572, 10);
    expect(r.FL).toBeCloseTo(expected, 12);
  });

  it('implements torsional CT prime, FT and the 4.5 to 6 interpolation branch', () => {
    const direct = dptTorsionalSpectrum(20, 20, 0.5, 45);
    expect(direct.CT).toBeCloseTo((0.0066 + 0.015) ** 0.78, 12);
    expect(direct.VT).toBeCloseTo(45 / (0.5 * 20 * 20), 12);
    const interpolated = dptTorsionalSpectrum(20, 20, 45 / (5 * 20 * 20), 45);
    expect(interpolated.VT).toBeCloseTo(5, 12);
    expect(interpolated.FT).toBeGreaterThan(0);
  });

  it('computes Chapter 4 story actions and service acceleration when project mass density is supplied', () => {
    const result = dptChapter4Response({ H: 90, width: 20, depth: 20, topSpeed: 35, qH: 0.75, Iw: 0.75, Cg: 2,
      stories: [{ z: 45, area: 400 }, { z: 90, area: 400 }], acrossWindPeriod: 2, torsionalPeriod: 90 / 55,
      betaW: 0.01, betaT: 0.01, buildingMassDensity: 180, combination: 'b' });
    expect(result.applicable).toBe(true);
    expect(result.stories[1].acrossWindForce).toBeGreaterThan(result.stories[0].acrossWindForce);
    expect(result.topAcrossWindAcceleration).toBeGreaterThan(0);
    expect(result.acrossWindFactor).toBe(1);
  });

  it('does not invent soil pressure and creates it only after project inputs are supplied', () => {
    const missing = generateBuilding({ ...defaultBuilding, templates: { liftPit: true } });
    expect(missing.meta?.validationWarnings?.some((warning) => warning.includes('Ka'))).toBe(true);
    expect(missing.shellLoads?.some((load) => load.src === 'TPL-LIFT-PIT')).toBe(false);
    const supplied = generateBuilding({ ...defaultBuilding, templates: { liftPit: true, soilActiveCoefficient: 0.33,
      soilUnitWeight: 18, soilSurcharge: 10, waterDepth: 1, waterUnitWeight: 9.81, liftPitDepth: 2 } });
    expect(supplied.shellLoads?.some((load) => load.src === 'TPL-LIFT-PIT')).toBe(true);
  });

  it('checks AISC E3 compression and blocks flexure until Chapter F inputs exist', () => {
    const axial = designAiscSteel({ id: 'T1', Fy: 250, E: 200000, A: 0.01, I2: 8e-5, I3: 8e-5, L: 3, Pu: 500 });
    expect(axial.phiPnCompression).toBeGreaterThan(500);
    expect(axial.status).toBe('ok');
    const beam = designAiscSteel({ id: 'B1', Fy: 250, E: 200000, A: 0.01, I2: 8e-5, I3: 8e-5, L: 3, Pu: 100, Mu3: 50 });
    expect(beam.status).toBe('blocked');
    expect(beam.warnings.some((warning) => warning.includes('Chapter F'))).toBe(true);
  });

  it('supports CFD directions at every 15 degrees and corrects assembly live load', () => {
    expect(cfdWindAngle(17)).toBe(15);
    expect(cfdWindCaseId(15)).toBe('WCFD-015');
    expect(LIVE_LOADS.find((item) => item.id === 'assembly-hall')?.kg).toBe(550);
  });
});
