import { useEffect, useRef, useState } from 'react';
import type { CfdContextBuilding, CfdPoint, CfdSiteOptions, CfdWindGeometry } from '@udomstr/solver';
import { NumField } from './Fields';
import { fmt } from '../lib/format';

type LongdoMap = {
  location: (value?: { lat: number; lon: number }, animate?: boolean) => { lat: number; lon: number };
  zoom: (value?: number, animate?: boolean) => number;
};
type LongdoApi = { Map: new (options: { placeholder: HTMLElement }) => LongdoMap };
declare global { interface Window { longdo?: LongdoApi } }

const area = (points: CfdPoint[]) => Math.abs(points.reduce((sum, point, i) => {
  const next = points[(i + 1) % points.length];
  return sum + point.x * next.y - next.x * point.y;
}, 0) / 2);
const asNumber = (value: unknown) => typeof value === 'number' ? value : Number(value);
const heightFrom = (properties: Record<string, unknown>) => {
  const height = parseFloat(String(properties.height ?? '').replace(/[^0-9.+-]/g, ''));
  if (Number.isFinite(height) && height > 0) return height;
  const levels = parseFloat(String(properties['building:levels'] ?? ''));
  return Number.isFinite(levels) && levels > 0 ? levels * 3 : 9;
};
const firstRing = (geometry: { type?: string; coordinates?: unknown }): number[][] | undefined => {
  if (geometry.type === 'Polygon' && Array.isArray(geometry.coordinates)) return geometry.coordinates[0] as number[][];
  if (geometry.type === 'MultiPolygon' && Array.isArray(geometry.coordinates)) return geometry.coordinates[0]?.[0] as number[][];
};

function LongdoMapLocator({ lat, lon }: { lat: number; lon: number }) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<LongdoMap | null>(null);
  const key = import.meta.env.VITE_LONGDO_MAP_API_KEY as string | undefined;
  useEffect(() => {
    if (!key || !host.current) return;
    let stopped = false;
    const start = () => {
      if (stopped || !host.current || !window.longdo) return;
      map.current = new window.longdo.Map({ placeholder: host.current });
      map.current.location({ lat, lon });
      map.current.zoom(17);
    };
    if (window.longdo) start();
    else {
      const id = 'longdo-map-api-v3';
      let script = document.getElementById(id) as HTMLScriptElement | null;
      if (!script) {
        script = document.createElement('script'); script.id = id; script.async = true;
        script.src = `https://api.longdo.com/map3/?key=${encodeURIComponent(key)}`;
        document.head.append(script);
      }
      script.addEventListener('load', start, { once: true });
    }
    return () => { stopped = true; map.current = null; if (host.current) host.current.replaceChildren(); };
  }, [key]);
  useEffect(() => { map.current?.location({ lat, lon }, true); }, [lat, lon]);
  if (!key) return <p className="warn">ยังไม่ได้ตั้ง VITE_LONGDO_MAP_API_KEY — ใส่ key ใน environment ของเว็บเพื่อเปิดแผนที่ Longdo</p>;
  return <div className="cfd-map" ref={host} role="img" aria-label="Longdo Map สำหรับระบุตำแหน่งไซต์" />;
}

export default function CfdSitePanel({ base, site, onChange }: {
  base: CfdWindGeometry;
  site: CfdSiteOptions;
  onChange: (site: CfdSiteOptions) => void;
}) {
  const [lat, setLat] = useState(site.origin?.lat ?? 13.7563);
  const [lon, setLon] = useState(site.origin?.lon ?? 100.5018);
  const [radius, setRadius] = useState(150);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const buildings = site.contextBuildings ?? [];
  const targetCentre = { x: (base.minX + base.maxX) / 2, y: (base.minY + base.maxY) / 2 };
  const origin = { lat, lon, label: `${lat.toFixed(6)}, ${lon.toFixed(6)}` };
  const changeOrigin = (nextLat: number, nextLon: number) => {
    setLat(nextLat); setLon(nextLon);
    onChange({ ...site, origin: { lat: nextLat, lon: nextLon, label: `${nextLat.toFixed(6)}, ${nextLon.toFixed(6)}` } });
  };
  const updateBuildings = (contextBuildings: CfdContextBuilding[]) => onChange({ ...site, origin, contextBuildings });
  const toLocal = (latitude: number, longitude: number): CfdPoint => ({
    x: targetCentre.x + (longitude - lon) * 111_320 * Math.cos(lat * Math.PI / 180),
    y: targetCentre.y + (latitude - lat) * 110_540,
  });
  const importOsm = async () => {
    setLoading(true); setStatus('กำลังอ่านรอยอาคารจาก OpenStreetMap…');
    try {
      const query = `[out:json][timeout:25];way["building"](around:${Math.round(radius)},${lat},${lon});out tags geom;`;
      const response = await fetch(`https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`);
      if (!response.ok) throw new Error(`Overpass ${response.status}`);
      const data = await response.json() as { elements?: { id: number; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[] };
      const imported = (data.elements ?? []).flatMap((element): CfdContextBuilding[] => {
        const footprint = (element.geometry ?? []).map((point) => toLocal(point.lat, point.lon));
        if (footprint.length > 1 && Math.hypot(footprint[0].x - footprint.at(-1)!.x, footprint[0].y - footprint.at(-1)!.y) < 0.05) footprint.pop();
        if (footprint.length < 3 || area(footprint) < 4) return [];
        const properties = element.tags ?? {};
        return [{ id: `osm-way-${element.id}`, name: properties.name || `OSM ${element.id}`, footprint,
          height: heightFrom(properties), source: 'osm' }];
      });
      const retained = buildings.filter((building) => building.source !== 'osm');
      updateBuildings([...retained, ...imported]);
      setStatus(`นำเข้า ${imported.length} อาคาร · แก้ความสูงที่ตารางก่อนคำนวณ`);
    } catch (error) { setStatus(`นำเข้าไม่สำเร็จ: ${error instanceof Error ? error.message : String(error)}`); }
    finally { setLoading(false); }
  };
  const importGeoJson = async (file: File) => {
    try {
      const json = JSON.parse(await file.text()) as { type?: string; features?: { id?: string | number; properties?: Record<string, unknown>; geometry?: { type?: string; coordinates?: unknown } }[] };
      if (json.type !== 'FeatureCollection') throw new Error('ต้องเป็น GeoJSON FeatureCollection');
      const context: CfdContextBuilding[] = [], target: CfdPoint[][] = [];
      for (const [index, feature] of (json.features ?? []).entries()) {
        const ring = firstRing(feature.geometry ?? {});
        if (!ring) continue;
        const properties = feature.properties ?? {};
        const coordinates = ring.map(([x, y]) => ({ x: asNumber(x), y: asNumber(y) }));
        if (coordinates.length > 1 && Math.hypot(coordinates[0].x - coordinates.at(-1)!.x, coordinates[0].y - coordinates.at(-1)!.y) < 1e-6) coordinates.pop();
        if (coordinates.length < 3 || area(coordinates) < 0.1) continue;
        if (properties.role === 'target') target.push(coordinates);
        else context.push({ id: String(feature.id ?? properties.id ?? `geojson-${index + 1}`),
          name: String(properties.name ?? `GeoJSON ${index + 1}`), footprint: coordinates,
          height: heightFrom(properties), source: properties.source === 'survey' ? 'survey' : 'geojson' });
      }
      onChange({ ...site, targetFootprint: target[0] ?? site.targetFootprint, contextBuildings: [...buildings, ...context] });
      setStatus(`นำเข้า GeoJSON: เป้าหมาย ${target.length ? 1 : 0}, อาคารข้างเคียง ${context.length}`);
    } catch (error) { setStatus(`อ่าน GeoJSON ไม่สำเร็จ: ${error instanceof Error ? error.message : String(error)}`); }
  };
  return <details className="cfd-site">
    <summary>ไซต์จริง · อาคารรูปทรงอิสระและอาคารข้างเคียง</summary>
    <p className="dim">Longdo ใช้เป็น basemap/ตัวระบุตำแหน่งเท่านั้น รูปทรง CFD นำเข้าจาก OpenStreetMap (ODbL) หรือ GeoJSON/DXF/IFC ที่แปลงเป็น GeoJSON โดยผู้ใช้</p>
    <fieldset className="cfd-inputs">
      <NumField label="ละติจูด" value={lat} min={-90} max={90} onChange={(value) => changeOrigin(value, lon)} />
      <NumField label="ลองจิจูด" value={lon} min={-180} max={180} onChange={(value) => changeOrigin(lat, value)} />
      <NumField label="รัศมีนำเข้า OSM" unit="m" value={radius} min={20} max={500} onChange={setRadius} />
    </fieldset>
    <LongdoMapLocator lat={lat} lon={lon} />
    <div className="cfd-actions">
      <button className="btn" type="button" disabled={loading} onClick={importOsm}>นำเข้าอาคาร OSM รอบพิกัด</button>
      <label className="btn">นำเข้า GeoJSON<input className="sr-only" type="file" accept=".geojson,.json,application/geo+json,application/json"
        onChange={(event) => { const file = event.target.files?.[0]; if (file) void importGeoJson(file); event.currentTarget.value = ''; }} /></label>
      {site.targetFootprint && <button className="btn" type="button" onClick={() => onChange({ ...site, targetFootprint: undefined })}>ใช้ footprint จากโมเดล</button>}
      {!!buildings.length && <button className="btn" type="button" onClick={() => updateBuildings([])}>ล้างอาคารข้างเคียง</button>}
    </div>
    {status && <p className={status.includes('ไม่สำเร็จ') ? 'err' : 'dim'}>{status}</p>}
    <p>อาคารเป้าหมาย: {site.targetFootprint ? 'GeoJSON รูปทรงอิสระ' : 'convex hull จากจุดต่อโครงสร้าง'} · อาคารข้างเคียง {buildings.length} หลัง</p>
    {!!buildings.length && <div className="table-scroll"><table className="table cfd-building-table"><thead><tr><th>อาคาร</th><th>แหล่งข้อมูล</th><th>พื้นที่แปลน</th><th>ความสูง (m)</th><th /></tr></thead><tbody>
      {buildings.map((building, index) => <tr key={building.id}><td>{building.name}</td><td>{building.source ?? 'manual'}</td><td>{fmt(area(building.footprint), 0)} m²</td><td><input type="number" min="0.5" max="1000" step="0.5" value={building.height}
        aria-label={`ความสูง ${building.name}`} onChange={(event) => { const next = [...buildings]; next[index] = { ...building, height: Number(event.target.value) }; updateBuildings(next); }} /></td><td><button className="btn" type="button" onClick={() => updateBuildings(buildings.filter((_, i) => i !== index))}>ลบ</button></td></tr>)}
    </tbody></table></div>}
    <p className="dim">ตรวจแก้ความสูงทุกหลัง: ข้อมูลแผนที่อาจไม่มีความสูงหรือเป็นเพียงค่าประมาณ · Attribution: © OpenStreetMap contributors, ODbL</p>
  </details>;
}
