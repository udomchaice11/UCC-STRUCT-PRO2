import { describe, expect, it } from 'vitest';
import {
  createBuiltUpISection, defaultGeneralStructure, defaultPrecastWall, designBasePlate, designCellularBeam,
  designPrecastWall, designSteelConnection, designAiscSteel, generateGeneralStructure, validatePanelCuts,
} from '../src';

describe('v0.14 Section Designer and steel systems', () => {
  it('computes built-up I area and strong-axis inertia from three rectangles', () => {
    const section = createBuiltUpISection({ id: 'I1', depth: 0.6, webThickness: 0.01, topFlangeWidth: 0.25, topFlangeThickness: 0.02 });
    const hw = 0.56;
    expect(section.A).toBeCloseTo(2 * 0.25 * 0.02 + 0.01 * hw, 12);
    const expectedI = 2 * (0.25 * 0.02 ** 3 / 12 + 0.25 * 0.02 * 0.29 ** 2) + 0.01 * hw ** 3 / 12;
    expect(section.I33).toBeCloseTo(expectedI, 12);
    expect(section.steel?.Z3).toBeGreaterThan(section.steel?.S3 ?? Infinity);
    expect(section.steel?.Aw2).toBeCloseTo(0.01 * hw, 12);
  });

  it('passes Section Designer Z/Aw into qualified AISC Chapter F/G checks', () => {
    const section = createBuiltUpISection({ id: 'I2', depth: 0.5, webThickness: 0.01, topFlangeWidth: 0.2, topFlangeThickness: 0.02,
      compactnessConfirmed: true, ltbConfirmed: true, webNonSlenderConfirmed: true });
    const result = designAiscSteel({ id: 'M1', Fy: 245, A: section.A, I2: section.I22, I3: section.I33, L: 3, Pu: 100, Mu3: 20, Vu2: 30,
      Z2: section.steel!.Z2, Z3: section.steel!.Z3, Aw2: section.steel!.Aw2, Aw3: section.steel!.Aw3, flexureQualified: true, webNonSlender: true });
    expect(result.flexureRatio).toBeGreaterThan(0);
    expect(result.shearRatio).toBeGreaterThan(0);
    expect(result.status).not.toBe('blocked');
  });

  it('generates portal, segmented tapered portal and multi-frame PEB load paths', () => {
    const portal = generateGeneralStructure({ ...defaultGeneralStructure, preset: 'portal-frame', frames: 1 });
    const tapered = generateGeneralStructure({ ...defaultGeneralStructure, preset: 'tapered-portal', frames: 1, taperSegments: 4 });
    const peb = generateGeneralStructure({ ...defaultGeneralStructure, preset: 'peb', frames: 3, taperSegments: 3 });
    expect(portal.members.some((member) => member.kind === 'column')).toBe(true);
    expect(tapered.sections.filter((section) => section.id.startsWith('TAPER-')).length).toBe(4);
    expect(peb.analysis?.dim).toBe('3D');
    expect(peb.members.some((member) => member.id.startsWith('PF-TIE'))).toBe(true);
  });

  it('keeps cellular web-post and Vierendeel checks blocked until verified capacities exist', () => {
    const section = createBuiltUpISection({ id: 'CELL', depth: 0.6, webThickness: 0.01, topFlangeWidth: 0.2, topFlangeThickness: 0.02 });
    const blocked = designCellularBeam({ id: 'C1', section, openingDiameter: 0.35, openingSpacing: 0.55, Vu: 100 }, 245);
    expect(blocked.phiVnShearYield).toBeGreaterThan(0);
    expect(blocked.status).toBe('blocked');
    const complete = designCellularBeam({ id: 'C1', section, openingDiameter: 0.35, openingSpacing: 0.55, Vu: 100,
      webPostBucklingCapacity: 300, localVierendeelMoment: 10, vierendeelMomentCapacity: 50 }, 245);
    expect(complete.status).toBe('ok');
  });

  it('checks base-plate concrete bearing and blocks missing anchor capacities only when demanded', () => {
    const result = designBasePlate({ id: 'BP', Pu: 800, Vu: 50, plateB: 0.5, plateN: 0.5, plateThickness: 0.03,
      columnB: 0.25, columnN: 0.25, fc: 24, Fy: 245, anchorShearCapacity: 100 });
    expect(result.phiBearing).toBeCloseTo(0.65 * 0.85 * 24 * 1000 * 0.25, 9);
    expect(result.bearingRatio).toBeLessThan(1);
    expect(result.anchorShearRatio).toBeCloseTo(0.5, 9);
  });

  it('matches AISC Chapter J bolt and fillet-weld hand equations', () => {
    const bolt = designSteelConnection({ id: 'B', kind: 'bearing-bolt-shear', demand: 100, boltCount: 4, boltDiameter: 20, boltShearPlanes: 1, Fnv: 330 });
    expect(bolt.phiRn).toBeCloseTo(0.75 * 330 * Math.PI * 20 ** 2 / 4 * 4 / 1000, 9);
    const weld = designSteelConnection({ id: 'W', kind: 'fillet-weld', demand: 100, weldSize: 6, weldLength: 400, Fexx: 490 });
    expect(weld.phiRn).toBeCloseTo(0.75 * 0.6 * 490 * 0.707 * 6 * 400 / 1000, 9);
  });
});

describe('v0.14 precast casting, layout and joints', () => {
  it('validates manual cut lines against openings and maximum transport width', () => {
    const ok = validatePanelCuts(8.4, [0, 3, 5.4, 8.4], 3, [], 0.4);
    expect(ok.error).toBeUndefined();
    const bad = validatePanelCuts(8.4, [0, 4.2, 8.4], 3, [], 0.4);
    expect(bad.error).toMatch(/เกิน/);
  });

  it('produces casting quantities and data-gated proprietary joint checks', () => {
    const result = designPrecastWall({ ...defaultPrecastWall, openings: [], manualCuts: [0, 2.8, 5.6, 8.4], castingBedArea: 20,
      castingBedCapacity: 10, jointSystem: 'proprietary', jointShearCapacity: 500, jointTensionCapacity: 500 });
    expect(result.casting.faceArea).toBeGreaterThan(0);
    expect(result.casting.concreteVolume).toBeCloseTo(result.casting.wetWeight / 24, 9);
    expect(result.casting.cycles).toBeGreaterThan(0);
    expect(result.jointDesign.status).not.toBe('blocked');
  });
});
