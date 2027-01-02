import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
export const VERSION='1.4.0';
export const BRAND='Srisrawat Bot';
// Accept legacy message footers so existing account records are never duplicated.
export const brandedMarker=(suffix:string)=>BRAND+' '+suffix;
export const matchesMarker=(value:string|undefined,suffix:string)=>value===brandedMarker(suffix)||value==='NutGuard '+suffix;
export const SECURITY = ['raid','nuke','spam','massBan','massKick','channelDelete','roleDelete','roleUpdate','botAdd','webhook','mention','phishing','invite','impersonation','lockdown','whitelist','backup','logs'] as const;
export type Rule = typeof SECURITY[number];
export type AdvancedConfig={adminAbuse:boolean;adminActions:number;groupIncidents:boolean;dailySummary:boolean;unclaimedAlert:boolean;unclaimedMinutes:number;autoBackup:boolean;backupDays:number};
export const advancedDefaults=():AdvancedConfig=>({adminAbuse:true,adminActions:4,groupIncidents:true,dailySummary:true,unclaimedAlert:true,unclaimedMinutes:10,autoBackup:true,backupDays:7});
export type ServerRate={name:string;satang:number; satangK?:number}; // satang = M tier; absent K uses legacy rate
export const tierRate=(r:ServerRate,m:number)=>m<1000?(r.satangK??r.satang):r.satang;
export const requireOrderMinimum=(m:number)=>{if(m<100)throw Error('ขั้นต่ำ 100K');};
export type Config = {
  settingsChannel:string; accountingChannel:string; securityChannel:string; welcomeChannel:string;
  ticketCategories:string[]; ticketSalesPrefixes:string[]; ticketBotId:string; staffRoles:string[]; managerRoles:string[];
  whitelist:string[]; lockdownChannels:string[]; inviteAllow:string[]; blockedDomains:string[];
  rates:Record<string,ServerRate>; welcomeText:string; welcomeColor:number;
  welcomeImage:string; paymentImage:string; raidCount:number; raidSeconds:number; raidTimeoutMinutes:number;
  thresholds:Record<string,number>; enabled:Record<Rule,boolean>; response:'alert'|'restrict'; advanced:AdvancedConfig;
};
export const defaults = ():Config => ({
  settingsChannel:'',accountingChannel:'',securityChannel:'',welcomeChannel:'',ticketCategories:[],ticketSalesPrefixes:[],ticketBotId:'',
  staffRoles:[],managerRoles:[],whitelist:[],lockdownChannels:[],inviteAllow:[],blockedDomains:[],rates:{},
  welcomeText:'ยินดีต้อนรับ {mention} เข้าสู่ {server} สมาชิกคนที่ {members}',welcomeColor:0xeab308,welcomeImage:'',paymentImage:'',
  raidCount:10,raidSeconds:10,raidTimeoutMinutes:10,thresholds:{spam:6,mention:5,massBan:3,massKick:3,channelDelete:2,roleDelete:2,roleUpdate:2,botAdd:1,webhook:2,nuke:4},
  enabled:Object.fromEntries(SECURITY.map(x=>[x,true])) as Config['enabled'],response:'alert',advanced:advancedDefaults()
});
export type Stage='draft'|'quoted'|'awaiting'|'paid'|'completed'|'cancelled';
export type Ticket={id:string;customer:string;staff:string;staffName:string;server:string;serverName:string;amountMilli:number;rate:number;rateSnapshot?:{name:string;satang:number;satangK:number};total:number;stage:Stage;created:number;claimed:number;paid:number;completed:number;accountChannel:string;accountMessage:string;panelMessage:string;panelMovePending?:'paid'|'completed';stalePanels?:string[];paymentMessage?:string;paymentRefreshPending?:boolean;paymentActor:string;logPending:boolean;closedAt?:number;revision?:number;paidStaff?:string;paidStaffName?:string;lastAdjustment?:{at:number;actor:string;reason:string;oldTotal:number}};
export const blankTicket=(id:string,customer:string):Ticket=>({id,customer,staff:'',staffName:'',server:'',serverName:'',amountMilli:0,rate:0,total:0,stage:'draft',created:Date.now(),claimed:0,paid:0,completed:0,accountChannel:'',accountMessage:'',panelMessage:'',paymentActor:'',logPending:false});
export function decimal(input:string, digits:number, max:number):number {
  const s=input.trim(); if(!/^\d{1,12}(\.\d{1,3})?$/.test(s)) throw Error('กรอกตัวเลขบวก ไม่ใช้เครื่องหมายคั่นหลัก');
  const [a,b='']=s.split('.'); if(b.length>digits) throw Error('ทศนิยมเกิน '+digits+' ตำแหน่ง');
  const n=BigInt(a)*10n**BigInt(digits)+BigInt(b.padEnd(digits,'0')||'0'); if(n<=0n||n>BigInt(max)) throw Error('จำนวนเกินขอบเขตหรือเป็นศูนย์');
  return Number(n);
}
export function quote(rate:number,amountMilli:number):number {
  if(!Number.isSafeInteger(rate)||rate<=0||!Number.isSafeInteger(amountMilli)||amountMilli<=0) throw Error('เรทหรือจำนวนไม่ถูกต้อง');
  const total=(BigInt(rate)*BigInt(amountMilli)+500n)/1000n;
  if(total<=0n||total>100000000000n) throw Error('ยอดชำระนอกขอบเขต'); return Number(total);
}
export const thb=(satang:number)=>new Intl.NumberFormat('th-TH',{style:'currency',currency:'THB'}).format(satang/100);
export const amount=(m:number)=>(m/1000).toLocaleString('en-US',{maximumFractionDigits:3});
export function parseAmount(input:string):number {
  const match=input.trim().match(/^(\d{1,12}(?:\.\d{1,3})?)\s*([km])?$/i);
  if(!match)throw Error('กรอกจำนวน เช่น 100K, 1.5M หรือ 2 (หมายถึง 2M)');
  return decimal(match[1],match[2]?.toLowerCase()==='k'?0:3,1000000000);
}
export const displayAmount=(m:number)=>m<1000?m.toLocaleString('en-US')+' K':amount(m)+' M';
export const ids=(s:string)=>{const a=s.trim().split(/[\s,]+/).filter(Boolean);if(a.some(x=>!/^\d{17,20}$/.test(x)))throw Error('กรุณาใช้ Discord ID ตัวเลข');return [...new Set(a)];};
// Explicit allow-list for sales ticket names when a Category is shared.
export const normalizeTicketName=(name:string)=>name.normalize('NFKC').trim().toLowerCase();
export const ticketPrefixes=(input:string)=>{
  const values=[...new Set(input.split(/[\n,]+/).map(normalizeTicketName).filter(Boolean))];
  if(values.length>25||values.some(v=>v.length>100))throw Error('คำนำหน้า Ticket ไม่เกิน 25 รายการ รายการละ 100 ตัวอักษร');
  return values;
};
export function canManage(owner:string,user:string,roles:string[],conf:Config){return roles.some(x=>conf.managerRoles.includes(x));}
// A hosting-side seed is used only when there is no valid stored Manager role.
export function seedManagerRoles(c:Config,configured:string,guildId:string,validRoles:ReadonlySet<string>):boolean {
  if(c.managerRoles.some(id=>id!==guildId&&validRoles.has(id)))return false;
  const roles=ids(configured);
  if(!roles.length)return false;
  if(roles.some(id=>id===guildId||!validRoles.has(id)))throw Error('MANAGER_ROLE_IDS ต้องเป็น ID ยศจริงในเซิร์ฟเวอร์ และไม่ใช่ @everyone');
  c.managerRoles=roles;return true;
}
export function canStaff(owner:string,user:string,roles:string[],conf:Config){return canManage(owner,user,roles,conf)||roles.some(x=>conf.staffRoles.includes(x));}
export function claim(t:Ticket,id:string,name:string,now=Date.now()){if(['paid','completed','cancelled'].includes(t.stage))throw Error('สถานะนี้รับงานไม่ได้');if(t.staff&&t.staff!==id)throw Error('มีผู้รับงานแล้ว');if(!t.staff){t.staff=id;t.staffName=name;t.claimed=now;}}
export function transfer(t:Ticket,id:string,name:string){if(!t.staff||['completed','cancelled'].includes(t.stage))throw Error('ไม่สามารถโอนงาน');t.staff=id;t.staffName=name;}
export function applyQuote(t:Ticket,key:string,rate:ServerRate,m:number){
  if(!['draft','quoted'].includes(t.stage))throw Error('รายการล็อกเรทแล้ว');
  requireOrderMinimum(m);
  const selected=tierRate(rate,m),total=quote(selected,m);
  t.server=key;t.serverName=rate.name;t.amountMilli=m;t.rate=selected;t.total=total;
  t.rateSnapshot={name:rate.name,satang:rate.satang,satangK:rate.satangK??rate.satang};
  t.stage='quoted';t.revision=(t.revision||0)+1;
}
export function adjustQuote(t:Ticket,amountMilli:number,actor:string,reason:string,now=Date.now()){
  if(!['quoted','awaiting'].includes(t.stage)||!t.server||!t.rate||!t.amountMilli)throw Error('แก้จำนวนได้เฉพาะรายการที่ยังไม่ยืนยันชำระเงิน');
  const why=reason.trim();if(!why||why.length>300)throw Error('ระบุเหตุผล 1–300 ตัวอักษร');
  if(amountMilli===t.amountMilli)throw Error('จำนวนใหม่เท่าเดิม');
  requireOrderMinimum(amountMilli);const selected=t.rateSnapshot?tierRate(t.rateSnapshot,amountMilli):t.rate;
  const total=quote(selected,amountMilli),before={amountMilli:t.amountMilli,total:t.total,stage:t.stage,rate:t.rate};
  t.lastAdjustment={at:now,actor,reason:why,oldTotal:t.total};t.amountMilli=amountMilli;t.rate=selected;t.total=total;t.stage='quoted';t.revision=(t.revision||0)+1;
  return {before,after:{amountMilli:t.amountMilli,total:t.total,rate:t.rate},reason:why};
}
export function markPaid(t:Ticket,actor:string,acc:string,now=Date.now()){if(t.stage==='paid'||t.stage==='completed')return false;if(!acc)throw Error('ยังไม่ได้ตั้งค่าห้องบัญชี');if(t.stage!=='awaiting'||!t.staff||!t.total)throw Error('รายการยังไม่พร้อมยืนยันยอด');t.stage='paid';t.panelMovePending='paid';if(t.paymentMessage)t.paymentRefreshPending=true;t.paid=now;t.paymentActor=actor;t.paidStaff=t.staff;t.paidStaffName=t.staffName;t.accountChannel=acc;return true;}
export class WindowCounter {
  windows=new Map<string,number[]>();
  hit(key:string,limit:number,ms:number,now=Date.now()){const list=(this.windows.get(key)||[]).filter(t=>t>now-ms);list.push(now);this.windows.set(key,list);return list.length>=limit;}
  prune(now=Date.now()){for(const [k,v] of this.windows)if(v.every(t=>t<now-3600000))this.windows.delete(k);}
}
export class Store {
  db:DatabaseSync;
  constructor(path:string){mkdirSync(dirname(path),{recursive:true});this.db=new DatabaseSync(path);this.db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY,v TEXT NOT NULL); CREATE TABLE IF NOT EXISTS tickets(id TEXT PRIMARY KEY,v TEXT NOT NULL); CREATE TABLE IF NOT EXISTS logs(id INTEGER PRIMARY KEY,event TEXT NOT NULL,actor TEXT NOT NULL,detail TEXT NOT NULL,at INTEGER NOT NULL);");}
  get<T>(k:string,fallback:T):T {const r=this.db.prepare('SELECT v FROM kv WHERE k=?').get(k);return r?JSON.parse(String(r.v)):fallback;}
  set(k:string,v:unknown){this.db.prepare('INSERT INTO kv VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k,JSON.stringify(v));}
  setPaymentPin(user:string,pin:string){
    if(!/^\d{3,12}$/.test(pin))throw Error('รหัสยืนยันต้องเป็นตัวเลข 3–12 หลัก');
    const salt=randomBytes(16).toString('hex');
    this.set('payment-pin:'+user,{salt,hash:scryptSync(pin,salt,32).toString('hex')});
    this.set('payment-pin-attempt:'+user,{count:0,until:0});
  }
  removePaymentPin(user:string){
    this.db.prepare('DELETE FROM kv WHERE k IN (?,?)').run('payment-pin:'+user,'payment-pin-attempt:'+user);
  }
  hasPaymentPin(user:string){return !!this.get('payment-pin:'+user,null);}
  verifyPaymentPin(user:string,pin:string,now=Date.now()){
    const record=this.get<{salt:string;hash:string}|null>('payment-pin:'+user,null);
    if(!record)throw Error('ยังไม่ได้ตั้งรหัสยืนยันส่วนตัว ให้ Manager ตั้งในแผงควบคุม');
    const key='payment-pin-attempt:'+user;
    let state=this.get(key,{count:0,until:0});
    if(state.until<=now)state={count:0,until:now+600000};
    if(state.count>=5)throw Error('ลองรหัสผิดหลายครั้ง กรุณารอ 10 นาทีหรือติดต่อ Manager');
    const valid=/^\d{3,12}$/.test(pin)&&timingSafeEqual(scryptSync(pin,record.salt,32),Buffer.from(record.hash,'hex'));
    if(!valid){state.count++;if(state.count>=5)state.until=now+600000;this.set(key,state);throw Error('รหัสยืนยันไม่ถูกต้อง');}
    this.set(key,{count:0,until:0});
  }
  config(){const d=defaults(), c=this.get<Partial<Config>>('config',{});return {...d,...c,enabled:{...d.enabled,...c.enabled},thresholds:{...d.thresholds,...c.thresholds},advanced:{...d.advanced,...c.advanced}};}
  ticket(id:string):Ticket|undefined {const r=this.db.prepare('SELECT v FROM tickets WHERE id=?').get(id);return r?JSON.parse(String(r.v)):undefined;}
  save(t:Ticket){this.db.prepare('INSERT INTO tickets VALUES (?,?) ON CONFLICT(id) DO UPDATE SET v=excluded.v').run(t.id,JSON.stringify(t));}
  saveLogged(t:Ticket,event:string,actor:string,detail:unknown){this.db.exec('BEGIN IMMEDIATE');try{this.save(t);this.log(event,actor,detail);this.db.exec('COMMIT');}catch(e){this.db.exec('ROLLBACK');throw e;}}
  all():Ticket[]{return this.db.prepare('SELECT v FROM tickets').all().map(r=>JSON.parse(String(r.v)));}
  log(event:string,actor:string,detail:unknown){this.db.prepare('INSERT INTO logs(event,actor,detail,at) VALUES(?,?,?,?)').run(event,actor,JSON.stringify(detail),Date.now());}
  report(from:number,to:number){return this.all().filter(t=>t.paid>=from&&t.paid<to&&['paid','completed'].includes(t.stage)).reduce((a,t)=>({count:a.count+1,total:a.total+t.total}),{count:0,total:0});}
}
export class Serial {
  tail=new Map<string,Promise<unknown>>();
  async run<T>(key:string,fn:()=>Promise<T>):Promise<T>{const prev=this.tail.get(key)||Promise.resolve();const p=prev.catch(()=>{}).then(fn);this.tail.set(key,p);try{return await p;}finally{if(this.tail.get(key)===p)this.tail.delete(key);}}
}
