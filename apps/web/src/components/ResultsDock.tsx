import { useLayoutEffect, useRef } from 'react';
import type { ForceKey, LoadResult, Model } from '@udomstr/solver';
import { REACTION_COMPONENTS, type Display, type LabelDensity, type ReactionView } from './Viewport';
import { fmt } from '../lib/format';
import { UNIT_SYS, type UnitSys } from '../lib/units';

export type ResultLayer = 'model' | 'loads' | 'force' | 'movement' | 'reaction' | 'design';
export type DisplacementAxis = 'X' | 'Y' | 'Z';
export type ResultSource = 'case' | 'combo';
export const resultLayers: { id: ResultLayer; label: string }[] = [
  { id: 'model', label: 'โมเดล' },
  { id: 'loads', label: 'น้ำหนักบรรทุก' },
  { id: 'force', label: 'แรงภายใน' },
  { id: 'movement', label: 'การแอ่นตัว / เคลื่อนตัว' },
  { id: 'reaction', label: 'แรงปฏิกิริยา' },
  { id: 'design', label: 'ผลออกแบบ' },
];
const forces: { id: ForceKey | 'stress' | 'M11' | 'M22' | 'Mmax'; title: string }[] = [
  { id: 'M3', title: 'โมเมนต์ M3' }, { id: 'M2', title: 'โมเมนต์ M2' },
  { id: 'V2', title: 'แรงเฉือน V2' }, { id: 'V3', title: 'แรงเฉือน V3' },
  { id: 'N', title: 'แรงตามแกน N' }, { id: 'T', title: 'แรงบิด T' },
  { id: 'stress', title: 'ความเค้น' },
  { id: 'M11', title: 'Shell contour M11' }, { id: 'M22', title: 'Shell contour M22' }, { id: 'Mmax', title: 'Shell contour Mmax' },
];

export default function ResultsDock({ model, ready, layer, display, axis, source, resultId, result, units = 'kN', scale, showValues, labelDensity, reactionView, playing = false, phase = 1, onLayer, onDisplay, onAxis, onSource, onResult, onScale, onValues, onLabelDensity, onReactionView, onPlaying, onPhase }: {
  model: Model; ready: boolean; layer: ResultLayer; display: Display; axis?: DisplacementAxis; source: ResultSource;
  resultId: string; result?: LoadResult | null; units?: UnitSys; scale: number; showValues: boolean; labelDensity: LabelDensity; reactionView?: ReactionView; playing?: boolean; phase?: number;
  onLayer: (layer: ResultLayer) => void; onDisplay: (display: Display) => void; onAxis: (axis?: DisplacementAxis | 'beam') => void;
  onSource: (source: ResultSource) => void; onResult: (id: string) => void; onScale: (scale: number) => void; onValues: () => void; onLabelDensity: (density: LabelDensity) => void;
  onReactionView?: (view: ReactionView) => void; onPlaying?: (playing: boolean) => void; onPhase?: (phase: number) => void;
}) {
  const options = source === 'case' ? model.cases : model.combos;
  const resultIndex = Math.max(0, options.findIndex((item) => item.id === resultId));
  const stepResult = (delta: number) => {
    if (!options.length) return;
    onResult(options[(resultIndex + delta + options.length) % options.length].id);
  };
  const dockRef = useRef<HTMLElement>(null);
  const U = UNIT_SYS[units];
  useLayoutEffect(() => {
    const dock = dockRef.current;
    const shell = dock?.parentElement;
    if (!dock || !shell) return;
    const update = () => shell.style.setProperty('--workspace-controls-height', `${dock.offsetTop + dock.offsetHeight}px`);
    const observer = new ResizeObserver(update);
    update();
    observer.observe(dock);
    return () => {
      observer.disconnect();
      shell.style.removeProperty('--workspace-controls-height');
    };
  }, []);
  return <section ref={dockRef} className="results-dock" aria-label="แท็บผลวิเคราะห์">
    <div className="results-dock__layers" role="group" aria-label="ประเภทผล">
      {resultLayers.map(({ id, label }) => <button type="button" key={id} aria-pressed={layer === id} disabled={!ready && id !== 'model' && id !== 'loads'} onClick={() => onLayer(id)}>{label}</button>)}
    </div>
    <div className="results-dock__controls">
      {layer === 'loads' ? <span className="mute">เลือก Load Case และคานหรือพื้นในแผงโหลด</span> : !ready ? <span className="mute">กด Run เพื่อเปิดผลวิเคราะห์</span> : <>
        {layer !== 'design' && <div className="results-dock__source" role="group" aria-label="แหล่งผลวิเคราะห์">
          <button type="button" aria-pressed={source === 'case'} disabled={!model.cases.length} onClick={() => onSource('case')}>Load Case</button>
          <button type="button" aria-pressed={source === 'combo'} disabled={!model.combos.length} onClick={() => onSource('combo')}>Load Combination</button>
          <button type="button" aria-label="ผลก่อนหน้า" title="ผลก่อนหน้า" disabled={options.length < 2} onClick={() => stepResult(-1)}>‹</button>
          <select className="tb-select" aria-label={source === 'case' ? 'เลือก Load Case' : 'เลือก Load Combination'} value={resultId} onChange={(event) => onResult(event.target.value)}>
            {options.map((item) => <option key={item.id} value={item.id}>{item.id} · {item.name}</option>)}
          </select>
          <button type="button" aria-label="ผลถัดไป" title="ผลถัดไป" disabled={options.length < 2} onClick={() => stepResult(1)}>›</button>
        </div>}
        {layer === 'force' && <>
          <select className="tb-select" aria-label="ชนิดแรงภายใน" value={display} onChange={(event) => onDisplay(event.target.value as Display)}>
            {forces.map((force) => <option key={force.id} value={force.id}>{force.title}</option>)}
          </select>
          {display !== 'stress' && !['M11', 'M22', 'Mmax'].includes(display) && <label><input type="checkbox" checked={showValues} onChange={onValues} /> ตัวเลขบนชิ้นส่วน</label>}
        </>}
        {layer === 'movement' && <>
          <select className="tb-select" aria-label="ชนิดการเคลื่อนตัว" value={display === 'beam-deflection' ? 'beam' : axis ?? 'shape'} onChange={(event) => onAxis(event.target.value === 'shape' ? undefined : event.target.value as DisplacementAxis | 'beam')}>
            <option value="beam">แอ่นตัวคานเทียบปลาย</option>
            <option value="shape">รูปเสียรูป 3 แกน · สีตามขนาด</option>
            <option value="X">UX · แนว X</option>
            <option value="Y">UY · แนว Y</option>
            <option value="Z">UZ · แอ่นตัวแนวดิ่ง</option>
          </select>
          {display === 'deformed' && <>
            <button type="button" className="btn" aria-pressed={playing} onClick={() => onPlaying?.(!playing)}>{playing ? 'หยุด animation' : 'เล่น animation'}</button>
            <label className="results-dock__scale">Step {Math.round((phase + 1) * 50)}%
              <input type="range" aria-label="deformation step" min={-1} max={1} step={0.02} value={phase} onChange={(event) => { onPlaying?.(false); onPhase?.(Number(event.target.value)); }} />
            </label>
          </>}
        </>}
        {layer === 'reaction' && reactionView && <>
          <select className="tb-select" aria-label="องค์ประกอบแรงปฏิกิริยา" value={reactionView.component} onChange={(event) => onReactionView?.({ ...reactionView, component: Number(event.target.value) })}>
            {REACTION_COMPONENTS.map((component, index) => <option key={component} value={index}>{component} · Global {component.slice(1)}</option>)}
          </select>
          <div className="results-dock__source" role="group" aria-label="รูปแบบแรงปฏิกิริยา">
            <button type="button" aria-pressed={reactionView.mode === 'color'} onClick={() => onReactionView?.({ ...reactionView, mode: 'color' })}>สีตามขนาด</button>
            <button type="button" aria-pressed={reactionView.mode === 'bars'} onClick={() => onReactionView?.({ ...reactionView, mode: 'bars' })}>แถบเปรียบเทียบ</button>
          </div>
          <span className="mute">คลิกจุดรองรับเพื่อดู FX–MZ ของ {resultId}</span>
        </>}
        {((layer === 'force' && display !== 'stress') || layer === 'movement') && <label className="results-dock__scale">
          ขยายภาพ <input type="range" aria-label="ขนาดไดอะแกรม" min={0.2} max={4} step={0.1} value={scale} onChange={(event) => onScale(Number(event.target.value))} />
        </label>}
        {layer === 'design' && <span className="mute">สรุปจากชุดโหลดที่ใช้ตรวจออกแบบ · เลือกชิ้นส่วนในแผงด้านขวา</span>}
      </>}
      <label className="results-dock__labels">ป้ายข้อมูล
        <select className="tb-select" value={labelDensity} onChange={(event) => onLabelDensity(event.target.value as LabelDensity)}>
          <option value="auto">อัตโนมัติ</option>
          <option value="selection">เฉพาะที่เลือก</option>
          <option value="off">ซ่อนป้ายข้อมูล</option>
        </select>
      </label>
    </div>
    {layer === 'reaction' && result && <details className="reaction-table-wrap">
      <summary>ตาราง Reaction ทุกจุดรองรับ · {source === 'case' ? 'Load Case' : 'Load Combination'} {result.id} ({model.supports.length} จุด)</summary>
      <div className="reaction-table-scroll">
        <table className="table reaction-table">
          <thead><tr><th>ประเภท</th><th>กรณี</th><th>Joint</th><th className="r">FX · {U.F}</th><th className="r">FY · {U.F}</th><th className="r">FZ · {U.F}</th><th className="r">MX · {U.M}</th><th className="r">MY · {U.M}</th><th className="r">MZ · {U.M}</th></tr></thead>
          <tbody>{model.supports.map((support) => {
            const values = result.reactions[support.node] ?? [0, 0, 0, 0, 0, 0];
            return <tr key={support.node}><td>{source === 'case' ? 'Case' : 'Combination'}</td><td className="num">{result.id}</td><td className="num">{support.node}</td>{values.slice(0, 6).map((value, index) => <td className="r num" key={index}>{fmt(value * U.f, U.d)}</td>)}</tr>;
          })}</tbody>
        </table>
      </div>
    </details>}
  </section>;
}
