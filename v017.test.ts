import { describe, expect, it } from 'vitest';
import { analyze, applyOps, defaultBuilding, generateBuilding, memberForceAt, memberStations, rectSection, suggestMemberNames, type Model } from '../src';

describe('UCC STRUCT 0.17 result inspection and naming', () => {
  it('returns exact forces at a requested member station and clamps the station to the flexible length', () => {
    const model = generateBuilding(defaultBuilding);
    const result = analyze(model).cases.DL;
    const member = model.members.find((item) => item.kind === 'beam')!;
    const stations = memberStations(model, result, member.id, 5, false);
    const point = memberForceAt(model, result, member.id, stations.L / 4);
    expect(point.s).toBeCloseTo(stations.L / 4, 12);
    expect(point.ratio).toBeCloseTo(0.25, 12);
    for (const key of ['N', 'V2', 'V3', 'T', 'M2', 'M3'] as const) expect(point[key]).toBeCloseTo(stations[key][1], 10);
    expect(memberForceAt(model, result, member.id, stations.L * 2).s).toBeCloseTo(stations.L, 12);
  });

  it('assigns deterministic, unique pattern names to every beam', () => {
    const model = generateBuilding(defaultBuilding);
    const one = suggestMemberNames(model, 'pattern');
    const two = suggestMemberNames(model, 'pattern');
    expect(one).toEqual(two);
    expect(one.length).toBe(model.members.filter((member) => member.kind === 'beam').length);
    expect(new Set(one.map((item) => item.name)).size).toBe(one.length);
    expect(one.every((item) => /^B[XY]-/.test(item.name))).toBe(true);
  });

  it('classifies force-based names using the selected result id', () => {
    const model = generateBuilding(defaultBuilding);
    const result = analyze(model).combos.U2;
    const names = suggestMemberNames(model, 'force', result);
    expect(names.length).toBe(model.members.filter((member) => member.kind === 'beam').length);
    expect(names.some((item) => /-[HML]-/.test(item.name))).toBe(true);
    expect(names.every((item) => item.reason.includes(result.id))).toBe(true);
  });

  it('aligns a reduced upper column face using rigid offsets and can return it to centre', () => {
    const large = rectSection('CL', 'large', 0.6, 0.5);
    const small = rectSection('CS', 'small', 0.4, 0.3);
    const model: Model = {
      version: 1, name: 'stepped column', units: 'kN-m',
      nodes: [{ id: 'A', x: 0, y: 0, z: 0 }, { id: 'B', x: 0, y: 0, z: 3 }, { id: 'C', x: 0, y: 0, z: 6 }],
      members: [
        { id: 'C1', i: 'A', j: 'B', section: large.id, material: 'C', kind: 'column' },
        { id: 'C2', i: 'B', j: 'C', section: small.id, material: 'C', kind: 'column' },
      ],
      materials: [{ id: 'C', name: 'concrete', E: 25e6, G: 10e6, gamma: 24 }], sections: [large, small],
      supports: [{ node: 'A', fix: [true, true, true, true, true, true] }], cases: [], nodalLoads: [], memberLoads: [], combos: [], analysis: { dim: '3D' },
    };
    const aligned = applyOps(model, [{ op: 'columnOffset', members: ['C2'], alignment: 'x+y+' }]).model;
    expect(aligned.members[1].offset?.i?.[0]).toBeCloseTo(0.1, 12);
    expect(aligned.members[1].offset?.i?.[1]).toBeCloseTo(0.1, 12);
    expect(aligned.members[1].offset?.j?.[0]).toBeCloseTo(0.1, 12);
    expect(aligned.members[1].offset?.j?.[1]).toBeCloseTo(0.1, 12);
    const centred = applyOps(aligned, [{ op: 'columnOffset', members: ['C2'], alignment: 'center' }]).model;
    expect(centred.members[1].offset).toBeUndefined();
  });
});
