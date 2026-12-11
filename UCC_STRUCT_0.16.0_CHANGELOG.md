# UCC STRUCT 0.16.0 — ETABS-style result interaction

## สิ่งที่เพิ่ม

- ใช้ Results Dock ชุดเดียวกันเพื่อเลือก Load Case / Load Combination ในโหมดอาคารและ General / SAP-style
- เพิ่มปุ่มผลก่อนหน้า/ถัดไปเพื่อไล่ดูแต่ละ case หรือ combination โดยไม่ต้องเปิด select ซ้ำ
- เพิ่มตัวเลือก reaction FX, FY, FZ, MX, MY, MZ และโหมดสีตามขนาด/แถบเปรียบเทียบไว้ใน Results Dock
- คลิก member ใน General / SAP-style เพื่อเลือกชิ้นส่วนและดู diagram, ค่าต่ำสุด/สูงสุด และ hand check ของผลที่เลือกใน Inspector
- คลิก joint ใน General / SAP-style เพื่อดู displacement และ reaction ทั้งหกองค์ประกอบของผลที่เลือก
- หัว Inspector แสดงรหัสผลที่กำลังตรวจ เพื่อป้องกันการอ่านค่าผิด case

## ความเข้ากันได้

- ไม่เปลี่ยน solver หรือรูปแบบ `LoadResult`
- ใช้ `ResultsDock`, `Viewport` และ `Inspector` เดิมร่วมกัน ไม่สร้างชุดแสดงผลซ้ำ
- โหมดอาคารยังคงหน้าต่าง Joint Reactions เดิมไว้ และเพิ่มตัวควบคุมเดียวกันใน Results Dock

## การตรวจสอบ

- Baseline solver: 19 test files, 157 tests ผ่านทั้งหมด
- หลังแก้ไข solver: 19 test files, 157 tests ผ่านทั้งหมด
- TS/TSX syntax parse: ผ่านสำหรับ ResultsDock.tsx, Inspector.tsx, Workspace.tsx และ GeneralModule.tsx
- ไม่ได้ทดสอบ interaction จริงใน browser ใน environment นี้
- ไม่ได้รัน production web build เพราะติดตั้ง dependencies จาก registry ไม่ได้ (HTTP 403); source archive รุ่นก่อนหน้าระบุข้อจำกัด environment เดียวกันไว้แล้ว