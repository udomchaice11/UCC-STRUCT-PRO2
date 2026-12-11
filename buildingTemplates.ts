import type { LoadCase, Material, MemberDef, Model, NodeDef, Section, ShellElementDef, ShellLoad } from './types';

export type RoofPreset = 'none' | 'rc-deck' | 'steel-gable' | 'steel-hip' | 'steel-shed';
export type TrussPreset = 'pratt' | 'howe' | 'warren' | 'fink';

/** Optional helpers applied after the regular grid building is generated. */
export interface BuildingTemplateOptions {
  shearWalls?: boolean;
  liftCore?: boolean;
  stair?: boolean;
  liftMachineRoom?: boolean;
  rooftopWaterTankM3?: number;
  undergroundWaterTank?: boolean;
  liftPit?: boolean;
  retainingWall?: boolean;
  buildingJoint?: boolean;
  mixedSteelColumns?: boolean;
  pileFoundation?: boolean;
  roof?: RoofPreset;
  truss?: TrussPreset;
  roofRise?: number;
  purlinSpacing?: number;
  solarLoad?: number;
  parapetLoad?: number;
  /** Project geotechnical/hydrostatic inputs. Zero means "not supplied"; no lateral pressure is generated. */
  soilActiveCoefficient?: number;
  soilUnitWeight?: number;
  soilSurcharge?: number;
  waterDepth?: number;
  waterUnitWeight?: number;
  liftPitDepth?: number;
  undergroundTankDepth?: number;
  retainingWallHeight?: number;
  /** User-supplied net roof uplift and connection resistance; zero means not supplied. */
  roofUpliftPressure?: number;
  roofConnectionCapacity?: number;
}

export const defaultBuildingTemplates: Required<BuildingTemplateOptions> = {
  shearWalls: false,
  liftCore: false,
  stair: false,
  liftMachineRoom: false,
  rooftopWaterTankM3: 0,
  undergroundWaterTank: false,
  liftPit: false,
  retainingWall: false,
  buildingJoint: false,
  mixedSteelColumns: false,
  pileFoundation: false,
  roof: 'none',
  truss: 'pratt',
  roofRise: 2,
  purlinSpacing: 1.2,
  solarLoad: 0,
  parapetLoad: 0,
  soilActiveCoefficient: 0,
  soilUnitWeight: 0,
  soilSurcharge: 0,
  waterDepth: 0,
  waterUnitWeight: 9.81,
  liftPitDepth: 1.8,
  undergroundTankDepth: 3,
  retainingWallHeight: 3,
  roofUpliftPressure: 0,
  roofConnectionCapacity: 0,
};

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-7;
const safe = (value: string) => value.replace(/[^A-Za-z0-9_-]/g, '_');

function rectSection(id: string, name: string, b: number, h: number): Section {
  const a = Math.max(b, h), c = Math.min(b, h);
  const beta = 1 / 3 - 0.21 * (c / a) * (1 - c ** 4 / (12 * a ** 4));
  return { id, name, A: b * h, I33: b * h ** 3 / 12, I22: h * b ** 3 / 12, J: beta * a * c ** 3, shape: { kind: 'rect', b, h } };
}

function ensureSteel(model: Model) {
  if (!model.materials.some((item) => item.id === 'STEEL')) {
    model.materials.push({ id: 'STEEL', name: 'เหล็กโครงสร้าง Fy 245 MPa', E: 200_000_000, G: 76_923_077, gamma: 77, fy: 245, poisson: 0.3 });
  }
  if (!model.sections.some((item) => item.id === 'STEEL-H')) {
    model.sections.push({ id: 'STEEL-H', name: 'Steel H helper 200×200', A: 0.00635, I33: 4.72e-5, I22: 1.60e-5, J: 3.9e-7 });
  }
  if (!model.sections.some((item) => item.id === 'STEEL-L')) {
    model.sections.push({ id: 'STEEL-L', name: 'Steel brace helper', A: 0.0020, I33: 2.5e-6, I22: 2.5e-6, J: 3.5e-8 });
  }
}

function ensureNode(model: Model, id: string, x: number, y: number, z: number) {
  const found = model.nodes.find((node) => near(node.x, x) && near(node.y, y) && near(node.z, z));
  if (found) return found.id;
  let unique = id;
  for (let i = 2; model.nodes.some((node) => node.id === unique); i++) unique = `${id}-${i}`;
  model.nodes.push({ id: unique, x, y, z });
  return unique;
}

function nodeAt(model: Model, x: number, y: number, z: number) {
  return model.nodes.find((node) => near(node.x, x) && near(node.y, y) && near(node.z, z))?.id;
}

function addFeature(model: Model, id: string, type: string, note: string, sourceIds: string[] = []) {
  model.meta ??= {};
  model.meta.features ??= [];
  model.meta.features.push({ id, type, note, sourceIds });
}

function addWarning(model: Model, message: string) {
  model.meta ??= {};
  model.meta.validationWarnings ??= [];
  if (!model.meta.validationWarnings.includes(message)) model.meta.validationWarnings.push(message);
}

function addWallStrip(model: Model, id: string, a: [number, number], b: [number, number], levels: number[], kind: ShellElementDef['kind']) {
  const material = model.materials[0]?.id;
  if (!material) return [];
  const ids: string[] = [];
  for (let k = 1; k < levels.length; k++) {
    const corners = [
      ensureNode(model, `${id}-A${k - 1}`, a[0], a[1], levels[k - 1]),
      ensureNode(model, `${id}-B${k - 1}`, b[0], b[1], levels[k - 1]),
      ensureNode(model, `${id}-B${k}`, b[0], b[1], levels[k]),
      ensureNode(model, `${id}-A${k}`, a[0], a[1], levels[k]),
    ] as [string, string, string, string];
    const shellId = `${id}-${k}`;
    model.shells ??= [];
    if (!model.shells.some((shell) => shell.id === shellId)) model.shells.push({ id: shellId, nodes: corners, material, thickness: 0.20, kind, selfWeight: true });
    ids.push(shellId);
  }
  return ids;
}

function addBelowGradeBox(model: Model, id: string, x0: number, y0: number, x1: number, y1: number, z0: number, z1: number,
  pressure: { Ka: number; soilUnitWeight: number; surcharge: number; waterDepth: number; waterUnitWeight: number }) {
  const material = model.materials[0]?.id;
  if (!material || !(z1 > z0)) return [];
  const pts: [number, number, number][] = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  const nodes = pts.map(([x, y, z], index) => ensureNode(model, `${id}-N${index + 1}`, x, y, z));
  const faces: [number, number, number, number][] = [[0, 1, 2, 3], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]];
  model.shells ??= []; model.shellLoads ??= [];
  const shellIds: string[] = [];
  for (let i = 0; i < faces.length; i++) {
    const shell = `${id}-SH${i + 1}`;
    if (!model.shells.some((item) => item.id === shell)) model.shells.push({ id: shell, nodes: faces[i].map((q) => nodes[q]) as [string, string, string, string], material, thickness: i ? 0.20 : 0.25, kind: 'general', selfWeight: true });
    shellIds.push(shell);
  }
  for (const node of nodes.slice(0, 4)) if (!model.supports.some((support) => support.node === node)) model.supports.push({ node, fix: [true, true, true, true, true, true] });
  const h = z1 - z0;
  const valid = pressure.Ka > 0 && pressure.soilUnitWeight > 0 && pressure.surcharge >= 0 && pressure.waterDepth >= 0 && pressure.waterUnitWeight > 0;
  if (valid) {
    // Area-equivalent average pressure: Ka(qs + γH/2) + γw hw²/(2H).
    const hw = Math.min(h, pressure.waterDepth);
    const q = pressure.Ka * (pressure.surcharge + pressure.soilUnitWeight * h / 2) + pressure.waterUnitWeight * hw ** 2 / (2 * h);
    const loads: [number, [number, number, number]][] = [[1, [0, q, 0]], [2, [-q, 0, 0]], [3, [0, -q, 0]], [4, [q, 0, 0]]];
    for (const [face, vector] of loads) model.shellLoads.push({ case: 'SDL', shell: `${id}-SH${face + 1}`, q: vector, src: id, kind: 'area' });
  } else addWarning(model, `${id}: ยังไม่ใส่แรงดิน/น้ำ เพราะต้องกรอก Ka, หน่วยน้ำหนักดิน, surcharge และระดับน้ำจากข้อมูลโครงการ`);
  return shellIds;
}

function roofPerimeterMembers(model: Model, z: number) {
  const nodes = new Map(model.nodes.map((node) => [node.id, node]));
  const xs = (model.meta?.gridX ?? []).map((g) => g.x), ys = (model.meta?.gridY ?? []).map((g) => g.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  return model.members.filter((member) => {
    const a = nodes.get(member.i), b = nodes.get(member.j);
    if (!a || !b || !near(a.z, z) || !near(b.z, z) || member.kind === 'column') return false;
    return (near(a.x, minX) && near(b.x, minX)) || (near(a.x, maxX) && near(b.x, maxX)) || (near(a.y, minY) && near(b.y, minY)) || (near(a.y, maxY) && near(b.y, maxY));
  });
}

function addRoof(model: Model, options: Required<BuildingTemplateOptions>, xs: number[], ys: number[], levels: number[]) {
  if (options.roof === 'none' || options.roof === 'rc-deck') return;
  ensureSteel(model);
  const top = levels.at(-1)!;
  const yMid = (ys[0] + ys.at(-1)!) / 2;
  const rise = Math.max(0.5, options.roofRise);
  const ridge: string[] = [];
  xs.forEach((x, i) => ridge.push(ensureNode(model, `ROOF-RIDGE-${i + 1}`, x, options.roof === 'steel-shed' ? ys.at(-1)! : yMid, top + rise)));
  const source: string[] = [];
  const add = (id: string, i: string | undefined, j: string | undefined, kind: MemberDef['kind'] = 'brace') => {
    if (!i || !j || i === j) return;
    model.members.push({ id, i, j, section: 'STEEL-L', material: 'STEEL', kind, releases: { i: { M2: true, M3: true }, j: { M2: true, M3: true } } });
    source.push(id);
  };
  xs.forEach((x, i) => {
    const left = nodeAt(model, x, ys[0], top), right = nodeAt(model, x, ys.at(-1)!, top);
    add(`ROOF-RAFTER-${i + 1}A`, left, ridge[i]);
    if (options.roof !== 'steel-shed') add(`ROOF-RAFTER-${i + 1}B`, ridge[i], right);
    else add(`ROOF-RAFTER-${i + 1}B`, ridge[i], right);
    if (i) add(`ROOF-RIDGE-BEAM-${i}`, ridge[i - 1], ridge[i], 'beam');
  });
  // Purlin helper lines at both slopes; their spacing is reported and the members provide explicit load paths.
  const fractions = Math.max(1, Math.ceil(Math.hypot(yMid - ys[0], rise) / Math.max(0.3, options.purlinSpacing)));
  for (let q = 1; q < fractions; q++) {
    const t = q / fractions;
    for (const side of [-1, 1] as const) {
      const yy = side < 0 ? ys[0] + (yMid - ys[0]) * t : ys.at(-1)! + (yMid - ys.at(-1)!) * t;
      const zz = top + rise * t;
      let previous: string | undefined;
      xs.forEach((x, i) => {
        const node = ensureNode(model, `ROOF-P-${side}-${q}-${i}`, x, yy, zz);
        if (previous) add(`ROOF-PURLIN-${side}-${q}-${i}`, previous, node, 'beam');
        previous = node;
      });
    }
  }
  // Plan bracing between ridge lines.
  for (let i = 1; i < ridge.length; i += 2) {
    add(`ROOF-BRACE-${i}A`, nodeAt(model, xs[i - 1], ys[0], top), ridge[i]);
    add(`ROOF-BRACE-${i}B`, ridge[i - 1], nodeAt(model, xs[i], ys.at(-1)!, top));
  }
  addFeature(model, 'TPL-roof', options.roof, `หลังคา ${options.roof} · truss ${options.truss} · purlin spacing ${options.purlinSpacing} m`, source);
}

/** Add selectable building helpers while retaining a single traceable Model object. */
export function applyBuildingTemplates(source: Model, raw: BuildingTemplateOptions | undefined): Model {
  const options = { ...defaultBuildingTemplates, ...(raw ?? {}) };
  if (!raw || Object.keys(defaultBuildingTemplates).every((key) => options[key as keyof typeof options] === defaultBuildingTemplates[key as keyof typeof defaultBuildingTemplates])) return source;
  const model = clone(source);
  model.shells ??= []; model.shellLoads ??= [];
  const xs = [...(model.meta?.gridX ?? []).map((g) => g.x)].sort((a, b) => a - b);
  const ys = [...(model.meta?.gridY ?? []).map((g) => g.y)].sort((a, b) => a - b);
  const levels = [...(model.meta?.stories ?? []).map((s) => s.z)].sort((a, b) => a - b);
  if (xs.length < 2 || ys.length < 2 || levels.length < 2) return model;
  const xBay = Math.max(0, Math.floor((xs.length - 2) / 2));
  const yBay = Math.max(0, Math.floor((ys.length - 2) / 2));
  const x0 = xs[xBay], x1 = xs[xBay + 1], y0 = ys[yBay], y1 = ys[yBay + 1];
  const top = levels.at(-1)!;
  const pressure = { Ka: options.soilActiveCoefficient, soilUnitWeight: options.soilUnitWeight, surcharge: options.soilSurcharge,
    waterDepth: options.waterDepth, waterUnitWeight: options.waterUnitWeight };

  if (options.shearWalls) {
    const ids = [
      ...addWallStrip(model, 'TPL-SW-X0', [xs[0], y0], [xs[0], y1], levels, 'wall'),
      ...addWallStrip(model, 'TPL-SW-X1', [xs.at(-1)!, y0], [xs.at(-1)!, y1], levels, 'wall'),
    ];
    addFeature(model, 'TPL-shear-walls', 'shear-wall', 'กำแพงรับแรงเฉือนคู่ตามแนวกริด ต่อเนื่องถึงฐาน', ids);
  }
  if (options.liftCore) {
    const ids = [
      ...addWallStrip(model, 'TPL-CORE-A', [x0, y0], [x1, y0], levels, 'core'),
      ...addWallStrip(model, 'TPL-CORE-B', [x1, y0], [x1, y1], levels, 'core'),
      ...addWallStrip(model, 'TPL-CORE-C', [x1, y1], [x0, y1], levels, 'core'),
      ...addWallStrip(model, 'TPL-CORE-D', [x0, y1], [x0, y0], levels, 'core'),
    ];
    addFeature(model, 'TPL-lift-core', 'lift-core', 'แกนลิฟต์สี่ด้านในช่องกริดกลาง · shell 0.20 m', ids);
  }
  if (options.mixedSteelColumns || options.stair || options.roof !== 'none' && options.roof !== 'rc-deck') ensureSteel(model);
  if (options.mixedSteelColumns) {
    const nodes = new Map(model.nodes.map((node) => [node.id, node]));
    const changed: string[] = [];
    for (const member of model.members) {
      if (member.kind !== 'column') continue;
      const a = nodes.get(member.i); if (!a) continue;
      const corner = (near(a.x, xs[0]) || near(a.x, xs.at(-1)!)) && (near(a.y, ys[0]) || near(a.y, ys.at(-1)!));
      if (!corner) continue;
      member.material = 'STEEL'; member.section = 'STEEL-H'; changed.push(member.id);
    }
    addFeature(model, 'TPL-mixed-steel', 'mixed-steel-columns', 'เปลี่ยนเสามุมเป็นเหล็กโครงสร้างและเก็บเสาอื่นเป็น คสล.', changed);
  }
  if (options.stair) {
    const ids: string[] = [];
    for (let k = 1; k < levels.length; k++) {
      const zMid = (levels[k - 1] + levels[k]) / 2;
      const landing = ensureNode(model, `TPL-STAIR-L${k}`, (xs[0] + xs[1]) / 2, (ys[0] + ys[1]) / 2, zMid);
      const low = nodeAt(model, xs[0], ys[0], levels[k - 1]);
      const high = nodeAt(model, xs[1], ys[1], levels[k]);
      if (low && high) {
        for (const [suffix, i, j] of [['A', low, landing], ['B', landing, high]] as const) {
          const id = `TPL-STAIR-${k}${suffix}`;
          model.members.push({ id, i, j, section: 'STEEL-L', material: 'STEEL', kind: 'brace' }); ids.push(id);
        }
      }
    }
    addFeature(model, 'TPL-stair', 'stair', 'บันไดสองช่วงพร้อมชานพักในช่องกริดแรก; ตรวจรายละเอียดพื้นบันไดและจุดต่อก่อนออกแบบ', ids);
  }
  if (options.liftMachineRoom) {
    const h = 2.8, ids: string[] = [];
    const corners: [number, number][] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    const low = corners.map(([x, y]) => ensureNode(model, `TPL-LMR-L-${safe(`${x}-${y}`)}`, x, y, top));
    const high = corners.map(([x, y]) => ensureNode(model, `TPL-LMR-H-${safe(`${x}-${y}`)}`, x, y, top + h));
    corners.forEach((_, i) => {
      const next = (i + 1) % 4;
      for (const [name, a, b, kind] of [[`C${i + 1}`, low[i], high[i], 'column'], [`B${i + 1}`, high[i], high[next], 'beam']] as const) {
        const id = `TPL-LMR-${name}`; model.members.push({ id, i: a, j: b, section: model.sections[0].id, material: model.materials[0].id, kind }); ids.push(id);
      }
      model.nodalLoads.push({ case: 'SDL', node: high[i], F: [0, 0, -7.5, 0, 0, 0] });
    });
    addFeature(model, 'TPL-lift-machine-room', 'lift-machine-room', 'ห้องเครื่องลิฟต์สูง 2.8 m พร้อม SDL ตั้งต้น 30 kN; ปรับตามผู้ผลิต', ids);
  }
  if (options.rooftopWaterTankM3 > 0) {
    const target = model.nodes.filter((node) => near(node.z, top)).sort((a, b) => Math.hypot(a.x - (x0 + x1) / 2, a.y - (y0 + y1) / 2) - Math.hypot(b.x - (x0 + x1) / 2, b.y - (y0 + y1) / 2)).slice(0, 4);
    const force = options.rooftopWaterTankM3 * 9.81 / Math.max(1, target.length);
    target.forEach((node) => model.nodalLoads.push({ case: 'SDL', node: node.id, F: [0, 0, -force, 0, 0, 0] }));
    addFeature(model, 'TPL-rooftop-tank', 'rooftop-water-tank', `น้ำ ${options.rooftopWaterTankM3} m³ = ${(options.rooftopWaterTankM3 * 9.81).toFixed(1)} kN กระจายลง ${target.length} joints`, target.map((n) => n.id));
  }
  if (options.undergroundWaterTank) {
    const depth = Math.max(0.5, options.undergroundTankDepth);
    const ids = addBelowGradeBox(model, 'TPL-UGT', xs[0], ys[0], xs[1], ys[1], levels[0] - depth, levels[0], pressure);
    addFeature(model, 'TPL-underground-tank', 'underground-water-tank', `ถังน้ำใต้ดินลึก ${depth} m · ใช้ Ka=${options.soilActiveCoefficient || 'ยังไม่กรอก'}, γsoil=${options.soilUnitWeight || 'ยังไม่กรอก'} kN/m³, surcharge=${options.soilSurcharge} kPa, water depth=${options.waterDepth} m`, ids);
  }
  if (options.liftPit) {
    const depth = Math.max(0.5, options.liftPitDepth);
    const ids = addBelowGradeBox(model, 'TPL-LIFT-PIT', x0, y0, x1, y1, levels[0] - depth, levels[0], pressure);
    addFeature(model, 'TPL-lift-pit', 'lift-pit', `บ่อลิฟต์ลึก ${depth} m · ค่าแรงดิน/น้ำมาจากช่องข้อมูลโครงการ ไม่ใช้ค่าดินตั้งต้น`, ids);
  }
  if (options.retainingWall) {
    const h = Math.max(0.5, options.retainingWallHeight);
    const ids = addWallStrip(model, 'TPL-RETAIN', [xs[0], ys[0]], [xs.at(-1)!, ys[0]], [levels[0] - h, levels[0]], 'wall');
    const valid = pressure.Ka > 0 && pressure.soilUnitWeight > 0 && pressure.waterUnitWeight > 0;
    if (valid) {
      const hw = Math.min(h, pressure.waterDepth);
      const q = pressure.Ka * (pressure.surcharge + pressure.soilUnitWeight * h / 2) + pressure.waterUnitWeight * hw ** 2 / (2 * h);
      model.shellLoads ??= [];
      ids.forEach((shell) => model.shellLoads!.push({ case: 'SDL', shell, q: [0, q, 0], src: 'TPL-retaining-wall', kind: 'area' }));
    } else addWarning(model, 'TPL-RETAIN: ยังไม่ใส่แรงดิน/น้ำ เพราะต้องกรอก Ka, หน่วยน้ำหนักดิน, surcharge และระดับน้ำจากข้อมูลโครงการ');
    addFeature(model, 'TPL-retaining-wall', 'retaining-wall', `กำแพงกันดินสูง ${h} m · แรงดันเฉลี่ย Ka(qs+γH/2)+γw·hw²/(2H) จากค่าที่ผู้ใช้กรอก`, ids);
  }
  if (options.pileFoundation) {
    model.meta ??= {}; model.meta.foundations = model.supports.map((support) => ({ node: support.node, count: 4, diameter: 0.35, spacing: 1.05, thickness: 0.65, pileLength: 12, useInAnalysis: false }));
    addFeature(model, 'TPL-piles', 'pile-foundation', `ฐานรากเสาเข็ม 4 ต้นตั้งต้น ${model.supports.length} ฐาน; ต้องกรอกกำลังและ stiffness ก่อน feedback analysis`, model.supports.map((s) => s.node));
  }
  if (options.buildingJoint) addFeature(model, 'TPL-building-joint', 'building-attachment-joint', 'แนวต่ออาคารเดิมตามด้าน +X ถูกบันทึกเป็น non-structural separation; กำหนด gap/anchor และ spring ตามรายละเอียดจริง', model.nodes.filter((n) => near(n.x, xs.at(-1)!)).map((n) => n.id));

  addRoof(model, options, xs, ys, levels);
  if (options.roofUpliftPressure > 0) {
    if (!model.cases.some((item) => item.id === 'WUP')) model.cases.push({ id: 'WUP', name: 'Net roof uplift · user input', kind: 'wind' });
    const roofNodes = model.nodes.filter((node) => node.z > top + 1e-7 || near(node.z, top));
    const area = (xs.at(-1)! - xs[0]) * (ys.at(-1)! - ys[0]);
    const uplift = options.roofUpliftPressure * area / Math.max(1, roofNodes.length);
    roofNodes.forEach((node) => model.nodalLoads.push({ case: 'WUP', node: node.id, F: [0, 0, uplift, 0, 0, 0] }));
    if (!model.combos.some((item) => item.id === 'U-ROOF-UPLIFT')) {
      const factors = Object.fromEntries(model.cases.filter((item) => item.kind === 'dead' || item.kind === 'superdead').map((item) => [item.id, 0.9]));
      model.combos.push({ id: 'U-ROOF-UPLIFT', name: '0.9D + WUP', kind: 'strength', factors: { ...factors, WUP: 1 } });
    }
    const capacity = options.roofConnectionCapacity > 0 ? options.roofConnectionCapacity * roofNodes.length : 0;
    if (!capacity) addWarning(model, 'หลังคา: มีแรง uplift แล้ว แต่ยังไม่กรอกกำลังรับแรงดึงของจุดต่อหลังคาต่อ support (kN/จุด)');
    else if (capacity + 1e-9 < options.roofUpliftPressure * area) addWarning(model, `หลังคา: กำลังจุดต่อรวม ${capacity.toFixed(1)} kN น้อยกว่า uplift ${(options.roofUpliftPressure * area).toFixed(1)} kN`);
    addFeature(model, 'TPL-roof-uplift', 'roof-uplift', `Net uplift ${options.roofUpliftPressure} kPa · รวม ${(options.roofUpliftPressure * area).toFixed(1)} kN · connection capacity ${options.roofConnectionCapacity || 'ยังไม่กรอก'} kN/จุด`, roofNodes.map((node) => node.id));
  }
  const roofPanels = (model.meta?.slabs ?? []).filter((panel) => near(panel.z, top));
  if (options.solarLoad > 0) {
    // Explicit equivalent line loads avoid double counting when slabs are later auto-meshed.
    // The feature trace retains the roof area and source intensity for review.
    
    const roofArea = roofPanels.reduce((sum, panel) => sum + (panel.x1 - panel.x0) * (panel.y1 - panel.y0), 0);
    const perimeter = roofPerimeterMembers(model, top);
    const totalLength = perimeter.reduce((sum, member) => {
      const a = model.nodes.find((n) => n.id === member.i)!, b = model.nodes.find((n) => n.id === member.j)!;
      return sum + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    }, 0);
    const w = totalLength ? options.solarLoad * roofArea / totalLength : 0;
    perimeter.forEach((member) => model.memberLoads.push({ case: 'SDL', member: member.id, dir: 'GZ', w: -w, src: 'TPL-solar', assignment: 'slab' }));
    addFeature(model, 'TPL-solar', 'solar-cells', `Solar SDL ${options.solarLoad} kN/m² · รวม ${(options.solarLoad * roofArea).toFixed(1)} kN`, perimeter.map((m) => m.id));
  }
  if (options.parapetLoad > 0) {
    const perimeter = roofPerimeterMembers(model, top);
    perimeter.forEach((member) => model.memberLoads.push({ case: 'SDL', member: member.id, dir: 'GZ', w: -options.parapetLoad, src: 'TPL-parapet', assignment: 'frame' }));
    addFeature(model, 'TPL-parapet', 'dummy-wall-load-path', `Dummy wall/parapet ${options.parapetLoad} kN/m ลงคานขอบหลังคาโดยตรง`, perimeter.map((m) => m.id));
  }
  return model;
}
