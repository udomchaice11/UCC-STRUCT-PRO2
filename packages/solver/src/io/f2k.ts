// CSI SAFE text database (.f2k / .$sf) reader and writer.
// SAFE uses the same TABLE:/Key=Value envelope as SAP2000, but has slab-centric table names.
import type { LoadCase, Model, NodeSpringDef, ShellElementDef, ShellLoad, SlabPanel } from '../types';
import { caseKind, fmtN, isService, matName, ModelBuilder, num, numbering, unitFactors, type ImportResult } from './common';
import { parseTables } from './s2k';

type Row = Record<string, string>;

const yes = (v?: string) => /^(yes|true|1)$/i.test(v ?? '');
const q = (s: string) => (/[^A-Za-z0-9_.+-]/.test(s) || s === '' ? `"${s.replace(/"/g, "'")}"` : s);
const row = (kv: Record<string, string | number>) => '   ' + Object.entries(kv).map(([k, v]) => `${k}=${typeof v === 'number' ? fmtN(v) : q(v)}`).join('   ');
const PAT: Record<LoadCase['kind'], string> = { dead: 'Dead', superdead: 'Super Dead', live: 'Live', wind: 'Wind', seismic: 'Quake', other: 'Other' };

function value(r: Row, ...names: string[]) {
  for (const n of names) if (r[n] !== undefined) return r[n];
  const keys = new Map(Object.keys(r).map((k) => [k.toUpperCase(), k]));
  for (const n of names) { const k = keys.get(n.toUpperCase()); if (k) return r[k]; }
  return undefined;
}

function table(tables: Map<string, Row[]>, ...names: string[]) {
  for (const n of names) { const rows = tables.get(n.toUpperCase()); if (rows) return rows; }
  return [];
}

function polygonArea(nodes: { x: number; y: number; z: number }[]) {
  if (nodes.length < 3) return 0;
  let ax = 0, ay = 0, az = 0;
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i], b = nodes[(i + 1) % nodes.length];
    ax += a.y * b.z - a.z * b.y; ay += a.z * b.x - a.x * b.z; az += a.x * b.y - a.y * b.x;
  }
  return 0.5 * Math.hypot(ax, ay, az);
}

/** Read SAFE 14-20 text database files. Values are converted to UCC's kN-m convention. */
export function readF2K(text: string, fileName = 'SAFE'): ImportResult {
  const T = parseTables(text);
  const B = new ModelBuilder();
  const ctl = table(T, 'PROGRAM CONTROL')[0] ?? {};
  const [fu = 'KN', lu = 'm'] = (value(ctl, 'CurrUnits', 'Units') ?? 'KN, m, C').split(',').map((s) => s.trim());
  const { f, l, known } = unitFactors(fu, lu);
  if (!known) B.warnings.push(`ไม่รู้จักหน่วย SAFE "${value(ctl, 'CurrUnits', 'Units')}" จึงถือเป็น kN, m`);
  const stress = f / l ** 2;

  // SAFE has one row per material across several tables. UCC currently analyses with one material.
  const generalMat = table(T, 'MATERIAL PROPERTIES 01 - GENERAL');
  const concreteMat = table(T, 'MATERIAL PROPERTIES 03 - CONCRETE', 'MATERIAL PROPERTIES 03B - CONCRETE DATA');
  const materialName = value(concreteMat[0] ?? {}, 'Material') ?? value(generalMat[0] ?? {}, 'Material', 'Name') ?? 'C';
  const mechanical = table(T, 'MATERIAL PROPERTIES 02 - BASIC MECHANICAL PROPERTIES').find((r) => value(r, 'Material') === materialName);
  const concrete = concreteMat.find((r) => value(r, 'Material') === materialName) ?? concreteMat[0];
  if (mechanical) {
    const E = num(value(mechanical, 'E', 'E1')) * stress;
    B.material = { ...B.material, name: materialName, E: E || B.material.E, G: num(value(mechanical, 'G', 'G12')) * stress || E / 2.4, gamma: num(value(mechanical, 'UnitWeight', 'WeightPerVol')) * f / l ** 3 || 24 };
  } else B.material.name = materialName;
  if (concrete) B.material.fc = num(value(concrete, 'Fc', 'Fc28')) * stress / 1000 || B.material.fc;
  if (new Set(generalMat.map((r) => value(r, 'Material', 'Name')).filter(Boolean)).size > 1) B.warnings.push('SAFE มีวัสดุหลายชนิด; UCC ใช้วัสดุคอนกรีตชนิดแรกกับ shell/frame ที่นำเข้า');

  // Points.
  const pid = new Map<string, string>();
  for (const r of table(T, 'OBJECT GEOMETRY - POINT COORDINATES', 'POINT COORDINATES', 'JOINT COORDINATES')) {
    const id = value(r, 'Point', 'Joint', 'Name', 'UniqueName'); if (!id) continue;
    const x = num(value(r, 'GlobalX', 'XorR', 'X')) * l, y = num(value(r, 'GlobalY', 'Y')) * l, z = num(value(r, 'GlobalZ', 'Z')) * l;
    pid.set(id, B.node(x, y, z, id));
  }
  const pointOf = (r: Row, ...fields: string[]) => { const id = value(r, ...fields); return id ? pid.get(id) : undefined; };

  // Restraints and elastic point springs.
  for (const r of table(T, 'POINT RESTRAINT ASSIGNMENTS', 'JOINT RESTRAINT ASSIGNMENTS')) {
    const p = pointOf(r, 'Point', 'Joint'); if (!p) continue;
    B.support(p, [yes(value(r, 'U1', 'UX')), yes(value(r, 'U2', 'UY')), yes(value(r, 'U3', 'UZ')), yes(value(r, 'R1', 'RX')), yes(value(r, 'R2', 'RY')), yes(value(r, 'R3', 'RZ'))]);
  }
  const springProps = new Map<string, NodeSpringDef['k']>();
  for (const r of table(T, 'SPRING PROPERTIES - POINT', 'POINT SPRING PROPERTIES')) {
    const name = value(r, 'SpringProp', 'PointSpring', 'Name', 'Property'); if (!name) continue;
    springProps.set(name, [num(value(r, 'U1', 'K1', 'KX')) * f / l, num(value(r, 'U2', 'K2', 'KY')) * f / l, num(value(r, 'U3', 'K3', 'KZ')) * f / l, num(value(r, 'R1', 'K4', 'KRX')) * f * l, num(value(r, 'R2', 'K5', 'KRY')) * f * l, num(value(r, 'R3', 'K6', 'KRZ')) * f * l]);
  }
  const springs: NodeSpringDef[] = [];
  for (const r of table(T, 'POINT SPRING ASSIGNMENTS', 'JOINT SPRING ASSIGNMENTS')) {
    const p = pointOf(r, 'Point', 'Joint'); if (!p) continue;
    const prop = value(r, 'SpringProp', 'PointSpring', 'Property');
    const k = (prop ? springProps.get(prop) : undefined) ?? [num(value(r, 'U1', 'K1', 'KX')) * f / l, num(value(r, 'U2', 'K2', 'KY')) * f / l, num(value(r, 'U3', 'K3', 'KZ')) * f / l, num(value(r, 'R1', 'K4', 'KRX')) * f * l, num(value(r, 'R2', 'K5', 'KRY')) * f * l, num(value(r, 'R3', 'K6', 'KRZ')) * f * l] as NodeSpringDef['k'];
    if (k.some((x) => x !== 0)) springs.push({ node: p, k, kind: 'general', note: prop ? `SAFE ${prop}` : 'SAFE point spring' });
  }

  // Beam/column properties and line objects.
  const beamProps = new Map<string, string>();
  const beamGeneral = table(T, 'BEAM PROPERTIES 01 - GENERAL', 'COLUMN PROPERTIES 01 - GENERAL');
  const beamRect = table(T, 'BEAM PROPERTIES 02 - RECTANGULAR BEAM', 'COLUMN PROPERTIES 02 - RECTANGULAR COLUMN');
  for (const r of beamGeneral) {
    const name = value(r, 'BeamProp', 'ColumnProp', 'Property', 'Name'); if (!name) continue;
    const rr = beamRect.find((x) => value(x, 'BeamProp', 'ColumnProp', 'Property', 'Name') === name);
    const b = num(value(rr ?? r, 'Width', 't2', 'B')) * l, h = num(value(rr ?? r, 'Depth', 't3', 'H', 'D')) * l;
    beamProps.set(name, b && h ? B.rect(b, h, name) : B.general(name, { A: num(value(r, 'Area')) * l ** 2 || 0.18, I33: num(value(r, 'I33')) * l ** 4 || 0.0054, I22: num(value(r, 'I22')) * l ** 4 || 0.00135, J: num(value(r, 'TorsConst', 'J')) * l ** 4 || 0.003 }));
  }
  const lineAssign = new Map<string, string>();
  for (const r of [...table(T, 'BEAM PROPERTY ASSIGNMENTS'), ...table(T, 'COLUMN PROPERTY ASSIGNMENTS')]) {
    const id = value(r, 'Line', 'Beam', 'Column'); const prop = value(r, 'BeamProp', 'ColumnProp', 'Property'); if (id && prop) lineAssign.set(id, prop);
  }
  const lineRows = table(T, 'OBJECT GEOMETRY - LINES 01 - GENERAL', 'OBJECT GEOMETRY - LINE OBJECTS', 'CONNECTIVITY - FRAME');
  const lineId = new Map<string, string>();
  for (const r of lineRows) {
    const id = value(r, 'Line', 'Frame', 'Name'); if (!id) continue;
    const i = pointOf(r, 'PointI', 'JointI', 'PtI'), j = pointOf(r, 'PointJ', 'JointJ', 'PtJ'); if (!i || !j) { B.warnings.push(`SAFE line ${id}: ไม่พบ point ปลาย`); continue; }
    const prop = value(r, 'BeamProp', 'ColumnProp', 'Property') ?? lineAssign.get(id);
    const section = (prop && beamProps.get(prop)) ?? B.sections[0]?.id ?? B.rect(0.3, 0.6);
    const type = value(r, 'LineType', 'Type') ?? '';
    lineId.set(id, B.member({ id, i, j, section, kind: /column/i.test(type) ? 'column' : /brace/i.test(type) ? 'brace' : 'beam' }));
  }
  for (const r of table(T, 'BEAM END RELEASES', 'COLUMN END RELEASES', 'FRAME RELEASE ASSIGNMENTS 1 - GENERAL')) {
    const id = value(r, 'Line', 'Frame'); const m = B.members.find((x) => x.id === lineId.get(id ?? '')); if (!m) continue;
    m.releases = { i: { T: yes(value(r, 'TI')), M2: yes(value(r, 'M2I')), M3: yes(value(r, 'M3I')) }, j: { T: yes(value(r, 'TJ')), M2: yes(value(r, 'M2J')), M3: yes(value(r, 'M3J')) } };
  }

  // Slab properties and quadrilateral area objects.
  const slabMaterial = new Map<string, string>(), slabThickness = new Map<string, number>();
  for (const r of table(T, 'SLAB PROPERTIES 01 - GENERAL')) {
    const p = value(r, 'SlabProp', 'Property', 'Name'); if (p) slabMaterial.set(p, value(r, 'Material') ?? B.material.id);
  }
  for (const r of table(T, 'SLAB PROPERTIES 02 - SOLID SLABS', 'SLAB PROPERTIES 02 - SOLID SLAB', 'SLAB PROPERTY DEFINITIONS')) {
    const p = value(r, 'SlabProp', 'Property', 'Name'); if (p) slabThickness.set(p, num(value(r, 'Thickness', 'Thick')) * l);
  }
  const slabAssign = new Map<string, string>();
  for (const r of table(T, 'SLAB PROPERTY ASSIGNMENTS')) { const a = value(r, 'Area'); const p = value(r, 'SlabProp', 'Property'); if (a && p) slabAssign.set(a, p); }
  const shells: ShellElementDef[] = [];
  const shellName = new Map<string, string>();
  const areaRows = table(T, 'OBJECT GEOMETRY - AREAS 01 - GENERAL', 'OBJECT GEOMETRY - AREA OBJECTS', 'CONNECTIVITY - AREA');
  for (const r of areaRows) {
    const id = value(r, 'Area', 'Name'); if (!id) continue;
    const points: string[] = [];
    const count = num(value(r, 'NumPoints', 'NumJoints'));
    for (let k = 1; k <= Math.max(count, 84); k++) { const raw = value(r, `Point${k}`, `Joint${k}`, `Pt${k}`); if (!raw) { if (k > Math.max(count, 4)) break; continue; } const p = pid.get(raw); if (p && !points.includes(p)) points.push(p); }
    if (points.length !== 4) { B.warnings.push(`SAFE area ${id}: มี ${points.length} จุด; UCC รองรับ shell สี่จุด จึงข้าม`); continue; }
    const prop = value(r, 'SlabProp', 'Property') ?? slabAssign.get(id) ?? 'SLAB';
    const type = value(r, 'AreaType', 'Type') ?? 'Slab';
    const shell: ShellElementDef = { id, nodes: points as ShellElementDef['nodes'], material: B.material.id, thickness: slabThickness.get(prop) || num(value(r, 'Thickness', 'Thick')) * l || 0.2, kind: /wall|ramp/i.test(type) ? 'wall' : 'slab', sourcePanel: id, selfWeight: true };
    shells.push(shell); shellName.set(id, shell.id);
  }

  // Load patterns, point/surface/line loads, and combinations.
  for (const r of table(T, 'LOAD PATTERNS', 'LOAD PATTERN DEFINITIONS')) {
    const id = value(r, 'LoadPat', 'Name', 'LoadPattern'); if (id) B.addCase({ id, name: id, kind: caseKind(value(r, 'Type', 'DesignType') ?? id), selfWeight: num(value(r, 'SelfWtMult', 'SelfWeight')) || undefined });
  }
  const caseOf = (id: string) => { if (!B.cases.some((x) => x.id === id)) B.addCase({ id, name: id, kind: caseKind(id) }); return id; };
  for (const r of table(T, 'LOAD ASSIGNMENTS - POINT LOADS', 'POINT LOAD ASSIGNMENTS', 'JOINT LOADS - FORCE')) {
    const p = pointOf(r, 'Point', 'Joint'); if (!p) continue;
    const c = caseOf(value(r, 'LoadPat', 'LoadPattern', 'Case') ?? 'DL');
    const grav = num(value(r, 'Fgrav', 'Gravity')); const fz = value(r, 'FZ', 'F3') !== undefined ? num(value(r, 'FZ', 'F3')) * f : -grav * f;
    B.nodalLoads.push({ case: c, node: p, F: [num(value(r, 'FX', 'F1')) * f, num(value(r, 'FY', 'F2')) * f, fz, num(value(r, 'MX', 'M1')) * f * l, num(value(r, 'MY', 'M2')) * f * l, num(value(r, 'MZ', 'M3')) * f * l] });
  }
  const shellLoads: ShellLoad[] = [];
  for (const r of table(T, 'LOAD ASSIGNMENTS - SURFACE LOADS', 'AREA LOAD ASSIGNMENTS - UNIFORM', 'AREA LOADS - UNIFORM')) {
    const a = value(r, 'Area'); const shell = a && shellName.get(a); if (!shell) continue;
    const c = caseOf(value(r, 'LoadPat', 'LoadPattern', 'Case') ?? 'DL'); const load = num(value(r, 'Load', 'UniformLoad', 'Value')) * f / l ** 2;
    const dir = (value(r, 'Dir', 'Direction') ?? 'Gravity').toUpperCase();
    const vec: [number, number, number] = dir.startsWith('X') ? [load, 0, 0] : dir.startsWith('Y') ? [0, load, 0] : [0, 0, dir.startsWith('Z') ? load : -load];
    shellLoads.push({ case: c, shell, q: vec, src: a, kind: 'area' });
  }
  for (const r of table(T, 'LOAD ASSIGNMENTS - LINE OBJECTS - DISTRIBUTED LOADS', 'FRAME LOADS - DISTRIBUTED')) {
    const raw = value(r, 'Line', 'Frame'); const m = raw && lineId.get(raw); if (!m) continue;
    const c = caseOf(value(r, 'LoadPat', 'LoadPattern', 'Case') ?? 'DL'); const dir = (value(r, 'Dir', 'Direction') ?? 'Gravity').toUpperCase();
    const d = dir.startsWith('X') ? 'GX' : dir.startsWith('Y') ? 'GY' : 'GZ'; const sg = dir.startsWith('GRAV') ? -1 : 1;
    B.memberLoads.push({ case: c, member: m, dir: d, w: sg * num(value(r, 'FOverLA', 'Load', 'Value')) * f / l, w2: sg * num(value(r, 'FOverLB', 'Load2', 'Value2'), num(value(r, 'FOverLA', 'Load', 'Value'))) * f / l, a: num(value(r, 'RelDistA'), 0), b: num(value(r, 'RelDistB'), 1) });
  }
  const combos = new Map<string, Record<string, number>>();
  for (const r of table(T, 'LOAD COMBINATIONS', 'COMBINATION DEFINITIONS')) {
    const name = value(r, 'Combo', 'ComboName', 'Name'); const c = value(r, 'LoadName', 'CaseName', 'LoadCase', 'LoadPat'); if (!name || !c) continue;
    const factors = combos.get(name) ?? {}; factors[c] = (factors[c] ?? 0) + num(value(r, 'SF', 'ScaleFactor', 'Factor'), 1); combos.set(name, factors);
  }
  for (const [name, factors] of combos) B.combos.push({ id: name, name, factors, kind: isService(name) ? 'service' : 'strength' });

  const model = B.build(fileName.replace(/\.[^.]+$/, ''), 'SAFE .f2k');
  const used = new Set<string>([...model.members.flatMap((m) => [m.i, m.j]), ...shells.flatMap((s) => s.nodes), ...model.supports.map((s) => s.node), ...springs.map((s) => s.node)]);
  model.nodes = B.nodes.filter((n) => used.has(n.id)); model.shells = shells; model.shellLoads = shellLoads; model.springs = springs;
  model.analysis = { dim: '3D' };
  const slabs: SlabPanel[] = shells.filter((s) => s.kind === 'slab').map((s) => {
    const pts = s.nodes.map((id) => model.nodes.find((n) => n.id === id)!); const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y), zs = pts.map((p) => p.z);
    return { id: s.id, story: 'Datum', x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys), z: zs.reduce((a, b) => a + b, 0) / zs.length, type: 'two-way', thickness: s.thickness, dead: 0, live: 0, continuous: [false, false, false, false] };
  });
  if (slabs.length) model.meta = { ...(model.meta ?? {}), slabs };
  const stripCount = table(T, 'OBJECT GEOMETRY - DESIGN STRIPS').length;
  if (stripCount) B.warnings.push(`อ่าน geometry ของ design strip ${stripCount} แถวเพื่อการอ้างอิง แต่ UCC สร้างแถบออกแบบใหม่จากขอบเขตแผงพื้น`);
  return { model, warnings: B.warnings, summary: `${model.nodes.length} point · ${model.members.length} line · ${shells.length} slab area · ${model.cases.length} load pattern · ${model.combos.length} combo` };
}

/** Write a SAFE 2016-compatible text database in kN, m. */
export function writeF2K(model: Model): string {
  const { node, member } = numbering(model); const out: string[] = [];
  const add = (name: string, rows: string[]) => { if (rows.length) out.push(`TABLE:  "${name}"`, ...rows, ''); };
  const mat = model.materials[0];
  out.push(`File exported by UCC STRUCT for CSI SAFE - ${new Date().toISOString().slice(0, 10)}`, '');
  add('PROGRAM CONTROL', [row({ ProgramName: 'SAFE 2016', Version: '16.0.0', ProgLevel: 'Post Tensioning', CurrUnits: 'KN, m, C', ModelDatum: 0 })]);
  add('ADVANCED MODELING OPTIONS', [row({ '2DOnly': 'No', RigDiaTop: 'No', NoOffsets: 'No' })]);
  add('AUTOMATIC SLAB MESH OPTIONS', [row({ MeshOpt: 'None', Localize: 'No', Merge: 'Yes', MaxSize: 1.5 })]);
  add('MATERIAL PROPERTIES 01 - GENERAL', model.materials.map((m) => row({ Material: matName(m), Type: 'Concrete', Grade: `C${Math.round(m.fc ?? 24)}` })));
  add('MATERIAL PROPERTIES 02 - BASIC MECHANICAL PROPERTIES', model.materials.map((m) => row({ Material: matName(m), UnitWeight: m.gamma, UnitMass: m.gamma / 9.80665, E: m.E, U: Math.max(0, m.E / (2 * m.G) - 1), A: 9.9e-6 })));
  add('MATERIAL PROPERTIES 03 - CONCRETE', model.materials.map((m) => row({ Material: matName(m), Fc: (m.fc ?? 24) * 1000, LtWtConc: 'No' })));
  add('OBJECT GEOMETRY - POINT COORDINATES', model.nodes.map((n) => row({ Point: node.get(n.id)!, GlobalX: n.x, GlobalY: n.y, GlobalZ: n.z, SpecialPt: 'Yes' })));

  const shellProps = new Map<string, { name: string; thickness: number; material: string }>();
  for (const s of model.shells ?? []) { const key = `${s.material}|${fmtN(s.thickness)}`; if (!shellProps.has(key)) shellProps.set(key, { name: `S${shellProps.size + 1}-${Math.round(s.thickness * 1000)}`, thickness: s.thickness, material: s.material }); }
  const propFor = (s: ShellElementDef) => shellProps.get(`${s.material}|${fmtN(s.thickness)}`)!;
  add('SLAB PROPERTIES 01 - GENERAL', [...shellProps.values()].map((p) => row({ SlabProp: p.name, SlabType: 'Slab', AnalysisType: 'Shell-Thick', Material: matName(model.materials.find((m) => m.id === p.material) ?? mat) })));
  add('SLAB PROPERTIES 02 - SOLID SLABS', [...shellProps.values()].map((p) => row({ SlabProp: p.name, Thickness: p.thickness, Type: 'Slab' })));
  add('OBJECT GEOMETRY - AREAS 01 - GENERAL', (model.shells ?? []).map((s) => row({ Area: s.id, AreaType: s.kind === 'wall' || s.kind === 'core' ? 'Wall' : 'Slab', NumPoints: 4, Point1: node.get(s.nodes[0])!, Point2: node.get(s.nodes[1])!, Point3: node.get(s.nodes[2])!, Point4: node.get(s.nodes[3])! })));
  add('SLAB PROPERTY ASSIGNMENTS', (model.shells ?? []).filter((s) => s.kind !== 'wall' && s.kind !== 'core').map((s) => row({ Area: s.id, SlabProp: propFor(s).name })));

  // SAFE beam tables are useful for band beams and drop beams at the datum plane.
  add('BEAM PROPERTIES 01 - GENERAL', model.sections.map((s) => row({ BeamProp: s.id, Material: matName(mat), Shape: s.shape?.kind === 'rect' ? 'Rectangular' : 'General', Area: s.A, I33: s.I33, I22: s.I22, TorsConst: s.J })));
  add('BEAM PROPERTIES 02 - RECTANGULAR BEAM', model.sections.filter((s) => s.shape?.kind === 'rect').map((s) => row({ BeamProp: s.id, Width: s.shape!.b, Depth: s.shape!.h })));
  add('COLUMN PROPERTIES 01 - GENERAL', model.sections.map((s) => row({ ColumnProp: s.id, Material: matName(mat), Shape: s.shape?.kind === 'rect' ? 'Rectangular' : 'General', Area: s.A, I33: s.I33, I22: s.I22, TorsConst: s.J })));
  add('COLUMN PROPERTIES 02 - RECTANGULAR COLUMN', model.sections.filter((s) => s.shape?.kind === 'rect').map((s) => row({ ColumnProp: s.id, Width: s.shape!.b, Depth: s.shape!.h })));
  add('OBJECT GEOMETRY - LINES 01 - GENERAL', model.members.map((m) => row({ Line: member.get(m.id)!, LineType: m.kind === 'column' ? 'Column' : 'Beam', PointI: node.get(m.i)!, PointJ: node.get(m.j)! })));
  add('BEAM PROPERTY ASSIGNMENTS', model.members.filter((m) => m.kind !== 'column').map((m) => row({ Line: member.get(m.id)!, BeamProp: m.section })));
  add('COLUMN PROPERTY ASSIGNMENTS', model.members.filter((m) => m.kind === 'column').map((m) => row({ Line: member.get(m.id)!, ColumnProp: m.section })));
  add('BEAM END RELEASES', model.members.filter((m) => m.releases).map((m) => row({ Line: member.get(m.id)!, TI: m.releases?.i?.T ? 'Yes' : 'No', M2I: m.releases?.i?.M2 ? 'Yes' : 'No', M3I: m.releases?.i?.M3 ? 'Yes' : 'No', TJ: m.releases?.j?.T ? 'Yes' : 'No', M2J: m.releases?.j?.M2 ? 'Yes' : 'No', M3J: m.releases?.j?.M3 ? 'Yes' : 'No' })));

  add('POINT RESTRAINT ASSIGNMENTS', model.supports.map((s) => row({ Point: node.get(s.node)!, U1: s.fix[0] ? 'Yes' : 'No', U2: s.fix[1] ? 'Yes' : 'No', U3: s.fix[2] ? 'Yes' : 'No', R1: s.fix[3] ? 'Yes' : 'No', R2: s.fix[4] ? 'Yes' : 'No', R3: s.fix[5] ? 'Yes' : 'No' })));
  const springNames = new Map((model.springs ?? []).map((s, i) => [s, `UCC-SPR-${i + 1}`]));
  add('SPRING PROPERTIES - POINT', (model.springs ?? []).map((s) => row({ SpringProp: springNames.get(s)!, U1: s.k[0], U2: s.k[1], U3: s.k[2], R1: s.k[3], R2: s.k[4], R3: s.k[5] })));
  add('POINT SPRING ASSIGNMENTS', (model.springs ?? []).map((s) => row({ Point: node.get(s.node)!, SpringProp: springNames.get(s)! })));

  add('LOAD PATTERNS', model.cases.map((c) => row({ LoadPat: c.id, Type: PAT[c.kind], SelfWtMult: c.selfWeight ?? 0 })));
  add('LOAD CASES 01 - GENERAL', model.cases.map((c) => row({ LoadCase: c.id, Type: 'Linear Static', DesignType: PAT[c.kind] })));
  add('LOAD CASES 06 - LOADS APPLIED', model.cases.map((c) => row({ LoadCase: c.id, LoadType: 'Load pattern', LoadName: c.id, LoadSF: 1 })));
  add('LOAD ASSIGNMENTS - POINT LOADS', model.nodalLoads.map((x) => row({ Point: node.get(x.node)!, LoadPat: x.case, FX: x.F[0], FY: x.F[1], FZ: x.F[2], MX: x.F[3], MY: x.F[4], MZ: x.F[5] })));
  add('LOAD ASSIGNMENTS - SURFACE LOADS', (model.shellLoads ?? []).flatMap((x) => {
    const rows: string[] = []; const [qx, qy, qz] = x.q;
    if (qx) rows.push(row({ Area: x.shell, LoadPat: x.case, Direction: 'X', Load: qx }));
    if (qy) rows.push(row({ Area: x.shell, LoadPat: x.case, Direction: 'Y', Load: qy }));
    if (qz) rows.push(row({ Area: x.shell, LoadPat: x.case, Direction: qz < 0 ? 'Gravity' : 'Z', Load: Math.abs(qz) }));
    return rows;
  }));
  add('LOAD ASSIGNMENTS - LINE OBJECTS - DISTRIBUTED LOADS', model.memberLoads.map((x) => row({ Line: member.get(x.member)!, LoadPat: x.case, Direction: x.dir === 'GZ' && x.w < 0 ? 'Gravity' : x.dir, RelDistA: x.a ?? 0, RelDistB: x.b ?? 1, FOverLA: x.dir === 'GZ' && x.w < 0 ? -x.w : x.w, FOverLB: x.dir === 'GZ' && (x.w2 ?? x.w) < 0 ? -(x.w2 ?? x.w) : (x.w2 ?? x.w) })));
  add('LOAD COMBINATIONS', model.combos.flatMap((c) => Object.entries(c.factors).map(([k, v]) => row({ Combo: c.id, ComboType: 'Linear Add', LoadName: k, SF: v, Design: c.kind === 'service' ? 'Service' : 'Strength' }))));

  // Generate SAFE-style design strips from UCC slab panels. Widths are split equally about the centreline.
  const strips = (model.meta?.slabs ?? []).flatMap((p) => {
    const lx = p.x1 - p.x0, ly = p.y1 - p.y0, w = Math.min(lx, ly) / 4;
    return [
      { id: `${p.id}-X-C1`, layer: 'A', a: [p.x0, p.y0 + w / 2], b: [p.x1, p.y0 + w / 2], width: w },
      { id: `${p.id}-X-M`, layer: 'A', a: [p.x0, (p.y0 + p.y1) / 2], b: [p.x1, (p.y0 + p.y1) / 2], width: Math.max(0, ly - 2 * w) },
      { id: `${p.id}-X-C2`, layer: 'A', a: [p.x0, p.y1 - w / 2], b: [p.x1, p.y1 - w / 2], width: w },
      { id: `${p.id}-Y-C1`, layer: 'B', a: [p.x0 + w / 2, p.y0], b: [p.x0 + w / 2, p.y1], width: w },
      { id: `${p.id}-Y-M`, layer: 'B', a: [(p.x0 + p.x1) / 2, p.y0], b: [(p.x0 + p.x1) / 2, p.y1], width: Math.max(0, lx - 2 * w) },
      { id: `${p.id}-Y-C2`, layer: 'B', a: [p.x1 - w / 2, p.y0], b: [p.x1 - w / 2, p.y1], width: w },
    ].filter((s) => s.width > 1e-9).map((s) => ({ ...s, z: p.z }));
  });
  const pointByCoord = new Map(model.nodes.map((n) => [`${n.x.toFixed(7)}|${n.y.toFixed(7)}|${n.z.toFixed(7)}`, node.get(n.id)!]));
  add('OBJECT GEOMETRY - DESIGN STRIPS', strips.flatMap((s) => {
    const a = pointByCoord.get(`${s.a[0].toFixed(7)}|${s.a[1].toFixed(7)}|${s.z.toFixed(7)}`), b = pointByCoord.get(`${s.b[0].toFixed(7)}|${s.b[1].toFixed(7)}|${s.z.toFixed(7)}`);
    return a && b ? [row({ Strip: s.id, PointI: a, PointJ: b, Layer: s.layer, StartWidthLeft: s.width / 2, StartWidthRight: s.width / 2, EndWidthLeft: s.width / 2, EndWidthRight: s.width / 2 })] : [];
  }));
  out.push('END TABLE DATA', '');
  return out.join('\r\n');
}
