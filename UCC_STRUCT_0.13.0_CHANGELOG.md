# UCC STRUCT 0.13.0 — Pending-work completion review

วันที่ตรวจ: 11 ธันวาคม 2026

## หลักการรอบนี้

- เริ่มจาก `ucc-struct-main-0.12.0-easy-etabs.zip`
- รัน baseline เดิมก่อนแก้: 136/136 tests ผ่าน
- ใช้ค่าจากเอกสารเฉพาะส่วนที่อ่านสมการได้ชัดเจนจาก `KM WindCode.pdf`
- ไม่ฝังตาราง Ss/S1 ผนวก ก ของประกาศ พ.ศ. 2564 เพราะ text layer เพี้ยนและ environment ไม่มี Thai OCR ที่ตรวจชื่ออำเภอได้อย่างน่าเชื่อถือ
- ค่า Ka, หน่วยน้ำหนักดิน, surcharge, ระดับน้ำ, uplift และกำลังจุดต่อเป็น project inputs; โปรแกรมไม่เดาให้

## สิ่งที่ทำ

### 1. มยผ. 1311-50 บท 4

เพิ่มการคำนวณครบในขอบเขตข้อ 4.1 สำหรับอาคารสี่เหลี่ยมสม่ำเสมอ:

- `CL′` สมการ (4-3)
- `gL`, `nW`, `FL`, `RL` สมการ (4-4)–(4-10)
- across-wind equivalent static force สมการ (4-1)
- peak across-wind acceleration สมการ (4-11)
- `CT′`, `gT`, `nT`, `FT`, `RT` สมการ (4-12)–(4-21)
- interpolation ช่วง `4.5 < VT* < 6` ตามสมการ (4-17)
- การรวมผลกรณี ก/ข ตามข้อ 4.5
- ตรวจขอบเขต `H/√(WD)`, `D/W` และ reduced velocity ก่อนใช้
- รับ `TW`, `TT`, `βW`, `βT`, `ρB` จากผู้ใช้; ถ้าเป็นโมเดล คสล. และไม่กรอกคาบ อนุญาตค่าประมาณ `nW=44/H`, `nT=55/H` พร้อม warning

### 2. Peak acceleration

เพิ่มตัวคำนวณสมการ (4-11) โดยใช้ service wind `Iw=0.75`; ถ้าไม่กรอก average building mass density จะไม่สร้างค่าความเร่งและแสดง warning แทน

### 3. ดินและน้ำ

เพิ่มช่องผู้ใช้ใน Building Wizard:

- `Ka`
- soil unit weight
- surcharge
- water depth above base
- water unit weight
- lift-pit depth, underground-tank depth, retaining-wall height

แรงดันเฉลี่ยที่ใช้กับ shell คือ `Ka(qs+γH/2)+γw·hw²/(2H)`. ถ้าค่า project inputs ไม่ครบ จะสร้างเฉพาะ geometry และไม่สร้างแรงดิน/น้ำ พร้อมบันทึก `meta.validationWarnings`.

### 4. Response Spectrum / P-Delta / shell-to-design

- กู้ frame-end forces และ shell resultants ราย mode แล้วรวม CQC/SRSS เป็น response-spectrum envelopes
- ส่ง member-force envelopes ไป beam/column design
- ใช้ converged P-Delta combinations กับ beam, column, slab shell design และ footing reactions
- slab design ใช้ `M11/M22` design-strip envelope เมื่อมี shell result
- punching shear ใช้ conservative `Q13/Q23` shell envelope รอบแนววิกฤต; ยังต้องตรวจ opening/gamma-v geometry สำหรับงานอนุมัติ

### 5. General / SAP-style steel design

เพิ่ม AISC 360-22:

- D2 tension yielding และ optional rupture
- E3 flexural buckling
- H1 axial-flexure interaction
- G shear yielding เมื่อผู้ใช้ยืนยัน web non-slender

การดัด/เฉือนจะขึ้น `blocked` หากยังไม่กรอก `Z2/Z3`, `Aw2/Aw3` และยังไม่ยืนยัน compactness/LTB/web slenderness. จุดต่อ bolt/weld/plate ยังไม่ออกแบบอัตโนมัติ

### 6. Roof uplift

เพิ่มช่อง net roof uplift (kPa) และ connection tension capacity (kN/จุด), สร้าง load case `WUP`, ชุด `0.9D + WUP`, และเตือนเมื่อยังไม่กรอกหรือกำลังจุดต่อรวมไม่พอ. Buckling axial ของสมาชิกเหล็กใช้ AISC E3; flexural/LTB และ connection-detail design ยังเป็น Partial.

### 7. CFD

- เพิ่มทิศ 0–345° ทุก 15°
- หมุน footprint/context จริงเข้า local flow coordinates
- ถ่าย resultant กลับ global X/Y
- อนุญาต roof nodes สูงกว่าชั้นบนสุดโดยเพิ่มระดับ `Roof geometry`

CFD roof/step geometry ยังใช้ aerodynamic envelope ถึงระดับสูงสุด ไม่ได้ตัด solid ตามผิว gable/hip/stepped ทุก cell จึงยังเป็น Partial สำหรับรูปทรงดังกล่าว

### 8. Live load และ labels

- แก้ `assembly-hall` เป็น 550 kg/m² ตามข้อกำหนดที่มอบหมาย
- label `วสท.` เป็น `Partial` อย่างชัดเจนในส่วนที่ยังใช้ฐาน ACI และยังไม่ได้แยกสูตร วสท. ทุกข้อ

## Worked examples

### A. มยผ. 1311-50 บท 4

Input: `H=90 m`, `W=D=20 m`, `VH=35 m/s`, `qH=0.75 kPa`, `Iw=0.75`, `TW=2.0 s`, `TT=90/55 s`, `βW=βT=0.01`, `ρB=180 kg/m³`, story area 400 m² ที่ z=45 และ 90 m, combination ข.

- `H/√(WD)=4.500` และ `D/W=1.000` — อยู่ในขอบเขตข้อ 4.1
- `nW=0.5000 Hz`, `nT=0.6111 Hz`
- `CL′=0.157200` ตาม (4-3)
- `FL=0.0418786`, `RL=3.289135`, `gL=4.020857` ตาม (4-4)–(4-10)
- across-wind force = 441.804 kN ที่ z=45 m และ 883.608 kN ที่ z=90 m ตาม (4-1)
- `CT′=0.0502197`, `FT=0.0000351925`, `RT=0.0027640`, `gT=4.070388` ตาม (4-12)–(4-21)
- torsional moment = 829.018 และ 1,658.036 kN·m
- combination ข: along factor `0.4+0.6/Cg=0.700`, across=1.0, torsion=1.0
- peak across-wind acceleration = 0.53735 m/s² ตาม (4-11); ตัวอย่างนี้เกินทั้ง 0.15 และ 0.25 m/s² จึงต้องแก้ระบบ/ตรวจข้อมูลจริง

### B. AISC 360-22 E3

Input: `Fy=250 MPa`, `E=200,000 MPa`, `A=0.010 m²`, `I2=I3=8×10⁻⁵ m⁴`, `L=3.0 m`, `K=1`, `Pu=500 kN`.

- `r=√(I/A)=0.089443 m`
- `KL/r=33.5410`
- `Fcr=235.5268 MPa` ตาม AISC E3
- `φcPn=0.9FcrA=2,119.741 kN`
- D/C = `500/2,119.741=0.23588` — ผ่าน axial compression
- tension rupture ยังไม่ตรวจจนกว่าจะกรอก `Fu` และ `An`

## สถานะรายการจากรอบก่อน

| รายการ | สถานะ 0.13.0 | หมายเหตุ |
|---|---|---|
| มยผ. 1311-50 บท 4, CT′/FT/nT/across-wind/torsion | Done ในขอบเขตข้อ 4.1 | รูปทรงนอกขอบเขตถูกปฏิเสธ ไม่ extrapolate |
| Wind edge/corner zoning บน free-form surfaces | Partial | ทิศและ footprint รองรับ แต่ code surface zones ยัง aggregate บน envelope; polygon edge/corner ทุกทรงยังไม่ครบ |
| Lift pit / tank / retaining soil-water values | Done แบบ data-gated | ไม่มีค่าออกแบบ default; ต้องกรอก project data |
| SAP-style AISC 360 | Partial | axial + H1 พร้อม; flexure/shear blocked จนมี section data; connection ยังไม่ทำ |
| Roof connection, buckling, uplift | Partial | uplift load/aggregate connection check + axial buckling พร้อม; LTB/bolt/weld/plate ยังต้องข้อมูลจริง |
| Ss/S1 รายอำเภอนอกแอ่ง | Blocked | PDF text เพี้ยนและไม่มี Thai OCR ที่เชื่อถือได้ จึงคง manual input |
| Peak wind acceleration calculator | Done | สมการ (4-11); ต้องกรอก ρB |
| มยผ. 1304-61 steel seismic systems/connections | Partial | ไม่มีการอ้างว่าครบทุกระบบ/รอยต่อ |
| CFD ทุก 15° | Done | 24 directions |
| CFD podium/stepped/non-flat roofs | Partial | รับ roof level แต่ solid ยังใช้ envelope height |
| One consistent analysis result | Partial-Improved | response-spectrum/P-Delta/shell envelopes ส่งต่อ design แล้ว; modal envelope เป็น unsigned conservative design envelope |
| Response Spectrum member forces to design | Done (conservative envelope) | CQC/SRSS frame/shell recovery |
| Shell to slab design and punching | Done (conservative envelope) | M design strips + Q envelope; opening/gamma-v exact geometry ยังต้องตรวจ |
| P-Delta beyond columns | Done | beam/slab/footing ใช้ converged combinations ด้วย |
| Assembly live load 550 kg/m² | Done | `assembly-hall` |
| แยก วสท. จาก ACI | Partial / label fixed | จุดที่ยังไม่แยกสูตรแสดง Partial ไม่อ้างว่าครบ |
| External SAP/ETABS/midas/SAFE actual benchmark | Blocked by user data | `actual-results-template.csv` ยังว่าง |
| Production build + browser/WebGL | Blocked by registry | `npm ci` ยัง HTTP 403; ไม่ได้ทดสอบ browser/WebGL จริง |
