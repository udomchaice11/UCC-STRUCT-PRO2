# UCC STRUCT 0.14.0 — Steel systems, Section Designer and precast fabrication

วันที่: 11 ธันวาคม 2026

## ขอบเขตและหลักการ

- พัฒนาต่อจาก `ucc-struct-main-0.13.0-pending-completion.zip` โดยคง root folder `ucc-struct-main/`
- รันชุดทดสอบต้นฉบับ 0.13.0 แยกจาก source ใหม่: **142/142 ผ่าน**
- ไม่ฝังค่า resistance ของ anchor, cellular web-post/Vierendeel, proprietary precast connector หรือแรงดันแบบหล่อที่เอกสาร/ข้อมูลโครงการไม่ได้กำหนด ค่าดังกล่าวเป็น user input และผลเป็น `blocked` จนข้อมูลครบ
- การยืนยัน compactness, LTB และ web slenderness ใน Section Designer เป็นการยืนยันโดยผู้ออกแบบ ไม่ใช่การรับรองอัตโนมัติ

## สิ่งที่เพิ่ม

### 1. Section Designer / Built-up I — ใช้ได้สองโมดูล

- โมดูลอาคาร: `Define › Frame Sections` เพิ่ม Built-up I Designer และ Assign ให้ member ที่เลือก
- โมดูล General/SAP-style: Section Designer อยู่ในหน้าเดียวกับ template และใช้ section ที่คำนวณได้กับโมเดลทันที
- รองรับ flange บน/ล่างไม่เท่ากันใน API
- คำนวณจากองค์ประกอบแผ่นสี่เหลี่ยม:
  - A และ centroid
  - I22/I33 ด้วย parallel-axis theorem
  - S2/S3 และ Z2/Z3 โดยหา plastic neutral axis จากพื้นที่ครึ่งหน้าตัด
  - Aw2/Aw3
  - J เป็นผลรวม Saint-Venant torsion constant ของแผ่นเปิด
- ส่ง Z/Aw เข้า `designSteelMembers()` แล้ว แต่ flexure/shear จะปลด `blocked` เมื่อผู้ใช้ยืนยัน compactness + LTB และ web non-slender ตาม AISC 360-22 Chapters B/F/G
- ไม่คำนวณ warping constant Cw, weld-group strength, residual stress หรือ fabrication tolerance อัตโนมัติ

### 2. Portal frame / tapered frame / PEB / cellular beam

- เพิ่ม template `portal-frame`, `tapered-portal`, `peb`, `cellular-beam`
- Tapered member แทนด้วยหลายช่วง constant-property ตามจำนวน segment ที่ผู้ใช้กำหนด เพื่อให้ solver เดิมวิเคราะห์ได้โดยไม่ปลอม stiffness เฉลี่ยเพียงค่าเดียว
- PEB หลายเฟรมสร้าง longitudinal eave/ridge ties และ roof bracing พร้อม load path DL/LL/W
- Cellular beam ตรวจ geometry, net-web shear yielding screen และ data gate สำหรับ web-post buckling กับ Vierendeel mechanism
- Web-post/Vierendeel ต้องกรอกกำลังจากวิธีที่ตรวจสอบแล้ว/ผู้ผลิตตาม AISC Design Guide 31; ถ้าไม่กรอกผลเป็น `blocked`

### 3. Base plate และจุดต่อเหล็ก

- Base plate:
  - elastic full-contact pressure qavg/qmax/qmin
  - concrete bearing ตาม ACI 318-19 §22.8
  - conservative plate cantilever strip screen อ้าง AISC 360-22 §F11
  - anchor tension/shear เป็น factored capacity จาก anchor design ตาม ACI 318-19 Chapter 17
  - เมื่อ qmin < 0 จะเตือนว่าต้องวิเคราะห์ contact/anchor group และผลเป็น `blocked`
- Connection strength tools:
  - bolt shear ตาม AISC 360-22 §J3.6 และ Table J3.2 โดย Fnv เป็นค่าจากชนิด bolt/thread/hole จริง
  - fillet weld ตาม §J2.4 และ Table J2.5
  - plate shear yielding/rupture ตาม §J4.2
- Hole bearing/tear-out, edge distance, spacing, block shear, eccentric weld group, combined action และ prying ยังเป็นรายการที่ต้องตรวจจาก geometry จริง ไม่ได้อ้างว่าครบ

### 4. Precast — แบบหล่อ, layout/cutting และรอยต่อ

- รองรับ automatic cut และ manual cut lines; manual layout ตรวจ boundary, panel width, opening และ minimum pier ก่อนใช้
- คำนวณจำนวนแผ่น พื้นที่หน้าแผ่น ปริมาตร/น้ำหนักคอนกรีตสด พื้นที่แบบข้าง casting-bed load และจำนวนรอบหล่อ
- หล่อราบ: casting-bed capacity เป็น user input; หล่อแนวตั้ง: fresh-concrete pressure และ form capacity เป็น user input
- handling factor ใช้กับจำนวน lifting inserts โดย SWL ยังเป็นข้อมูลผู้ผลิต
- joint systems:
  - grouted sleeve + loop wet joint: shear friction ตาม ACI 318-19 §22.9 และ sleeve tension screen
  - welded embedded plate / proprietary connector: ต้องกรอก factored shear/tension capacities จาก shop drawing/ผู้ผลิต
- ยังคง wall axial/out-of-plane design ตาม ACI 318-19 §11.5.3, bearing §22.8 และรายละเอียด elevation/horizontal/vertical joint เดิม

## Worked comparison examples

### A. Built-up I 450×200

Input: d=0.450 m, tw=0.008 m, bf(top/bottom)=0.200 m, tf(top/bottom)=0.012 m.

- A = 2(0.200×0.012) + 0.008(0.450−2×0.012) = **0.008208 m²**
- centroid = **0.225 m** จากฐาน
- I33 = Σ(Ic + Ad²) = **2.81809584×10⁻⁴ m⁴**
- I22 = Σ(hb³/12) = **1.60181760×10⁻⁵ m⁴**
- S3 = **1.25248704×10⁻³ m³**, Z3 = **1.41415200×10⁻³ m³**
- Aw2 = tw(hw) = 0.008×0.426 = **0.003408 m²**

A/I/S/Z เป็น geometry calculation; การใช้กำลังดัด/เฉือนยังขึ้นกับ AISC 360-22 Chapters B/F/G และ qualification ที่ผู้ใช้ยืนยัน

### B. Base plate bearing/plate screen

Input: Pu=800 kN, Vu=50 kN, plate 0.50×0.50×0.030 m, column 0.25×0.25 m, f'c=24 MPa, Fy=245 MPa, A2=A1, anchor φVn=100 kN.

- qavg=qmax=qmin=800/(0.50×0.50) = **3,200 kPa**
- φBearing = 0.65×0.85×24,000×0.25 = **3,315 kN**; D/C = **0.2413** — ผ่าน (ACI 318-19 §22.8)
- projection = (0.50−0.25)/2 = **0.125 m**
- strip Mu = qmax·m²/2 = **25.000 kN·m/m**
- φMn = 0.9Fy·t²/4 = **49.6125 kN·m/m**; D/C = **0.5039** — ผ่าน (AISC 360-22 §F11 screen)
- anchor shear D/C = 50/100 = **0.500**; capacity ต้องมาจาก ACI 318 Chapter 17 anchor design

### C. Bolt และ fillet weld

- 4-M20, 1 shear plane, Fnv=330 MPa, Vu=100 kN:
  - φRn=0.75×330×(π20²/4)×4/1000 = **311.018 kN**, D/C=**0.3215** (AISC 360-22 §J3.6/Table J3.2)
- fillet weld 6 mm, effective length 400 mm, FEXX=490 MPa, demand 100 kN:
  - φRn=0.75×0.6×490×0.707×6×400/1000 = **374.144 kN**, D/C=**0.2673** (§J2.4/Table J2.5)

สองตัวอย่างนี้เป็น strength component check; bearing/tear-out/block shear/eccentricity/base metal ต้องตรวจเพิ่มจากรายละเอียดจริง

### D. Precast casting/layout

Input: wall 8.4 m × 4 stories, manual cuts [0,2.8,5.6,8.4] m, no openings, t=0.16 m, casting bed 20 m²/cycle, capacity 10 kPa, proprietary joint φVn=φTn=500 kN.

- 3 panels/story × 4 stories = **12 panels**
- face area = **99.6512 m²**, concrete volume = **15.944192 m³**, wet weight = **382.660608 kN**
- edge form area = **22.144 m²**
- bed load = 24×0.16 = **3.84 kPa** < 10 kPa — ผ่าน
- casting cycles = ceil(99.6512/20) = **5 cycles**
- governing joint shear demand = **180 kN**, D/C=180/500=**0.36** — ผ่าน; tension demand ตัวอย่างนี้เป็น 0 kN

## ผลทดสอบ

| การตรวจ | ผล |
|---|---:|
| Baseline 0.13.0 จาก ZIP ต้นฉบับ | **142/142 ผ่าน** |
| ชุดเดิม + v0.14 tests | **150/150 ผ่าน** |
| TypeScript strict check ฝั่ง solver source | **ผ่าน** |
| TS/TSX syntax parse | **131/131 files ผ่าน** |
| Worked deterministic verification แยก | **6/6 ผ่าน** |
| `npm ci` / official Vitest / Vite production build | **ยังถูกบล็อก HTTP 403 ที่ packagefeedproxy สำหรับ Cloudflare/TypeScript packages** |
| Browser/WebGL/UI E2E | **ยังไม่ได้ทดสอบใน browser จริง** |

หมายเหตุ: ชุด 142/150 รันจาก test source เดิมด้วย local Vitest-compatible harness เพราะ registry ติด HTTP 403; จึงรัน assertion/test bodies ครบ แต่ไม่ได้ใช้ binary `vitest` จาก npm ใน environment นี้

## สถานะ

| รายการ | สถานะ | ขอบเขต/สิ่งที่ยังค้าง |
|---|---|---|
| Section Designer Built-up I สองโมดูล | Done | Cw/weld/fabrication tolerance ไม่คำนวณ |
| AISC flexure/shear จาก Z/Aw | Done แบบ data-gated | ต้องยืนยัน compactness/LTB/web slenderness |
| Portal frame | Done | ต้องตรวจ design parameters/loads ของโครงการ |
| Tapered portal/PEB | Done สำหรับ analysis model | ใช้ segmented stiffness; ยังไม่มี code optimization อัตโนมัติ |
| Cellular beam | Partial/Data-gated | shear screen พร้อม; web-post/Vierendeel ต้อง verified capacities |
| Base plate | Partial/Data-gated | bearing/plate screen พร้อม; anchor/contact/prying ต้องข้อมูลจริง |
| Bolt/weld/plate connection | Partial/Data-gated | component strength พร้อม; geometry-specific limit states ยังไม่ครบ |
| Precast panel cutting/layout | Done | manual/auto layout และ opening/pier checks |
| Precast casting/formwork | Done แบบ data-gated | form/bed capacities และ fresh pressure ต้องกรอกจากงานจริง |
| Precast joints | Done สำหรับ sleeve-loop; data-gated สำหรับระบบอื่น | proprietary/welded capacity ต้อง shop drawing/vendor |
| Production build/browser | Not tested | registry HTTP 403; ต้องทดสอบหลัง push/deploy |
