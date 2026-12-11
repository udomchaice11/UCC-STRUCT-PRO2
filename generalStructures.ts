import { createBuiltUpISection, type BuiltUpISectionInput } from './steelSections';
import type { Combo, LoadCase, Material, MemberDef, Model, NodeDef, NodalLoad, Section, SupportDef } from './types';

export type GeneralStructurePreset =
  | 'pratt-truss' | 'howe-truss' | 'warren-truss' | 'gable-roof' | 'sign-frame' | 'space-frame'
  | 'portal-frame' | 'tapered-portal' | 'cellular-beam' | 'peb';

export interface GeneralStructureInput {
  name: string;
  preset: GeneralStructurePreset;
  span: number;
  /** Truss depth, sign height, or portal eave height, m. */
  height: number;
  bays: number;
  frames?: number;
  frameSpacing?: number;
  deadLoad?: number;
  liveLoad?: number;
  windLoad?: number;
  roofRise?: number;
  taperEndDepth?: number;
  taperSegments?: number;
  section?: BuiltUpISectionInput;
  cellularOpeningDiameter?: number;
  cellularOpeningSpacing?: number;
}

export const defaultBuiltUpSection: BuiltUpISectionInput = {
  id: 'BU-I', name: 'Built-up I helper 450', depth: 0.45, webThickness: 0.008,
  topFlangeWidth: 0.20, topFlangeThickness: 0.012,
  bottomFlangeWidth: 0.20, bottomFlangeThickness: 0.012, Fy: 245,
  compactnessConfirmed: false, ltbConfirmed: false, webNonSlenderConfirmed: false,
};

export const defaultGeneralStructure: GeneralStructureInput = {
  name: 'โครงสร้างทั่วไป', preset: 'pratt-truss', span: 18, height: 2.5, bays: 6, frames: 1, frameSpacing: 4,
  deadLoad: 0.6, liveLoad: 0.5, windLoad: 0.8, roofRise: 2.5, taperEndDepth: 0.8, taperSegments: 4,
  section: { ...defaultBuiltUpSection }, cellularOpeningDiameter: 0.25, cellularOpeningSpacing: 0.45,
};

const steel: Material = { id: 'STEEL', name: 'Structural steel Fy 245 MPa', E: 200_000_000, G: 76_923_077, gamma: 77, fy: 245, poisson: 0.3 };
const web: Section = { id: 'WEB', name: 'Web/brace helper', A: 0.0020, I33: 2.5e-6, I22: 2.5e-6, J: 3.5e-8 };
const cases: LoadCase[] = [
  { id: 'DL', name: 'Dead load', kind: 'dead', selfWeight: 1 },
  { id: 'LL', name: 'Live load', kind: 'live' },
  { id: 'W', name: 'Wind load', kind: 'wind' },
];
const combos: Combo[] = [
  { id: 'U1', name: '1.4D', factors: { DL: 1.4 }, kind: 'strength' },
  { id: 'U2', name: '1.2D + 1.6L', factors: { DL: 1.2, LL: 1.6 }, kind: 'strength' },
  { id: 'U3', name: '1.2D + 1.0L + 1.0W', factors: { DL: 1.2, LL: 1, W: 1 }, kind: 'strength' },
  { id: 'U4', name: '0.9D − 1.0W', factors: { DL: 0.9, W: -1 }, kind: 'strength' },
  { id: 'S1', name: 'D + L', factors: { DL: 1, LL: 1 }, kind: 'service' },
];

function validate(p: GeneralStructureInput) {
  if (!(p.span > 0 && p.height > 0 && Number.isInteger(p.bays) && p.bays >= 2)) throw new Error('span/height ต้องเป็นค่าบวก และ bays ต้องเป็นจำนวนเต็มตั้งแต่ 2');
  if (!(p.frameSpacing != null && p.frameSpacing > 0)) throw new Error('frame spacing ต้องเป็นค่าบวก');
}

/** SAP-style starter models using the same 3D frame solver and result pipeline as buildings. */
export function generateGeneralStructure(raw: Partial<GeneralStructureInput>): Model {
  const p = { ...defaultGeneralStructure, ...raw, section: { ...defaultBuiltUpSection, ...(raw.section ?? {}) } } as GeneralStructureInput;
  validate(p);
  const frames = Math.max(1, Math.floor(p.frames ?? 1));
  const dy = p.frameSpacing ?? 4;
  const nodes: NodeDef[] = [], members: MemberDef[] = [], supports: SupportDef[] = [], nodalLoads: NodalLoad[] = [];
  const sections: Section[] = [createBuiltUpISection({ ...p.section!, id: 'CHORD' }), web];
  const addNode = (id: string, x: number, y: number, z: number) => { if (!nodes.some((n) => n.id === id)) nodes.push({ id, x, y, z }); return id; };
  const addMember = (id: string, i: string, j: string, section = 'WEB', kind: MemberDef['kind'] = 'brace', pinned = kind === 'brace') => members.push({ id, i, j, section, material: 'STEEL', kind,
    releases: pinned ? { i: { M2: true, M3: true }, j: { M2: true, M3: true } } : undefined });
  const panel = p.span / p.bays;
  const truss = p.preset.endsWith('truss') || p.preset === 'gable-roof';

  if (truss) {
    for (let f = 0; f < frames; f++) {
      const y = f * dy;
      const lower: string[] = [], upper: string[] = [];
      for (let i = 0; i <= p.bays; i++) {
        const x = i * panel;
        lower.push(addNode(`F${f + 1}-L${i}`, x, y, 0));
        const roofZ = p.preset === 'gable-roof' ? p.height * (1 - Math.abs(2 * x / p.span - 1)) : p.height;
        upper.push(addNode(`F${f + 1}-U${i}`, x, y, roofZ));
        if (i) { addMember(`F${f + 1}-LC${i}`, lower[i - 1], lower[i], 'CHORD', 'beam', false); addMember(`F${f + 1}-UC${i}`, upper[i - 1], upper[i], 'CHORD', 'beam', false); }
        addMember(`F${f + 1}-V${i}`, lower[i], upper[i]);
        if (i) {
          if (p.preset === 'warren-truss') addMember(`F${f + 1}-D${i}`, i % 2 ? lower[i - 1] : upper[i - 1], i % 2 ? upper[i] : lower[i]);
          else if (p.preset === 'howe-truss') addMember(`F${f + 1}-D${i}`, i <= p.bays / 2 ? upper[i - 1] : lower[i - 1], i <= p.bays / 2 ? lower[i] : upper[i]);
          else addMember(`F${f + 1}-D${i}`, i <= p.bays / 2 ? lower[i - 1] : upper[i - 1], i <= p.bays / 2 ? upper[i] : lower[i]);
        }
        const tributary = (i === 0 || i === p.bays ? 0.5 : 1) * panel * (frames > 1 ? dy : 1);
        nodalLoads.push({ case: 'DL', node: upper[i], F: [0, 0, -(p.deadLoad ?? 0) * tributary, 0, 0, 0] });
        nodalLoads.push({ case: 'LL', node: upper[i], F: [0, 0, -(p.liveLoad ?? 0) * tributary, 0, 0, 0] });
        nodalLoads.push({ case: 'W', node: upper[i], F: [(p.windLoad ?? 0) * tributary, 0, 0, 0, 0, 0] });
      }
      supports.push({ node: lower[0], fix: [true, true, true, true, true, true] }, { node: lower.at(-1)!, fix: [true, true, true, false, false, false] });
      if (f) for (let i = 0; i <= p.bays; i++) {
        addMember(`TIE-U-${f}-${i}`, `F${f}-U${i}`, `F${f + 1}-U${i}`, 'WEB', 'beam', false);
        if (i % 2) addMember(`BR-U-${f}-${i}`, `F${f}-U${i - 1}`, `F${f + 1}-U${i}`);
      }
    }
  } else if (['portal-frame', 'tapered-portal', 'peb'].includes(p.preset)) {
    const rise = Math.max(0, p.roofRise ?? 0);
    const segments = p.preset === 'portal-frame' ? 1 : Math.max(2, Math.floor(p.taperSegments ?? 4));
    const d0 = p.section!.depth, d1 = Math.max(p.section!.topFlangeThickness * 2 + p.section!.bottomFlangeThickness! + 0.02, p.taperEndDepth ?? d0);
    if (segments > 1) for (let s = 0; s < segments; s++) {
      const depth = d0 + (d1 - d0) * (s + 0.5) / segments;
      sections.push(createBuiltUpISection({ ...p.section!, id: `TAPER-${s + 1}`, name: `Taper segment ${s + 1}/${segments}`, depth }));
    }
    const secAt = (s: number) => segments === 1 ? 'CHORD' : `TAPER-${Math.min(segments, Math.max(1, s + 1))}`;
    for (let f = 0; f < frames; f++) {
      const y = f * dy;
      const points: [number, number][] = [];
      for (let s = 0; s <= segments; s++) points.push([0, p.height * s / segments]);
      for (let s = 1; s <= segments; s++) points.push([p.span / 2 * s / segments, p.height + rise * s / segments]);
      for (let s = 1; s <= segments; s++) points.push([p.span / 2 + p.span / 2 * s / segments, p.height + rise * (1 - s / segments)]);
      for (let s = 1; s <= segments; s++) points.push([p.span, p.height * (1 - s / segments)]);
      const ids = points.map(([x, z], q) => addNode(`PF${f + 1}-N${q}`, x, y, z));
      for (let q = 1; q < ids.length; q++) {
        const local = q <= segments ? q - 1 : q <= 2 * segments ? 2 * segments - q : q <= 3 * segments ? q - 2 * segments - 1 : 4 * segments - q;
        addMember(`PF${f + 1}-M${q}`, ids[q - 1], ids[q], secAt(local), q <= segments || q > 3 * segments ? 'column' : 'beam', false);
      }
      supports.push({ node: ids[0], fix: [true, true, true, true, true, true] }, { node: ids.at(-1)!, fix: [true, true, true, true, true, true] });
      const roofNodes = ids.slice(segments, 3 * segments + 1);
      const tributaryArea = p.span * (frames > 1 ? dy : 1);
      roofNodes.forEach((node, q) => {
        const factor = q === 0 || q === roofNodes.length - 1 ? 0.5 : 1;
        const norm = roofNodes.length - 1;
        const area = tributaryArea * factor / norm;
        nodalLoads.push({ case: 'DL', node, F: [0, 0, -(p.deadLoad ?? 0) * area, 0, 0, 0] });
        nodalLoads.push({ case: 'LL', node, F: [0, 0, -(p.liveLoad ?? 0) * area, 0, 0, 0] });
      });
      const wind = (p.windLoad ?? 0) * p.height * (frames > 1 ? dy : 1) / 2;
      nodalLoads.push({ case: 'W', node: ids[segments], F: [wind, 0, 0, 0, 0, 0] }, { case: 'W', node: ids[3 * segments], F: [wind, 0, 0, 0, 0, 0] });
      if (f) {
        for (const q of [segments, 2 * segments, 3 * segments]) addMember(`PF-TIE-${f}-${q}`, `PF${f}-N${q}`, `PF${f + 1}-N${q}`, 'WEB', 'beam', false);
        if (f % 2) {
          addMember(`PF-BR-EAVE-${f}A`, `PF${f}-N${segments}`, `PF${f + 1}-N${2 * segments}`);
          addMember(`PF-BR-EAVE-${f}B`, `PF${f}-N${2 * segments}`, `PF${f + 1}-N${3 * segments}`);
        }
      }
    }
  } else if (p.preset === 'cellular-beam') {
    const a = addNode('BASE-L', 0, 0, 0), b = addNode('BASE-R', p.span, 0, 0);
    const c = addNode('TOP-L', 0, 0, p.height), d = addNode('TOP-R', p.span, 0, p.height);
    addMember('COL-L', a, c, 'CHORD', 'column', false); addMember('CELLULAR-1', c, d, 'CHORD', 'beam', false); addMember('COL-R', b, d, 'CHORD', 'column', false);
    supports.push({ node: a, fix: [true, true, true, true, true, true] }, { node: b, fix: [true, true, true, true, true, true] });
    const total = p.span * (frames > 1 ? dy : 1);
    for (const node of [c, d]) {
      nodalLoads.push({ case: 'DL', node, F: [0, 0, -(p.deadLoad ?? 0) * total / 2, 0, 0, 0] });
      nodalLoads.push({ case: 'LL', node, F: [0, 0, -(p.liveLoad ?? 0) * total / 2, 0, 0, 0] });
    }
  } else if (p.preset === 'sign-frame') {
    const width = p.span;
    const a = addNode('BASE-L', 0, 0, 0), b = addNode('BASE-R', width, 0, 0), c = addNode('TOP-L', 0, 0, p.height), d = addNode('TOP-R', width, 0, p.height);
    addMember('COL-L', a, c, 'CHORD', 'column', false); addMember('COL-R', b, d, 'CHORD', 'column', false); addMember('TOP', c, d, 'CHORD', 'beam', false); addMember('BRACE-1', a, d); addMember('BRACE-2', b, c);
    supports.push({ node: a, fix: [true, true, true, true, true, true] }, { node: b, fix: [true, true, true, true, true, true] });
    nodalLoads.push({ case: 'W', node: c, F: [(p.windLoad ?? 0) * width * p.height / 2, 0, 0, 0, 0, 0] }, { case: 'W', node: d, F: [(p.windLoad ?? 0) * width * p.height / 2, 0, 0, 0, 0, 0] });
  } else {
    const ny = Math.max(2, frames + 1);
    for (let j = 0; j < ny; j++) for (let i = 0; i <= p.bays; i++) addNode(`N-${i}-${j}`, i * panel, j * dy, p.height);
    for (let j = 0; j < ny; j++) for (let i = 1; i <= p.bays; i++) addMember(`X-${i}-${j}`, `N-${i - 1}-${j}`, `N-${i}-${j}`, 'CHORD', 'beam', false);
    for (let i = 0; i <= p.bays; i++) for (let j = 1; j < ny; j++) addMember(`Y-${i}-${j}`, `N-${i}-${j - 1}`, `N-${i}-${j}`, 'CHORD', 'beam', false);
    for (let i = 1; i <= p.bays; i++) for (let j = 1; j < ny; j++) addMember(`D-${i}-${j}`, `N-${i - 1}-${j - 1}`, `N-${i}-${j}`);
    for (const node of nodes) { supports.push({ node: node.id, fix: [false, false, true, false, false, false] }); nodalLoads.push({ case: 'DL', node: node.id, F: [0, 0, -(p.deadLoad ?? 0) * panel * dy, 0, 0, 0] }); }
  }

  const cellularNote = p.preset === 'cellular-beam' ? ` · circular openings d=${p.cellularOpeningDiameter} m @ ${p.cellularOpeningSpacing} m; run cellular limit-state check separately` : '';
  return { version: 1, name: p.name, units: 'kN-m', nodes, members, materials: [steel], sections, supports, cases, nodalLoads, memberLoads: [], combos,
    analysis: { dim: p.preset === 'space-frame' || frames > 1 ? '3D' : 'XZ', modal: { modes: 12 } },
    meta: { mode: 'general', note: `SAP-style preset ${p.preset}${cellularNote} · ตรวจหน้าตัด จุดต่อ หน่วย และ load path ก่อนใช้จริง`,
      features: [{ id: `GENERAL-${p.preset}`, type: p.preset, note: `Section Designer ${p.section!.id}; taper represented by ${p.preset === 'portal-frame' ? 1 : p.taperSegments} constant-property segments`, sourceIds: members.map((m) => m.id) }] } };
}
