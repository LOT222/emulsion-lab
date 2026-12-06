# Virtual Lab: การเตรียมยาอิมัลชัน

ห้องปฏิบัติการเสมือน รายวิชาเภสัชกรรม (การทดลองที่ 5–6) คณะเภสัชศาสตร์ มหาวิทยาลัยพะเยา

| โฟลเดอร์/ไฟล์ | คืออะไร | ขึ้นจริงอย่างไร |
|---|---|---|
| `index.html` | ตัวแลป (หน้าเว็บ) | GitHub Pages อัปเดตเองเมื่อ push เข้า `main` |
| `apps-script/` | หลังบ้าน Google Apps Script | GitHub Actions อัปโหลดและ Deploy ทับ URL เดิมเมื่อ push เข้า `main` |
| `tools/loadtest.html` | ทดสอบรับโหลด / ลบข้อมูลทดสอบ | เปิดใช้ได้ที่ `…/tools/loadtest.html` |
| `tools/test/` | ชุดทดสอบในเครื่อง (ตัวจำลอง Apps Script) | ไม่ขึ้นจริง |
| `docs/SETUP.md` | คู่มือติดตั้งครั้งแรกแบบทำเอง | – |

## ขั้นตอนการแก้ไข

1. แก้บน branch `dev` (ไม่กระทบนิสิต)
2. ลองหน้าเว็บรุ่นทดสอบที่ `https://raw.githack.com/LOT222/emulsion-lab/dev/index.html`
   (ใช้หลังบ้านตัวจริง ข้อมูลที่ลองจะเข้า Sheet จริง ให้ใช้รหัส `TEST-…` แล้วลบด้วย loadtest)
3. ตรวจแล้ว merge `dev` เข้า `main` ระบบขึ้นจริงเองภายใน 1–2 นาที
   - หน้าเว็บ: ดูสถานะที่แท็บ **Actions > pages build and deployment**
   - หลังบ้าน: ดูที่แท็บ **Actions > Deploy Apps Script**
4. ถ้ารุ่นใหม่มีปัญหา: Revert commit ใน `main` ระบบจะ deploy รุ่นก่อนกลับให้เอง

## ตั้งค่า Deploy อัตโนมัติของหลังบ้าน (ครั้งเดียว ประมาณ 15 นาที)

หน้าเว็บ deploy อัตโนมัติอยู่แล้วผ่าน GitHub Pages ส่วนหลังบ้านต้องตั้งค่า 3 ขั้นนี้

### 1. เปิด Apps Script API

เข้า <https://script.google.com/home/usersettings> ด้วยบัญชี Google ที่เป็นเจ้าของ Sheet แล้วสลับ **Google Apps Script API** เป็น **เปิด (On)**

### 2. ล็อกอิน clasp ในเครื่องอาจารย์

ต้องมี Node.js ในเครื่อง เปิด Terminal (Windows ใช้ PowerShell) แล้วพิมพ์

```bash
npx @google/clasp@2.4.2 login
```

> ต้องใส่ `@2.4.2` ให้ตรงกับที่ระบบใช้ รุ่นใหม่กว่านี้สร้างไฟล์คนละรูปแบบ

เบราว์เซอร์จะเปิดให้เลือกบัญชี Google (บัญชีเจ้าของ Sheet) แล้วกดอนุญาต เสร็จแล้วจะได้ไฟล์ `.clasprc.json` ที่

- Windows: `C:\Users\<ชื่อผู้ใช้>\.clasprc.json`
- macOS: `/Users/<ชื่อผู้ใช้>/.clasprc.json`

เปิดไฟล์ด้วย Notepad แล้วคัดลอกเนื้อหาทั้งหมด

### 3. ใส่ secrets ใน GitHub

ที่ repo นี้ > **Settings > Secrets and variables > Actions > New repository secret** สร้าง 3 ตัว

| Name | Secret (ค่าที่ใส่) | หาได้จาก |
|---|---|---|
| `CLASPRC_JSON` | เนื้อหาทั้งหมดของ `.clasprc.json` | ขั้นที่ 2 |
| `SCRIPT_ID` | รหัสโปรเจกต์ | Apps Script > ⚙ **Project Settings** > **Script ID** |
| `DEPLOYMENT_ID` | รหัส deployment ที่ใช้อยู่ (ขึ้นต้น `AKfycb…`) | Apps Script > **Deploy > Manage deployments** > คัดลอก **Deployment ID** |

> `DEPLOYMENT_ID` ต้องเป็นตัวที่ URL `/exec` ใน `index.html` ใช้อยู่ URL จะไม่เปลี่ยน

### 4. ทดสอบ

แท็บ **Actions > Deploy Apps Script > Run workflow** ถ้าขึ้นเครื่องหมายถูกสีเขียว แปลว่าพร้อมแล้ว

## ความปลอดภัย

- `CLASPRC_JSON` คือสิทธิ์เข้าถึง Apps Script ของบัญชีอาจารย์ เก็บเป็น secret เท่านั้น ห้ามวางในไฟล์ใด ๆ ใน repo
- ถ้าสงสัยว่ารั่ว: ไปที่ <https://myaccount.google.com/permissions> ลบสิทธิ์ของ clasp แล้วทำขั้นที่ 2–3 ใหม่
- URL `/exec` ใน `index.html` เปิดเผยได้ ทุกคำสั่งต้องใช้รหัสนิสิต + PIN หรือรหัสผ่านอาจารย์
