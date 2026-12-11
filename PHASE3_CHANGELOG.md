# UCC STRUCT Phase 3 — Complete Code Design

รุ่น 0.6.0

## ขอบเขตที่พัฒนา

### 1. Column slenderness — ACI 318-19 6.6.4 / 6.7

- คำนวณ `kLu/r` แยกแกน local 2 และ 3
- ถ้ามีผล P-Δ ที่ลู่เข้า ใช้แรงปลายชิ้นส่วนจาก tangent stiffness โดยตรงตามแนวทาง second-order analysis ของ ACI 6.7
- ถ้าไม่ได้เปิด P-Δ หรือ P-Δ ไม่ลู่เข้า ใช้ moment magnification ตาม ACI 6.6.4:
  - `EI = 0.4EcIg/(1+βdns)`
  - `Pc = π²EI/(kLu)²`
  - `δ = Cm/[1-Pu/(0.75Pc)] ≥ 1.0`
- ใช้เกณฑ์ละเว้นความชะลูดของโครงยึดรั้ง `34-12(M1/M2) ≤ 40` และโครงไม่ยึดรั้ง `22`
- wall/core shell ทำให้โมเดลถูกจัดเป็นโครงยึดรั้ง; ถ้าไม่มีจะใช้โครงไม่ยึดรั้งแบบอนุรักษ์
- แสดง `Pc`, `δ`, โมเมนต์อันดับหนึ่ง และโมเมนต์ออกแบบในรายงาน

### 2. Story drift และ stability coefficient θ — มยผ. 1301/1302-61

- หาค่าเฉลี่ย UX/UY ของจุดต่อแต่ละชั้น และคำนวณ inter-story drift แยก EX/EY
- ขยาย elastic drift ด้วย `Cd/Ie`
- ตรวจค่าเริ่มต้น `Δ/h ≤ 0.020`; รายงานระบุให้วิศวกรปรับเกณฑ์ตามประเภทความเสี่ยงและองค์ประกอบไม่ใช่โครงสร้างของโครงการ
- คำนวณ `θ = Px Δ Ie/(Vx hsx Cd)` และ `θmax = min[0.25, 0.5/Cd]`
- ถ้า `θ > 0.10` แต่ยังไม่ได้ใช้ second-order analysis ให้สถานะตรวจเพิ่ม; ถ้าเกิน `θmax` ให้ไม่ผ่าน

### 3. Ductility detailing — ACI 318-19 Chapter 18

- Strong column–weak beam แยกกรอบทิศ X/Y: `ΣMnc ≥ 1.2ΣMnb`
- Capacity-design shear ของคานและเสาจาก probable flexural strength โดยใช้ `1.25fy`
- ออกแบบระยะปลอกใหม่ให้รับ `Vu,design = max(Vu,analysis, Ve)`
- คาน: เขตบานพับยาว `2h`, ตรวจ `s ≤ min(d/4, 6db, 150 mm)`
- เสา: เขตบานพับยาว `max(h, lu/6, 450 mm)`, ตรวจ `s ≤ min(bmin/4, 6db, s0)`
- รายงานตาราง capacity shear, ระยะปลอกใช้/ระยะสูงสุด และผลที่จุดต่อทุกจุด

### 4. Calculation report รายชิ้นส่วน

สร้าง audit trail สำหรับคาน เสา พื้น และฐานรากทุกชิ้น โดยแบ่งแต่ละขั้นเป็น:

`Input → Equation → Substituted values → Result → Comparison with criteria`

รายงาน A4 สร้างหน้ารายชิ้นส่วนทุกชิ้น ไม่ใช่เฉพาะชิ้นส่วนวิกฤต

## ผลทดสอบ

| รายการ | ผล |
|---|---|
| Baseline Phase 2 ก่อนแก้ไข | **85/85 ผ่าน** |
| Regression เดิม + Phase 3 | **91/91 ผ่าน** |
| Phase 3 tests ใหม่ | **6/6 ผ่าน** |
| Solver strict TypeScript | **ผ่าน** |
| Web TypeScript syntax (`tsc --noEmit --noCheck`) | **ผ่าน** |
| Transpile ไฟล์ web TS/TSX | **54/54 ไฟล์, 0 diagnostics** |
| Integrated smoke test อาคาร 2 ชั้น | P-Δ ลู่เข้า, drift 4 แถว, ductility 16 ชิ้น/16 joint-direction, calculation report 24 รายการ |

`npm test` โดยตรงต้องมี `node_modules`; ใน container นี้ `npm ci` ถูก package-feed proxy ปฏิเสธ `@cloudflare/workers-types` ด้วย 403 จึง compile ชุดทดสอบ TypeScript และรันไฟล์ทดสอบเดียวกันด้วย local Vitest-compatible harness เช่นเดียวกับ Phase 1/2

## ไฟล์ที่เปลี่ยน

### ไฟล์ใหม่

1. `packages/solver/src/phase3.ts`
2. `packages/solver/test/phase3.test.ts`
3. `PHASE3_CHANGELOG.md`

### ไฟล์แก้ไข

4. `packages/solver/src/design.ts`
5. `packages/solver/src/index.ts`
6. `apps/web/src/components/Report.tsx`
7. `apps/web/src/components/Brand.tsx`
8. `README.md`
9. `package.json`
10. `package-lock.json`

## ข้อจำกัดที่ต้องตรวจโดยวิศวกร

- ค่า drift limit เริ่มต้น 0.020h; ต้องเลือกค่าที่เข้มกว่าตาม Risk Category และองค์ประกอบไม่ใช่โครงสร้างของโครงการ
- Strong column–weak beam แยกตามแกน global X/Y; กรอบเอียงหรือเรขาคณิตซับซ้อนต้องตรวจระนาบกรอบเพิ่มเติม
- ค่า effective length factor เริ่มต้น `k=1.0`; โมเดลที่ต้องใช้ค่าอื่นควรตรวจจากสภาพยึดรั้งจริง
- รายงานเป็นเครื่องมือช่วยออกแบบ ผู้ออกแบบต้องตรวจแบบ รายละเอียดรอยต่อ และลงนามรับรองก่อนใช้งาน
