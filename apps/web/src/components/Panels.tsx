import { useMemo, useState } from 'react';
import { Trash2, Wand2 } from 'lucide-react';
import {
  autoGroups, benchmarks, CONCRETE_DESIGN_CODES, relErr,
  type AnalysisResult, type BuildingParams, type DesignSummary, type Group, type LoadResult, type Material, type Model, type Op, type Status,
} from '@udomstr/solver';
import { fmt, ratioText } from '../lib/format';
import { quantities, storyDrift } from '../lib/results';
import { Glyph } from './Brand';
import { ListField, NumField, Seg, SelectField, STEEL_GRADES } from './Fields';
import { opText } from './opText';
import { LateralFields, LivePreset } from './LoadFields';
import { UNIT_SYS, type UnitSys } from '../lib/units';

type Set = <K extends keyof BuildingParams>(k: K, v: BuildingParams[K]) => void;
const grid2 = { display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 10 } as const;
const H3 = ({ children }: { children: React.ReactNode }) => <h3 style={{ fontSize: 14, margin: '4px 0 2px' }}>{children}</h3>;
const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);

export function ModelPanel({ params, set, model, ops, removeOp, focusZ, setFocusZ, openWizard }: {
  params: BuildingParams; set: Set; model: Model; ops: Op[]; removeOp: (i: number) => void; focusZ: number | null; setFocusZ: (z: number | null) => void; openWizard: () => void;
}) {
  const stories = model.meta?.stories ?? [];
  return (
    <>
      <button className="btn btn-primary" onClick={openWizard}><Wand2 size={16} />เปิดวิซาร์ดสร้างโมเดล</button>
      <div className="field"><label htmlFor="pname">ชื่อโปรเจกต์</label><input id="pname" className="input" value={params.name} onChange={(e) => set('name', e.target.value)} /></div>
      <ListField label="ช่วงกริด X" value={params.xSpans} onChange={(v) => set('xSpans', v)} hint={`${params.xSpans.length} ช่วง · ${fmt(sum(params.xSpans), 2)} m`} />
      <ListField label="ช่วงกริด Y" value={params.ySpans} onChange={(v) => set('ySpans', v)} hint={`${params.ySpans.length} ช่วง · ${fmt(sum(params.ySpans), 2)} m`} />
      <ListField label="ความสูงชั้น (ล่างขึ้นบน)" value={params.storyHeights} onChange={(v) => set('storyHeights', v)} hint={`${params.storyHeights.length} ชั้น · ${fmt(sum(params.storyHeights), 2)} m`} />
      <div style={grid2}>
        <NumField label="เสา b" unit="m" value={params.column.b} min={0.15} max={3} onChange={(v) => set('column', { ...params.column, b: v })} />
        <NumField label="เสา h" unit="m" value={params.column.h} min={0.15} max={3} onChange={(v) => set('column', { ...params.column, h: v })} />
        <NumField label="คาน b" unit="m" value={params.beam.b} min={0.1} max={3} onChange={(v) => set('beam', { ...params.beam, b: v })} />
        <NumField label="คาน h" unit="m" value={params.beam.h} min={0.2} max={3} onChange={(v) => set('beam', { ...params.beam, h: v })} />
      </div>
      <div className="field">
        <span className="lbl">Story · ดูเฉพาะชั้น</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <button className={`chip ${focusZ === null ? 'acc' : ''}`} onClick={() => setFocusZ(null)}>ทั้งหมด</button>
          {stories.slice(1).map((s) => (
            <button key={s.name} className={`chip ${focusZ === s.z ? 'acc' : ''}`} onClick={() => setFocusZ(focusZ === s.z ? null : s.z)}>{s.name} <span className="num dim">+{fmt(s.z, 2)}</span></button>
          ))}
        </div>
      </div>
      <p className="dim" style={{ fontSize: 12.5, margin: 0 }}>{model.nodes.length} node · {model.members.length} ชิ้นส่วน · {model.meta?.slabs?.length ?? 0} แผงพื้น · {model.springs?.some((spring) => spring.kind === 'pile-group') ? 'ฐาน pile-group spring' : 'ฐานยึดแน่น'}</p>
      <div>
        <H3>ประวัติการแก้ไขโมเดล ({ops.length})</H3>
        {ops.length === 0 && <p className="dim" style={{ fontSize: 13, margin: 0 }}>ยังไม่มี · เลือกชิ้นส่วนแล้วใช้แถบ "แก้ไข" ด้านบน</p>}
        {ops.map((o, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 0', borderBottom: '1px solid var(--line)', fontSize: 13 }}>
            <span className="num dim">{i + 1}</span><span style={{ flex: 1 }}>{opText(o)}</span>
            <button className="icon-btn" style={{ width: 32, height: 32 }} onClick={() => removeOp(i)} aria-label={`ลบรายการแก้ไขที่ ${i + 1}`}><Trash2 size={14} /></button>
          </div>
        ))}
      </div>
    </>
  );
}

export function LoadsPanel({ params, set, model, resId, source, onResult }: { params: BuildingParams; set: Set; model: Model; resId: string; source: 'case' | 'combo'; onResult: (source: 'case' | 'combo', id: string) => void }) {
  return (
    <>
      <div style={grid2}>
        <NumField label="SDL" unit="kN/m²" value={params.sdl} min={0} max={50} onChange={(v) => set('sdl', v)} />
        <NumField label="LL พื้น" unit="kN/m²" value={params.ll} min={0} max={50} onChange={(v) => set('ll', v)} />
        <NumField label="LL หลังคา" unit="kN/m²" value={params.roofLl} min={0} max={50} onChange={(v) => set('roofLl', v)} />
        <NumField label="ผนังก่อ" unit="kN/m²" value={params.wall.load} min={0} max={10} onChange={(v) => set('wall', { ...params.wall, load: v })} />
      </div>
      <Seg<'perimeter' | 'all' | 'none'> label="ตำแหน่งผนัง" value={params.wall.where} onChange={(v) => set('wall', { ...params.wall, where: v })} options={[{ v: 'perimeter', l: 'รอบนอก' }, { v: 'all', l: 'ทุกคาน' }, { v: 'none', l: 'ไม่มี' }]} />
      <LivePreset p={params} set={set} />
      <LateralFields p={params} set={set} model={model} />
      <div>
        <H3>Load case</H3>
        {model.cases.map((c) => <button key={c.id} onClick={() => onResult('case', c.id)} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', gap: 8, padding: '6px 8px', borderRadius: 8, border: '1px solid', borderColor: source === 'case' && resId === c.id ? 'color-mix(in srgb, var(--acc) 40%, transparent)' : 'transparent', background: source === 'case' && resId === c.id ? 'var(--acc-soft)' : 'transparent', fontSize: 13.5, textAlign: 'left' }}><span className="num" style={{ color: 'var(--acc)' }}>{c.id}</span><span className="mute">{c.name}</span></button>)}
      </div>
      <div>
        <H3>Load combination</H3>
        {model.combos.map((c) => <button key={c.id} onClick={() => onResult('combo', c.id)} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', gap: 8, padding: '6px 8px', borderRadius: 8, border: '1px solid', borderColor: source === 'combo' && resId === c.id ? 'color-mix(in srgb, var(--acc) 40%, transparent)' : 'transparent', background: source === 'combo' && resId === c.id ? 'var(--acc-soft)' : 'transparent', fontSize: 13.5, textAlign: 'left' }}><span className="num">{c.id}</span><span className="num mute">{c.name}</span></button>)}
      </div>
    </>
  );
}

export function MaterialsPanel({ params, set, model, selected, onSelect, onApply }: { params: BuildingParams; set: Set; model: Model; selected: string[]; onSelect: (ids: string[]) => void; onApply: (op: Op) => void }) {
  const q = useMemo(() => quantities(model), [model]);
  const V = sum(q.map((r) => r.V));
  const sw = model.meta?.seismicWeight ?? [];
  const [draft, setDraft] = useState({ id: '', name: '', fc: '30', E: String(Math.round(4700 * Math.sqrt(30) * 1000)), poisson: '0.2', gamma: '24', fy: String(params.fy), fys: String(params.fys) });
  const [error, setError] = useState('');
  const defineMaterial = () => {
    const id = draft.id.trim().replace(/\s+/g, '-'), name = draft.name.trim() || id;
    const E = Number(draft.E), poisson = Number(draft.poisson), gamma = Number(draft.gamma), fc = Number(draft.fc), fy = Number(draft.fy), fys = Number(draft.fys);
    if (!id || !name || !(E > 0) || !(poisson > 0 && poisson < 0.5) || !(gamma > 0) || !(fc > 0) || !(fy > 0) || !(fys > 0)) { setError('กรอกรหัส ชื่อ และค่าคุณสมบัติให้ถูกต้อง'); return; }
    const material: Material = { id, name, E, G: E / (2 * (1 + poisson)), gamma, fc, fy, fys, poisson };
    onApply({ op: 'materialDefinition', value: material });
    setDraft({ ...draft, id: '', name: '' }); setError('');
  };
  return (
    <>
      <div style={grid2}>
        <NumField label="คอนกรีต f'c" unit="MPa" value={params.fc} min={15} max={80} onChange={(v) => set('fc', v)} />
        <div className="field"><span className="lbl">Ec</span><span className="num" style={{ height: 40, display: 'flex', alignItems: 'center' }}>{fmt(4700 * Math.sqrt(params.fc), 0)} MPa</span></div>
        <SelectField label="เหล็กยืน fy" value={params.fy} options={STEEL_GRADES} onChange={(v) => set('fy', v)} />
        <SelectField label="เหล็กปลอก fys" value={params.fys} options={STEEL_GRADES} onChange={(v) => set('fys', v)} />
      </div>
      <div style={{ padding: 10, borderRadius: 10, border: '1px solid var(--line)', background: 'var(--bg2)' }}>
        <H3>เพิ่มวัสดุคอนกรีต</H3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 8 }}>
          <label className="field">รหัส<input className="input" value={draft.id} onChange={(e) => setDraft({ ...draft, id: e.target.value })} placeholder="C30" /></label>
          <label className="field">ชื่อ<input className="input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Concrete 30 MPa" /></label>
          <label className="field">f'c (MPa)<input className="input num" value={draft.fc} onChange={(e) => { const fc = e.target.value; const value = Number(fc); setDraft({ ...draft, fc, E: value > 0 ? String(Math.round(4700 * Math.sqrt(value) * 1000)) : draft.E }); }} /></label>
          <label className="field">E (kPa)<input className="input num" value={draft.E} onChange={(e) => setDraft({ ...draft, E: e.target.value })} /></label>
          <label className="field">Poisson ν<input className="input num" value={draft.poisson} onChange={(e) => setDraft({ ...draft, poisson: e.target.value })} /></label>
          <label className="field">γ (kN/m³)<input className="input num" value={draft.gamma} onChange={(e) => setDraft({ ...draft, gamma: e.target.value })} /></label>
          <label className="field">fy (MPa)<input className="input num" value={draft.fy} onChange={(e) => setDraft({ ...draft, fy: e.target.value })} /></label>
          <label className="field">fys (MPa)<input className="input num" value={draft.fys} onChange={(e) => setDraft({ ...draft, fys: e.target.value })} /></label>
        </div>
        <button className="btn btn-primary" onClick={defineMaterial}>เพิ่ม/อัปเดตวัสดุ</button>
        {error && <span className="err" style={{ marginLeft: 8 }}>{error}</span>}
      </div>
      <div>
        <H3>คลังวัสดุและการ Assign</H3>
        <table className="table">
          <thead><tr><th>วัสดุ</th><th className="r">f'c</th><th className="r">E (MPa)</th><th className="r">ชิ้น</th><th /></tr></thead>
          <tbody>{model.materials.map((material) => {
            const ids = model.members.filter((member) => member.material === material.id).map((member) => member.id);
            return <tr key={material.id}><td><button className="chip" onClick={() => onSelect(ids)} title="เลือก Member ที่ใช้วัสดุนี้"><span className="num">{material.id}</span> · {material.name}</button></td>
              <td className="r num">{material.fc ?? '—'}</td><td className="r num">{fmt(material.E / 1000, 0)}</td><td className="r num">{ids.length}</td>
              <td className="r"><button className="btn btn-primary" disabled={!selected.length} onClick={() => onApply({ op: 'assignMaterial', members: selected, material: material.id })}>ใส่ให้ที่เลือก ({selected.length})</button></td></tr>;
          })}</tbody>
        </table>
        <p className="dim" style={{ margin: 0, fontSize: 12.5 }}>เลือก Member ทีละชิ้น, Shift/Ctrl เลือกเพิ่ม หรือคลุม Window/Crossing Selection แล้ว Assign วัสดุที่ต้องการ</p>
      </div>
      <div>
        <H3>ปริมาณคอนกรีตและน้ำหนัก</H3>
        <table className="table">
          <thead><tr><th>ชนิด</th><th>หน้าตัด</th><th className="r">m³</th><th className="r">kN</th></tr></thead>
          <tbody>
            {q.map((r) => <tr key={r.kind + r.section}><td>{r.kind}</td><td>{r.section}</td><td className="r num">{fmt(r.V, 1)}</td><td className="r num">{fmt(r.V * 24, 0)}</td></tr>)}
            <tr><td colSpan={2}><strong>รวม</strong></td><td className="r num"><strong>{fmt(V, 1)}</strong></td><td className="r num"><strong>{fmt(V * 24, 0)}</strong></td></tr>
          </tbody>
        </table>
      </div>
      {sw.length > 1 && (
        <div>
          <H3>น้ำหนักสำหรับแผ่นดินไหว (DL + SDL)</H3>
          <table className="table"><tbody>
            {(model.meta?.stories ?? []).slice(1).map((s, i) => <tr key={s.name}><td>{s.name}</td><td className="r num">{fmt(sw[i + 1] ?? 0, 0)} kN</td></tr>).reverse()}
            <tr><td><strong>ΣW</strong></td><td className="r num"><strong>{fmt(sum(sw), 0)} kN</strong></td></tr>
          </tbody></table>
        </div>
      )}
    </>
  );
}

export function GroupsPanel({ model, selected, onSelect, onSaveGroup }: { model: Model; selected: string[]; onSelect: (ids: string[]) => void; onSaveGroup: () => void }) {
  const auto = useMemo(() => autoGroups(model), [model]);
  const user = model.groups ?? [];
  const row = (g: Group, tone: string) => {
    const active = g.members.length > 0 && g.members.length === selected.length && g.members.every((m) => selected.includes(m));
    return (
      <button key={tone + g.name} onClick={() => onSelect(g.members)} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '7px 8px', borderRadius: 8, border: '1px solid', borderColor: active ? 'color-mix(in srgb, var(--acc) 40%, transparent)' : 'transparent', background: active ? 'var(--acc-soft)' : 'transparent', textAlign: 'left', fontSize: 13.5 }}>
        <span style={{ width: 8, height: 8, borderRadius: 2, background: tone }} />
        <span style={{ flex: 1 }}>{g.name}</span>
        <span className="num dim">{g.members.length}</span>
      </button>
    );
  };
  return (
    <>
      <button className="btn" onClick={onSaveGroup} disabled={!selected.length}>บันทึกชิ้นส่วนที่เลือก ({selected.length}) เป็นกลุ่ม</button>
      <div><H3>กลุ่มของผู้ใช้</H3>{user.length ? user.map((g) => row(g, 'var(--acc)')) : <p className="dim" style={{ fontSize: 13, margin: 0 }}>ยังไม่มี</p>}</div>
      <div><H3>กลุ่มอัตโนมัติ (ตามชนิด ทิศ ชั้น หน้าตัด)</H3>{auto.map((g) => row(g, 'var(--dim)'))}</div>
      <p className="dim" style={{ fontSize: 12.5, margin: 0 }}>คลิกกลุ่มเพื่อเลือกทุกชิ้นในกลุ่ม แล้วสั่งแก้ไขพร้อมกันได้</p>
    </>
  );
}

export function AnalysisPanel({ a, model, result, warnings, runDim, units = 'kN', onShape }: { a: AnalysisResult; model: Model; result: LoadResult; warnings: string[]; runDim: '3D' | 'XY'; units?: UnitSys; onShape?: (label: string, shape: Float64Array, animate: boolean) => void }) {
  const U = UNIT_SYS[units];
  const lat = ['EX', 'EY', 'WX', 'WY'].filter((k) => a.cases[k]);
  const [dc, setDc] = useState(lat[0] ?? '');
  return (
    <>
      <div style={grid2}>
        {[
          ['โหมดรัน', runDim === '3D' ? '3D เต็มอาคาร' : 'XY พื้นชั้นเดียว'],
          ['สมการ', String(a.stats.equations)],
          ['เวลา', `${fmt(a.stats.ms, 1)} ms`],
          ['Solver', a.stats.solver === 'sparse-supernodal-cholesky' ? `Sparse Cholesky LLᵀ · AMD · ${a.stats.numericBackend ?? 'JavaScript'} · ${a.stats.supernodes ?? 0} supernodes` : 'Cholesky'],
        ].map(([k, v]) => <div key={k} style={{ padding: 10, borderRadius: 10, background: 'var(--bg2)', border: '1px solid var(--line)' }}><div className="dim" style={{ fontSize: 12 }}>{k}</div><div className="num" style={{ fontSize: 14 }}>{v}</div></div>)}
      </div>
      {[...warnings, ...a.stats.warnings].length > 0 && (
        <div style={{ padding: 10, borderRadius: 10, border: '1px solid color-mix(in srgb, var(--warn) 40%, transparent)', background: 'color-mix(in srgb, var(--warn) 7%, var(--panel-solid))', fontSize: 13 }}>
          {[...warnings, ...a.stats.warnings].map((w) => <div key={w}>{w}</div>)}
        </div>
      )}
      <div>
        <H3>ผลรวมแรงปฏิกิริยา · {result.id}</H3>
        <table className="table"><tbody>
          {['ΣFX', 'ΣFY', 'ΣFZ'].map((k, i) => <tr key={k}><td className="mute">{k}</td><td className="r num">{fmt(Object.values(result.reactions).reduce((s, r) => s + r[i], 0) * U.f, U.d)} {U.F}</td></tr>)}
        </tbody></table>
      </div>
      {runDim === '3D' && lat.length > 0 && (
        <div>
          <H3>Story drift</H3>
          <div className="seg" style={{ marginBottom: 6 }}>{lat.map((k) => <button key={k} aria-pressed={dc === k} onClick={() => setDc(k)}>{k}</button>)}</div>
          <table className="table">
            <thead><tr><th>ชั้น</th><th className="r">ΔX mm</th><th className="r">ΔY mm</th><th className="r">Δ/h</th></tr></thead>
            <tbody>{storyDrift(model, a.cases[dc]).map((r) => <tr key={r.name}><td>{r.name}</td><td className="r num">{fmt(r.dx * 1000, 2)}</td><td className="r num">{fmt(r.dy * 1000, 2)}</td><td className="r num">{r.ratio > 1e-6 ? `1/${Math.round(1 / r.ratio).toLocaleString()}` : '≈ 0'}</td></tr>)}</tbody>
          </table>
        </div>
      )}
      {a.cases.EX && model.meta?.stories && runDim === '3D' && <p className="dim" style={{ fontSize: 12.5, margin: 0 }}>{model.diaphragms?.length ? `rigid diaphragm ${model.diaphragms.length} ชั้น` : 'ไม่มี diaphragm · drift เฉลี่ยทุก node ในชั้น'}</p>}
      {a.modal && <div>
        <H3>Modal · คาบและสัดส่วนมวลร่วม</H3>
        <table className="table"><thead><tr><th>Mode</th><th className="r">T (s)</th><th className="r">UX %</th><th className="r">UY %</th><th className="r">UZ %</th></tr></thead><tbody>
          {a.modal.modes.map((mode) => <tr key={mode.mode} style={{ cursor: onShape ? 'pointer' : undefined }} onClick={() => onShape?.(`Mode ${mode.mode} · T ${fmt(mode.period, 3)} s`, mode.shape, true)}>
            <td>{mode.mode}{!mode.converged && ' *'}</td><td className="r num">{fmt(mode.period, 4)}</td><td className="r num">{fmt(mode.effectiveMassRatio[0] * 100, 1)}</td><td className="r num">{fmt(mode.effectiveMassRatio[1] * 100, 1)}</td><td className="r num">{fmt(mode.effectiveMassRatio[2] * 100, 1)}</td>
          </tr>)}
        </tbody></table>
        <p className="dim" style={{ margin: 0 }}>คลิก mode เพื่อแสดงรูปโหมดแบบ animation · ลู่เข้า {a.modal.converged}/{a.modal.modes.length} modes</p>
      </div>}
      {a.spectrum && <div>
        <H3>Response Spectrum · {a.spectrum.method}</H3>
        <table className="table"><thead><tr><th>ทิศ</th><th className="r">V ก่อน scale</th><th className="r">Scale</th><th className="r">V ใช้</th></tr></thead><tbody>
          {(['X', 'Y'] as const).map((axis) => { const value = a.spectrum!.directions[axis]; return <tr key={axis} style={{ cursor: onShape ? 'pointer' : undefined }} onClick={() => onShape?.(`Response Spectrum ${axis} · ${a.spectrum!.method}`, value.displacement, false)}><td>{axis}</td><td className="r num">{fmt(value.baseShearRaw, 2)}</td><td className="r num">{fmt(value.scale, 3)}</td><td className="r num">{fmt(value.baseShear, 2)}</td></tr>; })}
        </tbody></table>
        <p className="dim" style={{ margin: 0 }}>คลิกทิศเพื่อแสดง displacement envelope · scale เทียบ base shear วิธีแรงสถิตเทียบเท่า</p>
      </div>}
      {a.pDelta && <div><H3>P-Delta · {a.pDelta.case}</H3><p style={{ margin: 0 }}>{a.pDelta.converged ? 'ลู่เข้า' : 'ยังไม่ลู่เข้า'}ใน {a.pDelta.iterations} iterations · Δu/u = <span className="num">{a.pDelta.relativeChange.toExponential(2)}</span></p>{onShape && <button className="btn" onClick={() => onShape(`P-Delta · ${a.pDelta!.case}`, a.pDelta!.result.disp, false)}>แสดงรูปเสียรูป P-Delta</button>}</div>}
    </>
  );
}

type DTab = 'beam' | 'column' | 'slab' | 'footing' | 'marks';
const designStatus: Record<Status, { label: string; order: number }> = {
  ok: { label: 'ผ่าน', order: 2 }, warn: { label: 'ตรวจเพิ่ม', order: 1 }, fail: { label: 'ไม่ผ่าน', order: 0 },
};
type DesignRow = { id: string; title: string; status: Status; ratio?: number; detail: string; notes: string[]; members?: string[] };

export function DesignPanel({ ds, names, onPick, onReport }: {
  ds: DesignSummary; names: Model['members']; onPick: (ids: string[]) => void; onReport: () => void;
}) {
  const [tab, setTab] = useState<DTab>('beam');
  const [status, setStatus] = useState<Status | 'all'>('all');
  const [query, setQuery] = useState('');
  const memberNames = useMemo(() => new Map(names.map((member) => [member.id, member.name || member.id])), [names]);
  const all = [...ds.beams, ...ds.columns, ...ds.slabs, ...ds.footings];
  const maxRatio = Math.max(0, ...[...ds.beams, ...ds.columns].map((item) => item.ratio).filter(Number.isFinite));
  const tabs: { id: DTab; label: string; count: number }[] = [
    { id: 'beam', label: 'คาน', count: ds.beams.length }, { id: 'column', label: 'เสา', count: ds.columns.length },
    { id: 'slab', label: 'พื้น', count: ds.slabs.length }, { id: 'footing', label: 'ฐาน', count: ds.footings.length },
    { id: 'marks', label: 'กลุ่ม', count: ds.groups.length },
  ];
  const lists: Record<DTab, DesignRow[]> = {
    beam: ds.beams.map((beam) => ({ ...beam, title: memberNames.get(beam.id) ?? beam.id, members: [beam.id],
      detail: `${beam.b} × ${beam.h} mm · บน i ${beam.barsTopI.label} / j ${beam.barsTopJ.label} · ล่าง ${beam.barsBot.label} · ${beam.stirrup} @ ${beam.s} mm` })),
    column: ds.columns.map((column) => ({ ...column, title: memberNames.get(column.id) ?? column.id, members: [column.id],
      detail: `${column.b} × ${column.h} mm · ${column.bars.label} · ${column.tie} @ ${column.s} mm · ${column.governing}` })),
    slab: ds.slabs.map((slab) => ({ ...slab, title: slab.id, ratio: slab.oneWayShear && slab.oneWayShear.Vu / slab.oneWayShear.phiVc,
      detail: slab.pt ? `PT ${slab.pt.strips.length} strips · balance ${fmt(slab.pt.balancedLoad.total)} kN/m² (${fmt(slab.pt.balancedLoad.deadLoadPercent)}% DL) · long-term deflection ${fmt(slab.pt.deflection.longTerm * 1000)} / ${fmt(slab.pt.deflection.limit * 1000)} mm`
        : `หนา ${fmt(slab.t * 1000, 0)} mm · ${slab.loadCombo ?? ''} ${fmt(slab.wu)} kN/m² · ${slab.short.bars}${slab.oneWayShear ? ` · Vu/φVc ${fmt(slab.oneWayShear.Vu, 1)}/${fmt(slab.oneWayShear.phiVc, 1)} kN/m` : ''}` })),
    footing: ds.footings.map((footing) => ({ ...footing, id: footing.node, title: footing.node,
      detail: `${fmt(footing.B)} × ${fmt(footing.B)} m · หนา ${fmt(footing.h)} m · ${footing.bars}` })),
    marks: ds.groups.flatMap((group) => {
      const item = group.beam ?? group.column;
      return item ? [{ ...item, id: group.name, title: group.name, members: group.members,
        detail: `${group.members.length} ชิ้น · หน้าตัด ${item.b} × ${item.h} mm` }] : [];
    }),
  };
  const search = query.trim().toLocaleLowerCase();
  const rows = lists[tab].filter((row) => (status === 'all' || row.status === status) && `${row.title} ${row.id}`.toLocaleLowerCase().includes(search))
    .sort((a, b) => designStatus[a.status].order - designStatus[b.status].order || (b.ratio ?? 0) - (a.ratio ?? 0));
  return <>
    <div className="design-review__overview">
      <h2>ผลตรวจออกแบบ</h2>
      <p>{CONCRETE_DESIGN_CODES[ds.code]}</p>
      <div className="design-review__totals">
        {(Object.keys(designStatus) as Status[]).map((key) => <button className={`review-metric review-metric--${key}`} key={key} type="button"
          aria-pressed={status === key} onClick={() => setStatus(status === key ? 'all' : key)}>
          <strong>{all.filter((item) => item.status === key).length}</strong><span>{designStatus[key].label}</span>
        </button>)}
      </div>
      <p>อัตราส่วนสูงสุดคาน–เสา <strong>{maxRatio ? ratioText(maxRatio) : '—'}</strong></p>
      <button className="btn btn-primary" onClick={onReport}>เปิดรายการคำนวณ A4</button>
    </div>
    <div className="seg" role="group" aria-label="ชนิดชิ้นส่วนออกแบบ">
      {tabs.map((item) => <button key={item.id} aria-pressed={tab === item.id} onClick={() => setTab(item.id)}>{item.label} {item.count}</button>)}
    </div>
    <input className="input" aria-label="ค้นหาชิ้นส่วนออกแบบ" placeholder="ค้นหาชื่อหรือเบอร์ชิ้นส่วน" value={query} onChange={(event) => setQuery(event.target.value)} />
    {status !== 'all' && <button className="chip" onClick={() => setStatus('all')}>ล้างตัวกรอง · {designStatus[status].label}</button>}
    {rows.length === 0 && <p className="mute">ไม่มีชิ้นส่วนตามตัวกรองนี้</p>}
    <div className="design-review__list">
      {rows.map((row) => <article key={row.id} className={`review-row review-row--${row.status}`}>
        <div className="review-row__title">
          {row.members?.length ? <button className="review-row__member" onClick={() => onPick(row.members!)}>{row.title}</button> : <strong>{row.title}</strong>}
          <span className="review-row__status">{designStatus[row.status].label}</span>
        </div>
        <div className="mute">{row.detail}</div>
        {row.ratio !== undefined && <div className="review-row__ratio">
          <span>Demand / Capacity</span><meter min={0} max={Math.max(1, Number.isFinite(row.ratio) ? row.ratio : 1)} value={Number.isFinite(row.ratio) ? row.ratio : 1} />
          <strong className="num">{ratioText(row.ratio)}</strong>
        </div>}
        {!!row.notes.length && row.status !== 'ok' && <p className="review-row__note">{row.notes[0]}</p>}
      </article>)}
    </div>
  </>;
}

export function BenchPanel() {
  return (
    <>
      <p className="mute" style={{ fontSize: 13.5, margin: 0 }}>รัน solver ใหม่ทุกครั้งที่เปิดแผงนี้ เทียบกับผลเฉลยทฤษฎี เกณฑ์ผ่านแสดงแยกตามกรณี</p>
      <p className="mute" style={{ fontSize: 12.5, margin: 0 }}><a href="./verification-manual.pdf" target="_blank" rel="noreferrer">เปิด Verification Manual (PDF)</a> · ผล SAP2000 / ETABS / midas / SAFE: รอผลจากโปรแกรมจริง</p>
      {benchmarks.map((b) => {
        const items = b.run();
        const tolerance = b.tolerance ?? 1e-4;
        const ok = items.every((i) => relErr(i.computed, i.expected) <= tolerance);
        return (
          <div key={b.id} style={{ padding: 12, borderRadius: 12, border: '1px solid var(--line)', background: 'var(--bg2)', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
              <span style={{ fontWeight: 600, fontSize: 14 }}>{b.title}</span>
              <span className={`chip ${ok ? 'ok' : 'bad'}`}><span className="dot" />{ok ? 'ผ่าน' : 'ไม่ผ่าน'}</span>
            </div>
            <span className="dim" style={{ fontSize: 12.5 }}>{b.detail} · {b.reference} · เกณฑ์ {fmt(tolerance * 100, 4)}%</span>
            {b.external && <span className="dim" style={{ fontSize: 12.5 }}>เทียบ {b.external.programs.join(' / ')}: <strong>pending — awaiting results from the real programs</strong></span>}
            <table className="table">
              <thead><tr><th>รายการ</th><th className="r">ทฤษฎี</th><th className="r">โปรแกรม</th><th className="r">ต่าง</th></tr></thead>
              <tbody>{items.map((i) => <tr key={i.label}><td>{i.label}</td><td className="r num">{fmt(i.expected, 3)}</td><td className="r num">{fmt(i.computed, 3)}</td><td className="r num">{fmt(relErr(i.computed, i.expected) * 100, 4)}%</td></tr>)}</tbody>
            </table>
          </div>
        );
      })}
    </>
  );
}

const MODULES: [string, string, string, string][] = [
  ['section', 'RC Section', 'P-M ของเสา, เหล็กเสริมคาน', 'ใช้ได้ในแผงออกแบบ'],
  ['stair', 'Stair', 'ถ่ายแรงบันไดลงคาน', 'ใช้ได้ในแถบแก้ไข'],
  ['pile', 'Pile Group', 'แรงต่อต้น, เข็มเยื้องศูนย์', 'P2'],
  ['detail', 'Concrete Detail', 'Strut-and-Tie: pile cap, คานลึก', 'P3'],
  ['wind', 'Wind Engine', 'แรงออกแบบตาม มยผ./ASCE + CFD cross-check', '0.10'],
  ['connection', 'Steel Connection', 'จุดต่อเหล็กด้วย FEM', 'P4'],
  ['prestress', 'Prestress', 'PT slab, คานอัดแรง', 'P4'],
];

export function ModulesPanel() {
  return (
    <>
      <p className="mute" style={{ fontSize: 13.5, margin: 0 }}>รับแรงจากโมเดลไปตรวจรายละเอียดเฉพาะจุด</p>
      {MODULES.map(([id, n, d, ph]) => (
        <div key={id} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: 10, borderRadius: 12, border: '1px solid var(--line)', background: 'var(--bg2)' }}>
          <Glyph name={id} color="var(--design)" size={40} />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}><span style={{ fontWeight: 600, fontSize: 14 }}>{n}</span><span className="dim" style={{ fontSize: 12.5 }}>{d}</span></div>
          <span className={`chip ${ph.startsWith('P') ? '' : 'ok'}`}>{ph}</span>
        </div>
      ))}
    </>
  );
}
