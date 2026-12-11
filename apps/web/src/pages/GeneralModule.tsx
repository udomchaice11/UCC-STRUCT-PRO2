import { useMemo, useState } from 'react';
import { analyze, defaultGeneralStructure, designSteelMembers, generateGeneralStructure, type GeneralStructureInput, type GeneralStructurePreset } from '@udomstr/solver';
import { ArrowLeft, Play } from 'lucide-react';
import { NumField, SelectField } from '../components/Fields';
import Viewport, { type Display } from '../components/Viewport';

const presets: { v: GeneralStructurePreset; l: string }[] = [
  { v: 'pratt-truss', l: 'Pratt truss' }, { v: 'howe-truss', l: 'Howe truss' }, { v: 'warren-truss', l: 'Warren truss' },
  { v: 'gable-roof', l: 'Gable roof frames' }, { v: 'sign-frame', l: 'Sign frame' }, { v: 'space-frame', l: 'Space frame' },
];

/** SAP-style starter module: free frame solver, the same load/result pipeline, and reusable presets. */
export default function GeneralModule({ onBack }: { onBack: () => void }) {
  const [input, setInput] = useState<GeneralStructureInput>(defaultGeneralStructure);
  const [run, setRun] = useState(0);
  const [display, setDisplay] = useState<Display>('none');
  const model = useMemo(() => generateGeneralStructure(input), [input]);
  const result = useMemo(() => run ? analyze(model) : null, [model, run]);
  const shown = result?.combos.U3 ?? result?.combos.U2 ?? result?.cases.DL ?? null;
  const steel = useMemo(() => result ? designSteelMembers(model, result) : [], [model, result]);
  const set = <K extends keyof GeneralStructureInput>(key: K, value: GeneralStructureInput[K]) => setInput((current) => ({ ...current, [key]: value }));
  return <main style={{ minHeight: '100vh', display: 'grid', gridTemplateRows: 'auto 1fr', background: 'var(--bg)' }}>
    <header style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '10px 14px', borderBottom: '1px solid var(--line)', background: 'var(--panel-solid)' }}>
      <button className="btn" onClick={onBack}><ArrowLeft size={16} />กลับ</button><strong>UCC STRUCT · General / SAP-style</strong>
      <span className="chip ok">solver เดียวกับโหมดอาคาร</span><span style={{ flex: 1 }} />
      <select className="tb-select" value={display} onChange={(e) => setDisplay(e.target.value as Display)} disabled={!result}>
        <option value="none">โมเดล</option><option value="deformed">Deformed · สีตามขนาด</option><option value="N">Axial N</option><option value="V2">Shear V2</option><option value="M3">Moment M3</option><option value="T">Torsion T</option>
      </select>
      <button className="btn btn-primary" onClick={() => { setRun((value) => value + 1); setDisplay('deformed'); }}><Play size={16} />Run</button>
    </header>
    <section style={{ display: 'grid', gridTemplateColumns: 'minmax(280px,360px) 1fr', minHeight: 0 }}>
      <aside style={{ padding: 16, borderRight: '1px solid var(--line)', overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <SelectField<GeneralStructurePreset> label="Template" value={input.preset} onChange={(value) => set('preset', value)} options={presets} />
        <label className="field">ชื่อโมเดล<input className="input" value={input.name} onChange={(event) => set('name', event.target.value)} /></label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <NumField label="Span" unit="m" value={input.span} min={1} max={200} onChange={(value) => set('span', value)} />
          <NumField label="Height" unit="m" value={input.height} min={0.5} max={100} onChange={(value) => set('height', value)} />
          <NumField label="Bays" value={input.bays} min={2} max={40} onChange={(value) => set('bays', Math.round(value))} />
          <NumField label="Frames" value={input.frames ?? 1} min={1} max={20} onChange={(value) => set('frames', Math.round(value))} />
          <NumField label="Frame spacing" unit="m" value={input.frameSpacing ?? 4} min={0.5} max={20} onChange={(value) => set('frameSpacing', value)} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
          <NumField label="DL" value={input.deadLoad ?? 0} min={0} max={50} onChange={(value) => set('deadLoad', value)} />
          <NumField label="LL" value={input.liveLoad ?? 0} min={0} max={50} onChange={(value) => set('liveLoad', value)} />
          <NumField label="Wind" value={input.windLoad ?? 0} min={0} max={50} onChange={(value) => set('windLoad', value)} />
        </div>
        <table className="table"><tbody><tr><td>Nodes</td><td className="r num">{model.nodes.length}</td></tr><tr><td>Members</td><td className="r num">{model.members.length}</td></tr><tr><td>Cases / combos</td><td className="r num">{model.cases.length} / {model.combos.length}</td></tr>{result && <><tr><td>Equations</td><td className="r num">{result.stats.equations}</td></tr><tr><td>Solver</td><td className="r">{result.stats.solver ?? 'skyline'}</td></tr></>}</tbody></table>
        {result && <table className="table"><thead><tr><th>AISC 360-22</th><th className="r">D/C</th><th>สถานะ</th></tr></thead><tbody>{steel.map((item) => <tr key={item.id}><td>{item.id}</td><td className="r num">{Number.isFinite(item.governingRatio) ? item.governingRatio.toFixed(3) : '—'}</td><td className={item.status === 'ok' ? 'ok' : item.status === 'fail' ? 'err' : 'warn'}>{item.status}</td></tr>)}</tbody></table>}
        <p className="warn" style={{ margin: 0 }}>AISC 360-22 ตรวจ axial buckling/tension แล้ว; flexure, shear, LTB และ local slenderness จะขึ้น blocked จนกรอก Z, Aw, unbraced length และรายละเอียดหน้าตัดจริง จุดต่อยังต้องออกแบบจาก bolt/weld/plate ของโครงการ</p>
      </aside>
      <div style={{ position: 'relative', minWidth: 0 }}><Viewport model={model} result={shown} display={display} opts={{ extrude: false, shrink: false, grid: true, stories: false, axes: true, slabs: false, memberLabels: true, slabLoadPaths: false, forceValues: true }} /></div>
    </section>
  </main>;
}
