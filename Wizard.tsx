import { useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { defaultBuildingTemplates, generateBuilding, type BuildingParams, type RoofPreset, type TrussPreset } from '@udomstr/solver';
import { fmt } from '../lib/format';
import { Glyph } from './Brand';
import { ListField, NumField, Seg, SelectField, STEEL_GRADES, Toggle } from './Fields';
import Viewport from './Viewport';
import { LateralFields, LivePreset } from './LoadFields';
import { SlabFields } from './SlabFields';
import { buildingExamples } from '../lib/buildingExamples';
import { gridNodeCount, MAX_NODES } from '../lib/modelSize';

const STEPS = ['กริดและชั้น', 'วัสดุและหน้าตัด', 'ระบบพื้น', 'ระบบอาคารและหลังคา', 'น้ำหนักบรรทุก', 'แรงด้านข้าง', 'ฐานรากและสรุป'];

export default function Wizard({ initial, onClose, onDone }: { initial: BuildingParams; onClose: () => void; onDone: (p: BuildingParams) => void }) {
  const [p, setP] = useState<BuildingParams>(initial);
  const [step, setStep] = useState(0);
  const set = <K extends keyof BuildingParams>(k: K, v: BuildingParams[K]) => setP((x) => ({ ...x, [k]: v }));
  const tpl = { ...defaultBuildingTemplates, ...(p.templates ?? {}) };
  const setTpl = <K extends keyof typeof tpl>(key: K, value: (typeof tpl)[K]) => set('templates', { ...tpl, [key]: value });
  const nodeCount = gridNodeCount(p);
  const model = useMemo(() => nodeCount <= MAX_NODES ? generateBuilding(p) : null, [nodeCount, p]);
  const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal fadein" role="dialog" aria-label="วิซาร์ดสร้างโมเดล" onClick={(e) => e.stopPropagation()} style={{ width: 'min(1040px, 100%)', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 20px', borderBottom: '1px solid var(--line)' }}>
          <Glyph name="building" color="var(--acc)" size={34} />
          <div style={{ flex: 1 }}>
            <h2 style={{ fontSize: 18 }}>วิซาร์ดสร้างโมเดลอาคาร</h2>
            <span className="dim" style={{ fontSize: 13 }}>ขั้น {step + 1} จาก {STEPS.length} · {STEPS[step]}</span>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="ปิด"><X size={18} /></button>
        </div>
        <ol style={{ display: 'flex', flexWrap: 'wrap', gap: 6, listStyle: 'none', margin: 0, padding: '12px 20px', borderBottom: '1px solid var(--line)' }}>
          {STEPS.map((s, k) => (
            <li key={s}>
              <button className={`chip ${k === step ? 'acc' : k < step ? 'ok' : ''}`} onClick={() => setStep(k)}>
                {k < step ? <Check size={13} /> : <span className="num">{k + 1}</span>}{s}
              </button>
            </li>
          ))}
        </ol>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, padding: 20 }}>
          <div style={{ flex: '1 1 420px', display: 'flex', flexDirection: 'column', gap: 14 }}>
            {step === 0 && (
              <>
                <SelectField label="อาคารตัวอย่าง" value={-1} options={[{ v: -1, l: 'เลือกตัวอย่างเพื่อเติมค่า' }, ...buildingExamples.map((example, v) => ({ v, l: example.name }))]} onChange={(index) => { if (index >= 0) setP(buildingExamples[index]); }} />
                {nodeCount > MAX_NODES && <p className="err">กริดนี้สร้าง {nodeCount.toLocaleString()} จุดต่อ ลดจำนวนช่องหรือชั้นให้เหลือไม่เกิน {MAX_NODES.toLocaleString()} จุด</p>}
                <div className="field"><label htmlFor="wz-name">ชื่อโปรเจกต์</label><input id="wz-name" className="input" value={p.name} onChange={(e) => set('name', e.target.value)} /></div>
                <ListField label="ช่วงกริดแนว X" value={p.xSpans} onChange={(v) => set('xSpans', v)} hint={`${p.xSpans.length} ช่วง · ${fmt(sum(p.xSpans), 2)} m · ใส่ 6×3 ได้`} />
                <ListField label="ช่วงกริดแนว Y" value={p.ySpans} onChange={(v) => set('ySpans', v)} hint={`${p.ySpans.length} ช่วง · ${fmt(sum(p.ySpans), 2)} m`} />
                <ListField label="ความสูงแต่ละชั้น (จากล่างขึ้นบน)" value={p.storyHeights} onChange={(v) => set('storyHeights', v)} hint={`${p.storyHeights.length} ชั้น · สูง ${fmt(sum(p.storyHeights), 2)} m`} />
              </>
            )}
            {step === 1 && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 10 }}>
                  <NumField label="คอนกรีต f'c" unit="MPa" value={p.fc} min={15} max={80} onChange={(v) => set('fc', v)} />
                  <SelectField label="เหล็กยืน fy" value={p.fy} options={STEEL_GRADES} onChange={(v) => set('fy', v)} />
                  <SelectField label="เหล็กปลอก fys" value={p.fys} options={STEEL_GRADES} onChange={(v) => set('fys', v)} />
                </div>
                <p className="dim" style={{ margin: 0, fontSize: 13 }}>Ec = 4,700√f'c = {fmt(4700 * Math.sqrt(p.fc), 0)} MPa · หน่วยน้ำหนักคอนกรีต 23.5 kN/m³</p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 10 }}>
                  <NumField label="เสา b" unit="m" value={p.column.b} min={0.15} max={3} onChange={(v) => set('column', { ...p.column, b: v })} />
                  <NumField label="เสา h" unit="m" value={p.column.h} min={0.15} max={3} onChange={(v) => set('column', { ...p.column, h: v })} />
                  <NumField label="คาน b" unit="m" value={p.beam.b} min={0.1} max={3} onChange={(v) => set('beam', { ...p.beam, b: v })} />
                  <NumField label="คาน h" unit="m" value={p.beam.h} min={0.2} max={3} onChange={(v) => set('beam', { ...p.beam, h: v })} />
                </div>
                <p className="dim" style={{ margin: 0, fontSize: 13 }}>เปลี่ยนหน้าตัดรายชิ้นหรือรายกลุ่ม และกำหนดคานหงายได้ภายหลังจากแถบเครื่องมือ</p>
              </>
            )}
            {step === 2 && (
              <>
                <SlabFields slab={p.slab} onChange={(slab) => set('slab', slab)} />
                <span className="lbl">พื้นยื่น (cantilever) จากแนวกริดนอก · m · 0 = ไม่มี</span>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,minmax(0,1fr))', gap: 10 }}>
                  <NumField label="ด้าน −X" value={p.cantilever.xNeg} min={0} max={5} onChange={(v) => set('cantilever', { ...p.cantilever, xNeg: v })} />
                  <NumField label="ด้าน +X" value={p.cantilever.xPos} min={0} max={5} onChange={(v) => set('cantilever', { ...p.cantilever, xPos: v })} />
                  <NumField label="ด้าน −Y" value={p.cantilever.yNeg} min={0} max={5} onChange={(v) => set('cantilever', { ...p.cantilever, yNeg: v })} />
                  <NumField label="ด้าน +Y" value={p.cantilever.yPos} min={0} max={5} onChange={(v) => set('cantilever', { ...p.cantilever, yPos: v })} />
                </div>
                <p className="dim" style={{ margin: 0, fontSize: 13 }}>พื้นสองทางถ่ายน้ำหนักลงคานแบบสามเหลี่ยม/คางหมู (เส้น 45°) พื้นยื่นส่งแรงเฉือนและแรงบิดเข้าคานขอบ</p>
              </>
            )}
            {step === 3 && (
              <>
                <Seg<RoofPreset> label="หลังคา" value={tpl.roof} onChange={(value) => setTpl('roof', value)} options={[
                  { v: 'none', l: 'ไม่มี helper' }, { v: 'rc-deck', l: 'ดาดฟ้า คสล.' }, { v: 'steel-gable', l: 'เหล็กทรงจั่ว' }, { v: 'steel-hip', l: 'เหล็กทรงปั้นหยา' }, { v: 'steel-shed', l: 'เหล็กเพิงหมาแหงน' },
                ]} />
                {tpl.roof.startsWith('steel-') && <>
                  <Seg<TrussPreset> label="โครงถัก" value={tpl.truss} onChange={(value) => setTpl('truss', value)} options={[{ v: 'pratt', l: 'Pratt' }, { v: 'howe', l: 'Howe' }, { v: 'warren', l: 'Warren' }, { v: 'fink', l: 'Fink' }]} />
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 10 }}>
                    <NumField label="ยกสัน/ชายสูง" unit="m" value={tpl.roofRise} min={0.5} max={10} onChange={(v) => setTpl('roofRise', v)} />
                    <NumField label="ระยะแป" unit="m" value={tpl.purlinSpacing} min={0.3} max={4} onChange={(v) => setTpl('purlinSpacing', v)} />
                  </div>
                </>}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 10 }}>
                  <NumField label="Solar cell SDL" unit="kN/m²" value={tpl.solarLoad} min={0} max={5} onChange={(v) => setTpl('solarLoad', v)} />
                  <NumField label="ผนัง dummy/parapet" unit="kN/m" value={tpl.parapetLoad} min={0} max={30} onChange={(v) => setTpl('parapetLoad', v)} />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 8 }}>
                  <Toggle label="Shear walls คู่" checked={tpl.shearWalls} onChange={(v) => setTpl('shearWalls', v)} />
                  <Toggle label="Lift core 4 ด้าน" checked={tpl.liftCore} onChange={(v) => setTpl('liftCore', v)} />
                  <Toggle label="บันได 2 ช่วง" checked={tpl.stair} onChange={(v) => setTpl('stair', v)} />
                  <Toggle label="ห้องเครื่องลิฟต์" checked={tpl.liftMachineRoom} onChange={(v) => setTpl('liftMachineRoom', v)} />
                  <Toggle label="เสาเหล็กผสม คสล." checked={tpl.mixedSteelColumns} onChange={(v) => setTpl('mixedSteelColumns', v)} />
                  <Toggle label="Joint ต่ออาคารเดิม" checked={tpl.buildingJoint} onChange={(v) => setTpl('buildingJoint', v)} />
                  <Toggle label="Lift pit" checked={tpl.liftPit} onChange={(v) => setTpl('liftPit', v)} />
                  <Toggle label="ถังน้ำใต้ดิน" checked={tpl.undergroundWaterTank} onChange={(v) => setTpl('undergroundWaterTank', v)} />
                  <Toggle label="กำแพงกันดิน" checked={tpl.retainingWall} onChange={(v) => setTpl('retainingWall', v)} />
                  <Toggle label="ฐานรากเสาเข็มตั้งต้น" checked={tpl.pileFoundation} onChange={(v) => setTpl('pileFoundation', v)} />
                </div>
                <NumField label="ถังน้ำบนดาดฟ้า" unit="m³ (0 = ไม่มี)" value={tpl.rooftopWaterTankM3} min={0} max={500} onChange={(v) => setTpl('rooftopWaterTankM3', v)} />
                {tpl.roof.startsWith('steel-') && <>
                  <h4 style={{ margin: '4px 0 0' }}>Wind uplift และจุดต่อหลังคา — ต้องกรอกจากงานจริง</h4>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 10 }}>
                    <NumField label="Net roof uplift" unit="kPa" value={tpl.roofUpliftPressure} min={0} max={20} onChange={(v) => setTpl('roofUpliftPressure', v)} />
                    <NumField label="กำลังจุดต่อรับแรงดึง" unit="kN/จุด" value={tpl.roofConnectionCapacity} min={0} max={1000} onChange={(v) => setTpl('roofConnectionCapacity', v)} />
                  </div>
                </>}
                {(tpl.liftPit || tpl.undergroundWaterTank || tpl.retainingWall) && <>
                  <h4 style={{ margin: '4px 0 0' }}>ดินและน้ำ — ไม่มีค่า default สำหรับออกแบบ</h4>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 10 }}>
                    <NumField label="Ka" value={tpl.soilActiveCoefficient} min={0} max={2} onChange={(v) => setTpl('soilActiveCoefficient', v)} />
                    <NumField label="หน่วยน้ำหนักดิน" unit="kN/m³" value={tpl.soilUnitWeight} min={0} max={40} onChange={(v) => setTpl('soilUnitWeight', v)} />
                    <NumField label="Surcharge" unit="kPa" value={tpl.soilSurcharge} min={0} max={500} onChange={(v) => setTpl('soilSurcharge', v)} />
                    <NumField label="ระดับน้ำเหนือฐาน" unit="m" value={tpl.waterDepth} min={0} max={30} onChange={(v) => setTpl('waterDepth', v)} />
                    <NumField label="γ น้ำ" unit="kN/m³" value={tpl.waterUnitWeight} min={1} max={15} onChange={(v) => setTpl('waterUnitWeight', v)} />
                    <NumField label="ความลึกบ่อลิฟต์" unit="m" value={tpl.liftPitDepth} min={0.5} max={15} onChange={(v) => setTpl('liftPitDepth', v)} />
                    <NumField label="ความลึกถังใต้ดิน" unit="m" value={tpl.undergroundTankDepth} min={0.5} max={15} onChange={(v) => setTpl('undergroundTankDepth', v)} />
                    <NumField label="ความสูงกำแพงกันดิน" unit="m" value={tpl.retainingWallHeight} min={0.5} max={15} onChange={(v) => setTpl('retainingWallHeight', v)} />
                  </div>
                  {(!(tpl.soilActiveCoefficient > 0) || !(tpl.soilUnitWeight > 0)) && <p className="err" style={{ margin: 0 }}>ยังไม่สร้างแรงดิน/น้ำจนกว่าจะกรอก Ka และหน่วยน้ำหนักดินจากรายงานปฐพี/ข้อมูลโครงการ</p>}
                </>}
                <p className="dim" style={{ margin: 0, fontSize: 13 }}>Helper ทุกชิ้นบันทึกที่มาใน Model Features; geometry สร้างได้ก่อน แต่แรงดิน น้ำ uplift และกำลังจุดต่อจะไม่เดาค่าให้</p>
              </>
            )}
            {step === 4 && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 10 }}>
                  <NumField label="SDL (ผิว ฝ้า งานระบบ)" unit="kN/m²" value={p.sdl} min={0} max={50} onChange={(v) => set('sdl', v)} />
                  <NumField label="LL พื้น" unit="kN/m²" value={p.ll} min={0} max={50} onChange={(v) => set('ll', v)} />
                  <NumField label="LL หลังคา" unit="kN/m²" value={p.roofLl} min={0} max={50} onChange={(v) => set('roofLl', v)} />
                </div>
                <LivePreset p={p} set={set} />
                <Seg<'perimeter' | 'all' | 'none'> label="ผนังก่อ" value={p.wall.where} onChange={(v) => set('wall', { ...p.wall, where: v })}
                  options={[{ v: 'perimeter', l: 'คานรอบนอก' }, { v: 'all', l: 'ทุกคาน' }, { v: 'none', l: 'ไม่มี' }]} />
                <NumField label="น้ำหนักผนังต่อพื้นที่ผนัง" unit="kN/m²" value={p.wall.load} min={0} max={10} onChange={(v) => set('wall', { ...p.wall, load: v })} />
                <p className="dim" style={{ margin: 0, fontSize: 13 }}>ความสูงผนัง = ความสูงชั้น − ความลึกคาน วางบนคานของชั้นล่าง ค่า LL ให้ตรวจกับกฎกระทรวง พ.ศ. 2566 ตามประเภทการใช้อาคาร</p>
              </>
            )}
            {step === 5 && (
              <>
                <LateralFields p={p} set={set} model={model ?? undefined} />
                <Toggle label="พื้นเป็น rigid diaphragm (แนะนำสำหรับพื้น คสล.)" checked={p.diaphragm} onChange={(v) => set('diaphragm', v)} />
              </>
            )}
            {step === 6 && model && (
              <>
                <NumField label="แรงแบกทานดินที่ยอมให้ qa" unit="kN/m²" value={p.qa} min={20} max={2000} onChange={(v) => set('qa', v)} />
                <table className="table">
                  <tbody>
                    {[
                      ['กริด', `${p.xSpans.length} × ${p.ySpans.length} ช่วง · ${fmt(sum(p.xSpans), 1)} × ${fmt(sum(p.ySpans), 1)} m`],
                      ['ชั้น', `${p.storyHeights.length} ชั้น · สูง ${fmt(sum(p.storyHeights), 2)} m`],
                      ['ชิ้นส่วน', `${model.members.length} ชิ้น · ${model.nodes.length} node`],
                      ['วัสดุ', `f'c ${p.fc} MPa · fy ${p.fy} MPa · fys ${p.fys} MPa`],
                      ['พื้น', `${{ 'two-way': 'สองทาง', 'one-way-x': 'ทางเดียว X', 'one-way-y': 'ทางเดียว Y', plank: 'แผ่นสำเร็จ + topping', 'post-tensioned': 'โพสเทนชัน (ประมาณโหลดลงคาน)' }[p.slab.type]} · ${model.meta?.slabs?.length ?? 0} แผง`],
                      ['Load case', model.cases.map((c) => c.id).join(', ')],
                      ['Load combination', `${model.combos.length} ชุด`],
                      ['แรงเฉือนฐาน (สถิตเทียบเท่า)', `${fmt(model.meta?.baseShear ?? 0, 1)} kN`],
                    ].map(([k, v]) => <tr key={k}><td className="mute">{k}</td><td>{v}</td></tr>)}
                  </tbody>
                </table>
              </>
            )}
          </div>
          <div style={{ flex: '1 1 320px', minHeight: 320, position: 'relative', borderRadius: 14, overflow: 'hidden', border: '1px solid var(--line)' }}>
            {model && <Viewport model={model} result={null} display="none" hero opts={{ extrude: true, shrink: false, grid: false, stories: false, axes: false, slabs: true }} />}
            <span className="chip" style={{ position: 'absolute', left: 10, top: 10 }}>{model ? `${model.members.length} ชิ้นส่วน` : `${nodeCount.toLocaleString()} จุดต่อ`}</span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, padding: '14px 20px', borderTop: '1px solid var(--line)', justifyContent: 'space-between' }}>
          <button className="btn" onClick={() => (step ? setStep(step - 1) : onClose())}><ChevronLeft size={16} />{step ? 'ย้อนกลับ' : 'ยกเลิก'}</button>
          {step < STEPS.length - 1 ? (
            <button className="btn btn-primary" onClick={() => setStep(step + 1)}>ถัดไป<ChevronRight size={16} /></button>
          ) : (
            <button className="btn btn-primary" title="สร้างแยกจากไฟล์โปรเจกต์เดิม" disabled={!model} onClick={() => onDone(p)}><Check size={16} />สร้างโมเดล</button>
          )}
        </div>
      </div>
    </div>
  );
}
