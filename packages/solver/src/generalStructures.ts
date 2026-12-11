import type { Combo, LoadCase, Material, MemberDef, Model, NodeDef, NodalLoad, Section, SupportDef } from './types';

export type GeneralStructurePreset = 'pratt-truss' | 'howe-truss' | 'warren-truss' | 'gable-roof' | 'sign-frame' | 'space-frame';

export interface GeneralStructureInput {
  name: string;
  preset: GeneralStructurePreset;
  span: number;
  height: number;
  bays: number;
  frames?: number;
  frameSpacing?: number;
  deadLoad?: number;
  liveLoad?: number;
  windLoad?: number;
}

export const defaultGeneralStructure: GeneralStructureInput = {
  name: 'โครงสร้างทั่วไป', preset: 'pratt-truss', span: 18, height: 2.5, bays: 6, frames: 1, frameSpacing: 4,
  deadLoad: 0.6, liveLoad: 0.5, windLoad: 0.8,
};

const steel: Material = { id: 'STEEL', name: 'Structural steel Fy 245 MPa', E: 200_000_000, G: 76_923_077, gamma: 77, fy: 245, poisson: 0.3 };
const chord: Section = { id: 'CHORD', name: 'H 200×200 helper', A: 0.00635, I33: 4.72e-5, I22: 1.60e-5, J: 3.9e-7 };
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

/** SAP-style starter models using the same 3D frame solver and result pipeline as buildings. */
export function generateGeneralStructure(raw: Partial<GeneralStructureInput>): Model {
  const p = { ...defaultGeneralStructure, ...raw };
  if (!(p.span > 0 && p.height > 0 && Number.isInteger(p.bays) && p.bays >= 2)) throw new Error('span/height ต้องเป็นค่าบวก และ bays ต้องเป็นจำนวนเต็มตั้งแต่ 2');
  const frames = Math.max(1, Math.floor(p.frames ?? 1));
  const dy = Math.max(0.5, p.frameSpacing ?? 4);
  const nodes: NodeDef[] = [], members: MemberDef[] = [], supports: SupportDef[] = [], nodalLoads: NodalLoad[] = [];
  const addNode = (id: string, x: number, y: number, z: number) => { if (!nodes.some((n) => n.id === id)) nodes.push({ id, x, y, z }); return id; };
  const addMember = (id: string, i: string, j: string, section = 'WEB', kind: MemberDef['kind'] = 'brace') => members.push({ id, i, j, section, material: 'STEEL', kind,
    releases: kind === 'brace' ? { i: { M2: true, M3: true }, j: { M2: true, M3: true } } : undefined });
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
        if (i) { addMember(`F${f + 1}-LC${i}`, lower[i - 1], lower[i], 'CHORD', 'beam'); addMember(`F${f + 1}-UC${i}`, upper[i - 1], upper[i], 'CHORD', 'beam'); }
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
        addMember(`TIE-U-${f}-${i}`, `F${f}-U${i}`, `F${f + 1}-U${i}`, 'WEB', 'beam');
        if (i % 2) addMember(`BR-U-${f}-${i}`, `F${f}-U${i - 1}`, `F${f + 1}-U${i}`);
      }
    }
  } else if (p.preset === 'sign-frame') {
    const width = p.span;
    const a = addNode('BASE-L', 0, 0, 0), b = addNode('BASE-R', width, 0, 0), c = addNode('TOP-L', 0, 0, p.height), d = addNode('TOP-R', width, 0, p.height);
    addMember('COL-L', a, c, 'CHORD', 'column'); addMember('COL-R', b, d, 'CHORD', 'column'); addMember('TOP', c, d, 'CHORD', 'beam'); addMember('BRACE-1', a, d); addMember('BRACE-2', b, c);
    supports.push({ node: a, fix: [true, true, true, true, true, true] }, { node: b, fix: [true, true, true, true, true, true] });
    nodalLoads.push({ case: 'W', node: c, F: [(p.windLoad ?? 0) * width * p.height / 2, 0, 0, 0, 0, 0] }, { case: 'W', node: d, F: [(p.windLoad ?? 0) * width * p.height / 2, 0, 0, 0, 0, 0] });
  } else {
    const ny = Math.max(2, frames + 1);
    for (let j = 0; j < ny; j++) for (let i = 0; i <= p.bays; i++) addNode(`N-${i}-${j}`, i * panel, j * dy, p.height);
    for (let j = 0; j < ny; j++) for (let i = 1; i <= p.bays; i++) addMember(`X-${i}-${j}`, `N-${i - 1}-${j}`, `N-${i}-${j}`, 'CHORD', 'beam');
    for (let i = 0; i <= p.bays; i++) for (let j = 1; j < ny; j++) addMember(`Y-${i}-${j}`, `N-${i}-${j - 1}`, `N-${i}-${j}`, 'CHORD', 'beam');
    for (let i = 1; i <= p.bays; i++) for (let j = 1; j < ny; j++) addMember(`D-${i}-${j}`, `N-${i - 1}-${j - 1}`, `N-${i}-${j}`);
    for (const node of nodes) { supports.push({ node: node.id, fix: [false, false, true, false, false, false] }); nodalLoads.push({ case: 'DL', node: node.id, F: [0, 0, -(p.deadLoad ?? 0) * panel * dy, 0, 0, 0] }); }
  }
  return { version: 1, name: p.name, units: 'kN-m', nodes, members, materials: [steel], sections: [chord, web], supports, cases, nodalLoads, memberLoads: [], combos,
    analysis: { dim: p.preset === 'space-frame' || frames > 1 ? '3D' : 'XZ', modal: { modes: 12 } }, meta: { mode: 'general', note: `SAP-style preset ${p.preset} · ตรวจหน้าตัด จุดต่อ หน่วย และ load path ก่อนใช้จริง` } };
}
