# UCC STRUCT Phase 5 — Verification

รุ่น 0.8.0

## ขอบเขตที่พัฒนา

### 1. ชุด benchmark เทียบคำตอบทฤษฎี

ขยาย `packages/solver/src/benchmarks.ts` ให้รองรับ tolerance รายกรณี สถานะผลจากโปรแกรมภายนอก และผลสรุปพร้อม % difference โดยเพิ่ม/จัดชุด Phase 5 จำนวน 5 กรณี:

1. คานต่อเนื่องสองช่วงเท่ากัน — Clapeyron three-moment equation
2. Portal frame ฐานยึดแน่น — slope-deflection
3. Modal ของ shear building 3 ชั้น — closed-form eigenvalues/periods
4. แผ่นรองรับอย่างง่าย — Timoshenko/Mindlin Navier series รวม transverse shear
5. Portal หนึ่งชั้น P-Δ — AISC 360 Appendix 8 story amplifier B2

ผลคำตอบทฤษฎีผ่าน 5/5 กรณี รวม 13 metrics ค่าแตกต่างสูงสุดคือแผ่น Timoshenko/Mindlin 4.771347% ภายในเกณฑ์ 5%; AISC P-Δ ต่าง 1.334365% ภายในเกณฑ์ 2%

### 2. ผล SAP2000 / ETABS / midas / SAFE

สถานะทุกกรณี: **pending — awaiting results from the real programs**

ไม่มีการสร้างหรือสมมติค่าจากโปรแกรมภายนอก เพิ่ม `packages/solver/benchmarks/verification/actual-results-template.csv` ที่เว้น `actual_value` ว่าง พร้อมแถวสำหรับโปรแกรมเป้าหมายและไฟล์ `expected-results.json` สำหรับนำผลจริงมาเทียบภายหลัง

### 3. Verification Manual PDF ในโปรแกรม

เพิ่ม `apps/web/public/verification-manual.pdf` ขนาด A4 จำนวน 9 หน้า มี:

- ขอบเขต วิธีเทียบ และสูตร % difference
- รายละเอียดโมเดลและคำตอบอ้างอิงทั้ง 5 กรณี
- Theory, UCC, หน่วย, % difference, tolerance และ PASS/FAIL ของทุก metric
- ป้ายสถานะ external comparison ว่า pending ชัดเจน
- ขั้นตอนกรอก `actual-results-template.csv` เมื่อได้ผลจากโปรแกรมจริง

เปิด PDF ได้จาก Help → Verification Manual และลิงก์ในแผง Benchmark

## ไฟล์ที่เปลี่ยน

### ไฟล์ใหม่

1. `PHASE5_CHANGELOG.md`
2. `packages/solver/test/phase5.test.ts`
3. `packages/solver/benchmarks/verification/README.md`
4. `packages/solver/benchmarks/verification/expected-results.json`
5. `packages/solver/benchmarks/verification/actual-results-template.csv`
6. `apps/web/public/verification-manual.pdf`

### ไฟล์แก้ไข

7. `packages/solver/src/benchmarks.ts`
8. `packages/solver/src/index.ts`
9. `packages/solver/test/solver.test.ts`
10. `apps/web/src/components/Panels.tsx`
11. `apps/web/src/pages/Workspace.tsx`
12. `apps/web/src/components/Brand.tsx`
13. `README.md`
14. `package.json`
15. `package-lock.json`

## ผลทดสอบ

| รายการ | ผล |
|---|---|
| Baseline Phase 4 ก่อนแก้ไข | **95/95 ผ่าน (9 test files)** |
| Regression เดิม + Phase 5 | **100/100 ผ่าน (10 test files)** |
| Theory verification | **5/5 cases, 13/13 metrics ผ่าน** |
| Phase 5 registry/pending-state test | **ผ่าน** |
| Solver strict TypeScript | **ผ่าน** |
| Web TypeScript syntax (`tsc --noEmit --noCheck`) | **ผ่าน** |
| Verification Manual | **PDF A4 9 หน้า เปิดและ extract text ได้** |

`npm ci` ใน container ถูก npm registry/package-feed ปฏิเสธด้วย HTTP 403 จึงใช้ TypeScript compiler ที่ติดตั้งอยู่ compile source/test ชุดเดิมโดยไม่แก้หรือข้าม test แล้วรันด้วย Vitest-compatible assertion harness ภายนอก repo; ทั้ง baseline 95 และ final 100 tests ผ่าน ส่วน source ใน repo ยังคงเป็น Vitest ปกติสำหรับ `npm test` เมื่อ environment ติดตั้ง dependency ได้
