import { useMemo, useState } from 'react';
import {
  THAI_PROVINCES, WIND_ANGLES, calculateWindCode, windEngineCaseId,
  type CfdWindSummary, type Model, type ThaiProvince, type WindCodeId, type WindCodeInput, type WindCodeResult, type WindLoadPattern, type WindMethod, type WindTerrain,
} from '@udomstr/solver';
import { fmt } from '../lib/format';
import { NumField, SelectField } from './Fields';
import WindPressure3D from './WindPressure3D';

const methodOptions: Record<WindCodeId, { v: WindMethod; l: string }[]> = {
  'DPT-1311-50': [{ v: 'static', l: 'วิธีสถิต' }, { v: 'dynamic', l: 'วิธีพลศาสตร์ · ใช้ Modal' }],
  'ASCE7-22': [{ v: 'directional', l: 'Ch. 27 · MWFRS Directional' }, { v: 'envelope', l: 'Ch. 28 · MWFRS Envelope' }, { v: 'components-cladding', l: 'Ch. 30 · C&C' }],
};

const cfdFacePressure = (summary: CfdWindSummary | undefined, face: 'X−' | 'X+' | 'Y−' | 'Y+' | 'Roof') => {
  if (!summary) return undefined;
  if (face === 'Roof') return summary.roofPressure;
  const totalHeight = summary.bands.reduce((sum, band) => sum + band.top - band.bottom, 0);
  return totalHeight ? summary.bands.reduce((sum, band) => sum + band.pressures[face] * (band.top - band.bottom), 0) / totalHeight : undefined;
};

export default function WindCodePanel({ model, modalPeriod, cfd, onApply, onShow, onRemove }: {
  model: Model;
  modalPeriod?: number;
  cfd?: CfdWindSummary;
  onApply: (value: WindCodeResult) => void;
  onShow: (caseId: string) => void;
  onRemove: (caseId: string) => void;
}) {
  const [input, setInput] = useState<WindCodeInput>({ code: 'DPT-1311-50', angle: 0, province: 'กรุงเทพมหานคร', terrain: 'B', importanceCategory: 'normal', method: 'static', loadPattern: 'A', basicSpeed: 45, airDensity: 1.25 });
  const [result, setResult] = useState<WindCodeResult | null>(null);
  const [error, setError] = useState('');
  const [section, setSection] = useState<'none' | 'horizontal' | 'vertical'>('none');
  const caseId = windEngineCaseId(input.angle, input.loadPattern ?? 'A');
  const saved = model.meta?.windEngine?.[caseId];
  const active = result ?? saved?.result ?? null;
  const province = THAI_PROVINCES.find((item) => item.name === input.province);
  const conflicts = !saved && model.cases.some((item) => item.id === caseId);
  const set = (patch: Partial<WindCodeInput>) => { setInput((current) => ({ ...current, ...patch })); setResult(null); setError(''); };
  const codeChanged = (code: WindCodeId) => set({ code, method: code === 'DPT-1311-50' ? 'static' : 'directional', terrain: code === 'DPT-1311-50' ? 'B' : 'C' });
  const methodChanged = (method: WindMethod) => set({ method, ...(input.code === 'DPT-1311-50' && method === 'static' && input.terrain === 'C' ? { terrain: 'B' as const } : {}) });
  const calculate = () => {
    try { setResult(calculateWindCode(model, { ...input, naturalPeriod: input.method === 'dynamic' ? modalPeriod : input.naturalPeriod })); setError(''); }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };
  const cfdComparable = useMemo(() => {
    if (!cfd) return undefined;
    const cfdAngle = typeof cfd.input.direction === 'number' ? cfd.input.direction : ({ '+X': 0, '+Y': 90, '−X': 180, '−Y': 270 } as Record<string, number>)[cfd.input.direction];
    return Math.abs(((cfdAngle - input.angle + 540) % 360) - 180) < 1 ? cfd : undefined;
  }, [cfd, input.angle]);
  return <section className="wind-code-panel">
    <h3>Wind Engine · แรงออกแบบตามมาตรฐาน</h3>
    <p className="dim">เลือกมาตรฐานและทิศทุก 15° โปรแกรมคำนวณ Cp ตามโซนผิว ถ่ายแรงไปยังระดับชั้น/diaphragm และสร้างชุดรวมแรงลมตามกฎกระทรวง พ.ศ. 2566 อัตโนมัติ</p>
    <div className="wind-code-grid">
      <SelectField<WindCodeId> label="มาตรฐาน" value={input.code} onChange={codeChanged} options={[{ v: 'DPT-1311-50', l: 'มยผ. 1311-50 · ไทย' }, { v: 'ASCE7-22', l: 'ASCE 7-22 · ต่างประเทศ' }]} />
      <SelectField<number> label="ทิศลม (ไปทาง)" value={input.angle} onChange={(angle) => set({ angle })} options={WIND_ANGLES.map((angle) => ({ v: angle, l: `${angle}°${angle === 0 ? ' · +X' : angle === 90 ? ' · +Y' : angle === 180 ? ' · −X' : angle === 270 ? ' · −Y' : ''}` }))} />
      <SelectField<WindMethod> label="วิธี" value={input.method} onChange={methodChanged} options={methodOptions[input.code]} />
      <SelectField<WindLoadPattern> label="กรณีแรง/แรงบิด" value={input.loadPattern ?? 'A'} onChange={(loadPattern) => set({ loadPattern })} options={[
        { v: 'A', l: 'A/1 · 100% แกนหลัก' }, { v: 'B+', l: 'B+/2+ · 75% + torsion' }, { v: 'B-', l: 'B−/2− · 75% − torsion' },
        { v: 'C', l: 'C/3 · 75% สองแกน' }, { v: 'D+', l: 'D+/4+ · 56.25% สองแกน + torsion' }, { v: 'D-', l: 'D−/4− · 56.25% สองแกน − torsion' },
      ]} />
      <SelectField<WindTerrain> label={input.code === 'DPT-1311-50' ? 'ภูมิประเทศ' : 'Exposure'} value={input.terrain} onChange={(terrain) => set({ terrain })} options={(input.code === 'DPT-1311-50' ? [
        { v: 'A' as const, l: 'A · ที่โล่ง' }, { v: 'B' as const, l: 'B · เมือง/ชานเมือง' },
        ...(input.method === 'dynamic' ? [{ v: 'C' as const, l: 'C · ศูนย์กลางเมืองใหญ่ · K 0.14' }] : []),
      ] : [{ v: 'B' as const, l: 'B' }, { v: 'C' as const, l: 'C' }, { v: 'D' as const, l: 'D' }])} />
      {input.code === 'DPT-1311-50' ? <>
        <SelectField<ThaiProvince> label="จังหวัด" value={input.province ?? 'กรุงเทพมหานคร'} onChange={(provinceName) => set({ province: provinceName })} options={THAI_PROVINCES.map((item) => ({ v: item.name, l: `${item.name} · กลุ่ม ${item.zone} · ${item.V50} m/s` }))} />
        <SelectField<WindCodeInput['importanceCategory']> label="ประเภทความสำคัญ Iw" value={input.importanceCategory} onChange={(importanceCategory) => set({ importanceCategory })} options={[{ v: 'low', l: 'น้อย · 0.80' }, { v: 'normal', l: 'ปกติ · 1.00' }, { v: 'high', l: 'มาก · 1.15' }]} />
         <SelectField<NonNullable<WindCodeInput['occupancy']>> label="การใช้อาคาร · ข้อ 24" value={input.occupancy ?? 'commercial'} onChange={(occupancy) => set({ occupancy })} options={[{ v: 'residential', l: 'พักอาศัย · a≤0.15 m/s²' }, { v: 'commercial', l: 'พาณิชย์ · a≤0.25 m/s²' }]} />
        {input.method === 'dynamic' && <>
          <NumField label="Damping along-wind βD" min={0.005} max={0.015} value={input.dampingRatio ?? 0.01} onChange={(dampingRatio) => set({ dampingRatio })} />
          <NumField label="คาบ across-wind TW" unit="s (0 = ใช้ 44/H สำหรับ RC)" min={0} max={20} value={input.acrossWindPeriod ?? 0} onChange={(acrossWindPeriod) => set({ acrossWindPeriod: acrossWindPeriod || undefined })} />
          <NumField label="คาบ torsion TT" unit="s (0 = ใช้ 55/H สำหรับ RC)" min={0} max={20} value={input.torsionalPeriod ?? 0} onChange={(torsionalPeriod) => set({ torsionalPeriod: torsionalPeriod || undefined })} />
          <NumField label="Damping across βW" min={0.005} max={0.015} value={input.acrossWindDampingRatio ?? 0.01} onChange={(acrossWindDampingRatio) => set({ acrossWindDampingRatio })} />
          <NumField label="Damping torsion βT" min={0.005} max={0.015} value={input.torsionalDampingRatio ?? 0.01} onChange={(torsionalDampingRatio) => set({ torsionalDampingRatio })} />
          <NumField label="ความหนาแน่นมวลอาคาร ρB" unit="kg/m³ (0 = ยังไม่คำนวณ aw)" min={0} max={2000} value={input.buildingMassDensity ?? 0} onChange={(buildingMassDensity) => set({ buildingMassDensity: buildingMassDensity || undefined })} />
          <SelectField<'a' | 'b'> label="การรวมผลบท 4.5" value={input.chapter4Combination ?? 'a'} onChange={(chapter4Combination) => set({ chapter4Combination })} options={[{ v: 'a', l: 'ก · 1.0 along + 0.4 across + 0.4 torsion' }, { v: 'b', l: 'ข · (0.4+0.6/Cg) along + 1.0 across + 1.0 torsion' }]} />
        </>}
      </> : <>
        <NumField label="Basic wind speed" unit="m/s" min={20} max={100} value={input.basicSpeed ?? 45} onChange={(basicSpeed) => set({ basicSpeed })} />
        <SelectField<NonNullable<WindCodeInput['internalPressure']>> label="อาคาร" value={input.internalPressure ?? 'enclosed'} onChange={(internalPressure) => set({ internalPressure })} options={[{ v: 'enclosed', l: 'Enclosed' }, { v: 'partially-enclosed', l: 'Partially enclosed' }, { v: 'open', l: 'Open' }]} />
      </>}
    </div>
    {input.code === 'DPT-1311-50' && <p className="dim">{province ? `V₅₀ ${province.V50} m/s · TF ${province.TF} · Vstrength ${fmt(province.V50 * province.TF, 1)} m/s · กลุ่ม ${province.zone}` : ''}{input.method === 'dynamic' ? ` · T₁ จาก Modal ${modalPeriod ? `${fmt(modalPeriod, 4)} s` : 'ยังไม่มี — เปิด Modal analysis แล้ว Run ก่อน'}` : ' · Cg 2.0'}</p>}
    <div className="cfd-actions"><button className="btn btn-primary" type="button" onClick={calculate}>คำนวณแรงตามมาตรฐาน</button>{saved && !saved.stale && <button className="btn" type="button" onClick={() => onShow(caseId)}>แสดงแรงบนโมเดล</button>}</div>
    {error && <p className="err" role="alert">{error}</p>}{conflicts && <p className="err">รหัส {caseId} ถูกใช้อยู่แล้ว</p>}
    {active && <>
      <div className="wind-visual-toolbar"><strong>3D pressure / suction + streamlines</strong><label>Section <select className="input" value={section} onChange={(event) => setSection(event.target.value as typeof section)}><option value="none">ทั้งอาคาร</option><option value="horizontal">แนวนอน</option><option value="vertical">แนวตั้ง</option></select></label></div>
      <WindPressure3D result={active} section={section} />
      <div className="cfd-key"><span className="wind-positive">แรงดัน + · ลูกศรเข้าผิว</span><span className="wind-negative">แรงดูด − · ลูกศรออกจากผิว</span><span>จุดฟ้า · streamlines</span></div>
      <div className="wind-side-by-side">
        <div><h4>Code · ใช้ออกแบบ</h4><table className="table"><thead><tr><th>ผิว / โซน</th><th className="r">Cp</th><th className="r">p (kPa)</th><th className="r">F (kN)</th></tr></thead><tbody>{active.surfaces.map((surface) => <tr key={surface.face}><td>{surface.face} · {surface.zone}</td><td className="r num">{fmt(surface.cp, 2)}</td><td className="r num">{fmt(surface.pressure, 3)}</td><td className="r num">{fmt(Math.hypot(...surface.force), 1)}</td></tr>)}</tbody></table></div>
        <div><h4>CFD · ใช้ cross-check</h4>{cfdComparable ? <table className="table"><thead><tr><th>ผิว</th><th className="r">CFD (kPa)</th><th className="r">CFD / Code</th></tr></thead><tbody>{active.surfaces.map((surface) => { const value = cfdFacePressure(cfdComparable, surface.face); return <tr key={surface.face}><td>{surface.face}</td><td className="r num">{fmt(value ?? NaN, 3)}</td><td className="r num">{value === undefined || Math.abs(surface.pressure) < 1e-9 ? '–' : fmt(value / surface.pressure, 2)}</td></tr>; })}</tbody></table> : <p className="dim">รัน CFD ในทิศ 15° เดียวกันเพื่อเปรียบเทียบ ผล CFD ไม่แทนแรงออกแบบ</p>}</div>
      </div>
      <h4>แรงรายชั้น · ถ่ายสู่ diaphragm และจุดต่อ</h4><table className="table"><thead><tr><th>ชั้น</th><th className="r">z</th><th className="r">p</th><th className="r">Aproj</th><th className="r">Fx</th><th className="r">Fy</th><th className="r">Mz accidental</th></tr></thead><tbody>{[...active.stories].reverse().map((story) => <tr key={story.story}><td>{story.story}</td><td className="r num">{fmt(story.z, 2)}</td><td className="r num">{fmt(story.pressure, 3)}</td><td className="r num">{fmt(story.projectedArea, 2)}</td><td className="r num">{fmt(story.force[0], 1)}</td><td className="r num">{fmt(story.force[1], 1)}</td><td className="r num">{fmt(story.torsion, 1)}</td></tr>)}</tbody></table>
      <h4>รายการคำนวณ Input → Equation → Substitution → Result</h4><ol className="wind-steps">{active.steps.map((step) => <li key={step.title}><strong>{step.title}</strong><code>{step.equation}</code><span>{step.substitution}</span><b>{step.result}</b></li>)}</ol>
       {active.serviceability && <p className="dim">ตรวจการใช้งาน มยผ. 1311-50 ข้อ 3.7 · Iw 0.75 · Vservice {fmt(active.serviceability.referenceSpeed, 1)} m/s · qservice {fmt(active.serviceability.referencePressure, 3)} kPa · ขีดจำกัด H/500 = {fmt(active.serviceability.deflectionLimit * 1000, 1)} mm (แสดงผลผ่าน/ไม่ผ่านหลัง Run 3D){active.serviceability.clause24Applicable ? ` · เข้าเกณฑ์ข้อ 24: ต้องตรวจ peak acceleration ≤ ${fmt(active.serviceability.accelerationLimit, 2)} m/s² ด้วยผล dynamic/10-year wind` : ' · ไม่เข้าเกณฑ์อาคารสูง/ชะลูดของข้อ 24'}</p>}
      {active.warnings.map((warning) => <p className="warn" key={warning}>{warning}</p>)}
      {result && <button className="btn btn-primary" type="button" disabled={conflicts} onClick={() => onApply(result)}>นำแรงออกแบบเข้า {result.caseId} + สร้าง load combinations</button>}
      {saved && <button className="btn" type="button" onClick={() => onRemove(caseId)}>ลบ {caseId}</button>}
    </>}
  </section>;
}
