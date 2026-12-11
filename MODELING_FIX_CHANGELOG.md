# UCC STRUCT 0.8.1 — Modeling interaction fixes

รอบแก้ไขต่อจาก Phase 5 (0.8.0) เพื่อให้การสร้างและแก้ไขโมเดลใช้งานได้จริงขึ้น โดยไม่เปลี่ยน solver formulation เดิม

## สิ่งที่แก้ไข

- คลิกขวาในหน้าต่าง Plan เพื่อยกเลิกคำสั่งวาดคาน เสา หรือพื้น และกลับสู่ Select
- เพิ่ม Window/Crossing Selection ใน Plan
  - ลากซ้ายไปขวา: เลือก Member ที่อยู่ภายในกรอบทั้งหมด
  - ลากขวาไปซ้าย: เลือก Member ที่อยู่ภายในหรือตัดกรอบ
  - Shift/Ctrl ใช้เพิ่มเข้าชุดที่เลือก
- เพิ่มหน้าต่างสร้าง Member จากพิกัด Global `X/Y/Z` ของปลาย i และ j
  - รองรับ beam, column และ brace
  - พิกัดไม่ต้องอยู่บนกริดหรือระดับชั้น จึงสร้างชิ้นส่วนเอียง เยื้อง และโมเดลไม่สมมาตรในสามแกนได้
- เพิ่มคลังวัสดุหลายรายการ
  - เพิ่ม/อัปเดต material พร้อม `E`, `G`, `γ`, `f'c`, `fy`, `fys`, `ν`
  - Assign material ให้ Member ที่เลือกเท่านั้น
- เพิ่มคลังหน้าตัดหลายรายการ
  - เพิ่ม/อัปเดตหน้าตัดสี่เหลี่ยมหลายขนาด
  - Assign section ให้ Member ที่เลือกเท่านั้น
- เครื่องมือวาด Member ใหม่เลือก material และ section ที่ต้องการได้
- การวิเคราะห์ frame และการออกแบบ beam/column ใช้ material ที่กำหนดในแต่ละ Member; footing ใช้วัสดุของเสาที่ฐาน

## การทดสอบ

- ชุดทดสอบเดิมก่อนแก้: เรียก `npm test` แล้ว แต่ dependency `vitest` ไม่มีใน ZIP และ `npm ci` ถูก package-feed ปฏิเสธด้วย HTTP 403 จึงยังรัน baseline ด้วยคำสั่งโปรเจกต์โดยตรงไม่ได้
- หลังแก้: ใช้ Vitest ที่มีอยู่ใน environment รัน test source ของ repository ครบทุกไฟล์: **106/106 ผ่าน, 11/11 test files**
  - เดิม 100 tests
  - ใหม่ 6 tests: multi-material assignment, multi-section assignment, arbitrary XYZ member, invalid material, window selection, crossing selection
- Solver strict TypeScript: ผ่าน
- Web TS/TSX syntax bundle: ผ่าน
- ยังไม่ได้ทดสอบแบบ interactive ใน browser/WebGL จริง จึงควร smoke-test การลากคลุม การคลิกขวา และการเปิด dialog บน browser หลัง deploy
