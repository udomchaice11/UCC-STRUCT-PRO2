import type { Section } from './types';

const EPS = 1e-12;
const positive = (name: string, value: number) => {
  if (!(Number.isFinite(value) && value > 0)) throw new Error(`${name} must be a positive finite number`);
};

export interface BuiltUpISectionInput {
  id: string;
  name?: string;
  /** Overall depth and plate dimensions, m. Flanges and web are centred on the same vertical axis. */
  depth: number;
  webThickness: number;
  topFlangeWidth: number;
  topFlangeThickness: number;
  bottomFlangeWidth?: number;
  bottomFlangeThickness?: number;
  /** Steel grade used only for recorded qualification inputs, MPa. */
  Fy?: number;
  /** User confirmations; the program does not infer fabrication tolerances, residual stress, bracing or connection restraint. */
  compactnessConfirmed?: boolean;
  ltbConfirmed?: boolean;
  webNonSlenderConfirmed?: boolean;
}

interface RectComponent { x: number; y: number; b: number; h: number }

function integralAbs(rect: RectComponent, axis: 'x' | 'y', at: number) {
  const center = axis === 'x' ? rect.x : rect.y;
  const span = axis === 'x' ? rect.b : rect.h;
  const multiplier = axis === 'x' ? rect.h : rect.b;
  const lo = center - span / 2, hi = center + span / 2;
  if (at <= lo || at >= hi) return rect.b * rect.h * Math.abs(center - at);
  return multiplier * ((at - lo) ** 2 + (hi - at) ** 2) / 2;
}

function plasticAxis(rects: RectComponent[], axis: 'x' | 'y') {
  const area = rects.reduce((sum, r) => sum + r.b * r.h, 0);
  let lo = Infinity, hi = -Infinity;
  for (const r of rects) {
    const c = axis === 'x' ? r.x : r.y, s = axis === 'x' ? r.b : r.h;
    lo = Math.min(lo, c - s / 2); hi = Math.max(hi, c + s / 2);
  }
  const areaBelow = (at: number) => rects.reduce((sum, r) => {
    const c = axis === 'x' ? r.x : r.y, s = axis === 'x' ? r.b : r.h;
    const other = axis === 'x' ? r.h : r.b;
    return sum + Math.max(0, Math.min(s, at - (c - s / 2))) * other;
  }, 0);
  for (let k = 0; k < 80; k++) {
    const mid = (lo + hi) / 2;
    if (areaBelow(mid) < area / 2) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

function rectTorsion(b: number, h: number) {
  const a = Math.max(b, h), c = Math.min(b, h);
  const beta = 1 / 3 - 0.21 * (c / a) * (1 - c ** 4 / (12 * a ** 4));
  return beta * a * c ** 3;
}

/**
 * Section Designer for a doubly- or singly-symmetric welded I section.
 * A, centroid, I, S and Z are exact for the entered rectangular plates. J is the sum of the
 * Saint-Venant constants of the three plates (open-section model; weld material is not added).
 */
export function createBuiltUpISection(input: BuiltUpISectionInput): Section {
  for (const [name, value] of Object.entries({ depth: input.depth, webThickness: input.webThickness,
    topFlangeWidth: input.topFlangeWidth, topFlangeThickness: input.topFlangeThickness,
    bottomFlangeWidth: input.bottomFlangeWidth ?? input.topFlangeWidth,
    bottomFlangeThickness: input.bottomFlangeThickness ?? input.topFlangeThickness })) positive(name, value);
  const bfTop = input.topFlangeWidth, tfTop = input.topFlangeThickness;
  const bfBottom = input.bottomFlangeWidth ?? bfTop, tfBottom = input.bottomFlangeThickness ?? tfTop;
  const hw = input.depth - tfTop - tfBottom;
  if (!(hw > 0)) throw new Error('Built-up I section depth must exceed the sum of flange thicknesses');
  if (input.webThickness >= Math.max(bfTop, bfBottom)) throw new Error('Web thickness must be smaller than flange width');
  const rects: RectComponent[] = [
    { x: 0, y: tfBottom / 2, b: bfBottom, h: tfBottom },
    { x: 0, y: tfBottom + hw / 2, b: input.webThickness, h: hw },
    { x: 0, y: input.depth - tfTop / 2, b: bfTop, h: tfTop },
  ];
  const A = rects.reduce((sum, r) => sum + r.b * r.h, 0);
  const cy = rects.reduce((sum, r) => sum + r.b * r.h * r.y, 0) / A;
  const I33 = rects.reduce((sum, r) => sum + r.b * r.h ** 3 / 12 + r.b * r.h * (r.y - cy) ** 2, 0);
  const I22 = rects.reduce((sum, r) => sum + r.h * r.b ** 3 / 12, 0);
  const pnaY = plasticAxis(rects, 'y'), pnaX = plasticAxis(rects, 'x');
  const Z3 = rects.reduce((sum, r) => sum + integralAbs(r, 'y', pnaY), 0);
  const Z2 = rects.reduce((sum, r) => sum + integralAbs(r, 'x', pnaX), 0);
  const width = Math.max(bfTop, bfBottom);
  const S3 = I33 / Math.max(cy, input.depth - cy);
  const S2 = I22 / (width / 2);
  const J = rects.reduce((sum, r) => sum + rectTorsion(r.b, r.h), 0);
  const flangeOutstandRatio = Math.max((bfTop - input.webThickness) / (2 * tfTop), (bfBottom - input.webThickness) / (2 * tfBottom));
  const webSlenderness = hw / input.webThickness;
  return {
    id: input.id.trim(), name: input.name?.trim() || input.id.trim(), A, I33, I22, J,
    shape: { kind: 'builtup-i', b: width, h: input.depth, tw: input.webThickness, tfTop, tfBottom, bfTop, bfBottom },
    steel: {
      source: 'section-designer-builtup-i', Z2, Z3, S2, S3, Aw2: input.webThickness * hw,
      Aw3: bfTop * tfTop + bfBottom * tfBottom, centroid2: 0, centroid3: cy,
      flangeOutstandRatio, webSlenderness,
      compactnessConfirmed: input.compactnessConfirmed === true,
      ltbConfirmed: input.ltbConfirmed === true,
      webNonSlenderConfirmed: input.webNonSlenderConfirmed === true,
      notes: [
        'A/I/S/Z คำนวณจากแผ่นสี่เหลี่ยมด้วย parallel-axis theorem; ไม่รวมพื้นที่แนวเชื่อม',
        'J เป็นผลรวม Saint-Venant torsion ของแผ่นสำหรับหน้าตัดเปิด ไม่ใช่ warping constant Cw',
        'Compactness, LTB, web slenderness และข้อกำหนดงานเชื่อมต้องยืนยันโดยวิศวกรก่อนปลด blocked checks',
      ],
    },
  };
}

export interface CellularBeamInput {
  id: string;
  section: Section;
  openingDiameter: number;
  openingSpacing: number;
  Vu: number;
  /** User-supplied capacities from a verified cellular-beam method/manufacturer, kN and kN·m. */
  webPostBucklingCapacity?: number;
  vierendeelMomentCapacity?: number;
  localVierendeelMoment?: number;
}

export interface CellularBeamResult {
  id: string;
  clearWebDepth: number;
  teeDepth: number;
  spacingRatio: number;
  netWebArea: number;
  phiVnShearYield?: number;
  shearRatio?: number;
  webPostRatio?: number;
  vierendeelRatio?: number;
  status: 'ok' | 'fail' | 'blocked';
  warnings: string[];
  clauses: string[];
}

/** Geometry and data-gated strength checks for a circular cellular beam opening. */
export function designCellularBeam(input: CellularBeamInput, Fy: number): CellularBeamResult {
  positive('openingDiameter', input.openingDiameter); positive('openingSpacing', input.openingSpacing); positive('Fy', Fy);
  const shape = input.section.shape;
  if (!shape || shape.kind !== 'builtup-i') throw new Error('Cellular beam requires a built-up I section from Section Designer');
  const clearWebDepth = shape.h - shape.tfTop - shape.tfBottom;
  const teeDepth = (clearWebDepth - input.openingDiameter) / 2;
  const warnings: string[] = [];
  if (!(teeDepth > 0)) warnings.push('ช่องเปิดใหญ่กว่าหรือเท่ากับระยะใสของเอว');
  if (input.openingSpacing <= input.openingDiameter) warnings.push('ระยะศูนย์ช่องเปิดต้องมากกว่าเส้นผ่านศูนย์กลางเพื่อให้มี web post');
  const netWebArea = Math.max(0, shape.tw * (clearWebDepth - input.openingDiameter));
  const phiVnShearYield = netWebArea > 0 ? 0.6 * Fy * netWebArea * 1000 : undefined;
  const shearRatio = phiVnShearYield ? Math.abs(input.Vu) / phiVnShearYield : undefined;
  const webPostRatio = input.webPostBucklingCapacity && input.webPostBucklingCapacity > 0 ? Math.abs(input.Vu) / input.webPostBucklingCapacity : undefined;
  const vierendeelRatio = input.vierendeelMomentCapacity && input.localVierendeelMoment != null && input.vierendeelMomentCapacity > 0
    ? Math.abs(input.localVierendeelMoment) / input.vierendeelMomentCapacity : undefined;
  if (webPostRatio == null) warnings.push('Web-post buckling ถูกบล็อก: ต้องกรอกกำลังจากวิธี cellular beam ที่ตรวจสอบแล้ว');
  if (vierendeelRatio == null) warnings.push('Vierendeel mechanism ถูกบล็อก: ต้องกรอก local moment และกำลัง tee จากวิธีที่ตรวจสอบแล้ว');
  const ratios = [shearRatio, webPostRatio, vierendeelRatio].filter((v): v is number => v != null);
  const failed = warnings.some((w) => w.includes('ใหญ่กว่า') || w.includes('ต้องมากกว่า')) || ratios.some((r) => r > 1 + 1e-9);
  const blocked = webPostRatio == null || vierendeelRatio == null;
  return { id: input.id, clearWebDepth, teeDepth, spacingRatio: input.openingSpacing / input.openingDiameter, netWebArea,
    phiVnShearYield, shearRatio, webPostRatio, vierendeelRatio, status: failed ? 'fail' : blocked ? 'blocked' : 'ok', warnings,
    clauses: ['AISC 360-22 Chapter G: shear yielding screen', 'AISC Design Guide 31: cellular-beam limit states require project-verified capacities'] };
}

export interface BasePlateInput {
  id: string;
  Pu: number;
  Mx?: number;
  My?: number;
  plateB: number;
  plateN: number;
  plateThickness: number;
  columnB: number;
  columnN: number;
  fc: number;
  Fy: number;
  /** Supporting concrete area A2; omit to use A2=A1. */
  supportArea?: number;
  /** Factored capacities of the complete anchor group, supplied by the anchor designer. */
  anchorTensionCapacity?: number;
  anchorShearCapacity?: number;
  Vu?: number;
}

export interface BasePlateResult {
  id: string;
  qAverage: number;
  qMax: number;
  qMin: number;
  phiBearing: number;
  bearingRatio: number;
  uplift: number;
  anchorTensionRatio?: number;
  anchorShearRatio?: number;
  projection: number;
  plateMomentPerWidth: number;
  phiPlateMomentPerWidth: number;
  plateRatio: number;
  status: 'ok' | 'fail' | 'blocked';
  warnings: string[];
  clauses: string[];
}

/** Elastic full-contact base-plate screen plus concrete bearing and a conservative cantilever plate strip check. */
export function designBasePlate(input: BasePlateInput): BasePlateResult {
  for (const [name, value] of Object.entries({ plateB: input.plateB, plateN: input.plateN, plateThickness: input.plateThickness,
    columnB: input.columnB, columnN: input.columnN, fc: input.fc, Fy: input.Fy })) positive(name, value);
  const area = input.plateB * input.plateN;
  const qAverage = input.Pu / area;
  const qMx = 6 * Math.abs(input.Mx ?? 0) / (input.plateB * input.plateN ** 2);
  const qMy = 6 * Math.abs(input.My ?? 0) / (input.plateN * input.plateB ** 2);
  const qMax = qAverage + qMx + qMy, qMin = qAverage - qMx - qMy;
  const A2A1 = Math.max(1, (input.supportArea ?? area) / area);
  const bearingStress = 0.65 * 0.85 * input.fc * Math.min(Math.sqrt(A2A1), 2) * 1000;
  const phiBearing = bearingStress * area;
  const bearingRatio = Math.max(0, input.Pu) / Math.max(phiBearing, EPS);
  const projection = Math.max(0, (input.plateB - input.columnB) / 2, (input.plateN - input.columnN) / 2);
  const plateMomentPerWidth = Math.max(0, qMax) * projection ** 2 / 2;
  const phiPlateMomentPerWidth = 0.9 * input.Fy * 1000 * input.plateThickness ** 2 / 4;
  const plateRatio = plateMomentPerWidth / Math.max(phiPlateMomentPerWidth, EPS);
  const uplift = Math.max(0, -qMin * area / 2);
  const anchorTensionRatio = uplift > EPS && input.anchorTensionCapacity && input.anchorTensionCapacity > 0 ? uplift / input.anchorTensionCapacity : uplift <= EPS ? 0 : undefined;
  const shear = Math.abs(input.Vu ?? 0);
  const anchorShearRatio = shear > EPS && input.anchorShearCapacity && input.anchorShearCapacity > 0 ? shear / input.anchorShearCapacity : shear <= EPS ? 0 : undefined;
  const warnings: string[] = [];
  if (qMin < 0) warnings.push('ฐานแผ่นเกิดแรงดึง/แยกตัว: elastic full-contact pressure ใช้ไม่ได้ ต้องวิเคราะห์ contact และ anchor group');
  if (anchorTensionRatio == null) warnings.push('Anchor tension ถูกบล็อก: ต้องกรอกกำลัง factored ของ anchor group จาก ACI 318 Chapter 17');
  if (anchorShearRatio == null) warnings.push('Anchor shear ถูกบล็อก: ต้องกรอกกำลัง factored ของ anchor group จาก ACI 318 Chapter 17');
  const ratios = [bearingRatio, plateRatio, anchorTensionRatio, anchorShearRatio].filter((v): v is number => v != null);
  const failed = ratios.some((r) => r > 1 + 1e-9);
  const blocked = anchorTensionRatio == null || anchorShearRatio == null || qMin < 0;
  return { id: input.id, qAverage, qMax, qMin, phiBearing, bearingRatio, uplift, anchorTensionRatio, anchorShearRatio,
    projection, plateMomentPerWidth, phiPlateMomentPerWidth, plateRatio, status: failed ? 'fail' : blocked ? 'blocked' : 'ok', warnings,
    clauses: ['ACI 318-19 §22.8: concrete bearing', 'AISC 360-22 §F11: rectangular plate flexure screen', 'ACI 318-19 Chapter 17: anchor strength supplied by anchor design'] };
}

export type ConnectionKind = 'bearing-bolt-shear' | 'fillet-weld' | 'plate-shear';
export interface SteelConnectionInput {
  id: string;
  kind: ConnectionKind;
  demand: number;
  boltCount?: number;
  boltDiameter?: number;
  boltShearPlanes?: number;
  /** Nominal bolt shear stress Fnv from the selected bolt/hole/thread condition, MPa. */
  Fnv?: number;
  weldSize?: number;
  weldLength?: number;
  Fexx?: number;
  plateGrossArea?: number;
  plateNetArea?: number;
  plateFy?: number;
  plateFu?: number;
}
export interface SteelConnectionResult {
  id: string;
  kind: ConnectionKind;
  phiRn?: number;
  ratio?: number;
  status: 'ok' | 'fail' | 'blocked';
  warnings: string[];
  clause: string;
}

/** AISC 360-22 simple strength checks; geometry-specific bearing, block shear and combined actions remain explicit pending items. */
export function designSteelConnection(input: SteelConnectionInput): SteelConnectionResult {
  const demand = Math.abs(input.demand);
  let phiRn: number | undefined, clause = '', warning = '';
  if (input.kind === 'bearing-bolt-shear') {
    clause = 'AISC 360-22 §J3.6 and Table J3.2';
    if ((input.boltCount ?? 0) > 0 && (input.boltDiameter ?? 0) > 0 && (input.boltShearPlanes ?? 0) > 0 && (input.Fnv ?? 0) > 0) {
      const Ab = Math.PI * input.boltDiameter! ** 2 / 4;
      phiRn = 0.75 * input.Fnv! * Ab * input.boltCount! * input.boltShearPlanes! / 1000;
    } else warning = 'Bolt shear ถูกบล็อก: ต้องกรอกจำนวน/ขนาด/จำนวน shear planes และ Fnv จากชนิดสลักจริง';
  } else if (input.kind === 'fillet-weld') {
    clause = 'AISC 360-22 §J2.4 and Table J2.5';
    if ((input.weldSize ?? 0) > 0 && (input.weldLength ?? 0) > 0 && (input.Fexx ?? 0) > 0) {
      phiRn = 0.75 * 0.6 * input.Fexx! * 0.707 * input.weldSize! * input.weldLength! / 1000;
    } else warning = 'Fillet weld ถูกบล็อก: ต้องกรอกขนาดแนวเชื่อม ความยาวใช้งาน และ FEXX';
  } else {
    clause = 'AISC 360-22 §J4.2';
    if ((input.plateGrossArea ?? 0) > 0 && (input.plateNetArea ?? 0) > 0 && (input.plateFy ?? 0) > 0 && (input.plateFu ?? 0) > 0) {
      const yielding = 1.0 * 0.6 * input.plateFy! * input.plateGrossArea! / 1000;
      const rupture = 0.75 * 0.6 * input.plateFu! * input.plateNetArea! / 1000;
      phiRn = Math.min(yielding, rupture);
    } else warning = 'Plate shear ถูกบล็อก: ต้องกรอก Agv, Anv, Fy และ Fu';
  }
  const ratio = phiRn && phiRn > 0 ? demand / phiRn : undefined;
  const warnings = warning ? [warning] : [];
  if (input.kind === 'bearing-bolt-shear') warnings.push('ยังต้องตรวจ hole bearing/tear-out, edge distance, spacing, block shear และ combined tension ตาม geometry จริง');
  if (input.kind === 'fillet-weld') warnings.push('ยังต้องตรวจทิศแรง, eccentric weld group, base metal และ minimum/maximum weld size ตามรายละเอียดจริง');
  return { id: input.id, kind: input.kind, phiRn, ratio, status: ratio == null ? 'blocked' : ratio <= 1 + 1e-9 ? 'ok' : 'fail', warnings, clause };
}
