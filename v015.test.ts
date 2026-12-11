import { describe, expect, it } from 'vitest';
import { defaultPrecastWall, defaultPtBeam, designPrecastWall, designPtBeam, ptRectStress } from '../src';

describe('precast lifting points and opening reinforcement', () => {
  it('balances amplified panel weight and moment at the lifting points', () => {
    const result = designPrecastWall({
      ...defaultPrecastWall,
      liftingInputsConfirmed: true,
      liftImbalanceFactor: 1.1,
    });
    const panel = result.panels.find((item) => item.openings.length > 0)!;
    const sum = panel.lifting.points.reduce((total, point) => total + point.verticalReaction, 0);
    const moment = panel.lifting.points.reduce((total, point) => total + point.verticalReaction * point.x, 0);
    expect(sum).toBeCloseTo(panel.lifting.designWeight, 9);
    expect(moment).toBeCloseTo(panel.lifting.designWeight * panel.lifting.netCentroidX, 9);
    expect(panel.lifting.status).not.toBe('blocked');
    expect(panel.lifting.points.every((point) => point.requiredHangerAs > 0)).toBe(true);
  });

  it('keeps vendor lifting data blocked until the designer confirms it', () => {
    const panel = designPrecastWall(defaultPrecastWall).panels[0];
    expect(panel.lifting.status).toBe('blocked');
    expect(panel.status).toBe('warn');
  });

  it('replaces interrupted distributed reinforcement around openings', () => {
    const panel = designPrecastWall(defaultPrecastWall).panels.find((item) => item.openingReinforcement.length)!;
    const opening = panel.openingReinforcement[0];
    expect(opening.jambRequired).toBeGreaterThan(0);
    expect(opening.headerRequired).toBeGreaterThan(opening.jambRequired);
    expect(opening.providedJamb).toBeGreaterThanOrEqual(opening.jambRequired);
    expect(opening.providedHeader).toBeGreaterThanOrEqual(opening.headerRequired);
  });

  it('rejects an opening outside the wall and story envelope', () => {
    const result = designPrecastWall({ ...defaultPrecastWall, openings: [{ x: 8, w: 1, sill: 2.5, h: 1 }] });
    expect(result.status).toBe('fail');
    expect(result.notes.some((note) => note.includes('นอกขอบ'))).toBe(true);
  });
});

describe('standalone PT beam design', () => {
  it('uses the common loss engine and reports stress, strength and shear steps', () => {
    const result = designPtBeam(defaultPtBeam);
    expect(result.status).toBe('warn');
    expect(result.force.jackingForce).toBeGreaterThan(result.force.averageTransfer);
    expect(result.force.averageTransfer).toBeGreaterThan(result.force.averageFinal);
    expect(result.stations).toHaveLength(3);
    expect(result.calculations).toHaveLength(4);
    expect(result.strengthRatio).toBeLessThan(1);
  });

  it('applies the correct eccentric-prestress stress sign for a low tendon', () => {
    const result = designPtBeam({
      ...defaultPtBeam,
      transferLoad: 0, deadLoad: 0, liveLoad: 0,
      profile: [{ station: 0, height: 0.10 }, { station: 1, height: 0.10 }],
    });
    expect(result.stations[0].transferStress.top).toBeGreaterThan(result.stations[0].transferStress.bottom);
  });
});

describe('PT slab eccentric stress regression', () => {
  it('puts a low eccentric tendon into bottom compression before gravity moment', () => {
    const stress = ptRectStress(1000, -0.20, 0, 1.0, 0.30, 100, 100);
    expect(stress.top).toBeGreaterThan(stress.bottom);
    expect(stress.bottom).toBeLessThan(0);
  });
});