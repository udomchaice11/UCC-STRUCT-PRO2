import { describe, expect, it } from 'vitest';
import { analyze, io } from '../src';

const reactionZ = (m: ReturnType<typeof analyze>, caseId: string) => Object.values(m.cases[caseId].reactions).reduce((s, r) => s + r[2], 0);

describe('Phase 4 file connectivity', () => {
  it('writes and reads a complete SAFE slab model', () => {
    const safe = io.connectivityBenchmarks().find((x) => x.id === 'safe-slab')!;
    const text = io.writeF2K(safe.model);
    expect(text).toContain('TABLE:  "OBJECT GEOMETRY - AREAS 01 - GENERAL"');
    expect(text).toContain('TABLE:  "SPRING PROPERTIES - POINT"');
    expect(text).toContain('TABLE:  "LOAD ASSIGNMENTS - SURFACE LOADS"');
    const r = io.readF2K(text, 'safe-slab.f2k');
    expect(r.model.nodes).toHaveLength(4);
    expect(r.model.shells).toHaveLength(1);
    expect(r.model.springs).toHaveLength(4);
    expect(r.model.shellLoads).toHaveLength(1);
    expect(r.model.combos).toHaveLength(1);
    expect(reactionZ(analyze(r.model), 'SDL')).toBeCloseTo(reactionZ(analyze(safe.model), 'SDL'), 7);
  });

  it('dispatches .f2k and SAFE .$sf separately from SAP2000', () => {
    const safe = io.connectivityBenchmarks().find((x) => x.id === 'safe-slab')!;
    const text = io.writeF2K(safe.model);
    expect(io.importModel('model.f2k', text).model.shells).toHaveLength(1);
    expect(io.importModel('model.$sf', text).model.shells).toHaveLength(1);
    expect(io.importModel('unknown.txt', text).model.shells).toHaveLength(1);
  });

  it('creates deterministic real-program benchmark exports and expected metrics', () => {
    const cases = io.connectivityBenchmarks();
    expect(cases.map((x) => x.id)).toEqual(['frame-portal', 'safe-slab']);
    expect(Object.keys(cases[0].exports).sort()).toEqual(['frame-portal.e2k', 'frame-portal.mgt', 'frame-portal.s2k']);
    expect(Object.keys(cases[1].exports)).toEqual(['safe-slab.f2k']);
    for (const c of cases) {
      expect(c.metrics.length).toBeGreaterThanOrEqual(2);
      for (const metric of c.metrics) {
        expect(Number.isFinite(metric.expected)).toBe(true);
        expect(metric.tolerancePercent).toBeGreaterThan(0);
      }
    }
    const manifest = io.benchmarkManifest();
    expect(manifest.cases).toHaveLength(2);
    expect(manifest.instructions.join(' ')).toMatch(/real|named program|program/i);
  });

  it('keeps explicit DWG/SKP web limitations and DXF/IFC alternatives', () => {
    expect(() => io.importModel('drawing.dwg', '')).toThrow(/\.dwg|DXF/i);
    expect(() => io.importModel('model.skp', '')).toThrow(/SketchUp|IFC|dxf/i);
  });
});
