// Precast load-bearing wall panels (panel cutting, axial/out-of-plane, joints, sleeves, lifting) and stair flights.
// ACI 318-19 strength design: simplified wall method §11.5.3, shear friction §22.9, bearing §22.8.
import { flexureAs, phiMn, type Status } from './design';

const area = (d: number) => (Math.PI * d * d) / 4;
const floor25 = (v: number) => Math.max(75, Math.floor(v / 25) * 25);

export interface Opening { x: number; w: number; sill: number; h: number }

export interface PrecastWallInput {
  name: string;
  /** Wall length along its line, m */
  length: number;
  /** Story heights bottom → top, m */
  storyHeights: number[];
  /** Panel thickness, m */
  t: number;
  /** Largest panel width for transport and crane, m */
  maxPanelWidth: number;
  /** Narrowest pier allowed beside an opening or panel edge, m */
  minPier: number;
  /** Vertical joint width and horizontal grout bed, m */
  jointV: number;
  jointH: number;
  /** Openings repeated on every story (x from the wall start), m */
  openings: Opening[];
  fc: number; fy: number; fcGrout: number;
  /** Floor and roof line loads on the wall, kN/m */
  floorDL: number; floorLL: number; roofDL: number; roofLL: number;
  /** Out-of-plane pressure (ultimate), kN/m² */
  windP: number;
  /** Factored in-plane story shear carried by this wall, kN, bottom → top */
  storyShear: number[];
  /** Safe working load of one lifting insert, kN; crane limit, tonnes */
  liftSWL: number;
  craneT: number;
  /** Roughened joint faces (μ = 1.0) or as-cast (μ = 0.6) */
  roughened: boolean;
  /** Splice sleeve bar diameter, mm */
  sleeveBar: number;
  /** Optional user layout. Include 0 and wall length; when omitted the automatic cutter is used. */
  manualCuts?: number[];
  /** Casting/handling inputs. Capacities are project/vendor values; zero means not supplied. */
  castingOrientation?: 'horizontal' | 'vertical';
  castingBedArea?: number;
  castingBedCapacity?: number;
  verticalFormPressure?: number;
  verticalFormCapacity?: number;
  handlingFactor?: number;
  /** Lifting geometry and load sharing. Values remain project/rigging inputs. */
  liftSlingAngle?: number;
  liftImbalanceFactor?: number;
  liftInset?: number;
  liftTopEdge?: number;
  liftingInputsConfirmed?: boolean;
  /** Bar used to replace distributed reinforcement interrupted by openings, mm. */
  openingExtraBar?: number;
  /** Joint family. Non-default systems require verified project capacities. */
  jointSystem?: 'grouted-sleeve-loop' | 'welded-plate' | 'proprietary';
  jointShearCapacity?: number;
  jointTensionCapacity?: number;
}

export const defaultPrecastWall: PrecastWallInput = {
  name: 'W1', length: 8.4, storyHeights: [3.0, 3.0, 3.0, 3.0], t: 0.16, maxPanelWidth: 3.0, minPier: 0.4, jointV: 0.02, jointH: 0.02,
  openings: [{ x: 1.2, w: 0.9, sill: 0, h: 2.1 }, { x: 5.4, w: 1.2, sill: 0.9, h: 1.2 }],
  fc: 35, fy: 390, fcGrout: 45, floorDL: 12, floorLL: 6, roofDL: 9, roofLL: 3, windP: 1.2, storyShear: [180, 140, 90, 40],
  liftSWL: 25, craneT: 8, roughened: false, sleeveBar: 16,
  castingOrientation: 'horizontal', castingBedArea: 25, castingBedCapacity: 0,
  verticalFormPressure: 0, verticalFormCapacity: 0, handlingFactor: 1.5,
  liftSlingAngle: 60, liftImbalanceFactor: 1.0, liftInset: 0, liftTopEdge: 0.30,
  liftingInputsConfirmed: false, openingExtraBar: 12,
  jointSystem: 'grouted-sleeve-loop', jointShearCapacity: 0, jointTensionCapacity: 0,
};

export interface OpeningReinforcement {
  opening: Opening;
  jambRequired: number; headerRequired: number;
  jambBars: number; headerBars: number; bar: number;
  providedJamb: number; providedHeader: number;
  status: 'ok' | 'fail'; notes: string[];
}

export interface LiftingPointResult {
  x: number; y: number;
  verticalReaction: number;
  slingTension: number;
  ratio: number;
  requiredHangerAs: number;
}

export interface PanelLiftingResult {
  netCentroidX: number;
  designWeight: number;
  slingAngle: number;
  points: LiftingPointResult[];
  status: 'ok' | 'fail' | 'blocked';
  notes: string[];
}

export interface PanelResult {
  id: string; story: number; x0: number; x1: number; width: number; height: number;
  openings: Opening[];
  netWidth: number;
  weight: number; tonnes: number;
  Pu: number; phiPn: number;
  Mu: number; phiMn: number;
  ratio: number;
  vertBars: string; horzBars: string;
  Vu: number; sleeves: number; phiVnJoint: number;
  inserts: number;
  lifting: PanelLiftingResult;
  openingReinforcement: OpeningReinforcement[];
  status: Status; notes: string[];
}

export interface PrecastWallResult {
  input: PrecastWallInput;
  cuts: number[];
  panels: PanelResult[];
  /** Vertical joint: shear per joint height and loop bars */
  vJoint: { q: number; V: number; Avf: number; loops: string };
  /** Overturning tension at the wall ends (first story) and sleeves for it */
  overturning: { Mu: number; T: number; As: number; endSleeves: number };
  bearing: { Pu: number; phiBn: number; length: number };
  casting: {
    orientation: 'horizontal' | 'vertical'; faceArea: number; concreteVolume: number; wetWeight: number;
    edgeFormArea: number; bedLoad: number; cycles?: number; pressure?: number;
    status: 'ok' | 'fail' | 'blocked'; notes: string[];
  };
  jointDesign: {
    system: 'grouted-sleeve-loop' | 'welded-plate' | 'proprietary'; shearDemand: number; tensionDemand: number;
    shearCapacity?: number; tensionCapacity?: number; status: 'ok' | 'fail' | 'blocked'; notes: string[];
  };
  status: Status;
  notes: string[];
}

/** Cut positions along the wall: balanced panels, never through an opening or a pier narrower than minPier. */
export function cutPanels(L: number, maxW: number, openings: Opening[], minPier: number): { cuts: number[]; error?: string } {
  const bad = (x: number) => openings.some((o) => x > o.x - minPier - 1e-9 && x < o.x + o.w + minPier + 1e-9);
  const minPanel = Math.max(0.6, minPier * 2);
  for (let n = Math.max(1, Math.ceil(L / maxW)); n <= Math.ceil(L / minPanel); n++) {
    const cuts = [0];
    let ok = true;
    for (let k = 1; k < n; k++) {
      const ideal = (k * L) / n;
      let best: number | null = null;
      for (let d = 0; d <= maxW; d += 0.05) {
        for (const x of [ideal - d, ideal + d]) {
          const xr = Math.round(x * 20) / 20;
          if (xr <= cuts[cuts.length - 1] + minPanel - 1e-9 || xr >= L - minPanel + 1e-9 || bad(xr)) continue;
          if (xr - cuts[cuts.length - 1] > maxW + 1e-9) continue;
          best = xr;
          break;
        }
        if (best !== null) break;
      }
      if (best === null) { ok = false; break; }
      cuts.push(best);
    }
    cuts.push(L);
    if (ok && cuts.every((c, k) => k === 0 || c - cuts[k - 1] <= maxW + 1e-9)) return { cuts };
  }
  return { cuts: [0, L], error: 'ตัดแผ่นให้แคบกว่าความกว้างสูงสุดไม่ได้ เพราะช่องเปิดอยู่ชิดกันเกินไป ลดขนาดช่องเปิดหรือเพิ่มความกว้างแผ่น' };
}

/** Validate an explicit panel layout before it replaces automatic cutting. */
export function validatePanelCuts(L: number, cuts: number[], maxW: number, openings: Opening[], minPier: number): { cuts: number[]; error?: string } {
  const sorted = [...new Set(cuts.map((value) => Math.round(value * 1000) / 1000))].sort((a, b) => a - b);
  if (sorted.length < 2 || Math.abs(sorted[0]) > 1e-9 || Math.abs(sorted.at(-1)! - L) > 1e-9) return { cuts: sorted, error: 'Manual cuts ต้องเริ่มที่ 0 และจบที่ความยาวผนัง' };
  for (let k = 1; k < sorted.length; k++) {
    const width = sorted[k] - sorted[k - 1];
    if (!(width > 0) || width > maxW + 1e-9) return { cuts: sorted, error: `Manual panel ${k} กว้าง ${width.toFixed(3)} m เกินค่ากำหนด` };
  }
  for (const cut of sorted.slice(1, -1)) for (const opening of openings) {
    if (cut > opening.x - minPier - 1e-9 && cut < opening.x + opening.w + minPier + 1e-9) return { cuts: sorted, error: `Manual cut ${cut.toFixed(3)} m ตัดผ่านช่องเปิดหรือทำให้ pier แคบกว่า ${minPier} m` };
  }
  return { cuts: sorted };
}

export function designPrecastWall(inp: PrecastWallInput): PrecastWallResult {
  const notes: string[] = [];
  const { length: L, t, fc, fy } = inp;
  const ns = inp.storyHeights.length;
  const minStory = Math.min(...inp.storyHeights);
  const invalidOpenings = inp.openings.filter((opening) => !(opening.x >= 0 && opening.w > 0 && opening.x + opening.w <= L + 1e-9
    && opening.sill >= 0 && opening.h > 0 && opening.sill + opening.h <= minStory + 1e-9));
  if (invalidOpenings.length) notes.push(`${invalidOpenings.length} ช่องเปิดอยู่นอกขอบผนัง/ความสูงชั้น หรือมีขนาดไม่เป็นบวก`);
  for (let i = 0; i < inp.openings.length; i++) for (let j = i + 1; j < inp.openings.length; j++) {
    const a = inp.openings[i], b = inp.openings[j];
    const overlapX = a.x < b.x + b.w - 1e-9 && b.x < a.x + a.w - 1e-9;
    const overlapY = a.sill < b.sill + b.h - 1e-9 && b.sill < a.sill + a.h - 1e-9;
    if (overlapX && overlapY) notes.push(`ช่องเปิด ${i + 1} และ ${j + 1} ซ้อนทับกัน`);
  }
  const resolved = inp.manualCuts?.length ? validatePanelCuts(L, inp.manualCuts, inp.maxPanelWidth, inp.openings, inp.minPier) : cutPanels(L, inp.maxPanelWidth, inp.openings, inp.minPier);
  const { cuts, error } = resolved;
  if (error) notes.push(error);
  const mu = inp.roughened ? 1.0 : 0.6;
  const gamma = 24;
  const panels: PanelResult[] = [];
  // self weight per metre of wall per story (net of openings, averaged along the wall)
  const openArea = inp.openings.reduce((s, o) => s + o.w * o.h, 0);
  const selfLine = inp.storyHeights.map((h) => (gamma * t * (L * (h - inp.jointH) - openArea)) / L);
  const above = (k: number) => {
    // floors carried by the story-k panels: every level from k+1 up (the top one is the roof)
    let D = 0, Lv = 0;
    for (let j = k; j < ns; j++) {
      const roof = j === ns - 1;
      D += (roof ? inp.roofDL : inp.floorDL) + selfLine[j];
      Lv += roof ? inp.roofLL : inp.floorLL;
    }
    return { D, L: Lv };
  };
  const tmm = t * 1000;
  const db = tmm >= 180 ? 12 : 10;
  const layers = tmm >= 200 ? 2 : 1;
  const dEff = layers === 2 ? tmm - 30 - db / 2 : tmm / 2;
  // minimum reinforcement (ACI 318-19 11.6.1, bars ≤ DB16): ρl 0.0012, ρt 0.0020
  const asV = Math.max(0.0012 * 1000 * tmm, 0) / layers;
  const sV = floor25(Math.min((1000 * area(db)) / asV, 3 * tmm, 450));
  const asH = (0.002 * 1000 * tmm) / layers;
  const sH = floor25(Math.min((1000 * area(db)) / asH, 3 * tmm, 450));
  const vertBars = `${layers === 2 ? '2 ชั้น ' : ''}DB${db} @ ${sV} mm`;
  const horzBars = `${layers === 2 ? '2 ชั้น ' : ''}DB${db} @ ${sH} mm`;
  const AsV_perm = ((1000 * area(db)) / sV) * (layers === 2 ? 1 : 1); // tension face only
  const AsV_totalPerm = ((1000 * area(db)) / sV) * layers;
  const AsH_totalPerm = ((1000 * area(db)) / sH) * layers;
  const openingBar = inp.openingExtraBar ?? 12;
  const openingBarArea = Math.max(area(openingBar), 1e-9);
  let worst: Status = 'ok';
  for (let k = 0; k < ns; k++) {
    const h = inp.storyHeights[k] - inp.jointH;
    const lc = inp.storyHeights[k];
    const { D, L: Lv } = above(k);
    for (let p = 0; p < cuts.length - 1; p++) {
      const x0 = cuts[p] + (p > 0 ? inp.jointV / 2 : 0), x1 = cuts[p + 1] - (p < cuts.length - 2 ? inp.jointV / 2 : 0);
      const width = x1 - x0;
      const ops = inp.openings.filter((o) => o.x >= cuts[p] - 1e-9 && o.x + o.w <= cuts[p + 1] + 1e-9).map((o) => ({ ...o, x: o.x - x0 }));
      const net = width - ops.reduce((s, o) => s + o.w, 0);
      const pnotes: string[] = [];
      const Wkn = gamma * t * (width * h - ops.reduce((s, o) => s + o.w * Math.min(o.h, h - o.sill), 0));
      const tonnes = Wkn / 9.80665;
      const Pu = Math.max(1.4 * D, 1.2 * D + 1.6 * Lv) * width;
      const Ag = t * net * 1e6; // mm²
      const slender = 1 - ((1.0 * lc * 1000) / (32 * tmm)) ** 2;
      const phiPn = (0.65 * 0.55 * fc * Ag * Math.max(slender, 0)) / 1000;
      if (slender <= 0 || lc * 1000 / tmm > 30) pnotes.push(`ผนังชะลูด lc/t = ${((lc * 1000) / tmm).toFixed(0)} เกิน 30 ใช้วิธีอย่างง่ายไม่ได้`);
      // out of plane: wind on the full panel width carried by the net piers, plus floor eccentricity t/6
      const wu = inp.windP * width;
      const ecc = (t / 6) * ((inp.floorDL * 1.2 + inp.floorLL * 1.6) * width);
      const Mu = (wu * lc * lc) / 8 + ecc / 2;
      const bNet = net * 1000;
      const As = (AsV_perm * net);
      const phiMnV = phiMn(As, bNet, dEff, fc, fy);
      const need = flexureAs(Mu, bNet, dEff, fc, fy);
      let ratio = Pu / phiPn + (phiMnV > 0 ? Mu / phiMnV : 9);
      if (!need.ok) pnotes.push(need.msg);
      // horizontal joint: in-plane shear share by width, shear friction with grouted sleeves
      const Vu = (inp.storyShear[k] ?? 0) * (width / L);
      const Nmin = 0.9 * D * width;
      const Ab = area(inp.sleeveBar);
      const sleevesReq = Math.max(0, ((Vu / (0.75 * mu)) - Nmin) * 1000 / (Ab * fy));
      const sleeves = Math.max(2, Math.ceil(sleevesReq));
      const phiVnJoint = 0.75 * mu * (sleeves * Ab * fy / 1000 + Nmin);
      const vmax = 0.75 * Math.min(0.2 * Math.min(fc, inp.fcGrout), 3.3 + 0.08 * Math.min(fc, inp.fcGrout), 11) * tmm * net * 1000 / 1000;
      if (Vu > vmax) pnotes.push(`แรงเฉือนที่รอยต่อแนวนอน ${Vu.toFixed(0)} kN เกินขีดจำกัดของ shear friction ${vmax.toFixed(0)} kN`);
      ratio = Math.max(ratio, Vu / phiVnJoint);
       // Lifting: rigid-strip equilibrium distributes the amplified panel weight to the insert coordinates.
       // SWL, sling geometry, dynamic/imbalance factor and embed reinforcement remain verified project/vendor inputs.
       const handling = inp.handlingFactor ?? 1.5;
       const angleDeg = inp.liftSlingAngle ?? 60;
       const sinAngle = Math.sin((angleDeg * Math.PI) / 180);
       const imbalance = inp.liftImbalanceFactor ?? 1;
       const angleOK = angleDeg > 0 && angleDeg <= 90 && sinAngle > 1e-6;
       const countDenominator = inp.liftSWL * Math.max(sinAngle, 1e-6);
       const insertEstimate = countDenominator > 0 && Number.isFinite(countDenominator)
         ? Math.ceil((handling * Wkn * Math.max(imbalance, 0)) / countDenominator) : 2;
       const inserts = Math.max(2, Math.min(12, insertEstimate));
       const netArea = Math.max(1e-9, width * h - ops.reduce((sum, opening) => sum + opening.w * Math.min(opening.h, h - opening.sill), 0));
       const netFirstMoment = width * h * width / 2 - ops.reduce((sum, opening) => {
         const oh = Math.max(0, Math.min(opening.h, h - opening.sill));
         return sum + opening.w * oh * (opening.x + opening.w / 2);
       }, 0);
       const netCentroidX = netFirstMoment / netArea;
       const mechanicsInset = 0.5 * (1 - 1 / Math.sqrt(2)) * width;
       const requestedInset = inp.liftInset ?? 0;
       const inset = requestedInset > 0 ? requestedInset : mechanicsInset;
       const topEdge = inp.liftTopEdge ?? 0.30;
       const liftNotes: string[] = [];
       let liftStatus: PanelLiftingResult['status'] = 'ok';
       if (!(inp.liftSWL > 0) || !angleOK || !(imbalance >= 1) || !(inset >= 0 && inset < width / 2) || !(topEdge > 0 && topEdge < h)) {
         liftStatus = 'blocked';
         liftNotes.push('วิเคราะห์จุดยกถูกบล็อก: ตรวจ SWL, มุมสลิง, imbalance factor, ระยะ inset และระยะจากขอบบน');
       }
       if (!inp.liftingInputsConfirmed) {
         liftStatus = 'blocked';
         liftNotes.push('ต้องยืนยัน SWL/มุมสลิง/handling/imbalance และรายละเอียด embed จาก lifting plan หรือผู้ผลิต');
       }
       if (!(requestedInset > 0)) liftNotes.push('ตำแหน่งอัตโนมัติใช้ a=(1−1/√2)L/2 สำหรับแถบสม่ำเสมอ; ต้องยืนยันกับ rigging geometry จริง');
       const left = Math.min(inset, width / 2 - 1e-6), right = width - left;
       const xs = Array.from({ length: inserts }, (_, index) => inserts === 1 ? width / 2 : left + index * (right - left) / (inserts - 1));
       const xbar = xs.reduce((sum, x) => sum + x, 0) / xs.length;
       const sumDx2 = xs.reduce((sum, x) => sum + (x - xbar) ** 2, 0);
       const designWeight = handling * Wkn;
       const lambda = sumDx2 > 1e-12 ? designWeight * (netCentroidX - xbar) / sumDx2 : 0;
       const reactions = xs.map((x) => designWeight / xs.length + lambda * (x - xbar));
       if (reactions.some((reaction) => reaction < -1e-8)) {
         liftStatus = 'fail';
         liftNotes.push('ตำแหน่งจุดยกทำให้เกิดแรงยกติดลบตามสมมติฐาน rigid strip; ต้องจัดตำแหน่ง/อุปกรณ์ equalizer ใหม่');
       }
       const liftingPoints = xs.map((x, index): LiftingPointResult => {
         const slingTension = Math.max(0, reactions[index]) * imbalance / Math.max(sinAngle, 1e-6);
         return { x, y: h - topEdge, verticalReaction: reactions[index], slingTension,
           ratio: inp.liftSWL > 0 ? slingTension / inp.liftSWL : Number.POSITIVE_INFINITY,
           requiredHangerAs: slingTension * 1000 / (0.9 * fy) };
       });
       if (liftingPoints.some((point) => point.ratio > 1 + 1e-9)) {
         liftStatus = 'fail';
         liftNotes.push('แรงสลิงต่อจุดเกิน SWL ที่ผู้ใช้กรอก');
       }
       liftNotes.push('As,hanger เป็น steel-tension screen ด้วย φ=0.90 เท่านั้น; concrete breakout/splitting, edge distance และ embed reinforcement ต้องใช้ผล qualification ของ insert');
       const lifting: PanelLiftingResult = { netCentroidX, designWeight, slingAngle: angleDeg, points: liftingPoints, status: liftStatus, notes: liftNotes };
       const openingReinforcement = ops.map((opening): OpeningReinforcement => {
         const jambRequired = AsV_totalPerm * opening.w / 2;
         const headerRequired = AsH_totalPerm * Math.min(opening.h, h - opening.sill) / 2;
         const jambBars = Math.max(1, Math.ceil(jambRequired / openingBarArea));
         const headerBars = Math.max(1, Math.ceil(headerRequired / openingBarArea));
         const geometryOK = opening.x >= -1e-9 && opening.x + opening.w <= width + 1e-9 && opening.sill >= -1e-9 && opening.sill + opening.h <= h + 1e-9;
         return { opening, jambRequired, headerRequired, jambBars, headerBars, bar: openingBar,
           providedJamb: jambBars * openingBarArea, providedHeader: headerBars * openingBarArea,
           status: geometryOK ? 'ok' : 'fail', notes: [
             'เหล็กเสริมนี้ชดเชยเหล็กกระจายขั้นต่ำที่ถูกช่องเปิดตัด แบ่งครึ่งไปแต่ละขอบ',
             'กำลัง lintel/sill, diagonal cracking และระยะพัฒนา/ต่อทาบตาม ACI 318-19 Chapter 25 ต้องตรวจจาก load path และรายละเอียดจริง',
           ] };
       });
      if (tonnes > inp.craneT) pnotes.push(`แผ่นหนัก ${tonnes.toFixed(1)} t เกินพิกัดเครน ${inp.craneT} t ลดความกว้างแผ่น`);
      if (net < inp.minPier) pnotes.push('ส่วนทึบของแผ่นแคบเกินไป');
      let status: Status = ratio > 1 || !need.ok || net < inp.minPier ? 'fail' : pnotes.length ? 'warn' : 'ok';
       if (lifting.status === 'fail' || openingReinforcement.some((opening) => opening.status === 'fail')) status = 'fail';
       else if (lifting.status === 'blocked' && status === 'ok') status = 'warn';
      if (slender <= 0) status = 'fail';
      if (status === 'fail') worst = 'fail'; else if (status === 'warn' && worst === 'ok') worst = 'warn';
      panels.push({
        id: `${inp.name}-${k + 1}${String.fromCharCode(65 + p)}`, story: k + 1, x0, x1, width, height: h, openings: ops, netWidth: net,
         weight: Wkn, tonnes, Pu, phiPn, Mu, phiMn: phiMnV, ratio, vertBars, horzBars, Vu, sleeves, phiVnJoint, inserts,
         lifting, openingReinforcement, status, notes: pnotes,
      });
    }
  }
  // vertical joint: complementary shear flow of the first story, q = V / L, carried by loop bars across the joint
  const V1 = inp.storyShear[0] ?? 0;
  const q = V1 / L;
  const Vj = q * inp.storyHeights[0];
  const loopBar = 12;
  const Avf = (Vj * 1000) / (0.75 * mu * fy);
  const nLoops = Math.max(4, Math.ceil(Avf / (2 * area(loopBar))));
  const loops = `ห่วง DB${loopBar} คู่ @ ${floor25(Math.min(600, (inp.storyHeights[0] * 1000) / nLoops))} mm + เหล็กแกน DB12 ในรอยต่อ`;
  // overturning of the whole wall at the base
  let Mu = 0, z = 0;
  const lv: number[] = [];
  inp.storyHeights.forEach((h) => { z += h; lv.push(z); });
  const Fs = inp.storyShear.map((v, k) => v - (inp.storyShear[k + 1] ?? 0));
  Fs.forEach((F, k) => { Mu += F * lv[k]; });
  const D0 = above(0).D * L;
  const T = Math.max(0, Mu / (0.8 * L) - 0.9 * D0 / 2);
  const AsT = (T * 1000) / (0.9 * fy);
  const endSleeves = Math.max(2, Math.ceil(AsT / area(inp.sleeveBar)));
  // floor bearing on the panel top (95 mm bearing strip)
  const bearingLen = 0.095;
  const PuB = 1.2 * inp.floorDL + 1.6 * inp.floorLL;
  const phiBn = (0.65 * 0.85 * fc * bearingLen * 1000 * 1000) / 1000;
  if (PuB > phiBn) { notes.push('แรงแบกทานของพื้นบนผนังเกินกำลัง'); worst = 'fail'; }
  const faceArea = panels.reduce((sum, panel) => sum + panel.width * panel.height - panel.openings.reduce((s, opening) => s + opening.w * Math.min(opening.h, panel.height - opening.sill), 0), 0);
  const concreteVolume = panels.reduce((sum, panel) => sum + panel.weight / gamma, 0);
  const wetWeight = concreteVolume * gamma;
  const edgeFormArea = panels.reduce((sum, panel) => sum + 2 * (panel.width + panel.height) * t, 0);
  const orientation = inp.castingOrientation ?? 'horizontal';
  const castingNotes: string[] = [];
  const bedLoad = gamma * t;
  let castingStatus: 'ok' | 'fail' | 'blocked' = 'ok';
  let cycles: number | undefined, pressure: number | undefined;
  if ((inp.castingBedArea ?? 0) > 0) cycles = Math.ceil(faceArea / inp.castingBedArea!);
  else { castingStatus = 'blocked'; castingNotes.push('จำนวนรอบหล่อถูกบล็อก: ต้องกรอกพื้นที่ casting bed ที่ใช้ได้ต่อรอบ'); }
  if (orientation === 'horizontal') {
    if ((inp.castingBedCapacity ?? 0) > 0) {
      if (bedLoad > inp.castingBedCapacity!) { castingStatus = 'fail'; castingNotes.push(`น้ำหนักคอนกรีตสด ${bedLoad.toFixed(2)} kPa เกินกำลัง casting bed ${inp.castingBedCapacity} kPa`); }
    } else { castingStatus = 'blocked'; castingNotes.push('กำลัง casting bed ถูกบล็อก: ต้องกรอก allowable construction load ของ bed'); }
  } else {
    pressure = inp.verticalFormPressure ?? 0;
    if (!(pressure > 0 && (inp.verticalFormCapacity ?? 0) > 0)) { castingStatus = 'blocked'; castingNotes.push('แบบหล่อแนวตั้งถูกบล็อก: ต้องกรอก fresh-concrete pressure และกำลังแบบหล่อจากแผนเทจริง'); }
    else if (pressure > inp.verticalFormCapacity!) { castingStatus = 'fail'; castingNotes.push(`แรงดันคอนกรีตสด ${pressure.toFixed(2)} kPa เกินกำลังแบบหล่อ ${inp.verticalFormCapacity} kPa`); }
  }
  const system = inp.jointSystem ?? 'grouted-sleeve-loop';
  const shearDemand = Math.max(V1, ...panels.map((panel) => panel.Vu));
  const tensionDemand = T;
  const jointNotes: string[] = [];
  let shearCapacity: number | undefined, tensionCapacity: number | undefined;
  if (system === 'grouted-sleeve-loop') {
    shearCapacity = Math.min(...panels.map((panel) => panel.phiVnJoint));
    tensionCapacity = endSleeves * area(inp.sleeveBar) * fy * 0.9 / 1000;
    jointNotes.push('กำลังรอยต่อคำนวณจาก shear friction และเหล็ก sleeve ตาม ACI 318-19 §22.9; ต้องยืนยัน development/qualification ของ sleeve');
  } else {
    if ((inp.jointShearCapacity ?? 0) > 0) shearCapacity = inp.jointShearCapacity;
    if ((inp.jointTensionCapacity ?? 0) > 0) tensionCapacity = inp.jointTensionCapacity;
    if (!shearCapacity || !tensionCapacity) jointNotes.push(`${system} ถูกบล็อก: ต้องกรอก factored shear/tension capacity จาก shop drawing หรือผู้ผลิต`);
  }
  const jointBlocked = !shearCapacity || !tensionCapacity;
  const jointFailed = !jointBlocked && (shearDemand > shearCapacity! + 1e-9 || tensionDemand > tensionCapacity! + 1e-9);
  const jointStatus: 'ok' | 'fail' | 'blocked' = jointFailed ? 'fail' : jointBlocked ? 'blocked' : 'ok';
  if (castingStatus === 'fail' || jointStatus === 'fail') worst = 'fail';
  else if ((castingStatus === 'blocked' || jointStatus === 'blocked') && worst === 'ok') worst = 'warn';
  notes.push('วิธีผนังอย่างง่าย ACI 318-19 §11.5.3 (k = 1.0, ปลายบนล่างยึดไม่ให้เคลื่อนที่) ใช้ได้เมื่อแรงลัพธ์อยู่ใน h/6 · รวมแรงอัดกับโมเมนต์แบบเส้นตรง (อนุรักษ์)');
  notes.push(`รอยต่อแนวนอน: shear friction μ = ${mu} (${inp.roughened ? 'ผิวทำหยาบ' : 'ผิวเรียบหล่อชิด'}) φ = 0.75 · grout f'c ${inp.fcGrout} MPa หนา ${inp.jointH * 1000} mm`);
  notes.push('เหล็กรอบช่องเปิดเป็น replacement reinforcement ของเหล็กกระจายขั้นต่ำ ACI 318-19 §11.6.1; ตรวจ anchorage/development ตาม Chapter 25 และออกแบบ lintel/sill เพิ่มจากแรงจริง');
  if (invalidOpenings.length || notes.some((note) => note.includes('ซ้อนทับ'))) worst = 'fail';
  return { input: inp, cuts, panels, vJoint: { q, V: Vj, Avf, loops }, overturning: { Mu, T, As: AsT, endSleeves }, bearing: { Pu: PuB, phiBn, length: bearingLen },
    casting: { orientation, faceArea, concreteVolume, wetWeight, edgeFormArea, bedLoad, cycles, pressure, status: castingStatus, notes: castingNotes },
    jointDesign: { system, shearDemand, tensionDemand, shearCapacity, tensionCapacity, status: jointStatus, notes: jointNotes }, status: worst, notes };
}

export interface StairInput {
  name: string;
  /** Horizontal span between supports, m */
  span: number;
  /** Flight width, m */
  width: number;
  riser: number; tread: number;
  /** Waist slab thickness (perpendicular), m */
  t: number;
  finish: number; ll: number;
  fc: number; fy: number;
  /** Both ends continuous into landings/beams (M = wL²/10) or simply supported (wL²/8) */
  continuous: boolean;
}

export const defaultStair: StairInput = { name: 'ST1', span: 3.6, width: 1.2, riser: 0.17, tread: 0.25, t: 0.15, finish: 1.0, ll: 3.0, fc: 24, fy: 390, continuous: false };

export interface StairResult {
  input: StairInput;
  cos: number; dl: number; wu: number; Mu: number; Vu: number; phiVc: number;
  main: string; dist: string; As: number; d: number;
  defl: { ratio: number; limit: number };
  reaction: { D: number; L: number };
  status: Status; notes: string[];
}

/** Stair flight designed as an inclined one-way slab per metre width. */
export function designStair(s: StairInput): StairResult {
  const cos = s.tread / Math.hypot(s.tread, s.riser);
  const dl = 24 * (s.t / cos + s.riser / 2) + s.finish;
  const wu = 1.2 * dl + 1.6 * s.ll;
  const Mu = (wu * s.span ** 2) / (s.continuous ? 10 : 8);
  const Vu = (wu * s.span) / 2;
  const tmm = s.t * 1000;
  const db = tmm >= 150 ? 12 : 10;
  const d = tmm - 20 - db / 2;
  const f = flexureAs(Mu, 1000, d, s.fc, s.fy);
  const As = Math.max(f.As || 0, 0.0018 * 1000 * tmm);
  const sp = floor25(Math.min((1000 * area(db)) / As, 3 * tmm, 450));
  const ds = 10;
  const sd = floor25(Math.min((1000 * area(ds)) / (0.0018 * 1000 * tmm), 5 * tmm, 450));
  const phiVc = (0.75 * 0.17 * Math.sqrt(s.fc) * 1000 * d) / 1000;
  const notes: string[] = [];
  let status: Status = 'ok';
  if (!f.ok) { status = 'fail'; notes.push(f.msg); }
  if (Vu > phiVc) { status = 'fail'; notes.push('แรงเฉือนเกินกำลังคอนกรีต เพิ่มความหนาท้องบันได'); }
  const limit = s.continuous ? 24 : 20;
  const ratio = (s.span / cos) / s.t;
  if (ratio > limit * (0.4 + s.fy / 700)) { if (status === 'ok') status = 'warn'; notes.push(`L/t = ${ratio.toFixed(1)} เกินค่าที่ไม่ต้องตรวจการแอ่นตัว (${(limit * (0.4 + s.fy / 700)).toFixed(1)})`); }
  return {
    input: s, cos, dl, wu, Mu, Vu, phiVc, As, d,
    main: `DB${db} @ ${sp} mm`, dist: `DB${ds} @ ${sd} mm`,
    defl: { ratio, limit: limit * (0.4 + s.fy / 700) },
    reaction: { D: (dl * s.span) / 2, L: (s.ll * s.span) / 2 },
    status, notes,
  };
}
