import { describe, expect, it } from 'vitest';
import {
  THAI_PROVINCES, analyze, applyOps, calculateWindCode, defaultBuilding, generateBuilding,
  windCodeLoads, windEngineCaseId,
} from '../src';

const model = () => generateBuilding({ ...defaultBuilding, xSpans: [6, 5], ySpans: [4, 4], storyHeights: [3.5, 3.5, 3.5] });

describe('Wind Engine code plug-ins', () => {
  it('maps every Thai province and produces traceable DPT 1311-50 design forces', () => {
    expect(THAI_PROVINCES).toHaveLength(77);
    expect(new Set(THAI_PROVINCES.map((item) => item.name)).size).toBe(77);
    const base = model();
    const result = calculateWindCode(base, {
      code: 'DPT-1311-50', angle: 15, province: 'กรุงเทพมหานคร', terrain: 'B',
      importanceCategory: 'normal', method: 'static', airDensity: 1.25,
    });
    expect(result.caseId).toBe('W015');
    expect(result.designBasis).toBe('code');
    expect(result.stories).toHaveLength(3);
    expect(result.steps.map((step) => step.title)).toEqual(['Input', 'Velocity pressure', 'Design pressure', 'Story force']);
    expect(result.surfaces.find((surface) => surface.zone === 'windward')?.pressure).toBeGreaterThan(0);
    expect(result.surfaces.some((surface) => surface.pressure < 0)).toBe(true);
    const loads = windCodeLoads(base, result)!;
    expect(loads.length).toBeGreaterThan(0);
    expect(loads.reduce((sum, load) => sum + load.F[0], 0)).toBeCloseTo(result.stories.reduce((sum, story) => sum + story.force[0], 0), 8);
    expect(loads.reduce((sum, load) => sum + load.F[1], 0)).toBeCloseTo(result.stories.reduce((sum, story) => sum + story.force[1], 0), 8);
  });

  it('requires a modal period for the DPT dynamic method and uses it in Cg', () => {
    const base = model();
    const input = { code: 'DPT-1311-50' as const, angle: 0, province: 'กรุงเทพมหานคร', terrain: 'B' as const, importanceCategory: 'normal' as const, method: 'dynamic' as const };
    expect(() => calculateWindCode(base, input)).toThrow(/Modal analysis/);
    const dynamic = calculateWindCode(base, { ...input, naturalPeriod: 2.4 });
    expect(dynamic.gustFactor).toBeGreaterThan(2);
  });

  it('keeps ASCE 7-22 as a plug-in, supports 15° cases, and adds Thai wind combinations', () => {
    const base = model();
    const result = calculateWindCode(base, {
      code: 'ASCE7-22', angle: 47, terrain: 'C', importanceCategory: 'normal', method: 'envelope', basicSpeed: 48,
    });
    expect(result.input.angle).toBe(45);
    expect(result.caseId).toBe(windEngineCaseId(45));
    expect(result.stories.every((story) => story.torsion > 0)).toBe(true);
    const edited = applyOps(base, [{ op: 'codeWind', caseId: result.caseId, value: result }]).model;
    expect(edited.cases.some((item) => item.id === 'W045' && item.kind === 'wind')).toBe(true);
    expect(edited.combos.filter((combo) => Object.hasOwn(combo.factors, 'W045'))).toHaveLength(4);
    const analysis = analyze(edited);
    expect(analysis.cases.W045).toBeDefined();
    const reactions = Object.values(analysis.cases.W045.reactions);
    const appliedX = result.stories.reduce((sum, story) => sum + story.force[0], 0);
    const appliedY = result.stories.reduce((sum, story) => sum + story.force[1], 0);
    expect(reactions.reduce((sum, reaction) => sum + reaction[0], 0)).toBeCloseTo(-appliedX, 6);
    expect(reactions.reduce((sum, reaction) => sum + reaction[1], 0)).toBeCloseTo(-appliedY, 6);
  });

  it('marks a saved code case stale after geometry changes and removes it cleanly', () => {
    const base = model();
    const result = calculateWindCode(base, { code: 'DPT-1311-50', angle: 90, province: 'กรุงเทพมหานคร', terrain: 'B', importanceCategory: 'normal', method: 'static' });
    const op = { op: 'codeWind', caseId: result.caseId, value: result } as const;
    const changed = generateBuilding({ ...defaultBuilding, xSpans: [8], ySpans: [4], storyHeights: [3.5, 3.5, 3.5] });
    const stale = applyOps(changed, [op]).model;
    expect(stale.meta?.windEngine?.W090.stale).toBe(true);
    expect(() => analyze(stale)).toThrow(/Wind Engine/);
    const removed = applyOps(changed, [op, { op: 'codeWind', caseId: 'W090', value: null }]).model;
    expect(removed.cases.some((item) => item.id === 'W090')).toBe(false);
    expect(removed.combos.some((item) => Object.hasOwn(item.factors, 'W090'))).toBe(false);
  });
});
