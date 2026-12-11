# Wind Engine 0.10.0

## ขอบเขตที่เพิ่ม

- เพิ่ม code plug-in `DPT-1311-50` และ `ASCE7-22` แยกจากแกนคำนวณ เพื่อเพิ่มมาตรฐานรุ่นถัดไปได้โดยไม่แก้การถ่ายแรง
- มยผ. 1311-50: เลือกจังหวัด 77 จังหวัด → กลุ่มลม/V50/TF, terrain A/B, Iw 0.8/1.0/1.15, วิธีสถิต Cg=2.0 และวิธีพลศาสตร์ที่รับคาบธรรมชาติจาก Modal analysis
- ASCE 7-22: MWFRS Directional (Ch. 27), Envelope (Ch. 28) และ Components & Cladding (Ch. 30); **ไม่รวม ASCE 7-28**
- รองรับทิศลม 0–345° ทีละ 15° และสร้าง load case `W000`…`W345`
- คำนวณ Cp/แรงดันตามผิว X−/X+/Y−/Y+/Roof และโซน windward/leeward/side/roof พร้อมรายการ Input → equation → substituted values → result
- ถ่ายแรงรายชั้นไปยัง rigid diaphragm/จุดต่อ และสร้าง strength combinations ตามกฎกระทรวง พ.ศ. 2566 อัตโนมัติ
- เพิ่มมุมมอง Three.js: สีผิวตามแรงดัน ลูกศรเข้าผิวสำหรับ pressure (+) ลูกศรออกสำหรับ suction (−), animated streamlines และ horizontal/vertical section plane
- แสดงผล Code และ CFD side by side; Code เป็น design basis ส่วน CFD เป็น reference/cross-check เท่านั้น
- เพิ่มรายงาน Wind Engine ใน Calculation Report

## ข้อจำกัดที่ต้องยืนยันในการออกแบบจริง

- ค่า basic wind speed, exposure, enclosure classification, topography, elevation และ internal pressure ของ ASCE ต้องตรวจจากตำแหน่ง/รูปทรงจริง
- ตัวแก้ CFD D3Q19 เดิมยังใช้กรอบอาคารสี่เหลี่ยม/หลังคาราบและทิศ cardinal; การหมุนทุก 15° ในรุ่นนี้ครอบคลุม code design cases และมุมมอง 3D ไม่ใช่การหมุน CFD mesh สำหรับรูปทรงอิสระ
- CFD ไม่แทน wind-tunnel study และไม่เป็นแหล่ง design force
- ยังไม่ได้ตรวจ UI ด้วย browser automation ในสภาพแวดล้อมนี้

## การทดสอบ

- Baseline ก่อนแก้: 12 test files, 110 tests ผ่านทั้งหมด
- เพิ่ม `windEngine.test.ts` ครอบคลุม 77 จังหวัด, DPT static/dynamic, modal-period requirement, ASCE plug-in, 15° case, load transfer, load combinations, equilibrium, stale geometry และการลบ case
