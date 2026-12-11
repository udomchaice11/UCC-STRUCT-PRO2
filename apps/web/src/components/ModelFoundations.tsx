import { useState } from 'react';
import {
  designPileFoundationAtNode, foundationLoads, foundationReaction,
  type AnalysisResult, type FoundationAssignment, type LoadResult, type Model,
} from '@udomstr/solver';
import { fmt } from '../lib/format';

export default function ModelFoundations({ model, preferredNode, result, analysis, onApply }: {
  model: Model; preferredNode?: string; result: LoadResult | null; analysis?: AnalysisResult | null;
  onApply: (node: string, value: FoundationAssignment | null) => void;
}) {
  const supports = model.supports.filter((support) => support.fix[2] || model.meta?.foundations?.some((f) => f.node === support.node));
  const [node, setNode] = useState(preferredNode && supports.some((item) => item.node === preferredNode) ? preferredNode : supports[0]?.node ?? '');
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [factor, setFactor] = useState('0');
  const [message, setMessage] = useState('');
  const saved = model.meta?.foundations?.find((cap) => cap.node === node);
  const values = saved ?? {
    count: 4, diameter: 0.3, spacing: 0.9, thickness: 0.6, pileLength: 10,
    allowableCompression: 500, allowableUplift: 0, pileAxialStiffness: 150000,
    pileLateralStiffness: 15000, fc: 28, fy: 390, columnX: 0.4, columnY: 0.4,
  };
  const fields = [
    ['count', 'จำนวนเข็ม'], ['diameter', 'เส้นผ่านศูนย์กลางเข็ม (m)'], ['spacing', 'ระยะเข็ม (m)'],
    ['thickness', 'ความหนาฐาน (m)'], ['pileLength', 'ความยาวเข็มสำหรับแสดงโมเดล (m)'],
    ['allowableCompression', 'กำลังรับแรงกดที่ยอมให้/ต้น (kN)'], ['allowableUplift', 'กำลังรับแรงถอนที่ยอมให้/ต้น (kN)'],
    ['pileAxialStiffness', 'Axial stiffness/ต้น (kN/m)'], ['pileLateralStiffness', 'Lateral stiffness/ต้น (kN/m)'],
    ['fc', "f'c ฐานราก (MPa)"], ['fy', 'fy เหล็กเสริม (MPa)'], ['columnX', 'ขนาดเสา X (m)'], ['columnY', 'ขนาดเสา Y (m)'],
  ] as const;
  const inputs = Object.fromEntries(fields.map(([key]) => [key, Number(draft[key] ?? values[key] ?? 0)])) as Record<(typeof fields)[number][0], number>;
  const valid = node && Number.isInteger(inputs.count) && inputs.count >= 1 && inputs.count <= 9
    && fields.every(([key]) => Number.isFinite(inputs[key]) && (key === 'allowableUplift' ? inputs[key] >= 0 : inputs[key] > 0))
    && (inputs.count === 1 || inputs.spacing >= 3 * inputs.diameter);
  const reaction = saved && result ? foundationReaction(model, result, node) : undefined;
  const weightFactor = Number(factor);
  const loads = saved && reaction && factor.trim() && Number.isFinite(weightFactor) && weightFactor >= 0
    ? foundationLoads(saved, reaction, weightFactor) : null;
  const save = (value: FoundationAssignment) => { onApply(node, value); setDraft({}); };
  const designFromForces = () => {
    if (!analysis || !valid) return;
    try {
      const designed = designPileFoundationAtNode(model, analysis, node, { ...inputs, node }, true);
      save({ ...designed.assignment, useInAnalysis: true });
      setMessage(`ออกแบบ ${designed.result.input.n} ต้น · ฐาน ${fmt(designed.result.Bx)} × ${fmt(designed.result.By)} × ${fmt(designed.result.t)} m · บันทึก pile-group spring แล้ว กด Run 3D ซ้ำเพื่อวิเคราะห์ฐานรากร่วมกับอาคาร`);
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
  };
  return <>
    <p className="dim">Workflow: Run 3D แบบฐานเดิม → ใช้ service/strength reactions ออกแบบจำนวนเข็ม ฐาน เฉือนทะลุและเหล็ก → แทน fixed support ด้วย pile-group spring → Run 3D ซ้ำ แรงฐานรากจึงย้อนกลับเข้าโมเดลจริง</p>
    <label className="field">จุดรองรับ <select className="input" aria-label="จุดรองรับฐานราก" value={node} onChange={(event) => { setNode(event.target.value); setDraft({}); setMessage(''); }}>
      {supports.map((support) => <option key={support.node} value={support.node}>{support.node}{model.meta?.foundations?.some((cap) => cap.node === support.node) ? ' · มีฐาน' : ''}</option>)}
    </select></label>
    {fields.map(([key, label]) => <label className="field" key={key}>{label}<input className="input num" inputMode="decimal"
      value={draft[key] ?? values[key] ?? 0} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} /></label>)}
    <label className="check"><input type="checkbox" checked={saved?.useInAnalysis ?? false} onChange={(event) => saved && save({ ...saved, useInAnalysis: event.target.checked })} />ใช้ pile-group stiffness ในรอบวิเคราะห์ถัดไป</label>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <button className="btn btn-primary" disabled={!valid} onClick={() => save({ ...inputs, node, useInAnalysis: saved?.useInAnalysis ?? false })}>บันทึกฐานและเข็ม</button>
      <button className="btn btn-primary" disabled={!valid || !analysis} onClick={designFromForces}>ออกแบบจากแรง + ส่ง stiffness กลับโมเดล</button>
      {saved && <button className="btn" onClick={() => { onApply(node, null); setDraft({}); setMessage(''); }}>เอาฐานออก</button>}
    </div>
    {!analysis && <p className="warn">กด Run 3D ให้เสร็จก่อน จึงจะออกแบบฐานรากจาก service/strength reactions ได้</p>}
    {inputs.count > 1 && inputs.spacing < 3 * inputs.diameter && <p className="err">กฎกระทรวงฐานราก พ.ศ. 2566 ข้อ 21 กำหนดระยะเข็มอย่างน้อย 3D = {fmt(3 * inputs.diameter)} ม.</p>}
    {message && <p className="dim">{message}</p>}
    {saved?.useInAnalysis && <p className="warn">รอบวิเคราะห์ปัจจุบันอาจเป็นผลก่อนบันทึก stiffness หากเพิ่งแก้ฐานรากให้กด Check Model และ Run 3D ใหม่</p>}
    {saved && !reaction && <p>เลือกกรณีหรือชุดโหลดที่มี reaction เพื่อดูแรงลงเข็ม</p>}
    {reaction && <label className="field">ตัวคูณน้ำหนักฐานของกรณีที่เลือก (0 = ไม่เพิ่ม)<input className="input num" inputMode="decimal"
      value={factor} onChange={(event) => setFactor(event.target.value)} /></label>}
    {loads && reaction && <section>
      <h3>แรงที่เข้าฐาน · {result?.id}</h3>
      <p>ลงแนวดิ่ง {fmt(reaction[2])} kN · MX {fmt(-reaction[3])}, MY {fmt(-reaction[4])}, MZ {fmt(-reaction[5])} kN·m</p>
      <p>แรงด้านข้าง FX {fmt(-reaction[0])} kN · FY {fmt(-reaction[1])} kN</p>
      <p>น้ำหนักฐาน {fmt(loads.weight)} kN · แรงรวมที่หัวเข็ม {fmt(loads.axial)} kN</p>
      <table className="table"><thead><tr><th>เข็ม</th><th>X (m)</th><th>Y (m)</th><th>kN</th><th>ตันแรง</th></tr></thead>
        <tbody>{loads.piles.map((pile, index) => <tr key={index}><td>P{index + 1}</td><td>{fmt(pile.x)}</td><td>{fmt(pile.y)}</td><td>{fmt(pile.force)}</td><td>{fmt(pile.force / 9.80665)}</td></tr>)}</tbody>
      </table>
      <p className="dim">บวก = แรงกด · ลบ = แรงยก · พิกัดเทียบจุดรองรับ</p>
      {loads.piles.some((pile) => pile.force < -1e-6) && <p className="warn">พบแรงยก ตรวจว่าระบบเข็มและจุดต่อรองรับแรงดึงได้</p>}
      {[loads.residualMx, loads.residualMy, loads.residualMz].some((value) => Math.abs(value) > 1e-6) && <p className="warn">
        โมเมนต์ที่แรงตามแนวเข็มรับไม่ได้ · MX {fmt(-loads.residualMx)}, MY {fmt(-loads.residualMy)}, MZ {fmt(-loads.residualMz)} kN·m
      </p>}
    </section>}
  </>;
}
