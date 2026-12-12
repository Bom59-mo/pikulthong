# แอป POS พิกุลทอง (iPad + Android) — ดีไซน์

วันที่: 2026-12-12 · สถานะ: BM อนุมัติแล้ว 2026-12-12

## เจตนา

BM อยากได้หน้า POS ของพิกุลทองเป็นแอปจริงจัง ใช้แค่สาขาของตัวเอง (ยังไม่เปิดแฟรนไชส์)
ลูกค้ายังสแกน QR สั่งเหมือนเดิม ระบบเดิมทุกตัวต้องใช้ได้เหมือนเดิม
ปัญหาที่แก้: ตอนนี้ iPad สาขาหลักต้องเปิด POS ผ่าน Bluefy เพื่อพิมพ์ใบเสร็จ Bluetooth

## เป้าหมาย

- แอปชื่อ "พิกุลทอง POS" บน iPad (สาขาหลัก) และ Android
- เปิดหน้า POS ตัวเดียวกับที่ใช้อยู่ (Apps Script + Google Sheet) แก้ Apps Script แล้วแอปอัปเดตเอง
- พิมพ์ Bluetooth ตรงจากแอป ไม่ต้องใช้ Bluefy
- ฟรี: iPad ลงผ่าน AltStore บน Mac, Android ลงด้วยไฟล์ APK

## ไม่ทำ (non-goals)

- ไม่ขึ้น App Store / Play Store ตอนนี้ (รอเปิดแฟรนไชส์)
- ไม่แตะหน้าสั่งของลูกค้า (QR / LINE)
- ไม่เปลี่ยนเครื่องสาขาไชยา (Sunmi ใช้ระบบเดิม เครื่องพิมพ์ในตัวทำงานดีอยู่)
- ไม่ย้ายข้อมูลออกจาก Google Sheet

## Anti-goals (ถ้าเกิดถือว่าล้มเหลว)

- ลิงก์ GitHub Pages / Bluefy / Apps Script เดิมใช้ไม่ได้หรือพฤติกรรมเปลี่ยน
- ต้องแก้โค้ด Apps Script เพื่อให้แอปพิมพ์ได้
- แอปเปิดช้ากว่าหน้าเว็บเดิม หรือค้างตอนเน็ตสะดุด

## สภาพปัจจุบัน (จากโค้ดจริง)

- repo `Bom59-mo/pikulthong` มี `index.html` + `manifest.json` เท่านั้น
- `index.html` เป็นตัวเปิดแอป: ดึง HTML หน้า POS จาก Apps Script (`EXEC?page=app&raw=1&b=<สาขา>`),
  เก็บไว้ใน localStorage, ฉีด shim แทน `google.script.run` (ยิง `fetch POST EXEC?rpc=1`) แล้ว `document.write`
- `?b=` เลือกสาขา: ไม่ใส่ = `b2` (สาขาหลัก), `b=main` = สาขาไชยา
- การพิมพ์อยู่ในโค้ด Apps Script ใช้ Web Bluetooth (`navigator.bluetooth`) ซึ่ง Bluefy รองรับ
  Web Bluetooth ใช้ได้เฉพาะ BLE → เครื่องพิมพ์ทั้งสองตัวพิมพ์ผ่าน BLE อยู่แล้ว
- โค้ด Apps Script ไม่อยู่ใน Drive แยก และไม่อยู่ใน ~/PikulthongPOS บน Mac (มีแค่ไฟล์ xlsx)

## ทางเลือกที่พิจารณา

1. **ฟรี: Capacitor + APK + AltStore** ← BM เลือก
   ไม่เสียเงิน · iPad ต้องให้ Mac ต่ออายุแอปทุก 7 วันผ่าน Wi-Fi
2. จ่าย Apple $99/ปี, ลงผ่าน TestFlight หรือ unlisted · ไม่ต้องพึ่ง Mac · มีค่าใช้จ่าย
3. ขึ้นสโตร์แบบสาธารณะ · ไม่คุ้มสำหรับแอปพนักงาน (Play บัญชีใหม่ต้องปิดทดสอบ 12 คน 14 วัน)

## วิธีทำ

### ตัวแอป
- Capacitor (โค้ดชุดเดียว iOS + Android)
- ในแอปมี `index.html` แบบเดียวกับตัวเดิม (ก๊อปมา ปรับเล็กน้อย) — ไม่โหลดจาก GitHub Pages
- เลือกสาขาครั้งแรกที่เปิด (สาขาหลัก / ไชยา) เก็บไว้ในเครื่อง เปลี่ยนได้จากเมนูลับ
  (การตัดสินใจของ Claude: iPad สาขาหลักตั้งค่าเริ่มต้นเป็น b2)

### การพิมพ์ — ไม่ต้องแก้ Apps Script (การตัดสินใจของ Claude)
- ฉีดสคริปต์ `navigator.bluetooth` ตัวแทน (polyfill) เข้า `<head>` คู่กับ shim เดิม
- polyfill แปลงคำสั่ง Web Bluetooth (`requestDevice`, `gatt.connect`, `getPrimaryService`,
  `getCharacteristic`, `writeValue` / `writeValueWithoutResponse`) ไปเรียก BLE ของเครื่องผ่าน
  ปลั๊กอิน `@capacitor-community/bluetooth-le`
- โค้ดพิมพ์ใน Apps Script ที่ทำงานบน Bluefy อยู่แล้ว จะทำงานในแอปได้ทันที
- จำเครื่องพิมพ์ที่เคยเลือกไว้: `navigator.bluetooth.getDevices()` คืนเครื่องเดิมให้ต่อได้ทันทีโดยไม่ต้องเลือกใหม่
  (`requestDevice` ยังเปิดตัวเลือกเครื่องทุกครั้งเหมือน Bluefy เพราะมีเครื่องพิมพ์ 2 ตัว คืนเครื่องเดิมอัตโนมัติจะสลับกันผิด — การตัดสินใจของ Claude)

### สร้างไฟล์แอป
- คอนเทนเนอร์ของ Claude โหลด Android SDK / Xcode ไม่ได้ → สร้างด้วย GitHub Actions (ฟรีสำหรับ repo สาธารณะ)
  - Android: runner Ubuntu → `pikulthong-pos.apk` (debug-signed)
  - iOS: runner macOS → `.ipa` แบบไม่เซ็น ให้ AltStore เซ็นด้วย Apple ID ฟรีตอนลง
- เก็บโค้ดแอปในโฟลเดอร์ `app/` ของ repo เดิม (GitHub Pages เสิร์ฟ `index.html` ที่ root เหมือนเดิม ไม่กระทบ)
- ต้องได้สิทธิ์ push ไปที่ `Bom59-mo/pikulthong`

### ลงเครื่อง
- iPad: ดาวน์โหลด `.ipa` จาก GitHub Actions → เปิดด้วย AltStore บน iPad (AltServer บน Mac ต่ออายุให้)
- Android: ดาวน์โหลด `.apk` → เปิดติดตั้ง (อนุญาตแหล่งที่ไม่รู้จัก)

## ทดสอบก่อนใช้จริง

- เปิดแอป: เห็นหน้า POS สาขาที่เลือก, ปิดเน็ตแล้วเปิดใหม่ยังเปิดจากที่เก็บไว้ได้
- ขายจริง 1 บิล: ใบเสร็จออก EasyPrint 80 มม. + ใบครัวออกเครื่อง 58 มม. พร้อมกัน (เหมือนบน Bluefy)
- เปิดลิงก์เดิมบน Bluefy: ยังพิมพ์ได้เหมือนเดิม
- polyfill มี unit test ฝั่ง JS (จำลองปลั๊กอิน BLE)

## ความเสี่ยง

- ถ้าโค้ดพิมพ์ใน Apps Script ใช้ส่วนของ Web Bluetooth ที่ polyfill ไม่ได้ทำ (เช่น notifications)
  ต้องเพิ่มใน polyfill — ตรวจได้จาก log ในแอป หรือขอโค้ดส่วนพิมพ์จาก BM
- AltStore ฟรีจำกัดแอปที่ลงพร้อมกัน 3 ตัว (รวม AltStore เอง)

## ปล่อยให้ผู้สร้างตัดสินใจ

- ไอคอน/สีหน้าโหลด (ใช้โทนเขียว-น้ำตาลของร้าน)
- รายละเอียด UI เลือกสาขา / ลืมเครื่องพิมพ์
- bundle id (`com.pikulthong.pos`)
