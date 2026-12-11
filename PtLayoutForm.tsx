import { useState } from 'react';
import {
  DEFAULT_PT_LOSSES, DEFAULT_PT_STRAND, panelPtLoads, ptTendonForces, validPtProfile, writePtPlanDXF,
  type Model, type PtSlabLayout, type PtTendonLayout, type SlabPanel,
} from '@udomstr/solver';
import { fmt } from '../lib/format';
import { download } from '../lib/download';
import TendonProfile from './TendonProfile';
import { NumField, SelectField, Toggle } from './Fields';

const axisInitial = (layout: 'banded' | 'uniform'): PtTendonLayout => ({
  layout, tendons: 0, force: 0, strand: { ...DEFAULT_PT_STRAND }, strandsPerTendon: 1,
  jackingRatio: 0.75, stressing: 'one-end', losses: { ...DEFAULT_PT_LOSSES },
});
const initial: PtSlabLayout = {
  applyShellLoads: true,
  system: 'flat-plate',
  longTermDeflectionMultiplier: 2,
  x: axisInitial('banded'),
  y: axisInitial('uniform'),
};

export default function PtLayoutForm({ model, panel, onApply }: { model: Model; panel: SlabPanel; onApply: (layout: PtSlabLayout) => void }) {
  const [layout, setLayout] = useState(panel.pt ?? initial);
  const system = layout.system;
  const dimension = { x: 0, y: 0, depth: 0 };
  const patch = (key: 'drop' | 'capital', axis: 'x' | 'y' | 'depth', v: number) => setLayout((previous) => ({
    ...previous, [key]: { ...previous[key]!, [axis]: v },
  }));
  const patchAxis = (key: 'x' | 'y', value: Partial<PtTendonLayout>) => setLayout((previous) => ({
    ...previous, [key]: { ...previous[key], ...value },
  }));
  const validAxis = (axis: PtTendonLayout) => {
    const detailed = axis.strandsPerTendon != null || axis.jackingRatio != null || !!axis.losses;
    return Number.isInteger(axis.tendons) && axis.tendons >= 0 && (axis.tendons === 0 || (detailed
      ? Number.isInteger(axis.strandsPerTendon) && axis.strandsPerTendon! > 0 && (axis.jackingRatio ?? 0) > 0 && (axis.jackingRatio ?? 0) <= 1
        && !!axis.strand && [axis.strand.area, axis.strand.fpu, axis.strand.Eps].every((v) => v > 0)
        && !!axis.losses && [axis.losses.frictionMu, axis.losses.wobbleK, axis.losses.anchorSet, axis.losses.longTermPercent].every((v) => Number.isFinite(v) && v >= 0)
      : axis.force > 0)) && (!axis.profile || validPtProfile(axis.profile, panel.thickness));
  };
  const valid = [layout.drop, layout.capital].every((item) => !item || [item.x, item.y, item.depth].every((value) => value > 0))
    && (system !== 'band-beam' || !!layout.bandBeam && layout.bandBeam.width > 0 && layout.bandBeam.depth > 0)
    && [layout.x, layout.y].every(validAxis);
  const transfer = layout.applyFrameLoads && valid ? panelPtLoads(model, { ...panel, pt: layout }) : null;
  return <>
    <p className="dim">PT Slab Design: คำนวณ friction/wobble/anchor set/long-term loss แยก PT-Transfer และ PT-Final แล้วใช้ผล shell ตรวจ stress, strength, punching และ deflection ตาม strip</p>
    <SelectField label="ระบบพื้น PT" value={system} options={[
      { v: 'flat-plate', l: 'Flat plate' }, { v: 'flat-slab', l: 'Flat slab' }, { v: 'band-beam', l: 'Band beam' },
    ]} onChange={(value) => setLayout({ ...layout, system: value, drop: undefined, capital: undefined, bandBeam: value === 'band-beam' ? { width: 0, depth: 0 } : undefined })} />
    {system === 'flat-slab' && (['drop', 'capital'] as const).map((key) => <div key={key}>
      <Toggle label={key === 'drop' ? 'Drop panel' : 'Column capital'} checked={!!layout[key]} onChange={(v) => setLayout({ ...layout, [key]: v ? dimension : undefined })} />
      {layout[key] && (['x', 'y', 'depth'] as const).map((axis) => <NumField key={axis} label={axis === 'depth' ? 'ความลึกเพิ่ม' : `ขนาด ${axis.toUpperCase()}`} unit="m" value={layout[key]![axis]} onChange={(value) => patch(key, axis, value)} />)}
    </div>)}
    {layout.bandBeam && (['width', 'depth'] as const).map((key) => <NumField key={key} label={key === 'width' ? 'ความกว้างแถบคาน' : 'ความลึกรวมของแถบคาน'} unit="m"
      value={layout.bandBeam![key]} onChange={(value) => setLayout({ ...layout, bandBeam: { ...layout.bandBeam!, [key]: value } })} />)}
    {(['x', 'y'] as const).map((axis) => {
      const a = layout[axis];
      const losses = a.losses ?? { ...DEFAULT_PT_LOSSES };
      const strand = a.strand ?? { ...DEFAULT_PT_STRAND };
      const force = a.profile && a.tendons ? ptTendonForces(a, a.profile, axis === 'x' ? panel.x1 - panel.x0 : panel.y1 - panel.y0) : null;
      return <fieldset key={axis}>
        <legend>แนวลวด {axis.toUpperCase()}</legend>
        <SelectField label="การกระจาย" value={a.layout} options={[{ v: 'banded', l: 'Banded' }, { v: 'uniform', l: 'Distributed' }]}
          onChange={(value) => patchAxis(axis, { layout: value })} />
        <NumField label="จำนวน tendon ในแผง" value={a.tendons} onChange={(tendons) => patchAxis(axis, { tendons })} />
        <NumField label="จำนวน strand ต่อ tendon" value={a.strandsPerTendon ?? 1} onChange={(strandsPerTendon) => patchAxis(axis, { strandsPerTendon })} />
        <SelectField label="การดึงลวด" value={a.stressing ?? 'one-end'} options={[{ v: 'one-end', l: 'ดึงปลายเดียว' }, { v: 'two-end', l: 'ดึงสองปลาย' }]}
          onChange={(stressing) => patchAxis(axis, { stressing })} />
        <NumField label="พื้นที่ strand" unit="mm²" value={strand.area} onChange={(area) => patchAxis(axis, { strand: { ...strand, area } })} />
        <NumField label="fpu" unit="MPa" value={strand.fpu} onChange={(fpu) => patchAxis(axis, { strand: { ...strand, fpu } })} />
        <NumField label="Eps" unit="MPa" value={strand.Eps} onChange={(Eps) => patchAxis(axis, { strand: { ...strand, Eps } })} />
        <NumField label="Jacking stress / fpu" value={a.jackingRatio ?? 0.75} onChange={(jackingRatio) => patchAxis(axis, { jackingRatio })} />
        <NumField label="Friction μ" value={losses.frictionMu} onChange={(frictionMu) => patchAxis(axis, { losses: { ...losses, frictionMu } })} />
        <NumField label="Wobble K" unit="1/m" value={losses.wobbleK} onChange={(wobbleK) => patchAxis(axis, { losses: { ...losses, wobbleK } })} />
        <NumField label="Anchor set" unit="mm" value={losses.anchorSet} onChange={(anchorSet) => patchAxis(axis, { losses: { ...losses, anchorSet } })} />
        <NumField label="Long-term loss" unit="%" value={losses.longTermPercent} onChange={(longTermPercent) => patchAxis(axis, { losses: { ...losses, longTermPercent } })} />
        <Toggle label="ยืนยันค่า μ, K, anchor set และ long-term loss สำหรับโครงการนี้" checked={losses.confirmed}
          onChange={(confirmed) => patchAxis(axis, { losses: { ...losses, confirmed } })} />
        <TendonProfile axis={axis === 'x' ? 'X' : 'Y'} span={axis === 'x' ? panel.x1 - panel.x0 : panel.y1 - panel.y0} thickness={panel.thickness}
          profile={a.profile} onChange={(profile) => patchAxis(axis, { profile })} />
        {force && <p className={losses.confirmed ? 'dim' : 'warn'}>Pjack {fmt(force.jackingForce)} kN/tendon · Ptransfer เฉลี่ย {fmt(force.averageTransfer)} · Pfinal เฉลี่ย {fmt(force.averageFinal)} · loss รวม {fmt(force.finalLossPercent)}%</p>}
      </fieldset>;
    })}
    <NumField label="ตัวคูณการแอ่นระยะยาว" value={layout.longTermDeflectionMultiplier ?? 2} onChange={(longTermDeflectionMultiplier) => setLayout({ ...layout, longTermDeflectionMultiplier })} />
    <Toggle label="ส่งแรงสมมูลจากลวดเข้าจุดต่อคาน–เสา" checked={!!layout.applyFrameLoads}
      onChange={(applyFrameLoads) => setLayout({ ...layout, applyFrameLoads })} />
    <Toggle label="ส่งแรงสมมูลจากลวดเข้า Shell" checked={!!layout.applyShellLoads}
      onChange={(applyShellLoads) => setLayout({ ...layout, applyShellLoads, applyFrameLoads: applyShellLoads ? false : layout.applyFrameLoads })} />
    <p className="dim">ระบบสร้าง Load Case PT-Transfer และ PT-Final แยกกัน พร้อมคง PT เป็น alias ของ PT-Final สำหรับโมเดลเดิม ค่า loss เริ่มต้นต้องยืนยันก่อนใช้ผลออกแบบ</p>
    {transfer?.error && <p className="err" role="alert">{transfer.error}</p>}
    {!!transfer?.loads.length && <table className="table"><thead><tr><th>จุดต่อเสา</th><th>FX (kN)</th><th>FY (kN)</th><th>FZ (kN)</th><th>MX (kN·m)</th><th>MY (kN·m)</th></tr></thead>
      <tbody>{transfer.loads.map((load) => <tr key={load.node}><td>{load.node}</td>{load.F.slice(0, 5).map((value, i) => <td key={i}>{fmt(value)}</td>)}</tr>)}</tbody>
    </table>}
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <button className="btn btn-primary" disabled={!valid || !!transfer?.error} onClick={() => onApply(layout)}>บันทึกผัง PT</button>
      <button className="btn" disabled={!valid} onClick={() => download(`${panel.id}-tendon-plan.dxf`, writePtPlanDXF({ ...model, meta: { ...model.meta, slabs: (model.meta?.slabs ?? []).map((p) => p.id === panel.id ? { ...p, pt: layout } : p) } }, panel.id), 'application/dxf')}>Export Tendon Plan DXF</button>
    </div>
  </>;
}
