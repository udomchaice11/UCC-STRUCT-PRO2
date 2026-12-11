# UCC STRUCT Phase 4 — File Connectivity

รุ่น 0.7.0

## ขอบเขตที่พัฒนา

### 1. SAFE `.f2k` / `.$sf` read และ write

- เพิ่มโมดูล `packages/solver/src/io/f2k.ts` แยกจาก SAP2000 `.s2k` เพื่อไม่ตีความตาราง slab-centric ของ SAFE เป็น frame model
- ตรวจชนิดไฟล์จากนามสกุลและ `ProgramName=SAFE`
- อ่าน/เขียนหน่วยแรงและความยาว แล้วแปลงเป็นระบบภายใน kN-m
- รองรับข้อมูลที่ UCC มีใน model schema:
  - point coordinates
  - beam/column line objects และหน้าตัด
  - slab shell สี่จุดและ slab properties
  - restraints และ point springs 6 DOF
  - load patterns / linear static cases
  - point, surface และ line distributed loads
  - linear load combinations
  - วัสดุคอนกรีตหลัก
- ส่งออก design strips จาก slab panels เมื่อปลายแนว strip ตรงกับ point ของโมเดล
- คง SAFE แบบเดิม (แปลน DXF + แรงฐาน CSV) เป็นตัวเลือกสำรอง

### 2. DWG และ SKP

- ไม่ผูก LibreDWG เพราะ GPL อาจกระทบการใช้งานเชิงพาณิชย์ของบริษัท
- ไม่รวม ODA SDK เพราะต้องมีไลเซนส์และ native/server integration ที่อยู่นอกเว็บเบราว์เซอร์
- `.dwg` แสดงคำแนะนำให้บันทึกเป็น DXF ก่อน
- `.skp` แสดงคำแนะนำให้ export เป็น DAE/IFC/DXF ก่อน
- DXF, IFC และ DAE ที่มีอยู่ยังเป็นเส้นทางหลักโดยไม่เพิ่ม dependency หรือลิขสิทธิ์ใหม่

### 3. ชุด benchmark สำหรับโปรแกรมจริง

โฟลเดอร์ `packages/solver/benchmarks/connectivity` มี:

- `frame-portal.s2k`, `frame-portal.e2k`, `frame-portal.mgt`
- `safe-slab.f2k`
- source models `.ucc.json`
- `expected-results.json` พร้อมค่าอ้างอิงจาก UCC และ tolerance ราย metric
- `actual-results-template.csv` สำหรับกรอกผล SAP2000 / ETABS / midas / SAFE จริง
- `README.md` ขั้นตอนเปิดไฟล์ รัน และบันทึก import warnings/manual edits

สร้างใหม่ได้ด้วย:

```bash
node --import tsx packages/solver/scripts/generate-connectivity-benchmarks.ts
```

ไฟล์ benchmark เป็นการเตรียมชุดตรวจเทียบ ยังไม่อ้างว่า verified กับโปรแกรมจริงจนกว่าจะเปิดด้วยโปรแกรมและไลเซนส์จริง แล้วกรอกผลใน template

## ข้อจำกัดที่ต้องทราบ

- UCC shell schema เป็น quadrilateral 4-node; area SAFE ที่มีจำนวนจุดไม่เท่ากับ 4 จะถูกข้ามพร้อม warning แทนการสร้าง mesh ที่อาจผิดรูป
- UCC ใช้วัสดุโครงสร้างหลักหนึ่งชนิดในการวิเคราะห์ import ปัจจุบัน; SAFE ที่มีหลายวัสดุจะใช้คอนกรีตตัวแรกพร้อม warning
- Design strips ที่อ่านเข้ามาไม่ได้เก็บเป็นวัตถุอิสระใน model schema; UCC สร้างแถบใหม่จาก slab panel geometry
- ตาราง SAFE รุ่นต่าง ๆ มีชื่อ/field alias ต่างกัน ตัวอ่านรองรับชื่อหลักของ SAFE 2016 และ alias ที่พบใน SAFE/SAP text database
- การยอมรับไฟล์ส่งออกขั้นสุดท้ายต้องทดสอบเปิดใน SAFE/SAP2000/ETABS/midas รุ่นที่บริษัทใช้จริง

## ไฟล์ที่เปลี่ยน

### ไฟล์ใหม่

1. `packages/solver/src/io/f2k.ts`
2. `packages/solver/src/io/benchmark.ts`
3. `packages/solver/test/phase4.test.ts`
4. `packages/solver/scripts/generate-connectivity-benchmarks.ts`
5. `packages/solver/benchmarks/connectivity/*`
6. `PHASE4_CHANGELOG.md`

### ไฟล์แก้ไข

7. `packages/solver/src/io/index.ts`
8. `apps/web/src/pages/Workspace.tsx`
9. `apps/web/src/components/Brand.tsx`
10. `README.md`
11. `package.json`
12. `package-lock.json`

## ผลทดสอบ

| รายการ | ผล |
|---|---|
| Baseline Phase 3 ก่อนแก้ไข | **91/91 ผ่าน** |
| Regression เดิม + Phase 4 | **95/95 ผ่าน (9 test files)** |
| Phase 4 tests ใหม่ | **4/4 ผ่าน** |
| Solver strict TypeScript | **ผ่าน** |
| Web TypeScript syntax (`tsc --noEmit --noCheck`) | **ผ่าน** |
| Benchmark generation | **ผ่าน: 4 target-program files + source/manifest/template** |

`npm ci` ใน container ถูก package-feed proxy ปฏิเสธ dependency ด้วย HTTP 403 จึงรัน test files เดิมและใหม่ด้วย Vitest ที่ติดตั้งอยู่ใน environment โดยตรง ไม่ได้เปลี่ยน test code หรือข้าม test ใด ๆ ส่วน Cloudflare จะติดตั้ง dependency และรัน build จาก source ตามปกติเมื่อ deploy
