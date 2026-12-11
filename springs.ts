import type { DOF6, NodeSpringDef } from './types';

/** Six uncoupled Winkler springs represented at one structural joint. */
export function winklerSpring(node: string, tributaryArea: number, verticalModulus: number, horizontalModulus = 0, rotationalRadius = 0): NodeSpringDef {
  const kv = Math.max(0, verticalModulus * tributaryArea);
  const kh = Math.max(0, horizontalModulus * tributaryArea);
  const kr = rotationalRadius > 0 ? kv * rotationalRadius * rotationalRadius : 0;
  return { node, kind: 'winkler', k: [kh, kh, kv, kr, kr, 0], note: `A=${tributaryArea} m²` };
}

/**
 * Condensed diagonal stiffness of a rectangular pile group at the pile cap.
 * pileAxial/pileLateral are single-pile head stiffnesses (kN/m); torsion is
 * obtained from the polar sum of the pile coordinates.
 */
export function pileGroupSpring(node: string, pileCoordinates: [number, number][], pileAxial: number, pileLateral: number): NodeSpringDef {
  const n = pileCoordinates.length;
  const sx2 = pileCoordinates.reduce((sum, [x]) => sum + x * x, 0);
  const sy2 = pileCoordinates.reduce((sum, [, y]) => sum + y * y, 0);
  const sr2 = sx2 + sy2;
  const k: DOF6 = [n * pileLateral, n * pileLateral, n * pileAxial,
    pileAxial * sy2, pileAxial * sx2, pileLateral * sr2];
  return { node, kind: 'pile-group', k, note: `${n} piles` };
}
