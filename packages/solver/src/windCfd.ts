import type { Model, NodalLoad, NodeDef } from './types';

export const CFD_WIND_DIRECTIONS = ['+X', '−X', '+Y', '−Y'] as const;
export const CFD_WIND_ANGLES = Array.from({ length: 24 }, (_, index) => index * 15);
export type CfdWindDirection = typeof CFD_WIND_DIRECTIONS[number] | number;
export const CFD_WALLS = ['X−', 'X+', 'Y−', 'Y+'] as const;
export const CFD_FACES = [...CFD_WALLS, 'Roof'] as const;
type Wall = typeof CFD_WALLS[number];
type Face = typeof CFD_FACES[number];
export interface CfdWindInput { direction: CfdWindDirection; speed: number; density: number; resolution: 'preview' | 'standard' }
export interface CfdPoint { x: number; y: number }
export interface CfdContextBuilding {
  id: string;
  name: string;
  footprint: CfdPoint[];
  height: number;
  source?: 'osm' | 'geojson' | 'survey' | 'manual';
}
export interface CfdSiteOrigin { lat: number; lon: number; label?: string }
export interface CfdSiteOptions {
  targetFootprint?: CfdPoint[];
  contextBuildings?: CfdContextBuilding[];
  origin?: CfdSiteOrigin;
  attribution?: string;
}
export interface CfdWindGeometry {
  minX: number; maxX: number; minY: number; maxY: number;
  floors: { story: string; z: number }[];
  /** Target envelope in global model coordinates. Falls back to the structural-node convex hull. */
  footprint?: CfdPoint[];
  /** Aerodynamic obstacles only. Their forces are not transferred into the structural model. */
  contextBuildings?: CfdContextBuilding[];
  origin?: CfdSiteOrigin;
  attribution?: string;
}
export interface CfdWindSummary {
  input: CfdWindInput;
  geometry: CfdWindGeometry;
  mesh: [number, number, number];
  bodyCells: [number, number, number];
  steps: number;
  sampled: number;
  dragChange: number;
  bands: { story: string; bottom: number; top: number; pressures: Record<Wall, number> }[];
  roofPressure: number;
  levels: { story: string; z: number; forces: Record<Face, number>; resultant?: [number, number, number] }[];
}
export interface CfdWindField {
  width: number; height: number; relativeZ: number;
  speed: Float32Array; along: Float32Array; across: Float32Array;
  building: { x: number; y: number; w: number; h: number };
  obstacles?: { id: string; name: string; role: 'target' | 'context'; polygon: [number, number][]; height: number }[];
}

const tolerance = 1e-5;
const usedNodes = (model: Model) => {
  const used = new Set(model.members.flatMap((member) => [member.i, member.j]));
  return model.nodes.filter((node) => used.has(node.id));
};

const cross = (o: CfdPoint, a: CfdPoint, b: CfdPoint) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

/** Stable convex envelope used when a free-form footprint has not been supplied explicitly. */
export function cfdConvexHull(points: CfdPoint[]): CfdPoint[] {
  const unique = [...new Map(points.filter((p) => Number.isFinite(p.x + p.y)).map((p) => [`${p.x},${p.y}`, { x: p.x, y: p.y }])).values()]
    .sort((a, b) => a.x - b.x || a.y - b.y);
  if (unique.length < 3) return unique;
  const lower: CfdPoint[] = [], upper: CfdPoint[] = [];
  for (const point of unique) {
    while (lower.length >= 2 && cross(lower.at(-2)!, lower.at(-1)!, point) <= tolerance) lower.pop();
    lower.push(point);
  }
  for (const point of [...unique].reverse()) {
    while (upper.length >= 2 && cross(upper.at(-2)!, upper.at(-1)!, point) <= tolerance) upper.pop();
    upper.push(point);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

const polygonArea = (points: CfdPoint[]) => Math.abs(points.reduce((sum, point, i) => {
  const next = points[(i + 1) % points.length];
  return sum + point.x * next.y - next.x * point.y;
}, 0) / 2);

const validFootprint = (points: CfdPoint[] | undefined): points is CfdPoint[] =>
  !!points && points.length >= 3 && points.every((point) => Number.isFinite(point.x + point.y)) && polygonArea(points) > tolerance;

export function cfdWindGeometry(model: Model, site: CfdSiteOptions = {}): CfdWindGeometry | undefined {
  const nodes = usedNodes(model);
  if (!nodes.length) return;
  const stories = model.meta?.stories ?? [];
  const floors = stories.filter((story) => nodes.some((node) => Math.abs(story.z - node.z) < tolerance))
    .map((story) => ({ story: story.name, z: story.z })).sort((a, b) => a.z - b.z);
  if (floors.length < 2 || floors.some((floor, index) => index > 0 && floor.z - floors[index - 1].z < tolerance)) return;
  if (nodes.some((node) => node.z < floors[0].z - tolerance)) return;
  const maxNodeZ = Math.max(...nodes.map((node) => node.z));
  if (maxNodeZ > floors.at(-1)!.z + tolerance) floors.push({ story: 'Roof geometry', z: maxNodeZ });
  const aboveBase = nodes.filter((node) => node.z > floors[0].z + tolerance);
  const minX = Math.min(...aboveBase.map((node) => node.x)), maxX = Math.max(...aboveBase.map((node) => node.x));
  const minY = Math.min(...aboveBase.map((node) => node.y)), maxY = Math.max(...aboveBase.map((node) => node.y));
  if (![minX, maxX, minY, maxY].every(Number.isFinite) || maxX - minX < 0.5 || maxY - minY < 0.5) return;
  const automatic = cfdConvexHull(aboveBase.map(({ x, y }) => ({ x, y })));
  const footprint = validFootprint(site.targetFootprint) ? site.targetFootprint.map((point) => ({ ...point })) : automatic;
  if (!validFootprint(footprint)) return;
  const height = floors.at(-1)!.z - floors[0].z;
  const contextBuildings = (site.contextBuildings ?? []).filter((building) => validFootprint(building.footprint)
    && Number.isFinite(building.height) && building.height > 0 && building.height <= Math.max(1000, height * 20)).map((building) => ({
      ...building, footprint: building.footprint.map((point) => ({ ...point })),
    }));
  return { minX, maxX, minY, maxY, floors, footprint, contextBuildings, origin: site.origin, attribution: site.attribution };
}

export function cfdWindAngle(direction: CfdWindDirection): number {
  if (typeof direction === 'number') return ((Math.round(direction / 15) * 15) % 360 + 360) % 360;
  return direction === '+X' ? 0 : direction === '+Y' ? 90 : direction === '−X' ? 180 : 270;
}

export function cfdWindCaseId(direction: CfdWindDirection): string {
  if (typeof direction === 'number') return `WCFD-${String(cfdWindAngle(direction)).padStart(3, '0')}`;
  return `WCFD-${direction[1]}${direction[0] === '+' ? 'P' : 'N'}`;
}

export function sameCfdWindStructure(a: CfdWindGeometry, b: CfdWindGeometry) {
  return (['minX', 'maxX', 'minY', 'maxY'] as const).every((key) => Math.abs(a[key] - b[key]) < tolerance)
    && a.floors.length === b.floors.length && a.floors.every((floor, index) =>
      floor.story === b.floors[index].story && Math.abs(floor.z - b.floors[index].z) < tolerance);
}

const samePoints = (a: CfdPoint[] | undefined, b: CfdPoint[] | undefined) => {
  if (!a || !b) return !a && !b;
  return a.length === b.length && a.every((point, i) => Math.abs(point.x - b[i].x) < tolerance && Math.abs(point.y - b[i].y) < tolerance);
};

export function sameCfdWindGeometry(a: CfdWindGeometry, b: CfdWindGeometry) {
  if (!sameCfdWindStructure(a, b) || !samePoints(a.footprint, b.footprint)) return false;
  const aa = a.contextBuildings ?? [], bb = b.contextBuildings ?? [];
  return aa.length === bb.length && aa.every((building, i) => building.id === bb[i].id
    && Math.abs(building.height - bb[i].height) < tolerance && samePoints(building.footprint, bb[i].footprint));
}

const faceForces = (): Record<Face, number> => ({ 'X−': 0, 'X+': 0, 'Y−': 0, 'Y+': 0, Roof: 0 });
const normal: Record<Face, [number, number, number]> = { 'X−': [1, 0, 0], 'X+': [-1, 0, 0], 'Y−': [0, 1, 0], 'Y+': [0, -1, 0], Roof: [0, 0, -1] };

export function cfdWindResultant(summary: CfdWindSummary) {
  if (summary.levels.some((level) => level.resultant)) return summary.levels.reduce(([fx, fy, fz], level) => [
    fx + (level.resultant?.[0] ?? 0), fy + (level.resultant?.[1] ?? 0), fz + (level.resultant?.[2] ?? 0),
  ], [0, 0, 0]);
  return summary.levels.reduce(([fx, fy, fz], { forces }) => [
    fx + forces['X−'] - forces['X+'], fy + forces['Y−'] - forces['Y+'], fz - forces.Roof,
  ], [0, 0, 0]);
}

export function cfdWindLoads(model: Model, summary: CfdWindSummary): NodalLoad[] | undefined {
  const geometry = cfdWindGeometry(model);
  if (!geometry || !sameCfdWindStructure(geometry, summary.geometry) || summary.levels.length !== geometry.floors.length) return;
  const nodes = usedNodes(model);
  const loads: NodalLoad[] = [];
  for (const [index, floor] of geometry.floors.entries()) {
    const level = summary.levels[index];
    if (Math.abs(level.z - floor.z) >= tolerance || !CFD_FACES.every((face) => Number.isFinite(level.forces[face]))) return;
    const joints = nodes.filter((node) => Math.abs(level.z - node.z) < tolerance);
    if (!joints.length) return;
    if (level.resultant) {
      const share = 1 / joints.length;
      for (const node of joints) loads.push({ case: cfdWindCaseId(summary.input.direction), node: node.id,
        F: [level.resultant[0] * share, level.resultant[1] * share, level.resultant[2] * share, 0, 0, 0] });
      continue;
    }
    const vectors = new Map<string, NodalLoad['F']>();
    for (const face of CFD_FACES) {
      if (Math.abs(level.forces[face]) < 1e-10) continue;
      let receivers: NodeDef[] = joints;
      if (face !== 'Roof') {
        const axis = face[0] === 'X' ? 'x' : 'y';
        const side = face[1] === '+' ? Math.max : Math.min;
        const edge = side(...joints.map((node) => node[axis]));
        receivers = joints.filter((node) => Math.abs(node[axis] - edge) < tolerance);
      }
      const share = level.forces[face] / receivers.length;
      for (const node of receivers) {
        const values = vectors.get(node.id) ?? [0, 0, 0, 0, 0, 0];
        normal[face].forEach((component, axis) => { values[axis] += component * share; });
        vectors.set(node.id, values);
      }
    }
    for (const [node, F] of vectors) loads.push({ case: cfdWindCaseId(summary.input.direction), node, F });
  }
  return loads;
}

// D3Q19 lattice velocities, weights and opposite directions for BGK collision and bounce-back.
const directions = [
  [0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
  [1, 1, 0], [-1, -1, 0], [1, -1, 0], [-1, 1, 0], [1, 0, 1], [-1, 0, -1],
  [1, 0, -1], [-1, 0, 1], [0, 1, 1], [0, -1, -1], [0, 1, -1], [0, -1, 1],
] as const;
const Q = directions.length;
const [cx, cy, cz] = [0, 1, 2].map((axis) => Int8Array.from(directions, (direction) => direction[axis]));
const weight = Float64Array.from(directions, (_, q) => q === 0 ? 1 / 3 : q <= 6 ? 1 / 18 : 1 / 36);
const directionIndex = (x: number, y: number, z: number) => directions.findIndex((d) => d[0] === x && d[1] === y && d[2] === z);
const opposite = directions.map(([x, y, z]) => directionIndex(-x, -y, -z));
const uInlet = 0.065;
const omega = 1 / 0.61;

const localWalls: Record<CfdWindDirection, [Wall, Wall, Wall, Wall]> = {
  '+X': ['X−', 'X+', 'Y−', 'Y+'], '−X': ['X+', 'X−', 'Y+', 'Y−'],
  '+Y': ['Y−', 'Y+', 'X+', 'X−'], '−Y': ['Y+', 'Y−', 'X−', 'X+'],
};

/** Point-in-polygon test. Boundary cells are intentionally treated as solid. */
const pointInPolygon = (point: CfdPoint, polygon: CfdPoint[]) => {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    const onEdge = Math.abs(cross(b, a, point)) < tolerance
      && point.x >= Math.min(a.x, b.x) - tolerance && point.x <= Math.max(a.x, b.x) + tolerance
      && point.y >= Math.min(a.y, b.y) - tolerance && point.y <= Math.max(a.y, b.y) + tolerance;
    if (onEdge) return true;
    if ((a.y > point.y) !== (b.y > point.y)
      && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
};

const flowPoint = (direction: CfdWindDirection, point: CfdPoint): CfdPoint => {
  const theta = cfdWindAngle(direction) * Math.PI / 180, c = Math.cos(theta), s = Math.sin(theta);
  return { x: c * point.x + s * point.y, y: -s * point.x + c * point.y };
};

const nearestCardinal = (direction: CfdWindDirection): typeof CFD_WIND_DIRECTIONS[number] => {
  const index = Math.round(cfdWindAngle(direction) / 90) % 4;
  return (['+X', '+Y', '−X', '−Y'] as const)[index];
};

interface LocalBuilding {
  id: string;
  name: string;
  role: 'target' | 'context';
  footprint: CfdPoint[];
  height: number;
  bounds: [number, number, number, number];
}

/**
 * D3Q19 reference CFD for an extruded free-form target and neighboring buildings.
 * Context buildings affect the flow field but only target-envelope pressure is transferred to the model.
 */
export function simulateCfdWind(geometry: CfdWindGeometry, input: CfdWindInput, progress?: (fraction: number) => void): { summary: CfdWindSummary; field: CfdWindField } {
  const validDirection = typeof input.direction === 'number' ? Number.isFinite(input.direction) : (CFD_WIND_DIRECTIONS as readonly string[]).includes(input.direction);
  if (!(input.speed > 0 && input.speed <= 100 && input.density >= 0.8 && input.density <= 1.6) || !validDirection) {
    throw new Error('ตรวจความเร็วลม ความหนาแน่นอากาศ และทิศลม');
  }
  const floors = geometry.floors;
  if (floors.length < 2 || floors.some((floor, i) => !Number.isFinite(floor.z) || (i > 0 && floor.z - floors[i - 1].z < tolerance))) {
    throw new Error('CFD ต้องมีอย่างน้อยสองระดับและความสูงเรียงจากล่างขึ้นบน');
  }
  const ground = floors[0].z, height = floors.at(-1)!.z - ground;
  const targetFootprint = validFootprint(geometry.footprint) ? geometry.footprint : [
    { x: geometry.minX, y: geometry.minY }, { x: geometry.maxX, y: geometry.minY },
    { x: geometry.maxX, y: geometry.maxY }, { x: geometry.minX, y: geometry.maxY },
  ];
  const makeLocal = (id: string, name: string, role: LocalBuilding['role'], footprint: CfdPoint[], buildingHeight: number): LocalBuilding => {
    const local = footprint.map((point) => flowPoint(input.direction, point));
    const xs = local.map((point) => point.x), ys = local.map((point) => point.y);
    return { id, name, role, footprint: local, height: buildingHeight,
      bounds: [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)] };
  };
  const buildings = [makeLocal('target', 'อาคารที่วิเคราะห์', 'target', targetFootprint, height),
    ...(geometry.contextBuildings ?? []).filter((building) => validFootprint(building.footprint) && building.height > 0)
      .map((building) => makeLocal(building.id, building.name, 'context', building.footprint, building.height))];
  const target = buildings[0];
  const [targetMinX, targetMaxX, targetMinY, targetMaxY] = target.bounds;
  const length = targetMaxX - targetMinX, breadth = targetMaxY - targetMinY;
  const shortest = Math.min(length, breadth, height);
  if (!(shortest > 0) || !Number.isFinite(length + breadth + height)) throw new Error('ตรวจรูปทรงอาคารสำหรับ CFD');

  const siteMinX = Math.min(...buildings.map((building) => building.bounds[0]));
  const siteMaxX = Math.max(...buildings.map((building) => building.bounds[1]));
  const siteMinY = Math.min(...buildings.map((building) => building.bounds[2]));
  const siteMaxY = Math.max(...buildings.map((building) => building.bounds[3]));
  const siteHeight = Math.max(...buildings.map((building) => building.height));
  const nominal = input.resolution === 'standard' ? 10 : 7;
  let spacing = Math.max(shortest / nominal, Math.max(length, breadth, height) / 27);
  const mesh = () => {
    const targetBody = [length, breadth, height].map((size) => Math.max(1, Math.round(size / spacing)));
    const padding = [Math.max(8, targetBody[0]), Math.max(16, targetBody[0] * 2), Math.max(8, targetBody[1]), Math.max(7, targetBody[2])];
    const [up, down, side, top] = padding;
    const originX = siteMinX - up * spacing, originY = siteMinY - side * spacing;
    const domain = [Math.ceil((siteMaxX - siteMinX) / spacing) + up + down,
      Math.ceil((siteMaxY - siteMinY) / spacing) + side * 2,
      Math.ceil(siteHeight / spacing) + top];
    return { targetBody, domain, originX, originY };
  };
  let layout = mesh();
  while (layout.domain.reduce((a, b) => a * b) > (input.resolution === 'standard' ? 66_000 : 38_000)) {
    spacing *= 1.12;
    layout = mesh();
  }
  const [bx, by, bz] = layout.targetBody;
  if (Math.min(bx, by, bz) < 4) throw new Error('รูปทรงอาคารเพรียวเกินกว่าตาข่าย CFD ในโหมดนี้');
  const [nx, ny, nz] = layout.domain, { originX, originY } = layout;
  const count = nx * ny * nz;
  const cell = (x: number, y: number, z: number) => (z * ny + y) * nx + x;
  const owner = new Uint16Array(count);
  const localBuildings = buildings.map((building, index) => ({ ...building, owner: index + 1 }));
  for (let z = 0; z < nz; z++) {
    const worldZ = (z + 0.5) * spacing;
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const point = { x: originX + (x + 0.5) * spacing, y: originY + (y + 0.5) * spacing };
      for (const building of localBuildings) {
        if (worldZ > building.height || point.x < building.bounds[0] || point.x > building.bounds[1]
          || point.y < building.bounds[2] || point.y > building.bounds[3]) continue;
        if (pointInPolygon(point, building.footprint)) { owner[cell(x, y, z)] = building.owner; break; }
      }
    }
  }
  const solid = (x: number, y: number, z: number) => owner[cell(x, y, z)] !== 0;
  const targetSolid = (x: number, y: number, z: number) => owner[cell(x, y, z)] === 1;
  if (!owner.some((value) => value === 1)) throw new Error('รูปทรงอาคารเล็กเกินกว่าตาข่าย CFD');

  const streams = new Int32Array(count * Q).fill(-1);
  const fluid: number[] = [];
  const inlet = new Float64Array(Q);
  for (let q = 0; q < Q; q++) inlet[q] = weight[q] * (1 + 3 * cx[q] * uInlet + 4.5 * (cx[q] * uInlet) ** 2 - 1.5 * uInlet ** 2);
  let state = new Float32Array(count * Q), next = new Float32Array(count * Q);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    if (solid(x, y, z)) continue;
    const base = cell(x, y, z) * Q;
    state.set(inlet, base);
    fluid.push(base);
    for (let q = 0; q < Q; q++) {
      const xx = x + cx[q], yy = y + cy[q], zz = z + cz[q];
      if (xx < 0 || xx >= nx) continue;
      if (zz < 0 || solid(xx, yy, zz)) {
        streams[base + q] = base + opposite[q];
      } else if (yy < 0 || yy >= ny || zz >= nz) {
        const clipY = yy < 0 || yy >= ny, clipZ = zz >= nz;
        const reflected = directionIndex(cx[q], clipY ? -cy[q] : cy[q], clipZ ? -cz[q] : cz[q]);
        streams[base + q] = cell(xx, clipY ? y : yy, clipZ ? z : zz) * Q + reflected;
      } else streams[base + q] = cell(xx, yy, zz) * Q + q;
    }
  }

  const wallCells: number[][] = Array.from({ length: 4 * bz + 1 }, () => []);
  const sideOffsets = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;
  let roofCells = 0;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    if (!targetSolid(x, y, z)) continue;
    if (z < bz) sideOffsets.forEach(([dx, dy], side) => {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && xx < nx && yy >= 0 && yy < ny && !solid(xx, yy, z)) wallCells[side * bz + z].push(cell(xx, yy, z) * Q);
    });
    if (z + 1 < nz && !solid(x, y, z + 1)) { wallCells[4 * bz].push(cell(x, y, z + 1) * Q); roofCells++; }
  }
  if (!wallCells.slice(0, 4 * bz).some((cells) => cells.length) || !roofCells) throw new Error('ตาข่ายไม่สามารถอ่านผิวอาคารเป้าหมายได้');
  const wallSums = new Float64Array(wallCells.length);
  const referenceSums = new Float64Array(bz + 1), referenceCounts = new Uint32Array(bz + 1);
  const targetX0 = Math.max(1, Math.floor((targetMinX - originX) / spacing));
  const targetX1 = Math.min(nx - 1, Math.ceil((targetMaxX - originX) / spacing));
  const steps = Math.ceil(1.75 * nx / uInlet);
  const meanStart = Math.ceil(steps * 0.67), meanMiddle = Math.floor((steps + meanStart) / 2);
  let sampleCount = 0, firstCount = 0, lastCount = 0, firstDrag = 0, lastDrag = 0;
  const densityAt = (base: number) => {
    let density = 0;
    for (let q = 0; q < Q; q++) density += state[base + q];
    return density;
  };
  for (let step = 0; step < steps; step++) {
    for (const base of fluid) {
      let density = 0, ux = 0, uy = 0, uz = 0;
      for (let q = 0; q < Q; q++) {
        const f = state[base + q];
        density += f; ux += f * cx[q]; uy += f * cy[q]; uz += f * cz[q];
      }
      ux /= density; uy /= density; uz /= density;
      const speedSq = ux * ux + uy * uy + uz * uz;
      if (!(density > 0.8 && density < 1.2 && speedSq < 0.09)) throw new Error('สนามไหล CFD ไม่เสถียรในตาข่ายนี้');
      const common = 1 - 1.5 * speedSq;
      for (let q = 0; q < Q; q++) {
        const targetPosition = streams[base + q];
        if (targetPosition < 0) continue;
        const dot = cx[q] * ux + cy[q] * uy + cz[q] * uz;
        const equilibrium = weight[q] * density * (common + 3 * dot + 4.5 * dot * dot);
        const f = state[base + q];
        next[targetPosition] = f + omega * (equilibrium - f);
      }
    }
    for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) {
      const outlet = cell(nx - 1, y, z) * Q;
      next.set(inlet, cell(0, y, z) * Q);
      for (let q = 0; q < Q; q++) next[outlet + q] = next[outlet - Q + q];
    }
    const previous = state; state = next; next = previous;
    if (step >= meanStart && step % 4 === 0) {
      let drag = 0;
      wallCells.forEach((positions, row) => {
        let sum = 0;
        for (const position of positions) sum += densityAt(position);
        wallSums[row] += sum;
        if (row < bz) drag += sum;
        else if (row < 2 * bz) drag -= sum;
      });
      for (let z = 0; z <= bz; z++) for (let x = targetX0; x < targetX1; x++) for (const y of [1, ny - 2]) {
        if (!solid(x, y, z)) { referenceSums[z] += densityAt(cell(x, y, z) * Q); referenceCounts[z]++; }
      }
      if (step < meanMiddle) { firstDrag += drag; firstCount++; }
      else { lastDrag += drag; lastCount++; }
      sampleCount++;
    }
    if (step % 25 === 0) progress?.(step / steps);
  }
  const toKpa = input.density * input.speed ** 2 / (3000 * uInlet ** 2);
  const rowPressure = wallCells.map((positions, i) => {
    if (!positions.length) return 0;
    const referenceZ = i === 4 * bz ? bz : i % bz;
    const reference = referenceSums[referenceZ] / Math.max(referenceCounts[referenceZ], 1);
    return (wallSums[i] / (positions.length * sampleCount) - reference) * toKpa;
  });
  // Remove lattice-only cross-flow bias for an isolated footprint that is exactly symmetric
  // about the incoming-flow centreline. Keep the real side force when context is present.
  const centreY = (targetMinY + targetMaxY) / 2;
  const crossSymmetric = target.footprint.every((point) => target.footprint.some((other) =>
    Math.abs(other.x - point.x) < tolerance && Math.abs(other.y - (2 * centreY - point.y)) < tolerance));
  if (buildings.length === 1 && crossSymmetric) for (let row = 0; row < bz; row++) {
    const a = 2 * bz + row, b = 3 * bz + row;
    const wa = wallCells[a].length, wb = wallCells[b].length;
    const mean = (rowPressure[a] * wa + rowPressure[b] * wb) / Math.max(wa + wb, 1);
    rowPressure[a] = mean; rowPressure[b] = mean;
  }
  const levels = floors.map((floor) => ({ ...floor, forces: faceForces(), resultant: [0, 0, 0] as [number, number, number] }));
  const localLevel = floors.map(() => [0, 0, 0] as [number, number, number]);
  const walls = localWalls[nearestCardinal(input.direction)];
  const bands = floors.slice(1).map((floor, i) => {
    const bottom = floors[i].z, top = floor.z;
    const pressures = { 'X−': 0, 'X+': 0, 'Y−': 0, 'Y+': 0 };
    const pressureWeights = { 'X−': 0, 'X+': 0, 'Y−': 0, 'Y+': 0 };
    for (let row = 0; row < bz; row++) {
      const low = Math.max(bottom, ground + spacing * row), high = Math.min(top, ground + spacing * (row + 1));
      if (low >= high) continue;
      const upperWeight = ((low + high) / 2 - bottom) / (top - bottom);
      walls.forEach((wall, side) => {
        const faceCells = wallCells[side * bz + row].length;
        if (!faceCells) return;
        const pressure = rowPressure[side * bz + row];
        const force = pressure * faceCells * spacing * (high - low);
        pressures[wall] += pressure * faceCells * (high - low);
        pressureWeights[wall] += faceCells * (high - low);
        levels[i].forces[wall] += force * (1 - upperWeight);
        levels[i + 1].forces[wall] += force * upperWeight;
        const sign = side === 0 || side === 2 ? 1 : -1, component = side < 2 ? 0 : 1;
        localLevel[i][component] += sign * force * (1 - upperWeight);
        localLevel[i + 1][component] += sign * force * upperWeight;
      });
    }
    CFD_WALLS.forEach((wall) => { pressures[wall] /= Math.max(pressureWeights[wall], 1e-9); });
    return { story: floor.story, bottom, top, pressures };
  });
  const roofPressure = rowPressure[4 * bz];
  levels[levels.length - 1].forces.Roof = roofPressure * roofCells * spacing ** 2;
  localLevel[localLevel.length - 1][2] = -levels[levels.length - 1].forces.Roof;
  const theta = cfdWindAngle(input.direction) * Math.PI / 180, c = Math.cos(theta), s = Math.sin(theta);
  levels.forEach((level, index) => { const [lx, ly, lz] = localLevel[index]; level.resultant = [c * lx - s * ly, s * lx + c * ly, lz]; });
  const meanA = firstDrag / Math.max(firstCount, 1), meanB = lastDrag / Math.max(lastCount, 1);
  const dragChange = Math.abs(meanA - meanB) / Math.max(Math.abs((meanA + meanB) / 2), 1e-9);
  const summary: CfdWindSummary = { input, geometry, mesh: [nx, ny, nz], bodyCells: [bx, by, bz], steps, sampled: sampleCount, dragChange, bands, roofPressure, levels };

  const slice = Math.min(bz - 1, Math.max(0, Math.floor(bz / 2)));
  const toGrid = (point: CfdPoint): [number, number] => [(point.x - originX) / spacing, (point.y - originY) / spacing];
  const targetGrid = target.footprint.map(toGrid);
  const targetXs = targetGrid.map((point) => point[0]), targetYs = targetGrid.map((point) => point[1]);
  const field: CfdWindField = {
    width: nx, height: ny, relativeZ: (slice + 0.5) * spacing,
    speed: new Float32Array(nx * ny), along: new Float32Array(nx * ny), across: new Float32Array(nx * ny),
    building: { x: Math.min(...targetXs), y: Math.min(...targetYs), w: Math.max(...targetXs) - Math.min(...targetXs), h: Math.max(...targetYs) - Math.min(...targetYs) },
    obstacles: buildings.map((building) => ({ id: building.id, name: building.name, role: building.role, polygon: building.footprint.map(toGrid), height: building.height })),
  };
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    if (solid(x, y, slice)) continue;
    const base = cell(x, y, slice) * Q;
    const density = densityAt(base);
    let ux = 0, uy = 0, uz = 0;
    for (let q = 0; q < Q; q++) {
      const f = state[base + q]; ux += f * cx[q]; uy += f * cy[q]; uz += f * cz[q];
    }
    const i = y * nx + x, factor = input.speed / (uInlet * density);
    field.along[i] = ux * factor; field.across[i] = uy * factor;
    field.speed[i] = Math.hypot(ux, uy, uz) * factor;
  }
  progress?.(1);
  return { summary, field };
}
