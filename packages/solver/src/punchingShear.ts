/** ACI 318-19 §22.6 two-way (punching) shear check, SI units. */
export interface PunchingShearInput {
  fc: number; fy?: number;
  /** Effective depth, mm. */
  d: number;
  /** Column dimensions in the local 1 and 2 directions, mm. */
  c1: number; c2: number;
  /** Factored shear and unbalanced moments at the critical perimeter. */
  Vu: number; Mux?: number; Muy?: number;
  location?: 'interior' | 'edge' | 'corner';
  lambda?: number; phi?: number;
  /** Override critical perimeter b0 (mm), e.g. for openings or exact clipped perimeter. */
  b0?: number;
}

export interface PunchingShearResult {
  standard: 'ACI 318-19 22.6';
  b0: number; beta: number; alphaS: number;
  vc: number; phiVc: number; vuDirect: number; vuMax: number; ratio: number;
  status: 'ok' | 'fail';
  governing: '22.6.5.2(a)' | '22.6.5.2(b)' | '22.6.5.2(c)';
  warnings: string[];
}

export function checkPunchingShear(input: PunchingShearInput): PunchingShearResult {
  const { fc, d, c1, c2, Vu } = input;
  if (![fc, d, c1, c2].every((v) => Number.isFinite(v) && v > 0) || !Number.isFinite(Vu)) throw new Error('punching shear input must be finite and positive');
  const location = input.location ?? 'interior', lambda = input.lambda ?? 1, phi = input.phi ?? 0.75;
  const full = 2 * (c1 + c2 + 2 * d);
  // The exact b0 may be supplied for slab edges/openings. Defaults are the rectangular
  // critical perimeter clipped by one or two free edges at d/2 from the column face.
  const b0 = input.b0 ?? full * (location === 'interior' ? 1 : location === 'edge' ? 0.75 : 0.5);
  const beta = Math.max(c1, c2) / Math.min(c1, c2);
  const alphaS = location === 'interior' ? 40 : location === 'edge' ? 30 : 20;
  const root = lambda * Math.sqrt(fc);
  const stresses = [0.33 * root, 0.17 * (1 + 2 / beta) * root, 0.083 * (2 + alphaS * d / b0) * root];
  const min = Math.min(...stresses), index = stresses.indexOf(min);
  // MPa·mm² / 1000 = kN.
  const vc = min * b0 * d / 1000, phiVc = phi * vc;
  const vuDirect = Math.abs(Vu) * 1000 / (b0 * d);
  // Conservative elastic perimeter stress addition for unbalanced moment. The exact
  // ACI gamma-v distribution can be represented by passing factored moments already
  // assigned to the critical perimeter; J terms use the rectangular critical section.
  const bx = c1 + d, by = c2 + d;
  const Jx = Math.max(1, 2 * bx * by ** 2 + by ** 3 / 3);
  const Jy = Math.max(1, 2 * by * bx ** 2 + bx ** 3 / 3);
  const vmx = Math.abs(input.Mux ?? 0) * 1e6 * (by / 2) / (Jx * d);
  const vmy = Math.abs(input.Muy ?? 0) * 1e6 * (bx / 2) / (Jy * d);
  const vuMax = vuDirect + vmx + vmy;
  const designStress = phi * min, ratio = vuMax / designStress;
  const warnings: string[] = [];
  if (!input.b0 && location !== 'interior') warnings.push('b0 ใช้ค่า perimeter ที่ตัดขอบแบบมาตรฐาน; ระบุ b0 เพื่อรวมรูปทรงขอบ/ช่องเปิดจริง');
  if ((input.Mux ?? 0) || (input.Muy ?? 0)) warnings.push('รวม unbalanced moment ด้วย elastic perimeter stress; ตรวจ gamma-v และ opening geometry สำหรับงานอนุมัติ');
  return { standard: 'ACI 318-19 22.6', b0, beta, alphaS, vc, phiVc, vuDirect, vuMax, ratio, status: ratio <= 1 ? 'ok' : 'fail', governing: (['22.6.5.2(a)', '22.6.5.2(b)', '22.6.5.2(c)'] as const)[index], warnings };
}
