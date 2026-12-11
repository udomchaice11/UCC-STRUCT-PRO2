import { describe, expect, it } from 'vitest';
import {
  accidentalTorsionAmplification, analyze, autoMeshSlabs, calculateWindCode, classifySeismicIrregularities,
  defaultBuilding, generateBuilding, generateGeneralStructure, slabLoadPathChecks, windPatternFactors,
} from '../src';

describe('v0.12 easy modeling and traceable results', () => {
  it('adds multi-material building helpers with trace records', () => {
    const model = generateBuilding({ ...defaultBuilding, templates: {
      shearWalls: true, liftCore: true, stair: true, mixedSteelColumns: true, liftMachineRoom: true,
      rooftopWaterTankM3: 20, undergroundWaterTank: true, liftPit: true, retainingWall: true,
      buildingJoint: true, pileFoundation: true, roof: 'steel-gable', truss: 'pratt', roofRise: 2,
      purlinSpacing: 1.2, solarLoad: 0.2, parapetLoad: 2,
    } });
    expect(model.materials.some((item) => item.id === 'STEEL')).toBe(true);
    expect(model.shells!.length).toBeGreaterThan(0);
    expect(model.meta!.features!.length).toBeGreaterThan(10);
    expect(model.meta!.foundations).toHaveLength(model.supports.length);
    expect(model.nodalLoads.some((load) => load.case === 'SDL' && load.F[2] < 0)).toBe(true);
    expect(model.memberLoads.some((load) => load.src === 'TPL-parapet')).toBe(true);
  });

  it('creates DPT ±5% accidental-torsion seismic cases and Ax', () => {
    const model = generateBuilding({ ...defaultBuilding, seismic: { ...defaultBuilding.seismic, method: 'thai' } });
    expect(model.cases.map((item) => item.id)).toContain('EX+T');
    expect(model.cases.map((item) => item.id)).toContain('EY-T');
    expect(model.nodalLoads.filter((load) => load.case === 'EX+T').some((load) => load.F[5] > 0)).toBe(true);
    expect(accidentalTorsionAmplification(1.5, 1)).toBeCloseTo(1.5625, 10);
    expect(accidentalTorsionAmplification(5, 1)).toBe(3);
  });

  it('screens every horizontal and vertical irregularity family', () => {
    const result = classifySeismicIrregularities({ torsionRatio: 1.45, reentrantProjectionRatio: 0.2, diaphragmOpeningRatio: 0.6,
      diaphragmStiffnessRatio: 0.4, outOfPlaneOffset: true, nonparallelSystem: true, storyStiffnessRatio: 0.55,
      storyStiffnessThreeAverageRatio: 0.65, adjacentMassRatio: 1.6, adjacentLateralDimensionRatio: 1.4,
      inPlaneOffsetToElementLength: 1.1, storyStrengthRatio: 0.6 });
    expect(result.complete).toBe(true);
    expect(result.irregular).toContain('H1b');
    expect(result.irregular).toContain('V5b');
  });

  it('implements DPT/ASCE directional torsion patterns', () => {
    expect(windPatternFactors('B+')).toMatchObject({ primary: 0.75, perpendicular: 0, torsionSign: 1, eccentricityRatio: 0.15 });
    expect(windPatternFactors('D-')).toMatchObject({ primary: 0.5625, perpendicular: 0.5625, torsionSign: -1 });
    const model = generateBuilding(defaultBuilding);
    const result = calculateWindCode(model, { code: 'DPT-1311-50', angle: 0, province: 'กรุงเทพมหานคร', terrain: 'B', importanceCategory: 'normal', method: 'static', loadPattern: 'B+' });
    expect(result.caseId).toBe('W000-BP');
    expect(result.stories.every((story) => story.torsion > 0)).toBe(true);
    expect(result.steps.some((step) => step.title === 'Directional/torsion pattern')).toBe(true);
  });

  it('cross-checks slab tributary and shell-FEM totals and analyzes SAP-style presets', () => {
    const frame = generateBuilding({ ...defaultBuilding, wind: { ...defaultBuilding.wind, method: 'none' }, seismic: { ...defaultBuilding.seismic, cs: 0 } });
    const fem = autoMeshSlabs(frame).model;
    const rows = slabLoadPathChecks(frame, fem, 'DL');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.ok)).toBe(true);
    const general = generateGeneralStructure({ preset: 'pratt-truss', span: 18, height: 2.5, bays: 6, frames: 1, name: 'test' });
    const result = analyze(general);
    expect(result.stats.members).toBeGreaterThan(0);
    expect(result.combos.U2).toBeDefined();
  });
});
