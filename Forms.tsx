import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { createBuiltUpISection, rectSection, type BuildingParams, type Model, type Op, type Section } from '@udomstr/solver';
import { fmt } from '../lib/format';
import { MAX_NODES } from '../lib/modelSize';
import FloatWin from './FloatWin';

interface Row { label: string; v: string }

function Table({ title, rows, setRows, value }: { title: string; rows: Row[]; setRows: (r: Row[]) => void; value: string }) {
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
        <strong style={{ fontSize: 13.5 }}>{title}</strong>
        <button type="button" className="btn" style={{ height: 30 }} onClick={() => setRows(value === 'h' ? [{ label: '', v: '3.5' }, ...rows] : [...rows, { label: '', v: String(Math.max(0, ...rows.map((r) => Number(r.v) || 0)) + 6) }])}><Plus size={14} />{value === 'h' ? 'เพิ่มชั้นบนสุด' : 'เพิ่ม'}</button>
      </div>
      <table className="table grid-edit">
        <thead><tr><th>ชื่อ</th><th className="r">{value === 'h' ? 'สูง (m)' : 'พิกัด (m)'}</th><th /></tr></thead>
        <tbody>
          {rows.map((r, k) => (
            <tr key={k}>
              <td><input className="input" aria-label={`${title} แถว ${k + 1} ชื่อ`} value={r.label} onChange={(e) => setRows(rows.map((x, q) => (q === k ? { ...x, label: e.target.value.replace(/[\s/~@-]/g, '') } : x)))} /></td>
              <td><input className="input num" aria-label={`${title} แถว ${k + 1} ค่า`} inputMode="decimal" value={r.v} onChange={(e) => setRows(rows.map((x, q) => (q === k ? { ...x, v: e.target.value } : x)))} /></td>
              <td><button type="button" className="icon-btn" style={{ width: 30, height: 30 }} aria-label="ลบแถว" disabled={rows.length <= (value === 'h' ? 1 : 2)} onClick={() => setRows(rows.filter((_, q) => q !== k))}><Trash2 size={14} /></button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Define › Grid & Stories: free grid ordinates and names, story heights and names (like ETABS "Edit Stories and Grid Data"). */
export function GridStoryForm({ model, manual, onApply, onClose }: { model: Model; manual: boolean; onApply: (p: Partial<BuildingParams>) => void; onClose: () => void }) {
  const gx = model.meta?.gridX ?? [], gy = model.meta?.gridY ?? [], st = model.meta?.stories ?? [];
  const [xs, setXs] = useState<Row[]>(gx.length ? gx.map((g) => ({ label: g.label, v: String(g.x) })) : [{ label: 'A', v: '0' }, { label: 'B', v: '6' }]);
  const [ys, setYs] = useState<Row[]>(gy.length ? gy.map((g) => ({ label: g.label, v: String(g.y) })) : [{ label: '1', v: '0' }, { label: '2', v: '5' }]);
  const [hs, setHs] = useState<Row[]>(st.length > 1 ? st.slice(1).map((s, k) => ({ label: s.name, v: String(Math.round((s.z - st[k].z) * 1000) / 1000) })).reverse() : [{ label: '1F', v: '3.5' }]);
  const [base, setBase] = useState(st[0]?.name ?? 'Base');
  const [err, setErr] = useState('');
  const apply = () => {
    if (xs.length < 2 || ys.length < 2 || hs.length < 1) return setErr('กำหนดกริดอย่างน้อย 2 แนวต่อแกน และอย่างน้อย 1 ชั้น');
    if ([...xs, ...ys, ...hs].some((r) => !r.v.trim() || !Number.isFinite(Number(r.v)))) return setErr('กรุณากรอกพิกัดและความสูงเป็นตัวเลข');
    const numeric = (rows: Row[]) => rows.map((r) => ({ ...r, v: Number(r.v) }));
    const sx = numeric(xs).sort((a, b) => a.v - b.v), sy = numeric(ys).sort((a, b) => a.v - b.v);
    const spans = (r: ReturnType<typeof numeric>) => r.slice(1).map((x, k) => x.v - r[k].v);
    const xSp = spans(sx), ySp = spans(sy), up = numeric(hs).reverse();
    if (xSp.some((v) => v <= 0) || ySp.some((v) => v <= 0)) return setErr('พิกัดกริดซ้ำกัน ระยะระหว่างกริดต้องมากกว่า 0');
    if (up.some((r) => r.v <= 0)) return setErr('ความสูงชั้นต้องมากกว่า 0');
    if (!manual && sx.length * sy.length * (up.length + 1) > MAX_NODES) return setErr(`จำนวนจุดต่อจากกริดเกิน ${MAX_NODES.toLocaleString()} จุด`);
    onApply({ gridOrigin: { x: sx[0].v, y: sy[0].v }, xSpans: xSp, ySpans: ySp, storyHeights: up.map((r) => r.v), xLabels: sx.map((r) => r.label), yLabels: sy.map((r) => r.label), storyNames: [base, ...up.map((r) => r.label)] });
    onClose();
  };
  let z = 0;
  const elev = [...hs].reverse().map((r) => (z += Number(r.v)));
  return (
    <FloatWin title="Grid & Stories · กริดและชั้น" onClose={onClose} width={640} x={90} y={110}
      footer={<><button className="btn" onClick={onClose}>ยกเลิก</button><button className="btn btn-primary" onClick={apply}>ใช้กับโมเดล</button></>}>
      <p className="dim" style={{ margin: 0, fontSize: 12.5 }}>กำหนดชื่อและพิกัดแต่ละกริดได้อิสระ ชั้นเรียงจากบนลงล่าง ชิ้นส่วนที่วาดมือยึดพิกัดเดิมเมื่อปรับกริด</p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1.2fr', gap: 14 }}>
        <Table title="กริดแนว X" rows={xs} setRows={setXs} value="x" />
        <Table title="กริดแนว Y" rows={ys} setRows={setYs} value="y" />
        <div>
          <Table title="ชั้น (บนลงล่าง)" rows={hs} setRows={setHs} value="h" />
          <div className="field" style={{ marginTop: 6 }}><label htmlFor="basename">ชื่อชั้นฐาน (ระดับ 0.00)</label><input id="basename" className="input" value={base} onChange={(e) => setBase(e.target.value.replace(/[\s/~@-]/g, ''))} /></div>
          <p className="dim num" style={{ fontSize: 12, margin: '6px 0 0' }}>ระดับ: {[...elev].reverse().map((e) => fmt(e, 2)).join(' · ')} · 0.00</p>
        </div>
      </div>
      {err && <span className="err">{err}</span>}
    </FloatWin>
  );
}

/** Define › Frame Sections: every section with its members; change all members of a section at once. */
export function SectionsForm({ model, selected, onResize, onSelect, onAssign, onDefine, onClose }: { model: Model; selected: string[]; onResize: (members: string[], b: number, h: number) => void; onSelect: (ids: string[]) => void; onAssign: (section: string) => void; onDefine: (section: Section) => void; onClose: () => void }) {
  const [edit, setEdit] = useState<Record<string, { b: string; h: string }>>({});
  const [draft, setDraft] = useState({ id: '', name: '', b: '0.30', h: '0.60' });
  const [built, setBuilt] = useState({ id: 'BU-I', name: 'Built-up I', depth: '0.45', tw: '0.008', bf: '0.20', tf: '0.012', compact: false, ltb: false, web: false });
  const [err, setErr] = useState('');
  const add = () => {
    const id = draft.id.trim().replace(/\s+/g, '-'), name = draft.name.trim() || id;
    const b = Number(draft.b), h = Number(draft.h);
    if (!id || !(b > 0) || !(h > 0)) { setErr('กรอกรหัสหน้าตัด และขนาด b/h มากกว่า 0'); return; }
    onDefine(rectSection(id, name, b, h));
    setDraft({ id: '', name: '', b: draft.b, h: draft.h }); setErr('');
  };
  const addBuilt = () => {
    const id = built.id.trim().replace(/\s+/g, '-'), depth = Number(built.depth), tw = Number(built.tw), bf = Number(built.bf), tf = Number(built.tf);
    if (!id || ![depth, tw, bf, tf].every((value) => value > 0)) { setErr('กรอกรหัสและมิติ Built-up I เป็นค่าบวก'); return; }
    try {
      onDefine(createBuiltUpISection({ id, name: built.name.trim() || id, depth, webThickness: tw, topFlangeWidth: bf, topFlangeThickness: tf,
        bottomFlangeWidth: bf, bottomFlangeThickness: tf, compactnessConfirmed: built.compact, ltbConfirmed: built.ltb, webNonSlenderConfirmed: built.web }));
      setErr('');
    } catch (error) { setErr(error instanceof Error ? error.message : 'สร้างหน้าตัดไม่ได้'); }
  };
  return (
    <FloatWin title="Frame Sections · Section Designer" onClose={onClose} width={760} x={90} y={100}>
      <div style={{ padding: 10, borderRadius: 10, border: '1px solid var(--line)', background: 'var(--bg2)' }}>
        <strong style={{ fontSize: 13.5 }}>เพิ่มหน้าตัดสี่เหลี่ยม</strong>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr .8fr .8fr auto', gap: 6, marginTop: 6, alignItems: 'end' }}>
          <label className="field">รหัส<input className="input" value={draft.id} onChange={(e) => setDraft({ ...draft, id: e.target.value })} placeholder="B300x600" /></label>
          <label className="field">ชื่อ<input className="input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="คาน 30×60" /></label>
          <label className="field">b (m)<input className="input num" value={draft.b} onChange={(e) => setDraft({ ...draft, b: e.target.value })} /></label>
          <label className="field">h (m)<input className="input num" value={draft.h} onChange={(e) => setDraft({ ...draft, h: e.target.value })} /></label>
          <button className="btn btn-primary" onClick={add}><Plus size={14} />เพิ่ม</button>
        </div>
        {err && <span className="err">{err}</span>}
      </div>
      <div style={{ padding: 10, borderRadius: 10, border: '1px solid var(--line)', background: 'var(--bg2)' }}>
        <strong style={{ fontSize: 13.5 }}>Built-up I · คำนวณ A, I, J, S, Z และ Aw จากแผ่น</strong>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr repeat(4,.8fr) auto', gap: 6, marginTop: 6, alignItems: 'end' }}>
          <label className="field">รหัส<input className="input" value={built.id} onChange={(e) => setBuilt({ ...built, id: e.target.value })} /></label>
          <label className="field">ชื่อ<input className="input" value={built.name} onChange={(e) => setBuilt({ ...built, name: e.target.value })} /></label>
          <label className="field">d (m)<input className="input num" value={built.depth} onChange={(e) => setBuilt({ ...built, depth: e.target.value })} /></label>
          <label className="field">tw (m)<input className="input num" value={built.tw} onChange={(e) => setBuilt({ ...built, tw: e.target.value })} /></label>
          <label className="field">bf (m)<input className="input num" value={built.bf} onChange={(e) => setBuilt({ ...built, bf: e.target.value })} /></label>
          <label className="field">tf (m)<input className="input num" value={built.tf} onChange={(e) => setBuilt({ ...built, tf: e.target.value })} /></label>
          <button className="btn btn-primary" onClick={addBuilt}><Plus size={14} />เพิ่ม</button>
        </div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 8, fontSize: 12.5 }}>
          <label><input type="checkbox" checked={built.compact} onChange={(e) => setBuilt({ ...built, compact: e.target.checked })} /> ยืนยัน compactness</label>
          <label><input type="checkbox" checked={built.ltb} onChange={(e) => setBuilt({ ...built, ltb: e.target.checked })} /> ยืนยัน LTB/bracing</label>
          <label><input type="checkbox" checked={built.web} onChange={(e) => setBuilt({ ...built, web: e.target.checked })} /> ยืนยัน web non-slender</label>
        </div>
        <p className="dim" style={{ margin: '6px 0 0', fontSize: 12 }}>การยืนยันสามรายการเป็นความรับผิดชอบของผู้ออกแบบ โปรแกรมไม่เดา unbraced length, restraint, weld หรือ fabrication tolerance</p>
        {err && <span className="err">{err}</span>}
      </div>
      <table className="table">
        <thead><tr><th>หน้าตัด</th><th className="r">b (m)</th><th className="r">h (m)</th><th className="r">ชิ้น</th><th /></tr></thead>
        <tbody>
          {model.sections.map((s) => {
            const ids = model.members.filter((m) => m.section === s.id).map((m) => m.id);
            const e = edit[s.id] ?? { b: String(s.shape?.b ?? ''), h: String(s.shape?.h ?? '') };
            return (
              <tr key={s.id}>
                <td><button className="chip" onClick={() => onSelect(ids)} title="เลือกทุกชิ้นที่ใช้หน้าตัดนี้">{s.name}</button></td>
                <td className="r"><input className="input num" style={{ width: 80, height: 32 }} aria-label={`${s.name} b`} value={e.b} onChange={(ev) => setEdit({ ...edit, [s.id]: { ...e, b: ev.target.value } })} disabled={!s.shape} /></td>
                <td className="r"><input className="input num" style={{ width: 80, height: 32 }} aria-label={`${s.name} h`} value={e.h} onChange={(ev) => setEdit({ ...edit, [s.id]: { ...e, h: ev.target.value } })} disabled={!s.shape} /></td>
                <td className="r num">{ids.length}</td>
                <td style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                  <button className="btn" style={{ height: 32 }} disabled={!ids.length || !edit[s.id] || s.shape?.kind !== 'rect'} title="แก้ขนาดได้เฉพาะหน้าตัดสี่เหลี่ยม; Built-up I ให้สร้างรายการใหม่เพื่อเก็บที่มา" onClick={() => { const b = parseFloat(e.b), h = parseFloat(e.h); if (b > 0 && h > 0) onResize(ids, b, h); }}>แก้ขนาด</button>
                  <button className="btn btn-primary" style={{ height: 32 }} disabled={!selected.length} onClick={() => onAssign(s.id)}>ใส่ให้ที่เลือก ({selected.length})</button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="dim" style={{ margin: 0, fontSize: 12.5 }}>เพิ่มหน้าตัดได้หลายรายการ แล้วเลือก Member ในแปลนหรือใช้ Window/Crossing Selection ก่อนกด “ใส่ให้ที่เลือก”</p>
    </FloatWin>
  );
}

/** Create a beam, column or brace from unrestricted global XYZ coordinates. */
export function MemberCoordinateForm({ model, onApply, onClose }: { model: Model; onApply: (op: Op) => boolean | void; onClose: () => void }) {
  const firstSection = model.sections[0]?.id ?? '';
  const firstMaterial = model.materials[0]?.id ?? '';
  const [kind, setKind] = useState<'beam' | 'column' | 'brace'>('beam');
  const [section, setSection] = useState(firstSection);
  const [material, setMaterial] = useState(firstMaterial);
  const [p1, setP1] = useState(['0', '0', '0']);
  const [p2, setP2] = useState(['6', '0', '0']);
  const [err, setErr] = useState('');
  const row = (title: string, value: string[], setValue: (value: string[]) => void) => <div>
    <span className="lbl">{title}</span>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 8 }}>
      {['X', 'Y', 'Z'].map((axis, index) => <label className="field" key={axis}>{axis} (m)<input className="input num" inputMode="decimal" value={value[index]} onChange={(e) => setValue(value.map((item, k) => k === index ? e.target.value : item))} /></label>)}
    </div>
  </div>;
  const createMember = () => {
    const a = p1.map(Number), b = p2.map(Number);
    if ([...a, ...b].some((value) => !Number.isFinite(value))) { setErr('พิกัด X/Y/Z ต้องเป็นตัวเลข'); return; }
    if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) < 0.01) { setErr('จุดเริ่มและจุดปลายต้องห่างกันอย่างน้อย 0.01 m'); return; }
    const shape = model.sections.find((item) => item.id === section)?.shape;
    const ok = onApply({ op: 'addMember', kind, p1: a as [number, number, number], p2: b as [number, number, number], size: [shape?.b ?? 0.3, shape?.h ?? 0.5], section, material });
    if (ok !== false) onClose();
  };
  return <FloatWin title="สร้าง Member ด้วยพิกัด Global X/Y/Z" onClose={onClose} width={520} x={120} y={120}
    footer={<><button className="btn" onClick={onClose}>ยกเลิก</button><button className="btn btn-primary" onClick={createMember}>สร้าง Member</button></>}>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
      <label className="field">ชนิด<select className="input" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}><option value="beam">คาน / Frame</option><option value="column">เสา</option><option value="brace">ชิ้นส่วนเอียง / Brace</option></select></label>
      <label className="field">หน้าตัด<select className="input" value={section} onChange={(e) => setSection(e.target.value)}>{model.sections.map((item) => <option key={item.id} value={item.id}>{item.id} · {item.name}</option>)}</select></label>
      <label className="field">วัสดุ<select className="input" value={material} onChange={(e) => setMaterial(e.target.value)}>{model.materials.map((item) => <option key={item.id} value={item.id}>{item.id} · {item.name}</option>)}</select></label>
    </div>
    {row('จุดเริ่ม i', p1, setP1)}
    {row('จุดปลาย j', p2, setP2)}
    {err && <span className="err">{err}</span>}
    <p className="dim" style={{ margin: 0, fontSize: 12.5 }}>พิกัดไม่จำเป็นต้องอยู่บนกริดหรือระดับชั้น และทั้งสามแกนเปลี่ยนพร้อมกันได้ จึงสร้างโครงเอียง เยื้อง และไม่สมมาตรใน X/Y/Z ได้</p>
  </FloatWin>;
}
