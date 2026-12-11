# UCC STRUCT 0.15.0 — Precast lifting/openings และ PT beam design

วันที่: 11 ธันวาคม 2026

## ขอบเขตและหลักการ

- พัฒนาต่อจาก `ucc-struct-main-0.14.0-steel-peb-precast.zip` โดยคง root folder `ucc-struct-main/`
- ไม่ฝังค่า capacity ของ lifting insert, proprietary hardware หรือกำลังเฉือน PT ที่เอกสารโครงการไม่ได้กำหนด ค่าเหล่านี้เป็น user input และผลจะเป็น `blocked`/`warn` จนผู้ใช้ออกแบบยืนยัน
- งานใหม่นี้เป็น preliminary structural design/check; shop drawing, rigging plan, insert qualification และ tendon detailing ยังต้องตรวจและลงนามโดยวิศวกรผู้รับผิดชอบ

## สิ่งที่เพิ่มและแก้ไข

### 1. Precast — จุดยกและ rigging equilibrium

เพิ่มใน `precast.ts` และ UCC Design:

- จุดยกแสดงเป็นพิกัด x/y บนแผ่นแต่ละแผ่น
- หาจุดศูนย์ถ่วงสุทธิของแผ่นโดยหักช่องเปิดจริง
- กระจายแรงปฏิกิริยาจุดยกด้วยสมดุลแรงและโมเมนต์ของ rigid strip:
  - `ΣRi = handling factor × W`
  - `ΣRi xi = (handling factor × W) xCG`
- แปลงแรงแนวดิ่งเป็นแรงในสลิง `Ti = Ri × imbalance / sin θ`
- เปรียบเทียบกับ `liftSWL` ที่ผู้ใช้กรอก และรายงาน D/C ต่อจุด
- ถ้าไม่ได้กรอกระยะ inset ใช้ตำแหน่งกลศาสตร์ `a=(1−1/√2)L/2` สำหรับแถบสม่ำเสมอสองจุด พร้อมคำเตือนให้ยืนยันกับ rigging geometry จริง
- คำนวณ `As,hanger = Ti×1000/(0.90fy)` เป็น **steel-tension screen เท่านั้น** ไม่แทน concrete breakout/splitting, edge distance, embed reinforcement หรือ insert qualification
- ต้องยืนยัน SWL, handling factor, sling angle, imbalance factor และ embed detail ก่อนสถานะยกจะพ้น `blocked`

การคำนวณจุดยกส่วนนี้ใช้ statics และข้อมูลผู้ใช้ ไม่ได้อ้างว่าเป็น capacity ตาม code/ผู้ผลิต หากต้องใช้ PCI Design Handbook, EN 13155 หรือระบบ insert เฉพาะ ต้องนำค่า qualified capacity และรายละเอียดจากผู้ผลิต/rigging engineer มากรอกและตรวจเพิ่ม

### 2. Precast — ช่องเปิดและเหล็กเสริมรอบช่องเปิด

- ตรวจช่องเปิดอยู่นอกความยาว/ความสูงชั้น ขนาดไม่เป็นบวก และช่องเปิดซ้อนทับกัน
- คงการตรวจแนวตัดแผ่นไม่ผ่านช่องเปิดและ minimum pier จากรุ่น 0.14.0
- ชดเชยเหล็กกระจายขั้นต่ำที่ถูกช่องเปิดตัด:
  - jamb ต่อข้าง = ครึ่งหนึ่งของเหล็กแนวดิ่งที่ถูกตัดด้วยความกว้างช่องเปิด
  - header/sill ต่อขอบ = ครึ่งหนึ่งของเหล็กแนวนอนที่ถูกตัดด้วยความสูงช่องเปิด
- เลือกจำนวน DB จากขนาดเหล็กเสริมรอบช่องเปิดที่ผู้ใช้กำหนด และแสดง As required/provided
- อ้างอิง ACI 318-19 §11.6.1 สำหรับเหล็กขั้นต่ำผนัง และ Chapter 25 สำหรับ development/splice
- ยังไม่คำนวณกำลัง lintel/sill, diagonal cracking หรือแรงเฉพาะรอบช่องเปิด เพราะต้องมี load path, bearing และรายละเอียด anchorage จริง

### 3. PT slab — แก้เครื่องหมายความเค้นจาก tendon eccentricity

- แก้สูตร rectangular-section stress ให้สอดคล้องกับนิยาม `e` บวกเหนือ centroid และ positive moment เป็น sagging:
  - `ftop = −P/A − Pec/I − Mc/I`
  - `fbottom = −P/A + Pec/I + Mc/I`
- ดังนั้น tendon ต่ำกว่า centroid จะทำให้ด้านล่างเกิดแรงอัดและด้านบนคลายแรงอัด/เกิดแรงดึง ซึ่งตรงกับกลศาสตร์
- workflow PT slab เดิมยังอยู่ครบ: loss, PT-Transfer/PT-Final, shell, strip stress/strength, punching, balanced load, deflection, calculation steps และ DXF
- อ้างอิง ACI 318-19 Chapters 18, 22 และ 24 ตาม workflow เดิม

### 4. PT beam — standalone design ใหม่

เพิ่ม `ptBeam.ts` และชนิด **PT Beam** ใน UCC Design:

- คานช่วงเดียวรองรับอย่างง่าย รับ uniform transfer/dead/live line loads
- ใช้ `ptTendonForces()` เดียวกับ PT slab สำหรับ friction, wobble, anchor set, one-end/two-end stressing และ long-term loss
- ตรวจ transfer/service top-bottom stress ทุก profile point
- ตรวจ flexural strength ด้วย `fps` preliminary screen และคำนวณ bonded steel ที่ต้องเสริมจาก residual moment
- minimum bonded reinforcement เป็น user input; ถ้าเป็นศูนย์จะเตือนและไม่อ้างว่าออกแบบขั้นสุดท้าย
- ตรวจ shear ด้วย conservative nonprestressed `φVc=0.75×0.17√f'c bwd` ตาม ACI 318-19 §22.5.5.1 และรายงาน `Av/s` ที่ต้องการ
- final PT shear capacity ต้องกรอกจากวิธีที่ตรวจสอบแล้วตาม §22.5.8; โปรแกรมไม่เดาค่า
- รายงานสมการ การแทนค่า ผล และเกณฑ์สำหรับ tendon loss, service stress, strength และ shear
- อ้างอิง ACI 318-19 Chapters 18, 20, 22 และ 24; `fps` เป็น preliminary screen ที่สอดคล้องกับ workflow PT slab เดิม ไม่แทน bonded/unbonded tendon qualification และรายละเอียด anchorage zone

PT beam รุ่นนี้ยังเป็น standalone UCC Design object ไม่ได้เพิ่ม `MemberKind` ใหม่ใน frame solver จึงยังไม่ดึง secondary moments จาก restraint หรือ frame-analysis envelope อัตโนมัติ

## Worked comparison examples

### A. Precast panel W1-1A — จุดยกและช่องเปิด

Input หลัก: panel 2.54×2.98 m, t=0.16 m, ช่องเปิด 0.90×2.10 m, W=21.808128 kN, handling=1.5, sling angle=60°, imbalance=1.10, SWL=25 kN/insert, DB12 รอบช่องเปิด.

- น้ำหนักออกแบบยก = `1.5×21.808128` = **32.712192 kN**
- net centroid หลังหักช่องเปิด = **1.143539 m** จากขอบซ้าย
- จุดยกอัตโนมัติ x = **0.371974, 2.168026 m**
- rigid-strip reactions = **18.659389, 14.052803 kN**
  - ΣR = **32.712192 kN** ตรงกับน้ำหนักออกแบบ
  - ΣRx = **32.712192×1.143539 kN·m**
- sling tension หลัง imbalance/angle = **23.700607, 17.849457 kN**
- D/C ต่อ SWL = **0.948024, 0.713978** — ผ่านเมื่อข้อมูล lifting plan ได้รับการยืนยัน
- steel-tension hanger screen = **67.52, 50.85 mm²/จุด**; embed/breakout ใช้รายละเอียด qualified insert

Opening replacement steel ตาม ACI 318-19 §11.6.1:

- jamb required ต่อข้าง = **88.36 mm²** → 1-DB12 = **113.10 mm²**
- header/sill required ต่อขอบ = **366.52 mm²** → 4-DB12 = **452.39 mm²**
- ต้องตรวจ lintel/sill strength และ development ตาม Chapter 25 เพิ่ม

### B. PT beam PTB1

Input: L=10 m, b×h=400×800 mm, f'c=40 MPa, f'ci=30 MPa, D=18 kN/m, L=8 kN/m, transfer load=14 kN/m, 2 tendons×6 strands, strand 98.7 mm²/fpu 1860 MPa, jacking=0.75fpu, profile 550–120–550 mm, confirmed loss inputs, As,min=600 mm², verified φVn=250 kN.

- Pjack = **826.119 kN/tendon**
- Ptransfer average รวม = **1,426.005 kN**; transfer loss = **13.693%**
- Pfinal average รวม = **1,212.104 kN**; final loss = **26.639%**
- transfer stresses ที่ 0/0.5/1.0L (top/bottom MPa):
  - **−10.055 / +0.591**
  - **+0.825 / −9.782**
  - **−8.837 / +0.520**
  ทุก station ผ่าน limit เริ่มต้นที่ใช้ใน workflow
- service stresses ที่กลางช่วง = **−3.430 / −4.184 MPa** — ผ่าน
- `Mu=(1.2D+1.6L)L²/8` = **430.000 kN·m**
- fps = **1,098.521 MPa**, φMpt = **740.253 kN·m**
- ใช้ As,min 600 mm² → **2-DB20**, strength D/C = **0.477476**
- Vu = **172.000 kN**, conservative φVc screen = **219.336 kN**
- verified shear D/C = 172/250 = **0.688**
- overall เป็น `warn` เพราะ secondary moments, anchorage-zone bursting/spalling, camber/long-term deflection, fire และ tendon detailing ยังไม่รวม

## ผลทดสอบ

| การตรวจ | ผล |
|---|---:|
| `npm test` ก่อนแก้ | เรียกแล้ว แต่ไม่มี `vitest` ใน ZIP |
| `npm ci` | ไม่ผ่าน — package feed ตอบ HTTP 403 ที่ `@cloudflare/workers-types` |
| Untouched 0.14.0 baseline ด้วย local Vitest-compatible harness | **150/150 ผ่าน (18 files)** |
| 0.15.0 full solver suite ด้วย harness เดียวกัน | **157/157 ผ่าน (19 files)** |
| Tests ใหม่ v0.15 | **7/7 ผ่าน** |
| Solver strict TypeScript | **ผ่าน** |
| TS/TSX syntax parse | **135/135 files ผ่าน, 0 syntax errors** |
| Official Vitest / Vite production build | **ไม่ได้รัน เพราะ dependency install ถูกบล็อก 403** |
| Browser/WebGL/UI E2E | **ยังไม่ได้ทดสอบใน browser จริง** |

Local harness อยู่ภายนอก source tree ใช้ compile และรัน test source เดิมทุกไฟล์โดยไม่แก้หรือข้าม test; ไม่ได้อ้างว่าเป็น official Vitest binary

## สถานะงาน

| รายการ | สถานะ | ขอบเขต/สิ่งที่ยังค้าง |
|---|---|---|
| Precast lifting-point coordinates/statics/sling tension | Done แบบ data-gated | SWL/rigging/embed ต้องผู้ใช้ยืนยัน |
| Insert concrete breakout/splitting/edge/embed qualification | Not done | ต้องใช้ระบบ insert และข้อมูลผู้ผลิตจริง |
| Opening geometry/overlap/panel-cut/minimum pier | Done | ช่องเปิดยังซ้ำทุกชั้นตาม schema เดิม |
| Opening replacement reinforcement | Done แบบ preliminary | lintel/sill/diagonal/anchorage ต้องตรวจเพิ่ม |
| PT slab loss/staged shell/strip/punching/deflection/DXF | Done เดิม + regression | opening/free-edge punching perimeter ยังไม่อัตโนมัติ |
| PT slab eccentric-stress sign | Done และมี regression |
| PT beam standalone stress/strength/shear workflow | Done แบบ preliminary/data-gated | simple span + uniform load เท่านั้น |
| PT beam integrated frame member/secondary moments | Partial/Not done | ยังไม่เพิ่ม MemberKind และ analysis envelope อัตโนมัติ |
| PT beam anchorage zone/camber/long-term deflection/fire | Not done | ต้องข้อมูลระบบ tendon และโครงการ |
| Production build/browser test | Not tested | package feed 403 |
