# UCC STRUCT Phase 2 — Shell FEM

รุ่น 0.5.0

## ฟังก์ชันที่เพิ่ม

- Shell element 4 จุดต่อ 6 DOF/node รวม membrane, Mindlin/MITC4 plate, reduced shear integration, hourglass control และ drilling DOF แบบสอดคล้องกับ in-plane rotation
- Shell ใช้ local plane อิสระ จึงใช้กับพื้นแนวนอน ผนัง และ core แนวตั้งได้ และต่อกับ frame ที่ node เดียวกันโดยตรง
- `autoMeshSlabs()` สร้าง mesh ตามขอบแผง/กริดคาน–เสา แบ่งช่วงตามขนาดสูงสุด และเพิ่มเส้นแบ่งละเอียดบริเวณหัวเสา
- Area loads ของแผงพื้นถูกถ่ายเข้า shell; ลบ frame tributary loads ของแผงที่ mesh แล้วเพื่อไม่ให้น้ำหนักซ้ำ
- PT equivalent loads ส่งแรงอัด แรงยกตัวจาก profile และโมเมนต์เยื้องศูนย์เข้าจุด shell mesh ใน Load Case `PT`; layout Phase 1 ที่เคยเลือก frame transfer จะถูกย้ายเข้า shell เมื่อวิเคราะห์ด้วย mesh
- ผล shell ที่จุดกึ่งกลาง: N11/N22/N12, M11/M22/M12, Q13/Q23, principal Mmax/Mmin และมุม principal
- หน้าจอผลวิเคราะห์เพิ่ม contour M11/M22/Mmax พร้อม SAFE-style column/middle design-strip overlay
- `designStrips()` และ `designStripForces()` รวม M11/M22 ตามความกว้างแถบ
- `checkPunchingShear()` ตาม ACI 318-19 §22.6 รองรับ interior/edge/corner, กำหนด b0 เอง และรวม elastic perimeter stress จาก unbalanced moment
- Check Model ตรวจ topology/material/load ของ shell และสมดุล area load แทนการบังคับว่าทุกพื้นต้องมีคานขอบ

## Verification

| รายการ | ผล |
|---|---|
| Existing Phase 1/regression + Phase 2 tests (local compatible harness) | **85/85 ผ่าน** — เดิม 79 + ใหม่ 6 |
| TypeScript strict type-check ของ solver entry graph | **ผ่าน** |
| Syntax validation ของไฟล์เว็บที่แก้ไข 6 ไฟล์ | **ผ่าน** |
| Rigid-body energy ของ shell patch | **2.27×10⁻¹³** (ใกล้ศูนย์) |
| Constant membrane patch: N11/N22/N12 | **ตรง analytical solution** |
| Simply-supported square plate 4×4 m, q=10 kPa, t=200 mm | textbook 0.4989 mm; mesh 1.0 m = 0.5451 mm; mesh 0.5 m = 0.5277 mm |
| Mesh convergence | mesh 0.5 m ใกล้ textbook กว่า mesh 1.0 m |
| Vertical wall/core orientation | พื้นที่และ local plane ผ่าน |
| PT shell load equilibrium | ผลรวมแรงแนวดิ่งจาก tendon profile = 0 |
| ACI punching / design strips | unit tests ผ่าน |

`npm ci` และ official `npm test`/full Vite build รันไม่ได้ใน container นี้ เพราะ package-feed proxy ตอบ `403 Forbidden` สำหรับ dependencies (เริ่มที่ `@cloudflare/workers-types` และ `vitest`) จึงใช้ TypeScript compiler ที่ติดตั้งอยู่และ local compatible test harness รัน test files ชุดเดียวกันแทน

## ข้อจำกัดที่ยังต้องตรวจในงานจริง

- Punching perimeter ที่มีช่องเปิดหรือขอบรูปทรงพิเศษต้องคำนวณ b0 ตาม geometry จริงแล้วส่งเข้า `checkPunchingShear()`; ค่า edge/corner ตั้งต้นเป็น perimeter ที่ตัดขอบแบบมาตรฐาน
- Unbalanced moment ใช้ elastic perimeter stress แบบอนุรักษ์นิยม งานอนุมัติต้องตรวจ gamma-v และ opening geometry รายโครงการ
- PT ยังไม่รวม prestress loss, long-term service stress, tendon anchorage/bursting และ detailed reinforcement design
- Shell P-Delta ปัจจุบันใช้ elastic shell stiffness ร่วมกับ frame geometric stiffness; ยังไม่มี geometric stiffness ของ shell membrane

## ไฟล์ที่เปลี่ยน

- `packages/solver/src/types.ts`
- `packages/solver/src/analyze.ts`
- `packages/solver/src/index.ts`
- `packages/solver/src/shell.ts` (ใหม่)
- `packages/solver/src/shellMesh.ts` (ใหม่)
- `packages/solver/src/punchingShear.ts` (ใหม่)
- `packages/solver/test/phase2.test.ts` (ใหม่)
- `apps/web/src/pages/Workspace.tsx`
- `apps/web/src/components/Viewport.tsx`
- `apps/web/src/components/ResultsDock.tsx`
- `apps/web/src/components/PtLayoutForm.tsx`
- `apps/web/src/components/Brand.tsx`
- `apps/web/src/lib/checkModel.ts`
- `README.md`
- `package.json`
- `package-lock.json`
- `PHASE2_CHANGELOG.md` (ใหม่)
