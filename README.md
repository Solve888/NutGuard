# Srisrawat Bot v1.3 — FiveM Shop Edition

บอท Discord สำหรับร้านขายเงิน M ที่ใช้ Ticket Tool เปิดและปิด Ticket อยู่แล้ว
Srisrawat Bot ไม่สร้างห้อง Ticket ไม่สร้างโครงสร้างร้าน ไม่ขายเงินหรือเชื่อมระบบเกมเอง
รองรับ Discord guild เดียวต่อ instance และ Node.js 22.13+ (แนะนำ Node.js 24 LTS)

## 1. สิ่งที่ต้องเตรียม
- บัญชีเจ้าของเซิร์ฟเวอร์ หรือประสานเจ้าของให้เพิ่มบอทและตั้งสิทธิ์ให้
- บอท Ticket Tool ที่ตั้งให้สร้าง **private text channel** ใน Category เฉพาะ (ไม่รองรับ private thread ในรุ่นนี้)
- สร้างห้องข้อความส่วนตัวเอง 3 ห้อง: ตั้งค่าบอท, บัญชี, Security log; ห้อง Welcome เพิ่มตามต้องการ
- ยศ Manager และ Staff ที่เชื่อถือได้ (ให้ตั้งตรงกับ Support Roles ของ Ticket Tool)
- รูปชำระเงินที่ตรวจสอบความถูกต้องแล้ว และเรทบาทต่อ M จริง
- โฮสต์ที่รองรับ Node 22.13+ และ persistent storage สำหรับ DATA_DIR; ต้องรัน background process ต่อเนื่อง

## 2. สร้าง Discord Application
1. เปิด https://discord.com/developers/applications > New Application > Srisrawat Bot
2. เปิดแท็บ Bot และสร้าง/Reset Token หากจำเป็น เก็บ Token **ใน Secret ของโฮสต์เท่านั้น** ห้ามโพสต์ใน Discord, GitHub, แชต หรือไฟล์ ZIP
3. เปิด Server Members Intent และ Message Content Intent (ใช้ตรวจ spam, ตรวจสมาชิกใหม่ และอ่านข้อความใน TXT)
4. ใน Installation เลือก Guild Install และ scopes bot, applications.commands
5. สิทธิ์แนะนำตามฟีเจอร์: View Channels, Send Messages, Embed Links, Attach Files, Read Message History, View Audit Log, Moderate Members, Manage Messages, Manage Roles, Manage Channels
   - ไม่ต้องให้ Administrator โดยอัตโนมัติ ตรวจสิทธิ์อย่างจำเป็น
   - ให้ยศ Srisrawat Bot มองเห็น Ticket, ห้องตั้งค่า, ห้องบัญชี, Security และ Welcome อย่างชัดเจน
   - การถอดยศ/timeout ทำได้เฉพาะเมื่อยศ Srisrawat Bot สูงกว่าผู้ต้องสงสัยและมีสิทธิ์ หากไม่ต้องการตอบสนองเชิงระงับนอก raid ให้คง alert
6. Invite จาก Installation Link เข้าสู่เซิร์ฟเวอร์ที่คุณได้รับอนุญาตให้ดูแล
7. Discord Settings > Advanced > Developer Mode เปิดไว้เพื่อ Copy Server ID, Channel ID, Category ID, Role ID, User ID ของ Ticket Tool

## 3. ติดตั้งบนเครื่องเพื่อทดสอบก่อน
แตก ZIP เข้าโฟลเดอร์ Srisrawat Bot แล้วเปิด Terminal:
```bash
npm ci
npm run check
npm test
```
คัดลอก .env.example เป็น .env และใส่ค่าในเครื่องของคุณเอง:
```dotenv
DISCORD_TOKEN=ใส่โทเคนจริงในเครื่องเท่านั้น
GUILD_ID=Discord_Server_ID
SETTINGS_CHANNEL_ID=ID_ห้องตั้งค่าที่เป็นส่วนตัว
MANAGER_ROLE_IDS=ID_ยศ_Manager
DATA_DIR=./data
```
จากนั้น `npm start` (อย่ารันสอง instance ในฐานข้อมูลเดียวกัน)
หากโฮสต์จัดการ Environment Variables เอง ไม่ต้องสร้าง .env

## 4. โฮสต์ฟรี 24 ชม.
อัปโหลดเฉพาะ Source Code นี้ (ไม่รวม node_modules, .env, data จริง) ขึ้น GitHub private repository หรือใช้ระบบอัปโหลดโค้ดของ Hosting
- Build/install command: npm ci --omit=dev
- Start command: npm start
- Runtime: Node 24 แนะนำ; ขั้นต่ำ 22.13
- Secret: DISCORD_TOKEN; Variables: GUILD_ID, SETTINGS_CHANNEL_ID, DATA_DIR
- ตั้ง DATA_DIR บน volume ถาวรที่ผู้ให้บริการยืนยันว่าคงอยู่ข้าม deploy/restart
- เปิด automatic restart เมื่อ process หยุด หากโฮสต์รองรับ
- ไม่ใช้ HTTP keep-alive ปลอมเพื่อเลี่ยงเงื่อนไขโฮสต์ และไม่ต้องมี public web port

FadeHost มีการประกาศแผนโฮสต์บอทฟรีตาม https://fadehost.com/docs/discord-bot-hosting/ แต่ยังไม่ได้ทดลอง Deploy และยังไม่ได้ยืนยันว่าแผนฟรีรองรับ Node รุ่นที่ต้องการ, persistent storage และ RAM เพียงพอทุกกรณี
หากไม่ตรงเงื่อนไข ให้เลือกโฮสต์ Node 24 ที่มี persistent storage และ background process แทน
ไม่ต้องเปิดคอมเมื่อโฮสต์ทำงาน แต่ไม่มีบริการฟรีที่รับประกันฟรี/ออนไลน์ตลอดไป
บอทออกแบบเบา ใช้ SQLite ใน Node โดยไม่มี native npm dependency เพิ่มเติม ไม่ได้ benchmark RAM ภายใต้โหลดจริง

## 5. ตั้งค่าผ่าน Discord โดยไม่แก้โค้ด
ผู้มี Manager Role เข้า SETTINGS_CHANNEL_ID แล้วพิมพ์ /srisrawat (เลือก Srisrawat Bot ถ้ามีชื่อคำสั่งซ้ำ)
Control Center (ปรับหน้าใหม่ v1.1): ใช้ข้อความเดียวร่วมกันในห้องตั้งค่า จำกัด View Channel ให้เฉพาะ Manager เพราะหน้ารายงานจะแสดงในห้องนี้; กดหมวดหรือย้อนกลับแล้วแก้ข้อความเดิมโดยไม่เปิดข้อความตอบกลับ; บันทึกการตั้งค่าจะแจ้งเฉพาะคนกด 3 วินาทีแล้วหาย
- ผู้ดูแลและรหัส → รหัสยืนยันชำระเงิน: Manager เลือกสมาชิกที่เป็น Staff / Manager แล้วตั้งรหัสตัวเลข 3–12 หลักรายคน (แนะนำ 8–12 หลักแบบสุ่มและไม่ซ้ำ เพราะรหัส 3 หลักเดาง่าย) ตั้งใหม่หรือลบได้; ใช้รหัสเฉพาะ Srisrawat Bot ไม่ใช้รหัส Discord; Modal ของ Discord ไม่ใช่ช่อง password ที่ปิดบังอักขระ
- รหัสเก็บเป็น scrypt hash พร้อม salt รายคน; จำกัดการลองผิด 5 ครั้งต่อช่วง 10 นาที; ไม่ส่ง PIN ไปยัง Staff Logs, Ticket TXT หรือไฟล์ JSON config backup. Full DATA_DIR backup มี hash ใน SQLite จึงต้องเก็บอย่างปลอดภัย
- ความปลอดภัยแบ่งหมวด Raid / Anti-Nuke / ข้อความและลิงก์ / Whitelist และการกู้คืน; เปิดปิดและปรับเกณฑ์เฉพาะหมวดที่เลือก ไม่กระทบหมวดอื่น
- เรท / เซิร์ฟเวอร์: เพิ่มชื่อ FiveM และราคาบาทต่อ M สองช่วง (100K–999K และ 1M ขึ้นไป); รหัสเรทจะแสดงในรายการ ใช้รหัสเดิมเพื่อแก้/ลบเรท (สูงสุด 25)
- ตั้งค่าห้อง: Manager กำหนด ID ห้องต่าง ๆ และห้องข้อความที่จะล็อกดาวน์ (ไม่ล็อกห้องบัญชี, ตั้งค่า, Security หรือ Ticket)
- Ticket Tool: Manager กำหนด Bot User ID จริงและ Category IDs (คั่นด้วยช่องว่าง)
- สิทธิ์แอดมิน: Manager กำหนด Role ID Manager / Staff
- รูปชำระเงิน: ร้านค้าและ Ticket → รูปชำระเงิน → ตั้ง/เปลี่ยนรูป, ดูรูปปัจจุบันแบบส่วนตัว, ลบรูป (DELETE); หรือ /payment-image แนบไฟล์ PNG/JPG/WebP ไม่เกิน 5 MB ในห้องตั้งค่า; บอทตรวจ magic bytes และเก็บรูปไว้ใน DATA_DIR
- Welcome: ตั้งข้อความ สี HEX และ /welcome-image แนบรูป; ตัวแปร {mention} {server} {members}
- Security: เลือก rule ที่เปิดใช้งาน; response alert/restrict; เกณฑ์ raid และ threshold
- Whitelist / ลิงก์: ID บุคคลและบอทที่เชื่อถือ (รวม Ticket Tool ถ้าแอดมินเต็มใจยกเว้นทุกการกระทำ), invite codes ที่อนุญาต, blocked domains
- ยอดขาย: สรุปวันนี้/เดือนนี้/ปีนี้ตามเวลาไทย นับเฉพาะยอดที่แอดมินยืนยันรับเงินจริง
- Staff Logs: export 50 เหตุการณ์ล่าสุด; ข้อมูลเต็มเก็บใน SQLite
- Backup: ส่งออก JSON ของ config และโครงสร้างที่รองรับ พร้อมภาพปัจจุบัน; Manager กู้คืนเฉพาะสิ่งที่หายได้
- /config-import: Manager นำเข้า config จาก backup JSON ในเซิร์ฟเวอร์เดิม (ตรวจ ID และ schema; ให้อัปโหลดรูปเองอีกครั้งถ้าย้ายเครื่อง)
- ปลด Lockdown: Manager กดหลังตรวจสอบว่าปลอดภัย

สิทธิ์ Manager ไม่สามารถกำหนดยศหรือห้องบัญชี/ตั้งค่า/Category Ticket ได้เอง ป้องกันการยกระดับสิทธิ์หรือย้ายบัญชี
ผู้มีสิทธิ์ Manager เปลี่ยนเรทและช่องทางชำระได้ จึงต้องเป็นบุคคลที่ได้รับความไว้วางใจสูง
การแก้ config จะเก็บ before/after ใน SQLite; อย่าให้บุคคลภายนอกเห็นห้องบัญชีหรือไฟล์ backup

## 6. Workflow ซื้อขาย
1. ลูกค้ากดเปิด Ticket จาก Ticket Tool
2. Srisrawat Bot ตรวจ private channel ใน Category ที่ตั้งไว้ และข้อความที่มาจาก Bot ID ของ Ticket Tool; หาเจ้าของจาก member permission overwrite ที่อนุญาต ViewChannel
3. ถ้าหาเจ้าของไม่ได้แน่ชัด บอทไม่เดา Manager สามารถใช้ /ticket-bind customer:@ลูกค้า ในห้องนั้นหลังตรวจสอบจริง
4. ลูกค้าเลือกเซิร์ฟเวอร์ กรอกจำนวน K/M ผ่าน Modal (เช่น 100K = 0.1M, 1.5M, 2 = 2M; ขั้นต่ำ 1K); แสดงราคาเป็นสตางค์ ปัดครึ่งขึ้น ไม่มี float error; ได้ใบเสนอราคาในห้อง
5. Staff กดรับงาน (คนเดียว) บันทึกชื่อ/ID/เวลา; ผู้รับงานหรือ Manager โอนงานได้ผ่าน User Select ไปยัง Staff ที่มีสิทธิ์เข้าห้อง
6. แอดมินคุยรายละเอียดและพิมพ์ /payment; Srisrawat Bot แสดงรูปที่เตรียมไว้และยอดที่ต้องโอน; หลังคำสั่งนี้ล็อกการแก้ใบเสนอราคาปกติ; เรียกซ้ำจะอัปเดตการ์ดเดิมถ้าพบ; Order Adjustment ของผู้รับงาน/Manager ก่อนรับเงินเท่านั้นตาม v1.2
7. ลูกค้าชำระเงิน; แอดมินต้องตรวจเงินเข้าในบัญชีจริงก่อนกดปุ่มชำระเงินสำเร็จด้านขวาใต้รูปชำระเงิน (Components V2) แล้วกรอกรหัสส่วนตัวของตน (เฉพาะ Staff ผู้รับงาน หรือ Manager ที่มีรหัส; ลูกค้าเห็นปุ่มแต่ใช้งานไม่ได้) (ไม่มี OCR, ไม่ตรวจสลิปอัตโนมัติ, ไม่เชื่อมธนาคาร)
8. Srisrawat Bot บันทึกยอดลง SQLite และส่ง Log เข้าห้องบัญชีหนึ่งข้อความ พร้อม ID Ticket, ลูกค้า, ผู้รับงาน, ผู้ยืนยันยอด, เวลา, เรท, จำนวน, ยอดรับ
9. แอดมินส่งเงิน M เองในเกม จากนั้นกดส่งเงินแล้ว / ปิดงาน
10. Srisrawat Bot อ่านประวัติข้อความที่ยังเข้าถึงได้ สร้าง TXT และแก้ข้อความบัญชีเดิมให้ Completed พร้อมแนบ TXT และแสดงสรุปใน Ticket
11. รอใบสรุป Ticket เปลี่ยนเป็นเสร็จสิ้นและระบุว่า TXT บันทึกแล้ว **ก่อน** กดปิดห้องผ่าน Ticket Tool

หากลูกค้าหรือแอดมินใช้ปุ่ม Close ของ Ticket Tool ก่อนขั้นตอน 10 Srisrawat Bot ไม่สามารถห้ามบอทอื่นลบห้องได้ แนะนำกำหนดสิทธิ์ปิดห้องของ Ticket Tool ให้เฉพาะทีมที่ผ่านการอบรมและใช้ลำดับนี้
ข้อความที่ถูกลบก่อนทำ transcript, ข้อความขณะบอทออฟไลน์ที่ถูกลบไปแล้ว, attachment bytes ไม่สามารถกู้ได้ด้วย TXT; บันทึก URL ไฟล์แนบและ embed ที่ API ยังอ่านได้ (URL อาจหมดอายุ)
ไฟล์ TXT มีชื่อ/ID และข้อความของลูกค้า จัดเก็บในห้องบัญชีส่วนตัว จำกัดผู้เข้าถึง และกำหนดระยะเวลาเก็บตามความจำเป็น ไม่เปิดเผย Token หรือข้อมูลส่วนบุคคลที่ไม่จำเป็นใน Ticket
ระบบยกเลิกได้เฉพาะก่อนรับเงิน ไม่ทำ refund อัตโนมัติ
ถ้าบัญชีส่งไม่สำเร็จหลังยืนยันยอด ให้กดซิงก์บัญชี: จะค้นหา Log เดิมก่อนเสมอ ถ้าผลการส่งไม่ชัดเจนและไม่พบ Log ระบบจะหยุดแทนการสร้างซ้ำ ต้องให้ผู้ดูแลตรวจสอบฐานข้อมูลและข้อความบัญชี (อย่ากดยืนยันใหม่แบบสร้าง Ticket ซ้ำ)
ไฟล์ TXT สูงสุด 7 MB / 100,000 ข้อความ หากเกินจะไม่ปิดงาน ต้องจัดการประวัติก่อน

## 7. Security: ขอบเขตจริง
| Rule | การทำงาน |
|---|---|
| Anti-Raid | rolling window ค่าเริ่ม 10 joins/10 วินาที; ล็อกห้องที่กำหนด, timeout เฉพาะบัญชีอายุน้อยกว่า 7 วัน (10 นาที), แจ้งเหตุ |
| Anti-Nuke | Audit Log aggregate 4 เหตุใน 15 วินาที |
| Anti-Spam | 6 ข้อความ/5 วินาที |
| Anti-Mass Ban / Kick | 3 เหตุ/15 วินาที |
| Anti-Channel / Role Delete | 2 เหตุ/15 วินาที |
| Anti-Role Update | role permission changes หรือ member role updates, 2/15 วินาที |
| Anti-Bot Add | Audit Log ของการเพิ่มบอท; แจ้งตั้งแต่ 1 เหตุ |
| Anti-Webhook | Audit Log create/update/delete, 2/15 วินาที |
| Anti-Mention | 5 mentions ในข้อความหรือ everyone/here |
| Anti-Phishing | heuristic URL และ blocklist; ไม่ใช่ threat-intelligence service |
| Anti-Invite | Discord invite URL ยกเว้น invite code ที่อนุญาต |
| Anti-Impersonation | ตรวจชื่อแสดงผลที่ normalize แล้วเทียบ staff ที่อยู่ใน cache; ไม่ได้ยืนยันตัวบุคคล |
| Auto Lockdown | deny SendMessages สำหรับ @everyone ในห้องข้อความที่เลือกและเก็บสถานะเดิม |
| Whitelist | Owner และ Srisrawat Bot ยกเว้นเสมอ; รายชื่อที่กำหนดยกเว้นเมื่อเปิด rule นี้ |
| Backup & Restore | snapshot roles/channels/overwrites; สร้างสิ่งที่หายแบบจำกัดสิทธิ์ |
| Security Logs | บันทึก SQLite และส่งข้อความห้อง Security ถ้าเปิดใช้งาน |

ค่าเริ่มต้น response = alert สำหรับ Security ที่ไม่ใช่ Raid (เฝ้าระวังอัตโนมัติ แต่ไม่ลงโทษอัตโนมัติ)
ถ้าเลือก restrict: สำหรับความผิดปกติ audit ที่เข้าเกณฑ์ บอทพยายามถอดเฉพาะยศที่มีสิทธิ์อันตรายและ timeout user ที่แก้ไขได้; สำหรับ message abuse บอทอาจลบข้อความและ timeout spam; ไม่แบนอัตโนมัติ
Lockdown จำกัดการส่งข้อความของ @everyone เท่านั้น: explicit role/member allow และ Administrator อาจยังส่งได้ เจ้าของควรออกแบบ permission และเปิด Discord AutoMod, verification level และ Security Actions/Pause Invites ควบคู่
Audit log มาหลังเหตุการณ์แล้ว บอทไม่อาจป้องกันทุก action โดยตรง, owner หรือ role ที่สูงกว่าบอท, บอทล่ม หรือการหลบ filter
Backup ไม่กู้ข้อความ, member assignments, ลำดับยศเต็มรูปแบบ, ห้อง thread/forum, integration, webhook หรือ managed role; ไม่มีการลบสิ่งที่มีอยู่ตอน restore ไม่คืนสิทธิ์อันตรายและห้องใหม่ default private ต้องให้ Manager ตรวจสิทธิ์ ยศ และแก้ ID ที่เกี่ยวข้องด้วยตนเอง
ถ้าล็อก/ปลดล็อกล้มเหลวหรือมีการแก้ permission แทรก ให้ Manager ตรวจ permission จริง รายการที่ไม่แน่นอนจะค้างให้ตรวจ

## 8. ส่งต่อผู้ดูแล / สำรองฐานข้อมูล
- ให้ Manager กำหนด Manager/Staff roles ใหม่ ไม่ต้องแก้ Source Code
- ให้ผู้สืบทอดเข้าถึง Discord Developer Application และโฮสต์อย่างถูกต้องผ่านผู้มีสิทธิ์ ไม่แชร์บัญชีหรือรหัสผ่าน
- หยุด Srisrawat Bot ก่อน backup/migrate เพื่อให้ข้อมูล SQLite flush; คัดลอก DATA_DIR ทั้งโฟลเดอร์ (รวม nutguard.sqlite, -wal/-shm ถ้ามี, payment-image, welcome-image)
- เก็บ backup แบบเข้ารหัสหรือในพื้นที่ส่วนตัว เพราะมีข้อมูลลูกค้าและยอดขาย; ห้าม push data กลับ GitHub
- ติดตั้ง source เวอร์ชันตรงกันในโฮสต์ใหม่ ใส่ DATA_DIR และ GUILD_ID เดิม ตั้ง Secret ใหม่ตามจำเป็น แล้วเริ่มหนึ่ง instance เท่านั้น
- หากต้องการ rotate Token ให้ Reset Token ใน Developer Portal และแก้ Secret ของโฮสต์ ไม่ส่ง Token ให้บุคคลอื่นทางข้อความ
- Control Center /config-import ใช้คืนค่าตั้งค่าเท่านั้น ไม่ใช่การ restore ประวัติยอดขาย ให้ restore DATA_DIR สำหรับข้อมูลเต็ม

## 9. ทดสอบบน Discord จริง
ใช้ guild ทดสอบแยกก่อน ไม่ทดลองเรดบนเซิร์ฟเวอร์จริงหรือใช้บอทสร้างบัญชีจำนวนมาก
ทดสอบด้วยทีมที่ได้รับอนุญาต: สิทธิ์ผู้ใช้, รับงานพร้อมกัน, โอนงาน, อัปโหลดรูป, /payment, กดยืนยันซ้ำ, หยุด/เปิดบอทใหม่, เช็คบัญชี, TXT, ปิด Ticket Tool, เปิด/ปลด Lockdown ในห้องทดสอบ และ Settings audit
Source Code ผ่านการทดสอบในเครื่อง (ดู TEST-REPORT.md) ยังไม่ได้ login หรือ deploy ไปยัง Discord จริง

## เอกสารอ้างอิง
- Discord Raid Safety: https://support.discord.com/hc/en-us/articles/10989121220631
- Gateway Intents: https://docs.discord.com/developers/events/gateway
- discord.js Events: https://discord.js.org/docs/packages/discord.js/14.29.0/Events%3AEnum
- Ticket Tool categories: https://ticket-tool.app/docs/concepts/categories
- Ticket Tool permissions/setup: https://ticket-tool.app/docs/guides/discord-ticket-system-setup

ใช้บอทกับเซิร์ฟเวอร์และการซื้อขายที่ได้รับอนุญาตตามข้อกำหนดของผู้ให้บริการเกม/เซิร์ฟเวอร์เท่านั้น

### อัปเดตจาก v1.0
ใช้ SQLite และ DATA_DIR เดิม ไม่ต้องล้างฐานข้อมูลหรือสร้าง Ticket ใหม่ ตั้ง PIN ก่อนใช้ปุ่มใหม่ บอทจะอัปเดตแผงเดิมและ Ticket ที่เปิดอยู่เท่าที่เข้าถึงได้ หากการ์ดชำระเดิมยังไม่มีปุ่ม ให้ใช้ /payment ใน Ticket ที่รอชำระ การยืนยันยอดแบบเก่าถูกปิดแล้ว

### Clean Response System
- ปุ่มและ Modal ของการ์ด Ticket / Control Center ที่ใช้งานอยู่ตอบรับด้วยการอัปเดตข้อความเดิมโดยตรง; รับงาน คำนวณ โอนงาน ยืนยันชำระ ปิดงาน และกดเมนูทั่วไปไม่มีข้อความยืนยันใหม่
- ตั้งค่าสำเร็จ: ข้อความส่วนตัว 3 วินาที; ข้อผิดพลาด: 10 วินาที; ผลการกู้คืนและปลดล็อก: 10 วินาที; ข้อความแจ้งเตือนใหม่แทนที่ข้อความชั่วคราวเดิมของผู้ใช้ในห้องเดียวกัน
- เมนูโอนงาน: มีเพียงรายการล่าสุดต่อผู้ใช้/ห้อง ปิดเองได้หรือหมดอายุใน 60 วินาที
- Staff Logs และ Backup ที่กดขอดาวน์โหลดคงอยู่ให้ดาวน์โหลด มีปุ่มปิด; การขอไฟล์ชนิดเดิมซ้ำจะปิดข้อความก่อนหน้าที่ยังเข้าถึงได้ ไม่ลบข้อมูลต้นฉบับ
- คำสั่ง Slash ยังต้องตอบรับ Discord ชั่วคราว แต่ลบข้อความตอบรับเมื่อเสร็จถ้าไม่จำเป็น; ข้อความค้างจากเวอร์ชันก่อนอาจต้องกดปิดเอง และ timer เป็นแบบ best effort หากบอทหยุดทำงานระหว่างรอ
- ไม่ลบข้อความลูกค้า ข้อความของ Kanopi การ์ดหลัก ข้อมูลบัญชี TXT หรือ Security Logs

## Srisrawat Bot v1.2 — 17 ระบบที่เลือก
ใช้ฐานข้อมูลและ DATA_DIR เดิม ไม่ต้องใส่ Token ใหม่หรือสร้างห้องเพิ่ม ปุ่ม/Modal ยังคงใช้ Clean Response System การอัปเดตไม่มีการลงโทษใหม่อัตโนมัติหรือแก้สิทธิ์โดยพลการ

| ระบบ | วิธีใช้ / พฤติกรรม |
| --- | --- |
| Anti-Admin Abuse | ความปลอดภัย → Anti-Admin Abuse: ค่าเริ่มต้น 4 การกระทำใน 60 วินาที แจ้งเตือนเท่านั้น ตรวจสมาชิกที่เป็น Staff/Manager หรือมีสิทธิ์สูง ยกเว้น Owner/Whitelist ตามระบบเดิม |
| Emergency Lockdown | ความปลอดภัย / Raid → Emergency Lockdown: Manager พิมพ์ LOCK; ล็อกเฉพาะห้องข้อความในรายการ Lockdown ที่ตั้งไว้ ไม่แตะ Ticket, ห้องบัญชี, Security และตั้งค่า; ปลดด้วยปุ่มเดิม; ปฏิเสธ SendMessages ของ @everyone เท่านั้น ยศที่มี explicit allow / Administrator อาจยังส่งได้ |
| Security Incident Report | ความปลอดภัย → Incident Report: รวมเหตุการณ์ actor เดียวกันภายในช่วง 1 นาทีในห้อง Security เดิม; เหตุการณ์ต้นฉบับยังอยู่ใน SQLite; รายงานล่าสุด 50 เหตุการณ์ |
| Security Health Check | ความปลอดภัย → Health Check: เช็กค่าตั้งค่า สิทธิ์ ยศและ quick_check ฐานข้อมูล ไม่รับประกันว่าจะหยุดทุก Raid ได้ |
| Order Adjustment | ปุ่มแก้จำนวน / ยอดบน Ticket: ผู้รับงานหรือ Manager กรอกจำนวนใหม่ เหตุผล และ ADJUST หลังตรวจว่าลูกค้ายังไม่ชำระ; ใช้เรททั้งสองช่วงที่ล็อกไว้ตอนออกใบราคา (รายการเก่ายังใช้เรทเดิม) บันทึก before/after และล็อกรหัสยืนยันของยอดเก่า; ถ้ารอชำระอยู่จะเปิดการ์ดเดิมด้วยยอดใหม่ หากอัปเดตไม่ได้ให้ใช้ /payment ใหม่ก่อนรับเงิน |
| Order History | บัญชีและยอดขาย → ค้นหารายการด้วย ID ของห้องหรือ Private Thread; ดูข้อมูลและเหตุการณ์ล่าสุด |
| Daily Summary | ส่งสรุปของวันก่อนเข้าห้องบัญชีเดิมหลัง 00:05 น. เวลาไทย เมื่อบอทออนไลน์; ส่งหนึ่งครั้งต่อวันและตรวจข้อความเดิมก่อนส่ง; หากสถานะส่งไม่ชัดเจนระบบจะไม่สร้างซ้ำโดยไม่ตรวจสอบ หากออฟไลน์หลายวันจะสรุปเฉพาะวันก่อนหน้าล่าสุด |
| Server Sales Report | แยกตามเซิร์ฟเวอร์และช่วงวันนี้/เดือน/ปี/ทั้งหมด |
| Staff Sales Report | แยกตามผู้รับงาน ณ ตอนรับเงิน; รายการเก่าที่ไม่มี snapshot ใช้ชื่อผู้รับงานที่เก็บไว้ |
| CSV Export | ส่งออกยอดที่ยืนยันแล้วตามช่วงที่เลือก; CSV UTF-8 BOM และป้องกันสูตรที่แฝงในชื่อ |
| Unclaimed Ticket | แจ้งหลัง 10 นาทีในห้องตั้งค่าเดิม; 1 ข้อความสถานะต่อห้อง แทนที่เมื่อมีงานใหม่เกินเกณฑ์ และอัปเดตเดิมเมื่อรับงานแล้ว; ไม่ @everyone ไม่แจ้งห้องปิดหรือ Thread ที่ไม่สามารถเห็นได้ |
| Ticket Recovery | กู้การ์ดและรายการบัญชีค้างที่บอทเข้าถึงได้ตอนเริ่มต้นและตรวจรายการค้างทุก 10 นาที; กดตรวจเองได้จาก Panel; ไม่สามารถกู้ห้องหรือข้อความที่ Kanopi ลบไปแล้ว |
| Bot Status | ดู Gateway Ping, Uptime ของ process, RAM, Node version; ไม่ใช่การตรวจจากภายนอกเมื่อบอทออฟไลน์ |
| Database Health | ตรวจ PRAGMA quick_check และจำนวนรายการ / ขนาด |
| Auto Backup | สำรอง SQLite ขณะทำงานพร้อมรูปตั้งค่า ไปยัง DATA_DIR/auto-backups/YYYY-MM-DD; ค่าเริ่มต้นเก็บ 7 ชุด รวมไม่เกิน 128 MB ของ snapshot ที่เก็บ (อาจต้องมีพื้นที่ชั่วคราวระหว่างสำรอง); ตรวจความสมบูรณ์ก่อนหมุนชุดเดิม; ไม่รวม .env และไม่ส่งฐานข้อมูล/Hash PIN ไป Discord |
| Error Monitor | แสดงเวลาประเภทและสาเหตุแบบปลอดภัยของข้อผิดพลาดล่าสุด ไม่ส่ง raw error / Token สู่ Panel |
| Permission Checker | แสดงสิทธิ์ขาดหาย ตำแหน่งยศ ห้องที่ไม่เป็นส่วนตัว และสิทธิ์ในช่อง Ticket/Lockdown พร้อมดาวน์โหลดผลตรวจ ไม่แก้สิทธิ์เอง |

### ค่าที่ตั้งได้
Manager: Anti-Admin Abuse (เปิด/ปิดและเกณฑ์), การรวม Incident, Automation (Daily Summary, Unclaimed Ticket, Auto Backup), จำนวนนาทีแจ้งงานและจำนวนชุด Backup (1–14); ค่าเริ่มต้นตามตาราง. การสำรองอัตโนมัติเป็นสำเนาในโฮสต์เดิม ไม่ใช่ off-site backup และขึ้นกับ quota/persistence ของ DATA_DIR; หากพื้นที่ไม่พอให้ตรวจ Error Monitor และคัดลอกสำรองออกเอง. ไม่สมัครบริการหรือแพ็กเกจเพิ่ม

### ก่อนใช้งานจริง
Redeploy แล้วเปิด /srisrawat ตรวจ footer ว่า v1.3.0; ไป Security Health Check และ Permission Checker; ยืนยันว่าห้องตั้งค่า/บัญชี/Security เป็นส่วนตัว; ตรวจสถานะ Auto Backup. ทดสอบ Emergency Lockdown ในห้องทดสอบเท่านั้น ตั้งเกณฑ์ให้เหมาะกับร้านก่อนเปิดใช้งานจริง; หากรายการเก่าเปิดหน้ากรอกรหัสไว้ก่อน Redeploy ให้กดปุ่มชำระเงินสำเร็จใหม่หลังอัปเดต


## Srisrawat Bot v1.3 — Manager และ Ticket UI
- คำสั่งเปิดแผงควบคุมใหม่คือ `/srisrawat` (คำสั่ง `/nutguard` เดิมถูกแทนที่ในการลงทะเบียนคำสั่ง Discord)
- เฉพาะสมาชิกที่มี Role ID ใน Manager Roles ใช้ Control Center และทุกงานที่เคยจำกัดเฉพาะ Owner ได้ทั้งหมด เช่น กำหนดห้อง, Ticket Bot, ยศ, PIN, Backup/Restore, Lockdown และ Automation. Owner หรือ Discord Administrator ไม่ได้สิทธิ์อัตโนมัติ; Staff ยังรับงาน/ใช้งาน Ticket ตามเดิม แต่ไม่เข้าถึง Control Center.
- **ตั้งค่าครั้งแรกหรือกู้สิทธิ์เมื่อไม่เหลือ Manager Role ที่ใช้ได้:** เพิ่ม Environment Variable `MANAGER_ROLE_IDS` เป็น Role ID ของยศที่มีอยู่จริง (หลายยศคั่นด้วยช่องว่างหรือจุลภาค) ก่อน Redeploy. ต้องมียศนั้นอยู่ในบัญชีผู้ใช้ด้วย. ห้ามใช้ @everyone หรือ Server ID. บอทจะบันทึกค่าเมื่อไม่พบ Manager Role ที่ใช้ได้ในฐานข้อมูลเท่านั้น ไม่เขียนทับการตั้งค่าที่มีอยู่. หากมี Manager Role อยู่แล้ว ให้ Manager ที่ได้รับสิทธิ์แก้รายการผ่าน Panel. ควรมี Manager ที่เข้าถึงห้องตั้งค่าได้อย่างน้อยหนึ่งรายตลอดเวลา.
- Manager สามารถแก้ Manager Roles ได้ จึงมอบยศนี้แก่บุคคลที่ไว้ใจเท่านั้น. การป้องกัน Owner ใน Security/Discord role hierarchy ไม่เปลี่ยน.
- เปลี่ยนชื่อที่แสดงใน Embed, Control Center, Log, ชื่อไฟล์ส่งออก และเส้นทางคำสั่ง. คงชื่อไฟล์ฐานข้อมูล `nutguard.sqlite`, DATA_DIR, คีย์ฐานข้อมูล และรองรับ footer เดิมเพื่อไม่ทำข้อมูลประวัติ/บัญชีซ้ำ. ชื่อบัญชีบอทจริงตั้งใน Discord Developer Portal ไม่ต้องสร้างแอปใหม่.
- เมื่อยืนยันรับเงินหรือส่งเงินเสร็จ: สรุป Ticket จะส่งใหม่ท้ายห้องและนำการ์ดสรุปเดิมออก. ถ้าส่งใหม่ไม่สำเร็จ การ์ดเดิมจะไม่ถูกลบ; การกู้สถานะจะลองแก้ไขโดยไม่ส่งยอดบัญชีซ้ำ. ถ้าลบการ์ดเดิมไม่ได้จะลองปิดปุ่มและแจ้งว่าให้ดูสรุปล่าสุด. ปุ่มยืนยันชำระใต้รูปถูกถอดออกเมื่อไม่อยู่ช่วงรอชำระ. รูปและสถานะชำระยังอยู่.
- หน้า บัญชีและยอดขาย ลดทางลัดแยกเซิร์ฟเวอร์/แยกแอดมิน/สรุปรายวัน: รายงานแยกเซิร์ฟเวอร์และแอดมินยังเปิดได้จากสรุปยอดขาย ส่วนสรุปรายวันอยู่ใน ดูแลบอท → ระบบอัตโนมัติ. จัดปุ่มแผงทุกหน้าไม่เกิน 5 ปุ่มต่อแถว (select menu อยู่คนละแถวตามข้อจำกัด Discord).
- ใช้โฮสต์และฐานข้อมูลเดิม; ไม่จำเป็นต้องเปลี่ยน Token หรือ DATA_DIR หากอยู่เซิร์ฟเวอร์เดิม. หลังอัปเดตให้ตรวจเวอร์ชัน v1.3.0 และทดสอบ PIN กับ Ticket ทดสอบก่อนเปิดใช้งานจริง.


## v1.4.0 — Payment และเรทสองช่วง

- Manager เปิด `/srisrawat` → ร้านค้าและ Ticket → รูปชำระเงิน แล้วอัปโหลดไฟล์ PNG/JPG/WebP สูงสุด 5 MB, ดูส่วนตัว หรือยืนยันลบด้วย DELETE. การลบไม่แก้รูปที่เคยส่งไปแล้วใน Ticket; ตรวจสอบรายการรอชำระก่อนเปลี่ยนบัญชี.
- ตั้งเรทสองช่องใน เรท / เซิร์ฟเวอร์; ทั้งสองเป็นบาทต่อ M. 100K–999K ใช้เรท K กับจำนวนทั้งหมด; 1M ขึ้นไปใช้เรท M กับจำนวนทั้งหมด; ต่ำกว่า 100K ไม่ออกใบราคาใหม่. ไม่มีเพดานระดับราคาเพิ่ม แต่รักษาขีดจำกัดตัวเลข/ยอดชำระเดิมของระบบเพื่อความปลอดภัย.
- เรทเก่าที่มีค่าเดียวใช้เป็นค่าเริ่มต้นทั้งสองช่วงจนกว่า Manager จะตั้งใหม่; ข้อมูล SQLite, รูปเดิมและประวัติชำระเงินไม่ต้องย้าย. รายการใหม่เก็บ snapshot ทั้งสองเรทเพื่อใช้เมื่อแก้จำนวนข้ามช่วง; รายการเดิมคงเรทที่ล็อกอยู่.
- Dashboard ตอบรับ navigation ก่อนตรวจสิทธิ์ผ่าน Discord, ตรวจ Manager สดเพียงครั้งเดียวและใช้ข้อความ/ห้องต้นทางที่ตรงกับ Dashboard เดิม; สำรองข้อมูลก่อนทดลองบน bot ทดสอบ. ไม่ต้องเปลี่ยน Token/ฐานข้อมูล production เพื่อทดสอบ.

## Demo Hotfix — 2 มกราคม 2027

### อัปเดต Demo เดิมโดยไม่เสียข้อมูล
1. หยุด Demo เดิมด้วย Ctrl+C หรือปิดหน้าต่างบอท (อย่าใช้ Token production)
2. สำรองโฟลเดอร์ `Srisrawat-DevKit` เดิม โดยเฉพาะ `.env.dev` และ `data-dev`
3. แตก ZIP ใหม่ทับโฟลเดอร์ `Srisrawat-DevKit` เดิม เลือกแทนที่ไฟล์ที่ซ้ำกัน ไม่ลบโฟลเดอร์เดิม
4. เปิด `Srisrawat-Dev.exe` หรือ `Start-Dev.cmd` ตามเดิม (ต้องมี Node.js 24 LTS)

### ให้ Srisrawat Bot ทำงานเฉพาะ Ticket ซื้อขาย
- ใน Demo Discord เปิด `/srisrawat` > **ร้านค้าและ Ticket** > **Ticket Bot** ด้วยยศ Manager
- หาก Kanopi แยก Category: ใส่เฉพาะ ID ของ Category ซื้อขาย และเว้นช่องคำนำหน้าชื่อห้องว่าง
- หาก Kanopi ใช้ Category เดียวกันทุกหัวข้อ: ใน Kanopi ตั้งชื่อห้อง/Thread ซื้อขายให้เริ่มด้วยคำนำหน้าที่ไม่ซ้ำกับหัวข้ออื่น เช่น `buy-` แล้วใส่คำนำหน้าเดียวกันในช่องใหม่ของ Ticket Bot (หลายคำนำหน้าแยกบรรทัดหรือจุลภาค)
- ใช้ชื่อจริงที่ Kanopi สร้าง ไม่ใช่ชื่อสมมติตัวอย่างข้างต้น ตรวจให้แน่ใจว่าห้องหัวข้ออื่นไม่ขึ้นต้นด้วยคำนำหน้าเดียวกัน
- เมื่อบันทึกแล้ว เปิด Ticket ใหม่ทั้งสองประเภทเพื่อทดสอบ ห้องอื่นจะไม่มีแผงซื้อขายหรือรายการในฐานข้อมูล Srisrawat; Kanopi ยังเปิดห้องและส่งข้อความของตัวเองตามปกติ
- หากยังไม่ตั้งคำนำหน้า ระบบจะใช้ Category ตามเดิมเพื่อให้เข้ากันได้กับการตั้งค่าเก่า ข้อมูล Ticket ที่ถูกบันทึกก่อนอัปเดตไม่ถูกลบหรือย้ายโดยอัตโนมัติ

### ยืนยันรับเงิน
- PIN ที่ถูกต้อง: บันทึกรับเงินเพียงครั้งเดียว ปรับการ์ดเดิมให้แสดงข้อความยืนยันและไม่แสดงปุ่มอีก
- PIN ผิดหรือยืนยันซ้ำ: ไม่บันทึกรับเงินซ้ำ
- หาก Discord แก้การ์ดชั่วคราวไม่ได้: ระบบบันทึกสถานะรอซ่อมไว้และตรวจซ้ำทุก 10 นาที หรือตอนเปิดบอทใหม่/กดกู้สถานะ Ticket
- ถ้ารูปหายหรือ Discord ปฏิเสธรูปเก่า การ์ดจะแสดงสถานะข้อความโดยไม่มีปุ่มแทน
- ไม่มีการเปลี่ยนฐานข้อมูลเดิมหรือใช้ Token production; ทดสอบด้วย Discord จำลองก่อนนำไปรันทดสอบจริง
