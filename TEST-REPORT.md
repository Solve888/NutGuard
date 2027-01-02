# NutGuard V1.0 — รายงานการทดสอบ
วันที่ 1 มกราคม 2027 (เวลาไทย)

## สภาพแวดล้อม
- Node.js v24.24.0 / npm 11.21.3 (Linux)
- Discord.js 14.29.0; SQLite node:sqlite; TypeScript
- ติดตั้ง dependency ด้วย lockfile โดยไม่รัน install scripts
- ตรวจ TypeScript ด้วย npm run check — ผ่าน
- npm test — ผ่าน 11/11
- npm audit --omit=dev — found 0 vulnerabilities ณ วันที่ตรวจ (ไม่ใช่การรับประกันความปลอดภัยในอนาคต)
- dependency รุ่นแรก 14.26.0 พบ advisory ทาง undici จึงอัปเกรดเป็น 14.29.0 แล้วตรวจซ้ำทั้งหมด

## ผลการทดสอบ
| ทดสอบ | ผล |
|---|---|
| คำนวณราคาหน่วยสตางค์ ปัดเศษ และปฏิเสธข้อมูลผิด | ผ่าน |
| รับงานคนเดียว โอนงาน ล็อกเรท และยืนยันยอดซ้ำ | ผ่าน |
| ตรวจสิทธิ์ Owner/Manager/Staff | ผ่าน |
| SQLite คงข้อมูลหลังปิดเปิด และสรุปยอดไม่ซ้ำ | ผ่าน |
| Rolling time window ตรวจเกณฑ์ raid | ผ่าน |
| Serial queue จัดการ concurrent request รวมกรณี error | ผ่าน |
| จำลอง Log บัญชีครั้งเดียวและแก้ข้อความเดิมแนบ TXT | ผ่าน |
| จำลองการส่งบัญชีผลไม่แน่นอน ไม่ส่งซ้ำ | ผ่าน |
| Serialize Discord components ของ Control Center และ Ticket | ผ่าน |
| ตรวจ Category ส่วนตัวและแยกเจ้าของ Ticket ไม่ชัดเจน | ผ่าน |
| Lockdown เก็บ permission เดิมและปลดคืนแบบจำลอง | ผ่าน |

## ยังไม่ได้ทดสอบ
- การเชื่อม Discord Gateway จริง, Ticket Tool instance จริง, Discord API authorization/permission ใน guild ของผู้ใช้
- การตรวจจับทุก Audit Log และการจัดการบอท/role จริง, restore โครงสร้างจริง, การส่งไฟล์/CDN จริง, config import จริง
- การใช้งานชำระเงินกับธนาคารจริง (ไม่ได้พัฒนาการเชื่อมธนาคาร)
- โฮสต์ฟรี, uptime, ขีดจำกัด RAM/CPU, persistent volume และ restart จริง
- ทดสอบบนหลายเซิร์ฟเวอร์ (ตั้งใจออกแบบหนึ่ง guild ต่อ instance)
- ไม่มี Token หรือรูปชำระเงินจริงรวมในแพ็กเกจ

ใช้ใน guild ทดสอบก่อน production ตั้ง permission และ Whitelist ให้ถูกต้อง ตรวจคำเตือนใน README

## v1.1 — K/M, personal PIN, single-message Control Center
Node.js 24: `npm run check` and `npm test` passed locally (16 tests, final regression run). Coverage includes K/M normalization, exact satang, salted per-user PINs, lockout, old-button rejection, permission checks, stale-card rejection, single accounting entry, right-aligned Components V2 payment card and message reuse, dashboard message reuse and isolated security toggles. Live Discord Gateway/FadeHost operations require deployment and manual smoke testing.

PIN range update: tested 3–12 numeric digits, leading zeroes, invalid lengths and nonnumeric values; end-to-end confirmation uses a 3-digit PIN with the same existing payment authorization and lockout logic.

Clean Response System: regression coverage for public-update acknowledgement, 3/10-second expiry, per-user notice replacement, private transfer picker expiration and dismissal, retained exports, and silent quote/claim/transfer flow. Final local check and test run: 22/22.

## v1.2 — selected 17 systems
Local Node.js 24.24.0, TypeScript check + regression tests. New coverage: legacy config migration; order correction snapshot and invalidation of old confirmation; Thailand periods, staff-at-payment snapshot, formula-safe CSV; daily idempotency and uncertain sends; verified real SQLite backup/rotation; unclaimed alert and closed ticket filtering; grouped Security logs and distinct admin audit threshold; explicit manual lock with exclusions; permission and database checks; protected error view; missing account recovery; Owner-only critical settings; serialization of every new Control Center page. Live Discord/FadeHost remains to be verified after Redeploy.


## v1.3.0 — Srisrawat Bot
- Node.js 24, TypeScript and regression suite: Manager-only Control Center, first-time role seed, paid/completed summary movement and uncertain send recovery, payment button removal, compact dashboard and legacy accounting marker compatibility.
- Real Discord gateway / FadeHost deployment not exercised locally.

## v1.4.0 regression (2027-01-02)
- Node 24.24.0, npm ci --ignore-scripts, npm run check, npm test: 46/46 passed (43 existing + 3 new).
- New tests: 99K rejection; 100K/999K/1M/2.5M/2000M full-volume tier; crossing both directions with locked rate snapshots; legacy rate fallback; independently edited server rates; invalid rate rejected; Manager-only image modal; upload/replacement/private preview/invalid format/confirmed delete; unauthorized navigation and early ACK.
- Before/after measured with identical synthetic 15 ms per Discord operation: 120 ms -> 58 ms (one run each; local mock, not production latency). Core navigation: 4 fetch calls -> 1, plus ACK and edit unchanged. Real Discord API time varies; health/security and write paths may still be slow.
- Live Discord, hosting and production data were not accessed. Before merging/deploying, test with a separate bot token and test server (actual upload modal, payment card, tier changes, old database copy).
- No additional business tier ceiling, but existing safety limits remain: 1,000,000 M input and 1,000,000,000 THB total. New orders below 100K are rejected; existing quotes/paid orders are preserved.

## Demo Hotfix — 2 มกราคม 2027
- TypeScript `node node_modules/typescript/bin/tsc --noEmit`: ผ่าน
- Node.js test suite: 49/49 ผ่าน (เพิ่ม 3 regression tests)
- ตรวจการกรอง Topic: Category ที่ไม่ได้อนุญาต, ชื่อห้องไม่ตรง prefix, private thread, recovery และ manual bind; ไม่สร้าง record หรือ panel ใน Ticket ใหม่ที่ไม่ตรง filter
- ตรวจ PIN ผิด, PIN ถูก, การยืนยันซ้ำ, การแก้ message V2 โดยไม่ส่ง legacy content/embeds, รูปจาก Media Gallery, retry หลัง network failure โดยไม่บันทึกบัญชีซ้ำ
- ตรวจข้อความถูกลบหรือรูปชำระเงินเก่าไม่พร้อม: ระบบไม่สร้างปุ่มใหม่และยังรักษาสถานะรับเงิน
- ข้อจำกัด: ไม่ได้เชื่อมต่อ Discord Demo จริงหรือทดสอบ EXE บน Windows รอบนี้; Launcher และ dependencies เดิมไม่เปลี่ยน
