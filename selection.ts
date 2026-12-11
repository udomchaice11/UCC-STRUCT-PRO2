export interface ScreenPoint { x: number; y: number }
export interface ScreenSegment { id: string; a: ScreenPoint; b: ScreenPoint }
export interface SelectionBox { left: number; top: number; right: number; bottom: number }

const inside = (point: ScreenPoint, box: SelectionBox) => point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom;

function orient(a: ScreenPoint, b: ScreenPoint, c: ScreenPoint) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function intersects(a: ScreenPoint, b: ScreenPoint, c: ScreenPoint, d: ScreenPoint) {
  const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
  const eps = 1e-9;
  if (((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) && ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps))) return true;
  const on = (p: ScreenPoint, q: ScreenPoint, r: ScreenPoint) => Math.abs(orient(p, q, r)) <= eps
    && r.x >= Math.min(p.x, q.x) - eps && r.x <= Math.max(p.x, q.x) + eps
    && r.y >= Math.min(p.y, q.y) - eps && r.y <= Math.max(p.y, q.y) + eps;
  return on(a, b, c) || on(a, b, d) || on(c, d, a) || on(c, d, b);
}

/**
 * CAD-style window/crossing selection.
 * Left-to-right requires both member ends inside the box; right-to-left also includes crossed members.
 */
export function membersInSelectionBox(segments: ScreenSegment[], box: SelectionBox, crossing: boolean): string[] {
  const p1 = { x: box.left, y: box.top }, p2 = { x: box.right, y: box.top };
  const p3 = { x: box.right, y: box.bottom }, p4 = { x: box.left, y: box.bottom };
  return segments.filter((segment) => {
    if (inside(segment.a, box) && inside(segment.b, box)) return true;
    if (!crossing) return false;
    if (inside(segment.a, box) || inside(segment.b, box)) return true;
    return intersects(segment.a, segment.b, p1, p2) || intersects(segment.a, segment.b, p2, p3)
      || intersects(segment.a, segment.b, p3, p4) || intersects(segment.a, segment.b, p4, p1);
  }).map((segment) => segment.id);
}
