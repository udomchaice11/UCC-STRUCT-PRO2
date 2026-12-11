# Phase 1 — Analysis Core Upgrade

วันที่ตรวจสอบ: 2026-12-10

## สิ่งที่พัฒนา

- เปลี่ยน production static solver จาก Skyline/RCM เป็น sparse Cholesky LLᵀ พร้อม block AMD ordering, supernode detection และ WASM numeric micro-kernel โดยยังรันใน Web Worker เดิม
- เพิ่ม Modal analysis จาก Mass Source ด้วย inverse subspace iteration: period, frequency, animated mode shape, participation factor และ effective mass ratio
- เพิ่ม Response Spectrum ตามข้อมูล มยผ. 1301/1302-61 ที่เก็บในโมเดล รองรับ CQC/SRSS และ scale base shear ไม่น้อยกว่าวิธีแรงสถิตเทียบเท่า
- เพิ่ม P-Δ/P-δ ด้วย consistent geometric stiffness และ iteration จนลู่เข้า แล้วแก้ทุก load case/combination ด้วย tangent stiffness ที่ลู่เข้า
- เพิ่ม joint springs 6 ทิศใน `model.springs` และ helper `winklerSpring` / `pileGroupSpring`
- เพิ่ม Analysis Setup, ตาราง Modal/Spectrum/P-Delta, animated mode shape และ displacement envelope ในเว็บ
- เพิ่มขีดจำกัดตัวสร้างโมเดลจาก 6,000 เป็น 50,000 node และขยาย worker timeout เป็น 10 นาที

## ผลตรวจสอบ

| การตรวจ | ผล |
|---|---|
| Existing + Phase 1 solver tests (local compatible harness) | **79/79 ผ่าน** |
| TypeScript strict type-check ของ `packages/solver/src/index.ts` | **ผ่าน** |
| TSX syntax validation: Workspace, Panels, Viewport, Report | **ผ่าน** |
| เทียบ sparse Cholesky กับ Skyline เดิม: displacement/reaction/member force 7,296 ค่า | ค่าต่างสูงสุดแบบ scaled relative = **4.39×10⁻¹⁴** |
| 30,000-node sparse benchmark (axial chain regression) | **29,999 equations, 59,997 factor nonzeros, 1.68 s, heap +88.1 MB**, tip error 3.07×10⁻¹² m |
| Modal + CQC spectrum + P-Delta smoke test | **ผ่าน**; P-Delta ลู่เข้าและ spectrum scale ถึง static base shear |
| Embedded WASM kernel | **โหลดและคำนวณผ่าน** |

### ข้อจำกัดของสภาพแวดล้อมตรวจสอบ

การเรียก `npm ci` / `npm test` โดยตรงเริ่มต้นไม่ได้ เพราะ package registry ตอบ `403 Forbidden` ขณะดาวน์โหลด `@cloudflare/workers-types`; จึงไม่มี `vitest`/Vite dependencies ใน container นี้ การตรวจ solver ทั้งหมดทำโดย compile TypeScript แล้วรันไฟล์ทดสอบเดิมทุกไฟล์ด้วย local Vitest-compatible assertion harness (ไม่มีการแก้เนื้อหาชุดทดสอบเดิม) ส่วน full web build ต้องรันอีกครั้งใน CI/เครื่องที่เข้าถึง npm registry ได้

## ไฟล์ที่เปลี่ยน

- `README.md`
- `PHASE1_CHANGELOG.md`
- `packages/solver/src/analyze.ts`
- `packages/solver/src/advanced.ts` (ใหม่)
- `packages/solver/src/sparse.ts` (ใหม่)
- `packages/solver/src/wasmKernel.ts` (ใหม่)
- `packages/solver/src/springs.ts` (ใหม่)
- `packages/solver/src/frame.ts`
- `packages/solver/src/types.ts`
- `packages/solver/src/thai.ts`
- `packages/solver/src/index.ts`
- `packages/solver/test/phase1.test.ts` (ใหม่)
- `apps/web/src/lib/modelSize.ts`
- `apps/web/src/pages/Workspace.tsx`
- `apps/web/src/components/Panels.tsx`
- `apps/web/src/components/Viewport.tsx`
- `apps/web/src/components/Report.tsx`
