import { describe, expect, it } from 'vitest';
import { applyOps, defaultBuilding, generateBuilding, rectSection, type Material } from '../src';
import { membersInSelectionBox } from '../../../apps/web/src/lib/selection';

const material30: Material = {
  id: 'C30', name: 'Concrete 30 MPa', E: 25_743_000, G: 10_726_250, gamma: 24, fc: 30, fy: 400, fys: 240, poisson: 0.2,
};

describe('interactive model editing', () => {
  it('adds multiple materials and assigns only the selected members', () => {
    const base = generateBuilding(defaultBuilding);
    const target = base.members[0].id;
    const result = applyOps(base, [
      { op: 'materialDefinition', value: material30 },
      { op: 'assignMaterial', members: [target], material: material30.id },
    ]);
    expect(result.warnings).toEqual([]);
    expect(result.model.materials.map((item) => item.id)).toContain('C30');
    expect(result.model.members.find((item) => item.id === target)?.material).toBe('C30');
    expect(result.model.members[1].material).toBe('C');
    expect(base.materials).toHaveLength(1);
  });

  it('adds a section definition and assigns it to selected members', () => {
    const base = generateBuilding(defaultBuilding);
    const section = rectSection('B250x700', 'Beam 25x70', 0.25, 0.70);
    const targets = base.members.filter((item) => item.kind === 'beam').slice(0, 2).map((item) => item.id);
    const result = applyOps(base, [
      { op: 'sectionDefinition', value: section },
      { op: 'assignSection', members: targets, section: section.id },
    ]);
    expect(result.warnings).toEqual([]);
    expect(result.model.sections.find((item) => item.id === section.id)?.shape).toEqual({ kind: 'rect', b: 0.25, h: 0.70 });
    expect(targets.every((id) => result.model.members.find((item) => item.id === id)?.section === section.id)).toBe(true);
  });

  it('creates an unrestricted sloping member in global X/Y/Z with the chosen material and section', () => {
    const base = generateBuilding(defaultBuilding);
    const section = rectSection('BR200x300', 'Brace 20x30', 0.20, 0.30);
    const result = applyOps(base, [
      { op: 'materialDefinition', value: material30 },
      { op: 'sectionDefinition', value: section },
      { op: 'addMember', kind: 'brace', p1: [1.1, 1.2, 0.7], p2: [4.4, 3.3, 5.2], size: [0.2, 0.3], section: section.id, material: material30.id },
    ]);
    expect(result.warnings).toEqual([]);
    const member = result.model.members.at(-1)!;
    expect(member.kind).toBe('brace');
    expect(member.section).toBe(section.id);
    expect(member.material).toBe(material30.id);
    const a = result.model.nodes.find((item) => item.id === member.i)!;
    const b = result.model.nodes.find((item) => item.id === member.j)!;
    expect([a.x, a.y, a.z]).toEqual([1.1, 1.2, 0.7]);
    expect([b.x, b.y, b.z]).toEqual([4.4, 3.3, 5.2]);
  });

  it('rejects an invalid material without mutating the base model', () => {
    const base = generateBuilding(defaultBuilding);
    const result = applyOps(base, [{ op: 'materialDefinition', value: { ...material30, id: 'BAD', E: 0 } }]);
    expect(result.warnings[0]).toContain('ข้อมูลวัสดุไม่ถูกต้อง');
    expect(result.model.materials.some((item) => item.id === 'BAD')).toBe(false);
    expect(base.materials.some((item) => item.id === 'BAD')).toBe(false);
  });
});

describe('window and crossing selection', () => {
  const segments = [
    { id: 'inside', a: { x: 20, y: 20 }, b: { x: 80, y: 80 } },
    { id: 'cross', a: { x: -10, y: 50 }, b: { x: 110, y: 50 } },
    { id: 'outside', a: { x: 120, y: 20 }, b: { x: 140, y: 80 } },
  ];
  const box = { left: 0, top: 0, right: 100, bottom: 100 };

  it('window selection requires both ends to be inside', () => {
    expect(membersInSelectionBox(segments, box, false)).toEqual(['inside']);
  });

  it('crossing selection includes members crossing the box', () => {
    expect(membersInSelectionBox(segments, box, true)).toEqual(['inside', 'cross']);
  });
});
