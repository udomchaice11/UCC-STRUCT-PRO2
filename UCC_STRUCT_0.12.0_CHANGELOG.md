# UCC STRUCT 0.12.0 — Easy Modeling, Load Path, Torsion and General Structures

พัฒนาต่อจาก `ucc-struct-main-0.11.0-thai-ministerial.zip` โดยคงโฟลเดอร์ราก `ucc-struct-main/`.

## A — Easy modeling

- Wizard เพิ่มขั้น **ระบบอาคารและหลังคา** พร้อม helper ที่เลือกได้:
  - shear walls คู่, lift core 4 ด้าน, บันไดสองช่วง, ห้องเครื่องลิฟต์
  - ถังน้ำบนดาดฟ้า, ถังน้ำใต้ดิน, lift pit, กำแพงกันดิน
  - building joint/attachment marker, เสาเหล็กผสม คสล., ฐานรากเสาเข็มตั้งต้น
- Helper ทุกตัวเขียน trace ลง `model.meta.features` พร้อมรายการ node/member/shell ที่สร้างหรือรับโหลด
- คงความสามารถเดิม: วาดอิสระ, คลุมเลือก, right-click cancel, assign รายชิ้น/กลุ่ม และโหลดรายคาน/พื้น

## B — Roofs

- Preset: RC roof deck, steel gable, hip และ shed
- เลือก truss family Pratt / Howe / Warren / Fink; สร้าง rafter, ridge, purlin และ plan bracing
- Solar SDL แปลงเป็น line load ที่ trace ได้โดยไม่ซ้ำเมื่อ auto-mesh slab
- Dummy wall/parapet ลงคานขอบหลังคาโดยตรงและบันทึก source

## C — Traceable load path

- เพิ่ม `slabLoadPathChecks(frameModel, femModel, caseId)`
- หน้าต่าง Hand check มีแท็บ **Load path พื้น** แสดง A, q, tributary total, FEM shell total, % ต่าง และ receiver chain
- แยกชัดเจนว่า total load ต้องตรงกัน แต่ redistribution ลงคาน/เสา/กำแพงอาจต่างตาม stiffness

## D — Results

- รูปเสียรูปทุก load case / combination ใช้สีตาม displacement magnitude
- Modal และ response-spectrum ใช้ shape เดียวกันใน Viewport
- เพิ่ม Play/Stop และ step slider −100…+100% ใน Results Dock
- แรงภายใน N, V2, V3, T, M2, M3, shell M11/M22/Mmax และ joint reactions FX/FY/FZ/MX/MY/MZ ยังคงเลือกแยกได้
- Design ratio heat map และ strength-combination envelope เดิมยังทำงาน; regression tests ผ่าน

## E — Wind and seismic torsion

- มยผ. 1311-50 ข้อ 2.8 / รูป 2.2 และ ASCE directional cases:
  - A/1 = 100% แกนหลัก
  - B±/2± = 75% + torsion จาก e = ±0.15B
  - C/3 = 75% สองแกนพร้อมกัน
  - D±/4± = 0.5625 สองแกน + torsion
- Wind Engine เก็บ pattern ใน case id เช่น `W000-BP` และแสดง Fx, Fy, Mz รายชั้นพร้อมสมการแทนค่า
- สำหรับ มยผ. 1301/1302-61 เมื่อเลือกวิธีไทยและ rigid diaphragm สร้าง `EX+T`, `EX-T`, `EY+T`, `EY-T` ด้วย accidental eccentricity ±5%
- เพิ่ม `accidentalTorsionAmplification`: Ax = (δmax/1.2δavg)² จำกัด 1.0–3.0
- เพิ่มตัวตรวจ irregularity ครบ horizontal H1–H5 และ vertical V1–V5 ตาม §2.4.2
- เติมระบบโครงสร้างในตาราง 2.3-1 จำนวน 28 แถว พร้อม R, Ω0, Cd และประเภท ข/ค/ง

### ขอบเขตที่ยังไม่เสร็จเต็ม

- วิธีพลศาสตร์ มยผ. 1311-50 บท 4: โปรแกรมใช้ directional/torsion pattern และแจ้งให้ตรวจ แต่ยังไม่ได้คำนวณ `CT′`, `FT`, `nT`, across-wind และ torsional resonance ตามสมการ 4-12 ถึง 4-21 แบบเต็ม
- Wind surface zoning สำหรับหลังคา/ผนังรูปทรงอิสระยังไม่แตก edge/corner polygon แบบละเอียดครบทุกทรง

## F — Foundations and below grade

- Pile foundation helper ใช้โครงสร้างข้อมูล foundation เดิมและยังต้องกรอกกำลัง/สปริงก่อน feedback analysis
- Lift pit และ underground tank เป็น shell box เชื่อมกับโมเดลเดียวกัน พร้อม fixed base และแรงดิน/น้ำเฉลี่ยตั้งต้น
- Retaining wall เป็น shell พร้อม lateral pressure ตั้งต้น; ต้องยืนยัน Ka, γ, surcharge และ water table

## G — SAP-style general structures

- เปิด route `#general` จากหน้า Home
- Presets: Pratt/Howe/Warren truss, gable roof, sign frame, space frame
- ใช้ solver, load cases, combinations, Modal และ Viewport/diagram ชุดเดียวกับโหมดอาคาร
- **ยังไม่มี steel code design AISC 360**; โมดูลนี้วิเคราะห์ frame/truss และแสดงผลเท่านั้น

## การทดสอบ

- Regression เดิม: **131/131 ผ่าน**
- เพิ่มชุดทดสอบ 0.12.0: **5/5 ผ่าน**
- รวม: **136/136 ผ่าน** โดยรัน test files เดิมทั้งหมดผ่าน Vitest-compatible local harness (ใช้เพราะดาวน์โหลด Vitest จาก registry ไม่ได้)
- TypeScript solver strict type-check: ผ่าน
- TS/TSX syntax transpile: 59/59 files, syntax errors 0
- ไม่สามารถ `npm ci`/Vite production build ได้ เพราะ package registry proxy ตอบ 403 สำหรับ dependency download
- ไม่ได้เปิดใช้งานใน browser/WebGL จริงในสภาพแวดล้อมนี้

## เอกสารมาตรฐานที่ตรวจ

- `KM WindCode.pdf`: มยผ. 1311-50 ข้อ 2.8, รูป 2.2 และบท 4.4–4.5
- `มยผ. 1301+1302-61.pdf`: ตาราง 2.3-1, §2.4.2, §3.5.2–3.5.3 และ §4.2.5
