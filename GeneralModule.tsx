import { useEffect, useMemo, useState } from 'react';
import {
  analyze, defaultGeneralStructure, designBasePlate, designCellularBeam, designSteelConnection, designSteelMembers, generateGeneralStructure,
  type BasePlateInput, type ConnectionKind, type GeneralStructureInput, type GeneralStructurePreset, type SteelConnectionInput,
} from '@udomstr/solver';
import { ArrowLeft, Play } from 'lucide-react';
import { NumField, SelectField } from '../components/Fields';
import Inspector from '../components/Inspector';
import ResultsDock, { type DisplacementAxis, type ResultLayer, type ResultSource } from '../components/ResultsDock';
import Viewport, { type Display, type LabelDensity, type ReactionView } from '../components/Viewport';

const presets: { v: GeneralStructurePreset; l: string }[] = [
  { v: 'portal-frame', l: 'Portal frame' }, { v: 'tapered-portal', l: 'Tapered portal frame' }, { v: 'peb', l: 'PEB multi-frame' }, { v: 'cellular-beam', l: 'Cellular beam frame' },
  { v: 'pratt-truss', l: 'Pratt truss' }, { v: 'howe-truss', l: 'Howe truss' }, { v: 'warren-truss', l: 'Warren truss' },
  { v: 'gable-roof', l: 'Gable roof truss' }, { v: 'sign-frame', l: 'Sign frame' }, { v: 'space-frame', l: 'Space frame' },
];
const box = { padding: 10, border: '1px solid var(--line)', borderRadius: 10, background: 'var(--bg2)', display: 'flex', flexDirection: 'column', gap: 8 } as const;

/** SAP-style starter module: free frame solver, the same load/result pipeline, presets and data-gated steel design tools. */
export default function GeneralModule({ onBack }: { onBack: () => void }) {
  const [input, setInput] = useState<GeneralStructureInput>(defaultGeneralStructure);
  const [run, setRun] = useState(0);
  const [display, setDisplay] = useState<Display>('none');
  const [layer, setLayer] = useState<ResultLayer>('model');
  const [source, setSource] = useState<ResultSource>('combo');
  const [resultId, setResultId] = useState('U3');
  const [axis, setAxis] = useState<DisplacementAxis>();
  const [scale, setScale] = useState(1);
  const [showValues, setShowValues] = useState(true);
  const [labelDensity, setLabelDensity] = useState<LabelDensity>('auto');
  const [reactionView, setReactionView] = useState<ReactionView>({ component: 2, mode: 'color' });
  const [selected, setSelected] = useState<string[]>([]);
  const [pickedStation, setPickedStation] = useState<{ member: string; s: number } | null>(null);
  const [selectedNodes, setSelectedNodes] = useState<string[]>([]);
  const [cellVu, setCellVu] = useState(0);
  const [base, setBase] = useState<BasePlateInput>({ id: 'BP1', Pu: 800, Mx: 0, My: 0, Vu: 0, plateB: 0.45, plateN: 0.45, plateThickness: 0.025, columnB: 0.20, columnN: 0.20, fc: 24, Fy: 245 });
  const [conn, setConn] = useState<SteelConnectionInput>({ id: 'CONN1', kind: 'bearing-bolt-shear', demand: 100, boltCount: 4, boltDiameter: 20, boltShearPlanes: 1 });
  const model = useMemo(() => generateGeneralStructure(input), [input]);
  const result = useMemo(() => run ? analyze(model) : null, [model, run]);
  const resultSource: ResultSource = !model.combos.length ? 'case' : !model.cases.length ? 'combo' : source;
  const resultOptions = resultSource === 'case' ? model.cases : model.combos;
  const shownId = resultOptions.find((item) => item.id === resultId)?.id ?? resultOptions[0]?.id ?? '';
  const shown = (resultSource === 'case' ? result?.cases[shownId] : result?.combos[shownId]) ?? null;
  const steel = useMemo(() => result ? designSteelMembers(model, result) : [], [model, result]);
  const baseResult = useMemo(() => { try { return designBasePlate(base); } catch { return null; } }, [base]);
  const connectionResult = useMemo(() => designSteelConnection(conn), [conn]);
  const cellularResult = useMemo(() => {
    if (input.preset !== 'cellular-beam') return null;
    try { return designCellularBeam({ id: 'CELLULAR-1', section: model.sections.find((s) => s.id === 'CHORD')!, openingDiameter: input.cellularOpeningDiameter ?? 0, openingSpacing: input.cellularOpeningSpacing ?? 0, Vu: cellVu }, input.section?.Fy ?? 245); } catch { return null; }
  }, [cellVu, input, model]);
  const set = <K extends keyof GeneralStructureInput>(key: K, value: GeneralStructureInput[K]) => setInput((current) => ({ ...current, [key]: value }));
  const setSec = <K extends keyof NonNullable<GeneralStructureInput['section']>>(key: K, value: NonNullable<GeneralStructureInput['section']>[K]) => setInput((current) => ({ ...current, section: { ...current.section!, [key]: value } }));
  const setBp = <K extends keyof BasePlateInput>(key: K, value: BasePlateInput[K]) => setBase((current) => ({ ...current, [key]: value }));
  const setCn = <K extends keyof SteelConnectionInput>(key: K, value: SteelConnectionInput[K]) => setConn((current) => ({ ...current, [key]: value }));
  const chooseLayer = (next: ResultLayer) => {
    setLayer(next);
    setAxis(undefined);
    setDisplay(next === 'force' ? 'M3' : next === 'movement' ? 'beam-deflection' : 'none');
  };
  const pickMember = (id: string | null, additive: boolean, station?: number) => {
    if (!id) { if (!additive) { setSelected([]); setSelectedNodes([]); setPickedStation(null); } return; }
    setPickedStation(station == null ? null : { member: id, s: station });
    if (!additive) setSelectedNodes([]);
    setSelected((current) => additive ? (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]) : [id]);
  };
  const pickNode = (id: string, additive: boolean) => {
    setPickedStation(null);
    if (!additive) setSelected([]);
    setSelectedNodes((current) => additive ? (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]) : [id]);
  };
  useEffect(() => {
    const members = new Set(model.members.map((member) => member.id));
    const nodes = new Set(model.nodes.map((node) => node.id));
    setSelected((current) => current.filter((id) => members.has(id)));
    setSelectedNodes((current) => current.filter((id) => nodes.has(id)));
  }, [model]);
  const portal = ['portal-frame', 'tapered-portal', 'peb'].includes(input.preset);
  return <main style={{ minHeight: '100vh', display: 'grid', gridTemplateRows: 'auto auto minmax(0, 1fr)', background: 'var(--bg)' }}>
    <header style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '10px 14px', borderBottom: '1px solid var(--line)', background: 'var(--panel-solid)' }}>
      <button className="btn" onClick={onBack}><ArrowLeft size={16} />กลับ</button><strong>UCC STRUCT · General / SAP-style</strong>
      <span className="chip ok">solver เดียวกับโหมดอาคาร</span><span style={{ flex: 1 }} />
      <select className="tb-select" value={display} onChange={(e) => {
        const next = e.target.value as Display;
        setDisplay(next);
        setAxis(undefined);
        setLayer(next === 'none' ? 'model' : next === 'deformed' || next === 'beam-deflection' ? 'movement' : 'force');
      }} disabled={!result}>
        <option value="none">โมเดล</option><option value="deformed">Deformed · สีตามขนาด</option><option value="N">Axial N</option><option value="V2">Shear V2</option><option value="M3">Moment M3</option><option value="T">Torsion T</option>
      </select>
      <button className="btn btn-primary" onClick={() => { setRun((value) => value + 1); setLayer('movement'); setAxis(undefined); setDisplay('deformed'); }}><Play size={16} />Run</button>
    </header>
    <ResultsDock model={model} ready={!!result} layer={layer} display={display} axis={axis} source={resultSource} resultId={shownId}
      result={shown} scale={scale} showValues={showValues} labelDensity={labelDensity} reactionView={reactionView}
      onLayer={chooseLayer} onDisplay={(next) => { setLayer('force'); setAxis(undefined); setDisplay(next); }}
      onAxis={(next) => { setLayer('movement'); setAxis(next === 'beam' || next == null ? undefined : next); setDisplay(next === 'beam' ? 'beam-deflection' : next ? 'none' : 'deformed'); }}
      onSource={(next) => { setSource(next); setResultId((next === 'case' ? model.cases : model.combos)[0]?.id ?? ''); }}
      onResult={setResultId} onScale={setScale} onValues={() => setShowValues((value) => !value)} onLabelDensity={setLabelDensity} onReactionView={setReactionView} />
    <section style={{ display: 'grid', gridTemplateColumns: 'minmax(330px,430px) 1fr', minHeight: 0 }}>
      <aside style={{ padding: 16, borderRight: '1px solid var(--line)', overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <SelectField<GeneralStructurePreset> label="Template" value={input.preset} onChange={(value) => set('preset', value)} options={presets} />
        <label className="field">ชื่อโมเดล<input className="input" value={input.name} onChange={(event) => set('name', event.target.value)} /></label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <NumField label="Span" unit="m" value={input.span} min={1} max={200} onChange={(value) => set('span', value)} />
          <NumField label={portal ? 'Eave height' : 'Height'} unit="m" value={input.height} min={0.5} max={100} onChange={(value) => set('height', value)} />
          <NumField label="Bays" value={input.bays} min={2} max={40} onChange={(value) => set('bays', Math.round(value))} />
          <NumField label="Frames" value={input.frames ?? 1} min={1} max={20} onChange={(value) => set('frames', Math.round(value))} />
          <NumField label="Frame spacing" unit="m" value={input.frameSpacing ?? 4} min={0.5} max={20} onChange={(value) => set('frameSpacing', value)} />
          {portal && <NumField label="Roof rise" unit="m" value={input.roofRise ?? 0} min={0} max={30} onChange={(value) => set('roofRise', value)} />}
          {(input.preset === 'tapered-portal' || input.preset === 'peb') && <><NumField label="Taper max depth" unit="m" value={input.taperEndDepth ?? 0.8} min={0.1} max={5} onChange={(value) => set('taperEndDepth', value)} /><NumField label="Taper segments" value={input.taperSegments ?? 4} min={2} max={12} onChange={(value) => set('taperSegments', Math.round(value))} /></>}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
          <NumField label="DL" value={input.deadLoad ?? 0} min={0} max={50} onChange={(value) => set('deadLoad', value)} />
          <NumField label="LL" value={input.liveLoad ?? 0} min={0} max={50} onChange={(value) => set('liveLoad', value)} />
          <NumField label="Wind" value={input.windLoad ?? 0} min={0} max={50} onChange={(value) => set('windLoad', value)} />
        </div>

        <div style={box}>
          <strong>Section Designer · Built-up I</strong>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <NumField label="Overall depth" unit="m" value={input.section!.depth} min={0.1} max={5} onChange={(v) => setSec('depth', v)} />
            <NumField label="Web thickness" unit="m" value={input.section!.webThickness} min={0.003} max={0.2} onChange={(v) => setSec('webThickness', v)} />
            <NumField label="Flange width" unit="m" value={input.section!.topFlangeWidth} min={0.05} max={2} onChange={(v) => { setSec('topFlangeWidth', v); setSec('bottomFlangeWidth', v); }} />
            <NumField label="Flange thickness" unit="m" value={input.section!.topFlangeThickness} min={0.004} max={0.2} onChange={(v) => { setSec('topFlangeThickness', v); setSec('bottomFlangeThickness', v); }} />
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <label><input type="checkbox" checked={input.section!.compactnessConfirmed === true} onChange={(e) => setSec('compactnessConfirmed', e.target.checked)} /> compactness checked</label>
            <label><input type="checkbox" checked={input.section!.ltbConfirmed === true} onChange={(e) => setSec('ltbConfirmed', e.target.checked)} /> LTB checked</label>
            <label><input type="checkbox" checked={input.section!.webNonSlenderConfirmed === true} onChange={(e) => setSec('webNonSlenderConfirmed', e.target.checked)} /> web checked</label>
          </div>
          <p className="dim" style={{ margin: 0 }}>คำนวณ A, I22/I33, J, S, Z และ Aw จากแผ่น; การติ๊กเป็นการยืนยันโดยผู้ออกแบบ ไม่ใช่การรับรองอัตโนมัติ</p>
        </div>

        {input.preset === 'cellular-beam' && <div style={box}>
          <strong>Cellular beam · AISC DG31 data gate</strong>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}><NumField label="Opening diameter" unit="m" value={input.cellularOpeningDiameter ?? 0} min={0.05} max={4} onChange={(v) => set('cellularOpeningDiameter', v)} /><NumField label="Opening spacing" unit="m" value={input.cellularOpeningSpacing ?? 0} min={0.05} max={8} onChange={(v) => set('cellularOpeningSpacing', v)} /><NumField label="Vu at opening" unit="kN" value={cellVu} min={0} max={1e6} onChange={setCellVu} /></div>
          {cellularResult && <p className={cellularResult.status === 'ok' ? 'ok' : cellularResult.status === 'fail' ? 'err' : 'warn'} style={{ margin: 0 }}>Shear D/C {cellularResult.shearRatio?.toFixed(3) ?? '—'} · {cellularResult.status}. Web-post buckling และ Vierendeel ต้องกรอกกำลังจากวิธีที่ตรวจสอบแล้วใน API.</p>}
        </div>}

        <table className="table"><tbody><tr><td>Nodes</td><td className="r num">{model.nodes.length}</td></tr><tr><td>Members</td><td className="r num">{model.members.length}</td></tr><tr><td>Sections</td><td className="r num">{model.sections.length}</td></tr><tr><td>Cases / combos</td><td className="r num">{model.cases.length} / {model.combos.length}</td></tr>{result && <><tr><td>Equations</td><td className="r num">{result.stats.equations}</td></tr><tr><td>Solver</td><td className="r">{result.stats.solver ?? 'skyline'}</td></tr></>}</tbody></table>
        {result && <table className="table"><thead><tr><th>AISC 360-22</th><th className="r">D/C</th><th>สถานะ</th></tr></thead><tbody>{steel.map((item) => <tr key={item.id}><td>{item.id}</td><td className="r num">{Number.isFinite(item.governingRatio) ? item.governingRatio.toFixed(3) : '—'}</td><td className={item.status === 'ok' ? 'ok' : item.status === 'fail' ? 'err' : 'warn'}>{item.status}</td></tr>)}</tbody></table>}

        <div style={box}>
          <strong>Base plate · bearing / plate / anchor gate</strong>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <NumField label="Pu" unit="kN" value={base.Pu} min={-1e6} max={1e6} onChange={(v) => setBp('Pu', v)} /><NumField label="Vu" unit="kN" value={base.Vu ?? 0} min={0} max={1e6} onChange={(v) => setBp('Vu', v)} />
            <NumField label="Mx" unit="kN·m" value={base.Mx ?? 0} min={-1e6} max={1e6} onChange={(v) => setBp('Mx', v)} /><NumField label="My" unit="kN·m" value={base.My ?? 0} min={-1e6} max={1e6} onChange={(v) => setBp('My', v)} />
            <NumField label="Plate B" unit="m" value={base.plateB} min={0.1} max={5} onChange={(v) => setBp('plateB', v)} /><NumField label="Plate N" unit="m" value={base.plateN} min={0.1} max={5} onChange={(v) => setBp('plateN', v)} /><NumField label="Plate t" unit="m" value={base.plateThickness} min={0.005} max={0.3} onChange={(v) => setBp('plateThickness', v)} /><NumField label="Concrete f'c" unit="MPa" value={base.fc} min={10} max={100} onChange={(v) => setBp('fc', v)} />
            <NumField label="Anchor φTn" unit="kN" value={base.anchorTensionCapacity ?? 0} min={0} max={1e6} onChange={(v) => setBp('anchorTensionCapacity', v || undefined)} /><NumField label="Anchor φVn" unit="kN" value={base.anchorShearCapacity ?? 0} min={0} max={1e6} onChange={(v) => setBp('anchorShearCapacity', v || undefined)} />
          </div>
          {baseResult && <p className={baseResult.status === 'ok' ? 'ok' : baseResult.status === 'fail' ? 'err' : 'warn'} style={{ margin: 0 }}>Bearing {baseResult.bearingRatio.toFixed(3)} · plate {baseResult.plateRatio.toFixed(3)} · qmin {baseResult.qMin.toFixed(1)} kPa · {baseResult.status}</p>}
        </div>

        <div style={box}>
          <strong>Connection strength · AISC Chapter J</strong>
          <SelectField<ConnectionKind> label="ชนิด" value={conn.kind} onChange={(v) => setCn('kind', v)} options={[{ v: 'bearing-bolt-shear', l: 'Bolt shear' }, { v: 'fillet-weld', l: 'Fillet weld' }, { v: 'plate-shear', l: 'Plate shear' }]} />
          <NumField label="Demand" unit="kN" value={conn.demand} min={0} max={1e6} onChange={(v) => setCn('demand', v)} />
          {conn.kind === 'bearing-bolt-shear' && <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}><NumField label="Bolts" value={conn.boltCount ?? 0} min={1} max={100} onChange={(v) => setCn('boltCount', Math.round(v))} /><NumField label="Diameter" unit="mm" value={conn.boltDiameter ?? 0} min={5} max={100} onChange={(v) => setCn('boltDiameter', v)} /><NumField label="Shear planes" value={conn.boltShearPlanes ?? 1} min={1} max={4} onChange={(v) => setCn('boltShearPlanes', Math.round(v))} /><NumField label="Fnv" unit="MPa" value={conn.Fnv ?? 0} min={0} max={2000} onChange={(v) => setCn('Fnv', v || undefined)} /></div>}
          {conn.kind === 'fillet-weld' && <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}><NumField label="Weld size" unit="mm" value={conn.weldSize ?? 0} min={1} max={100} onChange={(v) => setCn('weldSize', v)} /><NumField label="Effective length" unit="mm" value={conn.weldLength ?? 0} min={1} max={1e5} onChange={(v) => setCn('weldLength', v)} /><NumField label="FEXX" unit="MPa" value={conn.Fexx ?? 0} min={1} max={2000} onChange={(v) => setCn('Fexx', v)} /></div>}
          {conn.kind === 'plate-shear' && <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}><NumField label="Agv" unit="mm²" value={conn.plateGrossArea ?? 0} min={1} max={1e8} onChange={(v) => setCn('plateGrossArea', v)} /><NumField label="Anv" unit="mm²" value={conn.plateNetArea ?? 0} min={1} max={1e8} onChange={(v) => setCn('plateNetArea', v)} /><NumField label="Fy" unit="MPa" value={conn.plateFy ?? 0} min={1} max={2000} onChange={(v) => setCn('plateFy', v)} /><NumField label="Fu" unit="MPa" value={conn.plateFu ?? 0} min={1} max={2000} onChange={(v) => setCn('plateFu', v)} /></div>}
          <p className={connectionResult.status === 'ok' ? 'ok' : connectionResult.status === 'fail' ? 'err' : 'warn'} style={{ margin: 0 }}>φRn {connectionResult.phiRn?.toFixed(1) ?? '—'} kN · D/C {connectionResult.ratio?.toFixed(3) ?? '—'} · {connectionResult.status}</p>
        </div>
        <p className="warn" style={{ margin: 0 }}>Section Designer ปลด flexure/shear ได้เมื่อกรอก geometry และยืนยัน compactness/LTB/web จริงแล้ว จุดต่อที่ต้องใช้ edge distance, block shear, eccentric group, prying หรือ anchor breakout จะคง blocked จนมีข้อมูลโครงการ</p>
      </aside>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 340px', minWidth: 0, minHeight: 0 }}>
        <div style={{ position: 'relative', minWidth: 0, minHeight: 0 }}><Viewport model={model} result={shown} display={display} scale={scale} selected={selected} selectedNodes={selectedNodes} labelDensity={labelDensity}
          reactionView={layer === 'reaction' ? reactionView : undefined} displacement={display === 'none' ? axis : undefined} onSelect={pickMember} onSelectNode={pickNode}
          opts={{ extrude: false, shrink: false, grid: true, stories: false, axes: true, slabs: false, memberLabels: true, slabLoadPaths: false, forceValues: showValues }} /></div>
        <aside className="sidepanel" aria-label="ผลชิ้นส่วนและจุดต่อ" style={{ width: 340 }}>
          <Inspector model={model} result={shown} design={null} selected={selected} onSelect={setSelected} selectedNodes={selectedNodes} onSelectNodes={setSelectedNodes} station={pickedStation} />
        </aside>
      </div>
    </section>
  </main>;
}
