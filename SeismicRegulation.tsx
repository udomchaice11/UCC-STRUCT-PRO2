import { GAZETTE_BASIN_LOCATIONS, gazetteBasinZone, seismicRegulation, SEISMIC_BUILDING_USES, SEISMIC_REGULATION_PROVINCES, type SeismicBuildingUse, type SeismicImportanceCategory, type SeismicRegulationInput } from '@udomstr/solver';
import { SelectField, Toggle } from './Fields';

const gazette = 'https://www.ratchakitcha.soc.go.th/DATA/PDF/2564/A/016/T_0013.PDF';
const notice = 'https://www.ratchakitcha.soc.go.th/DATA/PDF/2564/E/275/T_0016.PDF';
export const dptSeismicStandard = 'https://www.dpt.go.th/th/dpt-standard/854';

export function RegulationSummary({ input }: { input?: SeismicRegulationInput }) {
  const result = seismicRegulation(input);
  const location = result.zone ? `${input?.province} · บริเวณที่ ${result.zone}`
    : result.zone === 0 ? 'จังหวัดที่อยู่นอกรายชื่อบริเวณ 1–3' : 'ยังไม่ได้เลือกจังหวัด';
  return <div aria-live="polite">
    <p><strong>{location}</strong> · {result.scope === 'in-scope' ? 'เข้าเงื่อนไขด้านประเภทหรือขนาดอาคารตามข้อ 4'
      : result.scope === 'outside' ? 'ไม่เข้าเงื่อนไขอาคารตามข้อ 4 จากข้อมูลที่ระบุ' : `ข้อมูลที่ยังต้องระบุ · ${result.missing.join(' / ')}`}</p>
    {!!result.reasons.length && <ul>{result.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>}
    {result.needsDetailing && <p>ข้อ 6 กำหนดให้ตรวจรายละเอียดความเหนียวของชิ้นส่วนและรอยต่อ{result.needsForce ? ' และคำนวณแรงแผ่นดินไหวตามระดับขั้นต่ำในประกาศกระทรวงมหาดไทย' : ''}</p>}
    {result.designCategory && <p><strong>ประเภทการออกแบบ {result.designCategory.category}</strong> · ควบคุมโดย {result.designCategory.controlling} (ตาราง 1–2 ของประกาศ พ.ศ. 2564)</p>}
    {result.equivalentStatic && <p className={result.equivalentStatic.permitted ? 'dim' : 'warn'}>วิธีแรงสถิตเทียบเท่า: {result.equivalentStatic.permitted ? 'ใช้ได้' : 'ใช้ไม่ได้'} · {result.equivalentStatic.reason}</p>}
    {input?.permit === 'transition' && <p className="warn">ให้ตรวจวันยื่นแจ้งหรือขออนุญาตและบทเฉพาะกาลตามข้อ 9 ก่อนสรุปผลการบังคับใช้</p>}
  </div>;
}

export default function SeismicRegulation({ input = {}, modelHeight, modelStories, onChange }: {
  input?: SeismicRegulationInput; modelHeight?: number; modelStories?: number; onChange: (input: SeismicRegulationInput) => void;
}) {
  const uses = input.uses ?? [];
  const useEntries = Object.entries(SEISMIC_BUILDING_USES) as [SeismicBuildingUse, { name: string }][];
  const suggestDimensions = modelHeight !== undefined && modelStories !== undefined && modelStories > 0;
  const districtRows = GAZETTE_BASIN_LOCATIONS.filter((row) => row.province === input.province && row.district);
  const basinZone = gazetteBasinZone(input.province, input.district);
  return <>
    <SelectField label="จังหวัดที่ตั้งอาคาร" value={input.province ?? ''} onChange={(province) => onChange({ ...input, province })} options={[
      { v: '', l: 'เลือกจังหวัด' },
       ...SEISMIC_REGULATION_PROVINCES.map(({ province, zone }) => ({ v: province, l: `${province} · ${zone ? `บริเวณที่ ${zone}` : 'นอกบริเวณ 1–3'}` })),
    ]} />
    {!!districtRows.length && <SelectField label="อำเภอ/เขตสำหรับผนวก ข · 7 โซน" value={input.district ?? ''}
      onChange={(district) => onChange({ ...input, district: district || undefined, bangkokBasin: !!gazetteBasinZone(input.province, district) })}
      options={[{ v: '', l: 'เลือกอำเภอ' }, ...districtRows.map((row) => ({ v: row.district!, l: `${row.district} · โซน ${row.zone}` }))]} />}
    {basinZone && <p className="dim">ตำแหน่งนี้อยู่แอ่งกรุงเทพฯ โซน {basinZone} ตามผนวก ข ของประกาศ พ.ศ. 2564 (ระบบ 7 โซน)</p>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
      <label className="field">ความสูงจากพื้นดินถึงส่วนสูงสุด (ม.)<input className="input" type="number" min="0.01" step="any" value={input.height ?? ''}
        onChange={(event) => onChange({ ...input, height: event.target.valueAsNumber > 0 ? event.target.valueAsNumber : undefined })} /></label>
      <label className="field">จำนวนชั้น<input className="input" type="number" min="1" step="1" value={input.stories ?? ''}
        onChange={(event) => onChange({ ...input, stories: Number.isInteger(event.target.valueAsNumber) && event.target.valueAsNumber > 0 ? event.target.valueAsNumber : undefined })} /></label>
    </div>
    {suggestDimensions && <button type="button" className="btn" onClick={() => onChange({ ...input, height: modelHeight, stories: modelStories })}>นำความสูงและจำนวนชั้นจากโมเดลมาใช้</button>}
    <label className="field">พื้นที่อาคารรวมทุกกิจการ (ตร.ม.)<input className="input" type="number" min="0.01" step="any" value={input.area ?? ''}
      onChange={(event) => onChange({ ...input, area: event.target.valueAsNumber > 0 ? event.target.valueAsNumber : undefined })} /></label>
    <details>
      <summary>ประเภทการใช้อาคาร{uses.length ? ` · เลือก ${uses.length} รายการ` : ' · เลือกได้หลายประเภท'}</summary>
      {useEntries.map(([id, use]) => <Toggle key={id} label={use.name} checked={uses.includes(id)} onChange={(checked) => onChange({ ...input,
        uses: checked ? [...uses.filter((item) => item !== 'other' && id !== 'other'), id] : uses.filter((item) => item !== id),
      })} />)}
    </details>
    <SelectField label="สถานะอาคารหรือใบอนุญาต" value={input.permit ?? ''} onChange={(permit) => onChange({ ...input, permit: permit || undefined })} options={[
      { v: '', l: 'ยังไม่ระบุ' }, { v: 'new', l: 'โครงการใหม่' }, { v: 'transition', l: 'อาคารเดิมหรือยื่นเรื่องก่อนกฎกระทรวงใช้บังคับ' },
    ]} />
    <details>
      <summary>ประเภทการออกแบบแผ่นดินไหว ก–ง และสิทธิ์ใช้วิธีแรงสถิต</summary>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
        <label className="field">SDS (g)<input className="input" type="number" min="0" step="any" value={input.SDS ?? ''} onChange={(e) => onChange({ ...input, SDS: Number.isFinite(e.target.valueAsNumber) ? e.target.valueAsNumber : undefined })} /></label>
        <label className="field">SD1 (g)<input className="input" type="number" min="0" step="any" value={input.SD1 ?? ''} onChange={(e) => onChange({ ...input, SD1: Number.isFinite(e.target.valueAsNumber) ? e.target.valueAsNumber : undefined })} /></label>
        <label className="field">คาบ T (วินาที)<input className="input" type="number" min="0" step="any" value={input.period ?? ''} onChange={(e) => onChange({ ...input, period: e.target.valueAsNumber >= 0 ? e.target.valueAsNumber : undefined })} /></label>
        <label className="field">Ts (วินาที)<input className="input" type="number" min="0" step="any" value={input.Ts ?? ''} onChange={(e) => onChange({ ...input, Ts: e.target.valueAsNumber >= 0 ? e.target.valueAsNumber : undefined })} /></label>
      </div>
      <SelectField<SeismicImportanceCategory> label="ประเภทความสำคัญ" value={input.importance ?? 'II'} onChange={(importance) => onChange({ ...input, importance })}
        options={[{ v: 'I', l: 'I · น้อย · I=1.00' }, { v: 'II', l: 'II · ปกติ · I=1.00' }, { v: 'III', l: 'III · มาก · I=1.25' }, { v: 'IV', l: 'IV · สูงมาก · I=1.50' }]} />
      <Toggle label="รูปทรงโครงสร้างสม่ำเสมอ" checked={input.regular ?? false} onChange={(regular) => onChange({ ...input, regular })} />
      <Toggle label="ใช้สเปกตรัมแอ่งกรุงเทพฯ" checked={input.bangkokBasin ?? !!basinZone} onChange={(bangkokBasin) => onChange({ ...input, bangkokBasin })} />
    </details>
    <RegulationSummary input={input} />
    <p className="dim">พื้นที่ตามข้อ 4 รวมทางเดิน ห้องน้ำ และพื้นที่เกี่ยวเนื่อง แบบตรวจนี้ใช้กับอาคารทั่วไปและยังต้องตรวจข้อยกเว้นตามข้อ 9</p>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
      <a href={gazette} target="_blank" rel="noreferrer">กฎกระทรวง 2564 ข้อ 3–6</a>
      <a href={notice} target="_blank" rel="noreferrer">ประกาศกระทรวงมหาดไทย 2564</a>
      <a href={dptSeismicStandard} target="_blank" rel="noreferrer">มยผ. ฉบับปรับปรุงครั้งที่ 1</a>
    </div>
  </>;
}
