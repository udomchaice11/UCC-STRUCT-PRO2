import type { CfdWindSummary } from './windCfd';
import type { WindCodeResult } from './windEngine';

// UCC STRUCT model schema v1 — units: kN, m, kPa (kN/m²)
// Global axes: X, Y horizontal, Z up.
// Member local axes: 1 along member (i → j), 2 "up" (global Z projected; global X for vertical members), 3 = 1 × 2.

export type DOF6 = [number, number, number, number, number, number];
export type Fix6 = [boolean, boolean, boolean, boolean, boolean, boolean];

export interface NodeDef {
  id: string;
  x: number;
  y: number;
  z: number;
}

export interface Material {
  id: string;
  name: string;
  /** Young's modulus, kPa */
  E: number;
  /** Shear modulus, kPa */
  G: number;
  /** Unit weight, kN/m³ */
  gamma: number;
  /** Concrete strength f'c, MPa (concrete only) */
  fc?: number;
  /** Main rebar yield fy, MPa */
  fy?: number;
  /** Stirrup / tie yield fys, MPa */
  fys?: number;
  /** Poisson ratio. Shell elements derive it from E/(2G)-1 when omitted. */
  poisson?: number;
}

export interface Section {
  id: string;
  name: string;
  /** Area, m² */
  A: number;
  /** Moment of inertia about local 3 (bending in 1-2 plane), m⁴ */
  I33: number;
  /** Moment of inertia about local 2 (bending in 1-3 plane), m⁴ */
  I22: number;
  /** Torsion constant, m⁴ */
  J: number;
  /** Display envelope and optional plate geometry. b is local-2 width, h is local-3 depth. */
  shape?:
    | { kind: 'rect'; b: number; h: number }
    | { kind: 'builtup-i'; b: number; h: number; tw: number; tfTop: number; tfBottom: number; bfTop: number; bfBottom: number };
  /** Steel design properties produced by Section Designer or imported from a verified catalogue. */
  steel?: {
    source: 'section-designer-builtup-i' | 'catalogue' | 'user';
    /** Plastic/elastic section moduli, m³. */
    Z2?: number; Z3?: number; S2?: number; S3?: number;
    /** Shear areas for V2/V3, m². */
    Aw2?: number; Aw3?: number;
    /** Centroid coordinates in the section envelope, m. */
    centroid2?: number; centroid3?: number;
    flangeOutstandRatio?: number;
    webSlenderness?: number;
    compactnessConfirmed?: boolean;
    ltbConfirmed?: boolean;
    webNonSlenderConfirmed?: boolean;
    notes?: string[];
  };
}

export type MemberKind = 'beam' | 'column' | 'brace';

export interface Release {
  /** Torsion about local 1 */
  T?: boolean;
  /** Moment about local 2 */
  M2?: boolean;
  /** Moment about local 3 */
  M3?: boolean;
}

export interface MemberDef {
  id: string;
  name?: string;
  i: string;
  j: string;
  section: string;
  material: string;
  kind?: MemberKind;
  /** Rotation of local 2/3 axes about local 1, degrees */
  angle?: number;
  releases?: { i?: Release; j?: Release };
  /** Display only: beam top sits above the slab (upturned beam) */
  upturn?: boolean;
  /**
   * Rigid end offsets, global m: the flexible member runs from node i + offset.i to node j + offset.j
   * and is tied to its nodes by rigid links (used for dropped beams and rigid zones).
   */
  offset?: { i?: [number, number, number]; j?: [number, number, number] };
  /** Display colour chosen by the user, #rrggbb */
  color?: string;
}

export interface SupportDef {
  node: string;
  /** Restrained DOFs: UX, UY, UZ, RX, RY, RZ */
  fix: Fix6;
}

/** Uncoupled joint spring stiffness: kN/m for translations, kN·m/rad for rotations. */
export interface NodeSpringDef {
  node: string;
  k: DOF6;
  kind?: 'general' | 'winkler' | 'pile-group';
  note?: string;
}

export type CaseKind = 'dead' | 'superdead' | 'live' | 'wind' | 'seismic' | 'other';

export interface LoadCase {
  id: string;
  name: string;
  kind: CaseKind;
  /** Self-weight multiplier (applied in −Z) */
  selfWeight?: number;
}

export interface NodalLoad {
  generatedSeismic?: boolean;
  ptPanel?: string;
  /** PT staged load source; separate from ptPanel to preserve legacy PT load queries. */
  ptStage?: string;
  case: string;
  node: string;
  /** FX, FY, FZ (kN), MX, MY, MZ (kN·m) in global axes */
  F: DOF6;
}

/** GX/GY/GZ global force, L1/L2/L3 local force, T distributed torque about local 1 (kN·m/m) */
export type LoadDir = 'GX' | 'GY' | 'GZ' | 'L1' | 'L2' | 'L3' | 'T';

export interface MemberLoad {
  case: string;
  member: string;
  dir: LoadDir;
  /** Intensity at the start of the loaded length, kN/m (or kN·m/m for T) */
  w: number;
  /** Intensity at the end of the loaded length (default = w) */
  w2?: number;
  /** Start of the loaded length as a fraction of member length (default 0) */
  a?: number;
  /** End of the loaded length as a fraction of member length (default 1) */
  b?: number;
  /** Object that created the load (slab panel id), so the load goes when the object is removed */
  src?: string;
  assignment?: 'frame' | 'slab';
}

export interface Combo {
  id: string;
  name: string;
  factors: Record<string, number>;
  /** 'strength' combos are used for design, 'service' for deflection */
  kind?: 'strength' | 'service';
}

export interface Story {
  name: string;
  z: number;
}

export interface Diaphragm {
  id: string;
  nodes: string[];
}

export interface Group {
  name: string;
  members: string[];
}

export interface PtProfilePoint {
  /** Distance fraction from the low-coordinate panel edge, from 0 to 1. */
  station: number;
  /** Tendon centerline height above the nominal slab soffit, in meters. */
  height: number;
}

export interface PtStrandDefinition {
  /** Display name, e.g. 12.7 mm low-relaxation strand. */
  name: string;
  /** Nominal steel area of one strand, mm². */
  area: number;
  /** Characteristic tensile strength, MPa. */
  fpu: number;
  /** Strand elastic modulus, MPa. */
  Eps: number;
}

export interface PtLossParameters {
  /** Curvature friction coefficient μ (1/rad). */
  frictionMu: number;
  /** Wobble coefficient K (1/m). */
  wobbleK: number;
  /** Anchorage seating at each stressed end, mm. */
  anchorSet: number;
  /** Long-term loss after transfer, percent of post-anchor force. */
  longTermPercent: number;
  /** Defaults are deliberately not accepted until the designer confirms them. */
  confirmed: boolean;
}

export interface PtStressLimits {
  /** Compression is entered as a positive magnitude, MPa. */
  transferCompression: number;
  transferTension: number;
  serviceCompression: number;
  serviceTension: number;
}

export interface PtTendonLayout {
  layout: 'banded' | 'uniform';
  /** Number of tendons across the panel. */
  tendons: number;
  /** Legacy effective force per tendon, kN. Used when strand data are absent. */
  force: number;
  profile?: PtProfilePoint[];
  strand?: PtStrandDefinition;
  strandsPerTendon?: number;
  /** Jacking stress as a fraction of fpu. */
  jackingRatio?: number;
  stressing?: 'one-end' | 'two-end';
  losses?: PtLossParameters;
}

export interface PtSlabLayout {
  applyFrameLoads?: boolean;
  /** Phase 2: transfer tendon equivalent loads to the slab shell mesh. */
  applyShellLoads?: boolean;
  system: 'flat-plate' | 'flat-slab' | 'band-beam';
  drop?: { x: number; y: number; depth: number };
  capital?: { x: number; y: number; depth: number };
  bandBeam?: { width: number; depth: number };
  /** Concrete strength at transfer, MPa. Defaults to 0.75fc when omitted. */
  fci?: number;
  stressLimits?: PtStressLimits;
  /** Long-term deflection multiplier applied to the sustained elastic component. */
  longTermDeflectionMultiplier?: number;
  x: PtTendonLayout;
  y: PtTendonLayout;
}

/** Four-node isoparametric shell (membrane + Mindlin/MITC4 plate), six DOF per node. */
export interface ShellElementDef {
  id: string;
  nodes: [string, string, string, string];
  material: string;
  thickness: number;
  kind?: 'slab' | 'wall' | 'core' | 'general';
  /** Slab-panel id that generated this element. */
  sourcePanel?: string;
  /** Include shell self weight in cases whose selfWeight multiplier is non-zero. */
  selfWeight?: boolean;
  /** Stabilising drilling stiffness / membrane stiffness (default 1e-3). */
  drillingFactor?: number;
}

/** Uniform shell surface load in global axes, kN/m². */
export interface ShellLoad {
  case: string;
  shell: string;
  q: [number, number, number];
  src?: string;
  kind?: 'area' | 'pt-equivalent';
}

export interface SlabPanel {
  id: string;
  story: string;
  /** Corner coordinates and spans */
  x0: number; y0: number; x1: number; y1: number; z: number;
  type: 'two-way' | 'one-way-x' | 'one-way-y' | 'plank' | 'cantilever' | 'post-tensioned';
  /** A cantilever belonging to a post-tensioned floor. */
  postTensioned?: boolean;
  /** Load case ids the panel loads go to (defaults DL, SDL, LL) */
  cases?: { dead: string; sdl: string; live: string };
  /** User-assigned downward loads by case, kN/m². */
  extraLoads?: Record<string, number>;
  pt?: PtSlabLayout;
  /** Superimposed dead load, kN/m² (dead = self-weight + sdl) */
  sdl?: number;
  thickness: number;
  /** Concrete topping thickness for a precast plank, in meters. */
  topping?: number;
  /** Factored-free area loads used for slab design, kN/m² */
  dead: number;
  live: number;
  /** Edges continuous with a neighbouring panel: [x0 edge, x1 edge, y0 edge, y1 edge] */
  continuous: [boolean, boolean, boolean, boolean];
}

export interface FoundationAssignment {
  node: string;
  count: number;
  diameter: number;
  spacing: number;
  thickness: number;
  pileLength: number;
  /** Allowable compression/uplift per pile, kN. */
  allowableCompression?: number;
  allowableUplift?: number;
  /** Single-pile head stiffness, kN/m. Required before feedback analysis. */
  pileAxialStiffness?: number;
  pileLateralStiffness?: number;
  /** Pile-cap and column design data. */
  fc?: number;
  fy?: number;
  columnX?: number;
  columnY?: number;
  /** Replace the ideal support by the condensed pile-group spring on the next analysis. */
  useInAnalysis?: boolean;
}

export interface ModelFeatureTrace {
  id: string;
  type: string;
  /** Human-readable assumptions and load-path note. */
  note: string;
  /** Model objects created or affected by the helper. */
  sourceIds: string[];
}

export interface ModelMeta {
  cfdWind?: Record<string, { summary: CfdWindSummary; stale?: boolean }>;
  /** Code-based design wind cases. CFD remains a separate reference result. */
  windEngine?: Record<string, { result: WindCodeResult; stale?: boolean }>;
  foundations?: FoundationAssignment[];
  ptErrors?: string[];
  /** Traceable objects inserted by the building helper templates. */
  features?: ModelFeatureTrace[];
  /** Missing project inputs or assumptions that must be resolved before design use. */
  validationWarnings?: string[];
  mode?: 'building' | 'general' | 'bridge';
  gridX?: { label: string; x: number }[];
  gridY?: { label: string; y: number }[];
  stories?: Story[];
  slabs?: SlabPanel[];
  note?: string;
  /** Allowable soil bearing for footing design, kN/m² */
  qa?: number;
  /** Seismic weight per level (index = level), kN */
  seismicWeight?: number[];
  /** Equivalent static base shear, kN */
  baseShear?: number;
  /** Lateral load calculation shown in the loads window and the report */
  lateral?: {
    windInputError?: string;
    seismicInputError?: string;
    wind?: {
      method: string;
      levels: { story: string; z: number; px: number; py: number; Fx: number; Fy: number; areaX?: number; areaY?: number; q?: number; windward?: number; leeward?: number }[];
    };
    seismic?: {
      method: string; Cs: number; k: number; W: number; V: number; H: number;
      Ss?: number; S1?: number; site?: string; SDS?: number; SD1?: number; Fa?: number; Fv?: number; T?: number; Sa?: number; R?: number; Ie?: number; Cd?: number;
       standardRevision?: 1; basinZone?: number; basinDamping?: number; basinStandard?: string; spectralOverride?: boolean; Omega0?: number;
      massSource?: Record<string, number>;
      levels: { story: string; z: number; W: number; F: number; byCase?: Record<string, number> }[];
    };
    combos: string;
  };
}

export interface Model {
  version: 1;
  name: string;
  units: 'kN-m';
  nodes: NodeDef[];
  members: MemberDef[];
  shells?: ShellElementDef[];
  materials: Material[];
  sections: Section[];
  supports: SupportDef[];
  /** Elastic restraints assembled directly into the global tangent stiffness. */
  springs?: NodeSpringDef[];
  cases: LoadCase[];
  nodalLoads: NodalLoad[];
  memberLoads: MemberLoad[];
  shellLoads?: ShellLoad[];
  combos: Combo[];
  diaphragms?: Diaphragm[];
  groups?: Group[];
  /** Members designed together with one reinforcement layout (beam/column marks such as B1, C1) */
  designGroups?: Group[];
  analysis?: {
    dim: '3D' | 'XZ' | 'XY';
    modal?: { modes?: number; tolerance?: number; massSource?: Record<string, number> };
    responseSpectrum?: { enabled?: boolean; method?: 'CQC' | 'SRSS'; damping?: number };
    pDelta?: { case: string; maxIterations?: number; tolerance?: number };
  };
  meta?: ModelMeta;
}

/** A linearly varying load piece on a member, local axes: [w1, w2, w3, torque] at positions a → b (m). */
export interface Seg {
  a: number;
  b: number;
  wa: [number, number, number, number];
  wb: [number, number, number, number];
}

export interface LoadResult {
  id: string;
  name: string;
  /** 6 DOF per node, in model.nodes order */
  disp: Float64Array;
  /** Reactions at supported nodes, global: FX, FY, FZ, MX, MY, MZ */
  reactions: Record<string, number[]>;
  /** Member end forces acting on the member, local axes (12 values: end i then end j) */
  end: Record<string, Float64Array>;
  /** Member end displacements in local axes, including rotations recovered at released ends */
  local: Record<string, Float64Array>;
  /** Member loads as local segments */
  segs: Record<string, Seg[]>;
  /** Shell resultants at the element centre. N,Q are kN/m and M are kN·m/m. */
  shell?: Record<string, ShellResult>;
  /** Rigid-diaphragm master displacements */
  dia?: Record<string, { x: number; y: number; ux: number; uy: number; rz: number }>;
}

export interface ShellResult {
  N11: number; N22: number; N12: number;
  M11: number; M22: number; M12: number;
  Q13: number; Q23: number;
  Mmax: number; Mmin: number; angle: number;
}

export interface AnalysisStats {
  nodes: number;
  members: number;
  shells?: number;
  dof: number;
  equations: number;
  profile: number;
  ms: number;
  warnings: string[];
  solver?: 'sparse-supernodal-cholesky';
  ordering?: 'AMD';
  factorNonzeros?: number;
  supernodes?: number;
  numericBackend?: 'WASM' | 'JavaScript';
}

export interface ModalMode {
  mode: number;
  eigenvalue: number;
  omega: number;
  frequency: number;
  period: number;
  iterations: number;
  converged: boolean;
  participation: [number, number, number];
  effectiveMass: [number, number, number];
  effectiveMassRatio: [number, number, number];
  generalizedMass: number;
  /** Physical shape in model node order, normalized to max translation = 1. */
  shape: Float64Array;
}

export interface ModalAnalysisResult {
  method: 'inverse-subspace';
  modes: ModalMode[];
  totalMass: [number, number, number];
  requested: number;
  converged: number;
}

export interface SpectrumDirectionResult {
  axis: 'X' | 'Y';
  method: 'CQC' | 'SRSS';
  damping: number;
  baseShearRaw: number;
  scale: number;
  baseShear: number;
  staticBaseShear: number;
  displacement: Float64Array;
  /** CQC/SRSS envelope recovered from each modal displacement; forces are unsigned modal envelopes. */
  result?: LoadResult;
  modal: { mode: number; period: number; Sa: number; baseShear: number }[];
}

export interface ResponseSpectrumResult {
  standard: 'มยผ. 1301/1302-61';
  method: 'CQC' | 'SRSS';
  damping: number;
  directions: { X: SpectrumDirectionResult; Y: SpectrumDirectionResult };
}

export interface PDeltaResult {
  case: string;
  iterations: number;
  converged: boolean;
  relativeChange: number;
  result: LoadResult;
  /** Every load case re-solved against the converged gravity tangent stiffness. */
  cases: Record<string, LoadResult>;
  combos: Record<string, LoadResult>;
}

export interface AnalysisResult {
  cases: Record<string, LoadResult>;
  combos: Record<string, LoadResult>;
  stats: AnalysisStats;
  modal?: ModalAnalysisResult;
  spectrum?: ResponseSpectrumResult;
  pDelta?: PDeltaResult;
}
