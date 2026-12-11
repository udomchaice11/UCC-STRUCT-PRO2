# UCC STRUCT Phase 5 verification benchmarks

ชุดนี้ตรวจ solver กับคำตอบทฤษฎีที่คำนวณซ้ำได้โดยอัตโนมัติ และเตรียมช่องสำหรับผลจากโปรแกรมจริงโดยไม่สร้างหรือสมมติค่าภายนอก

## กรณีทดสอบ

1. คานต่อเนื่องสองช่วงเท่ากัน — Clapeyron three-moment / closed-form reactions and moments
2. Portal frame ฐานยึดแน่น — slope-deflection
3. Shear building 3 ชั้น — closed-form eigenvalues and natural periods
4. แผ่นสี่เหลี่ยมจัตุรัสรองรับอย่างง่าย — Timoshenko/Mindlin Navier series รวม flexural และ transverse-shear terms
5. Portal หนึ่งชั้น P-Δ — AISC 360 Appendix 8 story amplifier B2

`expected-results.json` บันทึก theory, ผล UCC, % difference, tolerance และสถานะของแต่ละ metric จาก `runVerificationBenchmarks()`

## ผลจาก SAP2000 / ETABS / midas / SAFE

สถานะปัจจุบัน: **pending — awaiting results from the real programs**

ห้ามถือว่า benchmark ภายนอกผ่านจนกว่าจะเปิดโมเดลเดียวกันในโปรแกรมและรุ่นที่ใช้งานจริง ตรวจหน่วย แกน local/reaction sign, analysis options, member offsets, diaphragm, mesh และ geometric-nonlinearity settings แล้วกรอกผลใน `actual-results-template.csv`

ขั้นตอนภายหลัง:

1. ใช้ geometry, material, section, load และ restraint ตามรายละเอียดใน Verification Manual โดยไม่ปรับโมเดลให้เข้ากับผล UCC
2. รัน SAP2000 / ETABS / midas Gen สำหรับ frame/modal/P-Δ และ SAFE สำหรับ plate
3. กรอก `program_version`, `actual_value` และ `notes` ในแถวที่ตรงกับ `case_id`/`metric_id`
4. บันทึก import warning, manual edit, solver option และ sign convention ทุกครั้ง
5. เปรียบเทียบกับ theory และ tolerance ใน `expected-results.json`; ถ้าเกินเกณฑ์ ให้หาสาเหตุก่อนเปลี่ยน tolerance

ไฟล์ template ไม่มีค่าผลภายนอกโดยตั้งใจ ช่องว่างไม่ใช่ค่า 0 และไม่ใช่ผลผ่าน
