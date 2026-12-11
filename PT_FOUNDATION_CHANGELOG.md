# UCC STRUCT 0.9.0 — PT Slab Design + Foundation Feedback

## PT Slab Design

- กำหนด strand, จำนวน strand/tendon, jacking ratio และดึงปลายเดียว/สองปลาย
- คำนวณแรงตามความยาวจาก friction `μ`, wobble `K`, anchor set และ long-term loss
- ค่า loss เริ่มต้นมี `confirmed=false` และ UI บังคับให้ผู้ใช้ออกแบบยืนยันสำหรับโครงการ ไม่ได้ล็อกค่าคงที่
- สร้าง load case แยก `PT-Transfer` และ `PT-Final`; คง `PT` เป็น alias ของ `PT-Final` เพื่อเปิดโมเดลเดิมได้
- ส่งแรงหลัง loss เข้า shell หรือกรอบคาน–เสา
- ตรวจ strip จากผล shell: Transfer/Service top-bottom stress, strength ด้วย `fps`, bonded reinforcement ขั้นต่ำ, punching shear ที่หัก vertical PT component, balanced load และ long-term deflection
- รายงานต่อ strip แสดง Input/equation/substituted values/result/criteria
- Export tendon plan DXF พร้อมเส้น tendon และระดับลวดทุก profile point

## Foundation feedback

- ดึง service และ strength reaction envelope จากผลวิเคราะห์เพื่อออกแบบ pile cap 1–9 ต้น
- ตรวจ allowable compression/uplift, punching shear, one-way shear, flexure และเหล็กเสริม
- รับค่า single-pile axial/lateral stiffness จากผู้ใช้หรือ geotechnical designer
- แปลงฐานรากเป็น condensed six-DOF pile-group spring และแทน ideal fixed support ในรอบ Run ถัดไป
- มี solver API สำหรับ loop อัตโนมัติ: fixed-base analysis → foundation design → spring model → re-analysis จน pile force converge

## ข้อจำกัดที่ต้องตรวจโดยวิศวกร

- ค่า `μ`, `K`, anchor set, long-term loss, fci, stress limits, long-term deflection multiplier และ pile stiffness เป็นข้อมูลโครงการ ผู้ใช้ต้องยืนยัน
- สูตร strength/punching เป็น strip-based preliminary design; opening, exact critical perimeter, restraint, secondary moments และ detailing สำหรับเอกสารอนุมัติต้องตรวจเพิ่ม
- Pile-group spring เป็น linear elastic condensed stiffness; nonlinear soil/pile interaction, settlement compatibility และ group reduction ต้องมาจาก geotechnical analysis
- ยังไม่ได้ทดสอบการคลิกใช้งานใน browser จริงใน environment นี้

## การทดสอบ

- Baseline ก่อนแก้: 106/106 tests ผ่าน
- เพิ่ม `ptFoundation.test.ts` 4 tests สำหรับ loss/staged cases/strip report/DXF และ reaction-driven foundation feedback/iteration
- Regression หลังแก้: 110/110 tests ผ่าน
