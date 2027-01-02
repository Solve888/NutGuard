import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, StringSelectMenuBuilder, UserSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, FileUploadBuilder, LabelBuilder, ChannelType, AttachmentBuilder, type Guild } from 'discord.js';
import { VERSION, SECURITY, defaults, type Config, type ServerRate, type Rule, type Store, type AdvancedConfig, decimal, ids, ticketPrefixes, thb, displayAmount, canManage, canStaff, Serial } from './core.ts';
import { Security } from './security.ts';
import { responses, RESPONSE_TIMES } from './responses.ts';
import { Operations, PERIODS, periodLabels, breakdown, salesCSV, orderEvents, recentIncidents, recentErrors, type Period, type Health } from './operations.ts';
import type { TicketService } from './ticket.ts';
import { randomUUID } from 'node:crypto';
import { writeFileSync, renameSync, existsSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
const safe={parse:[] as never[]};
const btn=(id:string,label:string,style=ButtonStyle.Secondary)=>new ButtonBuilder().setCustomId('c:'+id).setLabel(label).setStyle(style);
const row=(...buttons:ButtonBuilder[])=>new ActionRowBuilder<ButtonBuilder>().addComponents(buttons);
export function compactButtonRows(rows:any[]):any[]{
  const packed:any[]=[];let pending:ButtonBuilder[]=[];
  const flush=()=>{while(pending.length)packed.push(row(...pending.splice(0,5)));};
  for(const r of rows){
    if(r.components.every((component:any)=>component instanceof ButtonBuilder))pending.push(...r.components);
    else{flush();packed.push(r);}
  }
  flush();return packed;
}
const field=(id:string,label:string,value='',long=false,required=false)=>new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId(id).setLabel(label.slice(0,45)).setStyle(long?TextInputStyle.Paragraph:TextInputStyle.Short).setRequired(required).setMaxLength(long?1500:200).setValue(value.slice(0,long?1500:200)));
const modal=(id:string,title:string,fields:ActionRowBuilder<TextInputBuilder>[])=>new ModalBuilder().setCustomId('c:save:'+id).setTitle(title).addComponents(fields);
const idOrEmpty=(s:string)=>{const a=ids(s);if(a.length>1)throw Error('ใส่ ID เดียว');return a[0]||'';};
const text=(i:any,k:string)=>i.fields.getTextInputValue(k).trim();
const formatRates=(c:Config)=>Object.entries(c.rates).map(([k,r])=>'**'+r.name+'** · '+'K: '+thb(r.satangK??r.satang)+'/M · M: '+thb(r.satang)+'/M\n`'+k+'`').join('\n').slice(0,3800)||'ยังไม่มีเรท';
const descriptions:Record<Rule,string>={raid:'การเข้าพร้อมกัน',nuke:'การทำลายโครงสร้าง',spam:'ข้อความรัว',massBan:'แบนหมู่',massKick:'เตะหมู่',channelDelete:'ลบห้อง',roleDelete:'ลบยศ',roleUpdate:'เปลี่ยนสิทธิ์ยศ',botAdd:'เพิ่มบอท',webhook:'Webhook',mention:'แท็กหมู่',phishing:'ลิงก์น่าสงสัย',invite:'ลิงก์เชิญ',impersonation:'เลียนแบบชื่อ',lockdown:'ล็อกดาวน์',whitelist:'Whitelist',backup:'Backup',logs:'Log'};
const groups:Record<string,Rule[]>={raid:['raid','lockdown'],server:['nuke','massBan','massKick','channelDelete','roleDelete','roleUpdate','botAdd','webhook'],messages:['spam','mention','phishing','invite','impersonation'],tools:['whitelist','backup','logs']};
const titles:Record<string,string>={home:'ภาพรวม',shop:'ร้านค้าและ Ticket',rate:'เรทราคา',payment:'รูปชำระเงิน',sales:'บัญชีและยอดขาย',report:'สรุปยอดขาย',security:'ระบบรักษาความปลอดภัย',raid:'ป้องกัน Raid',server:'ป้องกันการทำลายเซิร์ฟเวอร์',messages:'ป้องกันข้อความและลิงก์',tools:'Whitelist และการกู้คืน',admin:'ตั้งค่าผู้ดูแล',pin:'รหัสยืนยันชำระเงิน',system:'ตั้งค่า Discord',operations:'ดูแลตัวบอท',adminAbuse:'Anti-Admin Abuse',incidents:'รายงานเหตุการณ์ Security',health:'Security Health Check',permissions:'Permission Checker',serverSales:'ยอดขายตามเซิร์ฟเวอร์',staffSales:'ยอดขายตามแอดมิน',history:'ประวัติคำสั่งซื้อ',unclaimed:'Ticket ยังไม่มีผู้รับงาน',recovery:'Ticket Recovery',botStatus:'สถานะบอท',database:'สุขภาพฐานข้อมูล',autoBackup:'สำรองข้อมูลอัตโนมัติ',errors:'Error Monitor',automation:'ระบบอัตโนมัติ'};
const onoff=(x:boolean)=>x?'🟢 เปิด':'⚪ ปิด';
const dateText=(at:number)=>at?new Date(at).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'}):'ยังไม่ตรวจ';
const smallSelect=(id:string,placeholder:string,options:{label:string;value:string;default?:boolean}[],multi=false)=>new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder().setCustomId('c:'+id).setPlaceholder(placeholder).setMinValues(multi?0:1).setMaxValues(multi?options.length:1).addOptions(options));
const back=(page='home')=>row(btn('nav:'+page,'← กลับ'),btn('refresh','รีเฟรช'));
const ruleSelect=(page:string,c:Config)=>new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder().setCustomId('c:rules:'+page).setPlaceholder('เลือกระบบที่ต้องการเปิด').setMinValues(0).setMaxValues(groups[page].length).addOptions(groups[page].map(x=>({label:descriptions[x],description:x,value:x,default:c.enabled[x]}))));
async function attachmentBytes(a:any,max:number){
  if(!a||a.size>max)throw Error('ไฟล์ใหญ่เกินกำหนด');
  const u=new URL(a.url);if(u.protocol!=='https:'||!['cdn.discordapp.com','media.discordapp.net'].includes(u.hostname))throw Error('รองรับเฉพาะไฟล์แนบ Discord');
  const r=await fetch(u,{redirect:'error',signal:AbortSignal.timeout(15000)});if(!r.ok||!r.body)throw Error('ดาวน์โหลดไฟล์แนบไม่ได้');
  const chunks:Uint8Array[]=[];let size=0;const reader=r.body.getReader();for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw Error('ไฟล์เกินกำหนด');}chunks.push(value);}
  return Buffer.concat(chunks);
}
function imageExt(b:Buffer){if(b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'png';if(b[0]===255&&b[1]===216&&b[2]===255)return 'jpg';if(b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP')return 'webp';throw Error('รองรับ PNG, JPG, WebP เท่านั้น');}
export class Control {
  store:Store;security:Security;dir:string;serial=new Serial();
  readonly ops:Operations;readonly tickets?:TicketService;
  constructor(s:Store,sec:Security,dir:string,ops?:Operations,tickets?:TicketService){this.store=s;this.security=sec;this.dir=dir;this.ops=ops||new Operations(s,dir);this.tickets=tickets;}
  page(){const page=this.store.get('controlPage','home');return Object.hasOwn(titles,page)?page:'home';}
  panel(c:Config,page='home'){
    if(!Object.hasOwn(titles,page))page='home';
    const security=SECURITY.filter(k=>c.enabled[k]).length;
    const embed=new EmbedBuilder().setColor(page==='security'||groups[page]?0x4285f4:page==='admin'||page==='pin'?0x9467e8:0xeab308).setTitle('Srisrawat Bot  /  '+titles[page]).setFooter({text:'Srisrawat Bot v'+VERSION+' • '+titles[page]});
    const components:any[]=[];
    const nav=(id:string,label:string,style=ButtonStyle.Secondary)=>btn('nav:'+id,label,style);
    const f=(name:string,value:string,inline=true)=>embed.addFields({name,value,inline});
    if(page==='home'){
      embed.setDescription('เลือกหมวดที่ต้องการจัดการ')
      f('🛡️ ระบบป้องกัน',security+' / '+SECURITY.length+' เปิดใช้งาน');f('💰 เรทราคา',Object.keys(c.rates).length+' เซิร์ฟเวอร์');f('💳 ช่องทางชำระ',c.paymentImage?'✅ พร้อมใช้':'⚠️ ยังไม่ตั้ง');
      f('🎫 Ticket',c.ticketBotId&&c.ticketCategories.length?'✅ เชื่อมแล้ว':'⚠️ ยังไม่ตั้ง');f('📒 ห้องบัญชี',c.accountingChannel?'<#'+c.accountingChannel+'>':'ยังไม่ตั้ง');f('👥 สิทธิ์แอดมิน',c.staffRoles.length+c.managerRoles.length+' ยศ');
      components.push(row(nav('security','🛡️ ความปลอดภัย',ButtonStyle.Primary),nav('shop','🛒 ร้านค้าและ Ticket'),nav('sales','📊 บัญชีและยอดขาย')),row(nav('admin','👤 ผู้ดูแลและรหัส'),nav('system','⚙️ ตั้งค่า Discord'),nav('operations','📡 ดูแลบอท'),btn('refresh','รีเฟรช')));
    }else if(page==='shop'){
      f('เรท FiveM',Object.keys(c.rates).length+' เซิร์ฟเวอร์');f('รูปชำระเงิน',c.paymentImage?'พร้อมใช้':'ยังไม่ตั้ง');f('Ticket Bot',c.ticketBotId?'<@'+c.ticketBotId+'>':'ยังไม่ตั้ง');
      embed.setDescription('ราคา 2 ช่วง • ขั้นต่ำ 100K • คิดเรทตามยอดทั้งหมด\nตั้ง Category หรือคำนำหน้าเฉพาะ Ticket ซื้อขาย');
      components.push(row(nav('rate','เรท / เซิร์ฟเวอร์',ButtonStyle.Primary),nav('payment','รูปชำระเงิน',ButtonStyle.Success),btn('ticket','Ticket Bot')),row(nav('unclaimed','Ticket ยังไม่รับงาน'),nav('recovery','กู้สถานะ Ticket')),back());
    }else if(page==='payment'){
      const ready=!!c.paymentImage&&existsSync(join(this.dir,'payment-image'));
      f('สถานะ',ready?'พร้อมใช้':'ยังไม่ตั้ง');
      embed.setDescription('อัปโหลด PNG / JPG / WebP ไม่เกิน 5 MB • ดูรูปแบบส่วนตัว • ใช้ /payment ใน Ticket ตามเดิม');
      components.push(row(btn('paymentUpload',ready?'เปลี่ยนรูป':'ตั้งรูป',ButtonStyle.Success),btn('paymentView','ดูรูปปัจจุบัน').setDisabled(!ready),btn('paymentDelete','ลบรูป',ButtonStyle.Danger).setDisabled(!ready)),back('shop'));
    }else if(page==='rate'){
      embed.setDescription('K: 100K–999K · M: 1M ขึ้นไป\nทั้งสองเรทเป็นบาทต่อ M\n'+formatRates(c));components.push(row(btn('rateAdd','เพิ่ม / แก้เรท',ButtonStyle.Success),btn('rateRemove','ลบเรท',ButtonStyle.Danger)),back('shop'));
    }else if(page==='sales'){
      f('ห้องบัญชี',c.accountingChannel?'<#'+c.accountingChannel+'>':'ยังไม่ตั้ง');
      components.push(row(nav('report','สรุปยอดขาย',ButtonStyle.Primary),btn('stafflogs','ประวัติการทำงาน'),btn('channels','ตั้งค่าห้อง')),row(nav('history','ค้นหารายการ')),back());
    }else if(page==='report'){
      const now=Date.now(),bangkok=new Date(now+7*3600000);const y=bangkok.getUTCFullYear(),mo=bangkok.getUTCMonth(),d=bangkok.getUTCDate();
      for(const [label,from] of [['วันนี้',Date.UTC(y,mo,d)-7*3600000],['เดือนนี้',Date.UTC(y,mo,1)-7*3600000],['ปีนี้',Date.UTC(y,0,1)-7*3600000]] as const){const r=this.store.report(from,now+1);f(label,'**'+thb(r.total)+'**\n'+r.count+' รายการ');}
      components.push(row(nav('serverSales','แยกเซิร์ฟเวอร์'),nav('staffSales','แยกแอดมิน')),smallSelect('salesPeriod:report','เลือกช่วงเวลาสำหรับ CSV',PERIODS.map(x=>({label:periodLabels[x],value:x,default:this.ops.period()===x}))),row(btn('csv','ส่งออก CSV ('+periodLabels[this.ops.period()]+')'),nav('history','ประวัติรายการ')),back('sales'));
    }else if(page==='security'){
      embed.setDescription('จัดการระบบป้องกันแยกตามประเภท');
      for(const [k,r] of Object.entries(groups))f(titles[k],r.filter(x=>c.enabled[x]).length+' / '+r.length+' เปิด');
      f('การตอบสนอง',c.response==='restrict'?'จำกัดสิทธิ์ + แจ้งเตือน':'แจ้งเตือน');
      components.push(row(nav('raid','ป้องกัน Raid',ButtonStyle.Primary),nav('server','ป้องกัน Anti-Nuke'),nav('messages','ข้อความและลิงก์')),row(nav('tools','Whitelist / Backup'),btn('response','โหมดตอบสนอง')),row(nav('adminAbuse','Anti-Admin Abuse'),nav('incidents','Incident Report'),nav('health','Health Check')),row(btn('emergency','Emergency Lockdown',ButtonStyle.Danger),nav('permissions','ตรวจสิทธิ์')),back());
    }else if(groups[page]){
      embed.setDescription(groups[page].map(k=>(c.enabled[k]?'🟢':'⚪')+' '+descriptions[k]).join('\n'));
      if(page==='raid')f('เกณฑ์ Raid',c.raidCount+' คน / '+c.raidSeconds+' วินาที · Timeout '+c.raidTimeoutMinutes+' นาที',false);
      if(page==='server'||page==='messages')f('เกณฑ์เหตุการณ์',Object.entries(c.thresholds).filter(([k])=>groups[page].includes(k as Rule)).map(([k,v])=>descriptions[k as Rule]+': '+v).join(' · ')||'ใช้ค่าระบบ',false);
      components.push(ruleSelect(page,c));
      if(page==='raid')components.push(row(btn('raidThreshold','ตั้งเกณฑ์ Raid'),btn('emergency','Emergency Lockdown',ButtonStyle.Danger),btn('unlock','ปลด Lockdown',ButtonStyle.Danger)));
      if(page==='server'||page==='messages'){
        const keys=Object.keys(c.thresholds).filter(k=>groups[page].includes(k as Rule));
        if(keys.length)components.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder().setCustomId('c:threshold:'+page).setPlaceholder('เลือกเกณฑ์เหตุการณ์ที่จะแก้').addOptions(keys.map(k=>({label:descriptions[k as Rule],value:k,description:'ปัจจุบัน: '+c.thresholds[k]})))));
      }
      if(page==='tools')components.push(row(btn('allow','Whitelist / ลิงก์'),btn('backup','สำรอง / กู้คืน')));
      components.push(back('security'));
    }else if(page==='admin'){
      f('Manager',c.managerRoles.map(id=>'<@&'+id+'>').join(' ').slice(0,1000)||'ยังไม่ตั้ง',false);f('Staff',c.staffRoles.map(id=>'<@&'+id+'>').join(' ').slice(0,1000)||'ยังไม่ตั้ง',false);
      components.push(row(btn('roles','กำหนดสิทธิ์'),nav('pin','รหัสยืนยันชำระเงิน',ButtonStyle.Primary),nav('adminAbuse','Anti-Admin Abuse')),back());
    }else if(page==='pin'){
      embed.setDescription('Manager เท่านั้นที่เพิ่ม เปลี่ยน หรือลบรหัสของแอดมินแต่ละคน • รหัสตัวเลข 3–12 หลักสำหรับปุ่มชำระเงินสำเร็จ (แนะนำ 8–12 หลัก) ไม่ใช่รหัส Discord');
      const enrolled=this.store.db.prepare("SELECT k FROM kv WHERE k LIKE 'payment-pin:%' ORDER BY k").all().map(r=>String(r.k).slice('payment-pin:'.length));
      f('ตั้งรหัสแล้ว',enrolled.length+' คน',false);
      if(enrolled.length)f('บัญชีที่มีรหัส',enrolled.slice(0,25).map(id=>'<@'+id+'>').join(' ').slice(0,1000)+(enrolled.length>25?' …':''),false);
      components.push(new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(new UserSelectMenuBuilder().setCustomId('c:pinSet').setPlaceholder('เลือกแอดมินเพื่อเพิ่ม / เปลี่ยนรหัส')),new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(new UserSelectMenuBuilder().setCustomId('c:pinRemove').setPlaceholder('เลือกแอดมินเพื่อลบรหัส')),back('admin'));
    }else if(page==='operations'){
      embed.setDescription('ตรวจสอบการทำงานของ Srisrawat Bot โดยไม่ต้องเข้าหน้าโฮสต์');
      f('สำรองฐานข้อมูล',onoff(c.advanced.autoBackup));f('รายงานรายวัน',onoff(c.advanced.dailySummary));f('แจ้งเตือนงาน',onoff(c.advanced.unclaimedAlert));
      components.push(row(nav('botStatus','สถานะบอท',ButtonStyle.Primary),nav('database','ฐานข้อมูล'),nav('errors','ข้อผิดพลาด')),row(nav('autoBackup','Auto Backup'),nav('automation','ระบบอัตโนมัติ'),nav('permissions','ตรวจสิทธิ์')),back());
    }else if(page==='adminAbuse'){
      f('การตรวจจับ',onoff(c.advanced.adminAbuse));f('เกณฑ์',c.advanced.adminActions+' เหตุการณ์ / 60 วินาที');f('โหมด','แจ้งเตือนเท่านั้น',false);
      embed.setDescription('ตรวจจับแอดมินหรือผู้มีสิทธิ์สูงที่ทำหลายรายการด้านโครงสร้าง/สิทธิ์ ไม่ลงโทษเพิ่มโดยอัตโนมัติ และยกเว้น Owner กับ Whitelist ตามเดิม');
      components.push(row(btn('adminAbuseSettings','ตั้งค่าเกณฑ์'),nav('incidents','รายงานเหตุการณ์')),back('security'));
    }else if(page==='incidents'){
      const entries=recentIncidents(this.store);f('รวมข้อความ Security',onoff(c.advanced.groupIncidents));f('จำนวนล่าสุด',entries.length+' เหตุการณ์');
      embed.setDescription(entries.slice(0,15).map(r=>'• <t:'+Math.floor(Number(r.at)/1000)+':R> · '+String(r.event)+' · '+String(r.actor)).join('\n')||'ยังไม่มีเหตุการณ์');
      components.push(row(btn('incidentToggle','เปิด / ปิดการรวมข้อความ'),nav('health','ตรวจสุขภาพ')),back('security'));
    }else if(page==='health'||page==='permissions'){
      const h=this.store.get<Health|null>('opsHealth',null);
      if(h){f('ตรวจล่าสุด',dateText(h.at),false);f('Gateway Ping',h.ping>=0?Math.round(h.ping)+' ms':'-');f('สิทธิ์/ค่าตั้งค่า',h.checks-h.issues.length+' / '+h.checks);f('ต้องตรวจสอบ',String(h.issues.length));}
      else f('ผลตรวจ','กดตรวจอีกครั้งเพื่อเริ่มตรวจ',false);
      if(page==='health'){const db=this.store.get<{ok:boolean;at:number}|null>('opsDBHealth',null);f('ฐานข้อมูล',db?(db.ok?'✅ ผ่าน':'⚠️ ไม่ผ่าน'):'ยังไม่ตรวจ');f('ระบบ Security',security+' / 18 เปิด');f('Admin Abuse',onoff(c.advanced.adminAbuse));}
      if(h?.issues.length)embed.setDescription(h.issues.slice(0,20).map(issue=>'⚠️ '+issue).join('\n').slice(0,3500)+(h.issues.length>20?'\n… ส่งออกเพื่อดูทั้งหมด':''));
      else if(h)embed.setDescription('ไม่พบปัญหาในรายการที่ตรวจ • ไม่รับประกันว่าจะป้องกันทุกเหตุการณ์ได้');
      components.push(row(btn('healthCheck','ตรวจอีกครั้ง',ButtonStyle.Primary),btn('permissionExport','ดาวน์โหลดผลตรวจ'),nav(page==='health'?'permissions':'health',page==='health'?'ตรวจสิทธิ์':'ภาพรวม Security')),back('security'));
    }else if(page==='serverSales'||page==='staffSales'){
      const p=this.ops.period(),data=this.ops.periodOrders(),items=breakdown(data,page==='serverSales'?'server':'staff');
      f('ช่วงเวลา',periodLabels[p]);f('ยอดสุทธิ',thb(data.reduce((sum,t)=>sum+t.total,0)));f('รายการ',String(data.length));
      embed.setDescription(items.slice(0,20).map(r=>'**'+r.name+'** — '+thb(r.total)+' · '+r.count+' รายการ').join('\n').slice(0,3600)||'ยังไม่มีรายการรับชำระ');
      if(page==='staffSales')embed.setFooter({text:'ใช้ผู้รับงาน ณ เวลาชำระเงิน • ข้อมูลเก่าใช้ผู้รับงานที่บันทึกไว้'});
      components.push(smallSelect('salesPeriod:'+page,'เลือกช่วงเวลา',PERIODS.map(x=>({label:periodLabels[x],value:x,default:p===x}))),row(btn('csv','ส่งออก CSV')),back('sales'));
    }else if(page==='history'){
      const id=this.store.get('opsHistoryId',''),t=id?this.store.ticket(id):undefined;
      if(t){
        embed.setDescription('Ticket ID: `'+t.id+'`');
        f('สถานะ',t.stage);f('ลูกค้า','<@'+t.customer+'>');f('ผู้รับงาน',t.staff?'<@'+t.staff+'>':'ยังไม่มี');
        f('เซิร์ฟเวอร์',t.serverName||'-');f('จำนวน',t.amountMilli?displayAmount(t.amountMilli):'-');f('ยอดสุทธิ',t.total?thb(t.total):'-');
        f('เปิดเมื่อ',dateText(t.created));f('รับเงิน',t.paid?dateText(t.paid):'-');f('ปิดงาน',t.completed?dateText(t.completed):'-');
        const history=orderEvents(this.store,t.id);if(history.length)f('ประวัติล่าสุด',history.slice(0,8).map(r=>{let extra='';if(r.event==='order-adjustment'){const d=JSON.parse(String(r.detail));extra=' '+thb(d.before.total)+' → '+thb(d.after.total)+' · '+String(d.reason||'').slice(0,80);}return String(r.event)+extra+' · <t:'+Math.floor(Number(r.at)/1000)+':R>';}).join('\n').slice(0,1000),false);
      }else embed.setDescription('ค้นหาจาก Ticket ID หรือ ID ห้อง/Thread ที่ใช้กับ Kanopi');
      components.push(row(btn('orderLookup','ค้นหา Ticket ID',ButtonStyle.Primary)),back('sales'));
    }else if(page==='unclaimed'){
      f('แจ้งเตือน',onoff(c.advanced.unclaimedAlert));f('เกณฑ์',c.advanced.unclaimedMinutes+' นาที');
      const a=this.store.get<{signature:string}|null>('opsUnclaimed',null);
      f('จำนวนที่ตรวจพบล่าสุด',a?.signature&&a.signature!=='disabled'?String(a.signature.split(',').length):'0');
      embed.setDescription('แจ้งเตือนหนึ่งข้อความในห้องตั้งค่า แล้วแก้ข้อความเดิมเมื่อรายการเปลี่ยน ไม่สร้างห้องใหม่');
      components.push(row(btn('unclaimedScan','ตรวจทันที'),nav('automation','ตั้งค่าการแจ้งเตือน')),back('shop'));
    }else if(page==='recovery'){
      const last=this.store.get<{at:number;checked:number;failed:number}|null>('opsRecovery',null);
      f('ตรวจล่าสุด',last?dateText(last.at):'ยังไม่ตรวจ',false);f('ตรวจ',String(last?.checked||0));f('ไม่สำเร็จ',String(last?.failed||0));embed.setDescription('กู้การ์ด Ticket และตรวจบัญชีที่ยังค้างเมื่อบอทกลับมา ไม่เปิด Ticket ใหม่ และไม่สร้างยอดบัญชีซ้ำ');
      components.push(row(btn('ticketRecovery','ตรวจและกู้สถานะ',ButtonStyle.Primary)),back('shop'));
    }else if(page==='botStatus'){
      const gw=this.store.get<{ping:number;at:number;ready:boolean}|null>('opsGateway',null);
      f('Gateway',gw?(gw.ready?'ออนไลน์':'ยังไม่พร้อม'):'ยังไม่ตรวจ');f('Ping',gw&&gw.ping>=0?Math.round(gw.ping)+' ms':'-');f('Uptime',Math.floor(process.uptime()/60)+' นาที');
      f('RAM (RSS)',(process.memoryUsage().rss/1024/1024).toFixed(1)+' MB');f('Node.js',process.version);f('ตรวจล่าสุด',dateText(gw?.at||0));
      components.push(back('operations'));
    }else if(page==='database'){
      const db=this.store.get<{ok:boolean;bytes:number;tickets:number;logs:number;at:number}|null>('opsDBHealth',null);
      f('Quick Check',db?(db.ok?'✅ ผ่าน':'⚠️ ไม่ผ่าน'):'ยังไม่ตรวจ');f('ขนาด DB',(Number(db?.bytes||0)/1024/1024).toFixed(2)+' MB');f('รายการ Ticket',String(db?.tickets||0));f('บันทึก Log',String(db?.logs||0));f('ตรวจล่าสุด',dateText(db?.at||0));
      components.push(row(btn('databaseCheck','ตรวจฐานข้อมูล',ButtonStyle.Primary),nav('autoBackup','Auto Backup')),back('operations'));
    }else if(page==='autoBackup'){
      const b=this.store.get<{day:string;at:number;bytes:number;status:string;message?:string}|null>('opsBackup',null);
      f('Auto Backup',onoff(c.advanced.autoBackup));f('เก็บสูงสุด',c.advanced.backupDays+' ชุด / 128 MB');f('ล่าสุด',b?dateText(b.at):'ยังไม่สำรอง');f('สถานะ',b?(b.status==='ok'?'✅ สำเร็จ':'⚠️ '+(b.message||'ไม่สำเร็จ')):'รอรอบอัตโนมัติ',false);
      embed.setDescription('ไฟล์ SQLite และรูปที่ตั้งค่าเก็บใน DATA_DIR/auto-backups บนโฮสต์เดิม ไม่ส่งข้อมูลลูกค้าหรือรหัส Hash ไป Discord');
      components.push(row(btn('backupToday','ตรวจ/สำรองวันนี้'),nav('automation','ตั้งค่า')),back('operations'));
    }else if(page==='errors'){
      const e=recentErrors(this.store);f('รายการล่าสุด',String(e.length));
      embed.setDescription(e.slice(0,15).map(r=>'• <t:'+Math.floor(Number(r.at)/1000)+':R> · '+String(r.label||'error').slice(0,100)+' · '+r.summary).join('\n')||'ยังไม่มีข้อผิดพลาด');embed.setFooter({text:'แสดงเวลาและประเภทเท่านั้น เพื่อไม่เปิดเผย Token หรือข้อมูลลับ'});
      components.push(back('operations'));
    }else if(page==='automation'){
      f('สรุปยอดรายวัน',onoff(c.advanced.dailySummary)+' • 00:05 น.');f('Ticket ยังไม่รับงาน',onoff(c.advanced.unclaimedAlert)+' • '+c.advanced.unclaimedMinutes+' นาที');f('สำรองข้อมูล',onoff(c.advanced.autoBackup)+' • '+c.advanced.backupDays+' ชุด');
      const daily=this.store.get<{day:string;message:string}|null>('opsDaily',null);
      f('รายงานรายวันล่าสุด',daily?daily.day+(daily.message?' · ส่งแล้ว':' · รอตรวจสอบผลส่ง'):'ยังไม่ส่ง',false);
      components.push(smallSelect('automationRules','เลือกระบบอัตโนมัติที่เปิด',[{label:'Daily Summary',value:'dailySummary',default:c.advanced.dailySummary},{label:'Unclaimed Ticket',value:'unclaimedAlert',default:c.advanced.unclaimedAlert},{label:'Auto Backup',value:'autoBackup',default:c.advanced.autoBackup}],true),row(btn('automationSettings','ตั้งเกณฑ์ / จำนวน Backup')),back('operations'));
    }else if(page==='system'){
      f('ห้องตั้งค่า',c.settingsChannel?'<#'+c.settingsChannel+'>':'ยังไม่ตั้ง');f('ห้อง Security',c.securityChannel?'<#'+c.securityChannel+'>':'ยังไม่ตั้ง');f('ห้อง Welcome',c.welcomeChannel?'<#'+c.welcomeChannel+'>':'ยังไม่ตั้ง');
      components.push(row(btn('channels','ตั้งค่าห้อง',ButtonStyle.Primary),btn('welcome','ตั้งค่า Welcome')),back());
    }
    return {embeds:[embed],components:compactButtonRows(components),allowedMentions:safe,content:''};
  }
  async refreshView(g:Guild,page:string){
    if(['health','permissions'].includes(page))await this.ops.health(g);
    if(['health','database'].includes(page))this.ops.databaseHealth();
    if(page==='botStatus')this.store.set('opsGateway',{at:Date.now(),ping:g.client.ws.ping,ready:g.client.isReady()});
  }
  async render(g:Guild,c:Config,page=this.page(),source?:any){
    const channel=source?.channel?.id===c.settingsChannel?source.channel:await g.channels.fetch(c.settingsChannel);if(channel?.type!==ChannelType.GuildText)throw Error('ห้องตั้งค่าไม่ถูกต้อง');
    const id=this.store.get('controlMessage','');const msg=id?(source?.message?.id===id&&source.message.author?.id===g.client.user?.id?source.message:await channel.messages.fetch(id).catch(()=>null)):null;
    if(!msg||msg.author.id!==g.client.user?.id)throw Error('ใช้ /srisrawat เพื่อเปิด Control Center ใหม่');
    if(channel.permissionsFor(g.roles.everyone)?.has('ViewChannel')!==false){await msg.edit({content:'Control Center ถูกระงับ: กรุณาตั้งห้องเป็นส่วนตัว',embeds:[],components:[]});throw Error('ห้องตั้งค่าต้องเป็นห้องส่วนตัว');}
    await msg.edit(this.panel(c,page));this.store.set('controlPage',page);
  }
  async checkChannels(g:Guild, c:Config){
    const items=[c.settingsChannel,c.accountingChannel,c.securityChannel,c.welcomeChannel,...c.lockdownChannels].filter(Boolean);
    const channels=await g.channels.fetch();if(items.some(id=>channels.get(id)?.type!==ChannelType.GuildText))throw Error('ID ห้องต้องเป็นห้องข้อความในเซิร์ฟเวอร์นี้');
    if(c.ticketCategories.some(id=>channels.get(id)?.type!==ChannelType.GuildCategory))throw Error('ID Category ไม่ถูกต้อง');
    if([c.settingsChannel,c.accountingChannel,c.securityChannel].filter(Boolean).length!==new Set([c.settingsChannel,c.accountingChannel,c.securityChannel].filter(Boolean)).size)throw Error('ห้องตั้งค่า บัญชี และ Security ต้องแยกกัน');
    for(const id of [c.settingsChannel,c.accountingChannel,c.securityChannel].filter(Boolean)){const ch=channels.get(id);if(ch&&ch.permissionsFor(g.roles.everyone)?.has('ViewChannel'))throw Error('ห้องตั้งค่า/บัญชี/ความปลอดภัยต้องเป็นห้องส่วนตัว');}
  }
  async interact(i:any){
    const g=i.guild as Guild;const action=i.customId?.split(':')[1]||i.commandName;
    // Navigation acknowledges immediately and checks fresh Manager permissions once inside the serialized work.
    if(['nav','rate','security','report','refresh','image'].includes(action)){
      const page=action==='nav'?i.customId.split(':')[2]:action==='refresh'?this.page():action==='image'?'shop':action;
      if(!Object.hasOwn(titles,page))throw Error('ไม่พบเมนู');
      const start=this.store.config();if(i.channelId!==start.settingsChannel)throw Error('ใช้ในห้องตั้งค่าบอทเท่านั้น');
      await responses.acknowledge(i,[this.store.get('controlMessage','')]);
      await this.serial.run('config',async()=>{
        const live=this.store.config(),fresh=await g.members.fetch({user:i.user.id,force:true});
        if(!canManage(g.ownerId,fresh.id,[...fresh.roles.cache.keys()],live)||i.channelId!==live.settingsChannel)throw Error('เฉพาะ Manager หรือห้องตั้งค่าเปลี่ยนแล้ว');
        await this.refreshView(g,page);
        await this.render(g,this.store.config(),page,i);
      });
      await responses.silent(i);return;
    }
    const m=await g.members.fetch({user:i.user.id,force:true});const roles=[...m.roles.cache.keys()];let c=this.store.config();
    if(!canManage(g.ownerId,m.id,roles,c))throw Error('เฉพาะ Manager');
    if(i.channelId!==c.settingsChannel)throw Error('ใช้ในห้องตั้งค่าบอทเท่านั้น');
    if(action==='dismiss-export'){await responses.dismiss(i);return;}
    if(action==='srisrawat'||action==='nutguard'){
      await responses.acknowledge(i);await this.serial.run('config',async()=>{
        c=this.store.config();const fresh=await g.members.fetch({user:m.id,force:true});if(!canManage(g.ownerId,m.id,[...fresh.roles.cache.keys()],c)||i.channelId!==c.settingsChannel)throw Error('สิทธิ์หรือห้องตั้งค่าเปลี่ยนแล้ว');const ch=await g.channels.fetch(c.settingsChannel);if(ch?.type!==ChannelType.GuildText)throw Error('ห้องตั้งค่าไม่ถูกต้อง');await this.checkChannels(g,c);
        const old=this.store.get<string>('controlMessage','');const msg=old?await ch.messages.fetch(old).catch(e=>{if((e as any)?.code===10008)return null;throw e;}):null;
        if(msg&&msg.author.id===g.client.user?.id)await msg.edit(this.panel(c));else{const sent=await ch.send(this.panel(c));this.store.set('controlMessage',sent.id);}
        this.store.set('controlPage','home');
      });await responses.silent(i);return;
    }
    if(action==='emergency'){

      await i.showModal(modal('emergency','ยืนยัน Emergency Lockdown',[field('confirm','พิมพ์ LOCK เพื่อยืนยัน','',false,true)]));return;
    }
    if(action==='adminAbuseSettings'){

      await i.showModal(modal('adminAbuseSettings','Anti-Admin Abuse',[field('enabled','เปิด true / ปิด false',String(c.advanced.adminAbuse),false,true),field('count','จำนวนเหตุการณ์ใน 60 วินาที',String(c.advanced.adminActions),false,true)]));return;
    }
    if(action==='automationSettings'){

      await i.showModal(modal('automationSettings','ตั้งระบบอัตโนมัติ',[field('unclaimed','แจ้งงานยังไม่รับหลัง (นาที)',String(c.advanced.unclaimedMinutes),false,true),field('keep','จำนวนชุด Backup (1–14)',String(c.advanced.backupDays),false,true)]));return;
    }
    if(action==='orderLookup'){await i.showModal(modal('orderLookup','ค้นหารายการสั่งซื้อ',[field('id','Ticket / Channel / Thread ID','',false,true)]));return;}
    if(action==='pinSet'||action==='pinRemove'){

      const target=await g.members.fetch({user:i.values[0],force:true});
      if(target.user.bot||(action==='pinSet'&&!canStaff(g.ownerId,target.id,[...target.roles.cache.keys()],c)))throw Error('เลือกสมาชิกที่มีสิทธิ์แอดมิน Srisrawat Bot');
      if(action==='pinSet'){
        await i.showModal(new ModalBuilder().setCustomId('c:save:pinSet:'+target.id).setTitle('ตั้งรหัสยืนยันของแอดมิน').addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId('pin').setLabel('รหัสส่วนตัว (3–12 ตัวเลข)').setStyle(TextInputStyle.Short).setMinLength(3).setMaxLength(12).setRequired(true))));return;
      }
      await i.showModal(modal('pinRemove:'+target.id,'ลบรหัสยืนยัน',[field('confirm','พิมพ์ DELETE เพื่อยืนยัน','',false,true)]));return;
    }
    if(action==='rateAdd'){await i.showModal(modal('rateAdd','เพิ่มหรือแก้ไขเรท',[field('key','รหัสเดิม หรือเว้นว่างเพื่อเพิ่ม'),field('name','ชื่อเซิร์ฟเวอร์','',false,true),field('rateK','เรท 100K–999K (บาทต่อ M)','',false,true),field('rate','เรท 1M ขึ้นไป (บาทต่อ M)','',false,true)]));return;}
    if(action==='paymentUpload'){
      await i.showModal(new ModalBuilder().setCustomId('c:save:paymentUpload').setTitle('ตั้งรูปชำระเงิน').addLabelComponents(new LabelBuilder().setLabel('รูป PNG / JPG / WebP (สูงสุด 5 MB)').setFileUploadComponent(new FileUploadBuilder().setCustomId('image').setMinValues(1).setMaxValues(1).setRequired(true))));return;
    }
    if(action==='paymentDelete'){await i.showModal(modal('paymentDelete','ลบรูปชำระเงิน',[field('confirm','พิมพ์ DELETE เพื่อยืนยัน','',false,true)]));return;}
    if(action==='rateRemove'){await i.showModal(modal('rateRemove','ลบเรท',[field('key','รหัสเรทตามรายการ','',false,true)]));return;}
    if(action==='channels'){await i.showModal(modal('channels','กำหนดห้องที่มีอยู่แล้ว',[field('settings','ID ห้องตั้งค่า',c.settingsChannel,false,true),field('account','ID ห้องบัญชี',c.accountingChannel),field('security','ID ห้อง Security',c.securityChannel),field('welcome','ID ห้อง Welcome',c.welcomeChannel),field('lock','ID ห้องที่จะล็อก (คั่นด้วยช่องว่าง)',c.lockdownChannels.join(' '),true)]));return;}
    if(action==='ticket'){await i.showModal(modal('ticket','ตั้งค่า Ticket Tool',[field('bot','ID Ticket Tool',c.ticketBotId,false,true),field('categories','ID Category ซื้อขาย (คั่นด้วยช่องว่าง)',c.ticketCategories.join(' '),true,true),field('prefixes','คำนำหน้าชื่อห้องซื้อขาย (ถ้าใช้หมวดร่วม)',c.ticketSalesPrefixes.join('\n'),true)]));return;}
    if(action==='roles'){await i.showModal(modal('roles','กำหนดสิทธิ์แอดมิน',[field('manager','ID ยศ Manager',c.managerRoles.join(' '),true),field('staff','ID ยศ Staff',c.staffRoles.join(' '),true)]));return;}
    if(action==='welcome'){await i.showModal(modal('welcome','ตั้งค่า Welcome',[field('text','ข้อความ {mention} {server} {members}',c.welcomeText,true,true),field('color','สี HEX เช่น EAB308',c.welcomeColor.toString(16).padStart(6,'0'),false,true)]));return;}
    if(action==='response'){await i.showModal(modal('response','โหมดตอบสนอง',[field('value','alert หรือ restrict',c.response,false,true)]));return;}
    if(action==='raidThreshold'){await i.showModal(modal('raidThreshold','เกณฑ์ Anti-Raid',[field('count','จำนวนคนเข้าที่ถือเป็น Raid',String(c.raidCount),false,true),field('seconds','ช่วงเวลา Raid (วินาที)',String(c.raidSeconds),false,true),field('minutes','Timeout บัญชีใหม่ (นาที)',String(c.raidTimeoutMinutes),false,true)]));return;}
    if(action==='threshold'){
      const page=i.customId.split(':')[2];if(!['server','messages'].includes(page))throw Error('เลือกหมวดเกณฑ์จาก Control Center ใหม่');
      const key=i.values?.[0];if(!groups[page].includes(key)||!Object.hasOwn(c.thresholds,key))throw Error('เลือกเกณฑ์ที่ต้องการแก้ไข');
      await i.showModal(modal('threshold:'+page+':'+key,'เกณฑ์ '+descriptions[key as Rule],[field('value','จำนวนเหตุการณ์ (1–100)',String(c.thresholds[key]),false,true)]));return;
    }
    if(action==='allow'){await i.showModal(modal('allow','Whitelist และลิงก์',[field('ids','ID ผู้ใช้/บอทที่อนุญาต',c.whitelist.join(' '),true),field('invite','รหัส invite ที่อนุญาต',c.inviteAllow.join(' '),true),field('domains','โดเมนที่บล็อก (คั่นด้วยช่องว่าง)',c.blockedDomains.join(' '),true)]));return;}
    // Exports need a private response for attachments; normal controls update the panel in place.
    await responses.acknowledge(i,['stafflogs','backup','restore','csv','permissionExport','paymentView'].includes(action)?[]:[this.store.get('controlMessage','')]);
    await this.serial.run('config',async()=>{
      c=this.store.config();const fresh=await g.members.fetch({user:m.id,force:true});if(!canManage(g.ownerId,m.id,[...fresh.roles.cache.keys()],c)||i.channelId!==c.settingsChannel)throw Error('สิทธิ์หรือห้องตั้งค่าเปลี่ยนแล้ว');const old=JSON.stringify(c);
      if(action==='save'){
        const kind=i.customId.split(':')[2];
        if(kind==='emergency'){
          if(text(i,'confirm')!=='LOCK')throw Error('พิมพ์ LOCK เพื่อยืนยัน');
          if(!c.lockdownChannels.length)throw Error('ยังไม่ได้ตั้งห้อง Lockdown');
          const count=await this.security.lock(g,true);await this.security.log(g,'emergency-lockdown',m.id,'Manager สั่งล็อกฉุกเฉิน • ล็อกใหม่ '+count+' ห้อง');
          await this.render(g,c,'raid');await responses.notice(i,'ล็อกใหม่ '+count+' ห้อง · ตรวจห้องที่เลือกไว้',RESPONSE_TIMES.error);return;
        }else if(kind==='adminAbuseSettings'){
          const value=text(i,'enabled');if(value!=='true'&&value!=='false')throw Error('ใช้ true หรือ false');
          c.advanced.adminAbuse=value==='true';c.advanced.adminActions=decimal(text(i,'count'),0,100);
        }else if(kind==='automationSettings'){
          c.advanced.unclaimedMinutes=decimal(text(i,'unclaimed'),0,1440);c.advanced.backupDays=decimal(text(i,'keep'),0,14);
        }else if(kind==='orderLookup'){
          const id=idOrEmpty(text(i,'id'));if(!id||!this.store.ticket(id))throw Error('ไม่พบ Ticket ID ในฐานข้อมูล');
          this.store.set('opsHistoryId',id);await this.render(g,c,'history');await responses.silent(i);return;
        }else if(kind==='pinSet'){
          const target=await g.members.fetch({user:i.customId.split(':')[3],force:true});if(target.user.bot||!canStaff(g.ownerId,target.id,[...target.roles.cache.keys()],c))throw Error('สมาชิกไม่มีสิทธิ์แอดมิน');
          this.store.setPaymentPin(target.id,text(i,'pin'));this.store.log('payment-pin-set',m.id,{admin:target.id});
        }else if(kind==='pinRemove'){
          if(text(i,'confirm')!=='DELETE')throw Error('การยืนยันไม่ถูกต้อง');const id=idOrEmpty(i.customId.split(':')[3]);if(!id)throw Error('ไม่พบสมาชิก');this.store.removePaymentPin(id);this.store.log('payment-pin-remove',m.id,{admin:id});
        }else if(kind==='rateAdd'){let key=text(i,'key');if(key&&!Object.hasOwn(c.rates,key))throw Error('ไม่พบรหัสเดิม');if(!key){if(Object.keys(c.rates).length>=25)throw Error('รองรับ 25 เซิร์ฟเวอร์');key=randomUUID().slice(0,8);}const name=text(i,'name');if(!name||name.length>100)throw Error('ชื่อไม่ถูกต้อง');c.rates[key]={name,satang:decimal(text(i,'rate'),2,100000000),satangK:decimal(text(i,'rateK'),2,100000000)};}
        else if(kind==='paymentUpload'){
          const files=i.fields.getUploadedFiles('image',true);if(files.size!==1)throw Error('เลือกหนึ่งรูป');
          const b=await attachmentBytes(files.first(),5*1024*1024);const ext=imageExt(b),path=join(this.dir,'payment-image');
          writeFileSync(path+'.tmp',b,{mode:0o600});renameSync(path+'.tmp',path);c.paymentImage=ext;
        }else if(kind==='paymentDelete'){
          if(text(i,'confirm')!=='DELETE')throw Error('การยืนยันไม่ถูกต้อง');
          const path=join(this.dir,'payment-image');if(existsSync(path))unlinkSync(path);c.paymentImage='';
        }
        else if(kind==='rateRemove'){const key=text(i,'key');if(!Object.hasOwn(c.rates,key))throw Error('ไม่พบเรท');delete c.rates[key];}
        else if(kind==='channels'){c.settingsChannel=idOrEmpty(text(i,'settings'));c.accountingChannel=idOrEmpty(text(i,'account'));c.securityChannel=idOrEmpty(text(i,'security'));c.welcomeChannel=idOrEmpty(text(i,'welcome'));c.lockdownChannels=ids(text(i,'lock'));await this.checkChannels(g,c);}
        else if(kind==='ticket'){c.ticketBotId=idOrEmpty(text(i,'bot'));if(!c.ticketBotId||(await g.members.fetch(c.ticketBotId)).user.bot!==true)throw Error('ID ต้องเป็นบอทในเซิร์ฟเวอร์');c.ticketCategories=ids(text(i,'categories'));c.ticketSalesPrefixes=ticketPrefixes(text(i,'prefixes'));await this.checkChannels(g,c);}
        else if(kind==='roles'){c.managerRoles=ids(text(i,'manager'));if(!c.managerRoles.length)throw Error('ต้องมี Manager Role อย่างน้อยหนึ่งยศ');c.staffRoles=ids(text(i,'staff'));const rs=await g.roles.fetch();if([...c.managerRoles,...c.staffRoles].some(x=>x===g.id||!rs.has(x)))throw Error('ยศไม่ถูกต้อง');}
        else if(kind==='welcome'){c.welcomeText=text(i,'text');if(!/^[0-9a-f]{6}$/i.test(text(i,'color')))throw Error('สีไม่ถูกต้อง');c.welcomeColor=parseInt(text(i,'color'),16);}
        else if(kind==='response'){const v=text(i,'value');if(v!=='alert'&&v!=='restrict')throw Error('ใช้ alert หรือ restrict');c.response=v;}
        else if(kind==='raidThreshold'){c.raidCount=decimal(text(i,'count'),0,100);c.raidSeconds=decimal(text(i,'seconds'),0,120);c.raidTimeoutMinutes=decimal(text(i,'minutes'),0,60);}
        else if(kind==='threshold'){
          const [, , , page,key]=i.customId.split(':');if(!['server','messages'].includes(page)||!groups[page].includes(key as Rule)||!Object.hasOwn(c.thresholds,key))throw Error('หมวดหรือเกณฑ์ไม่ถูกต้อง');
          c.thresholds[key]=decimal(text(i,'value'),0,100);
        }
        else if(kind==='allow'){c.whitelist=ids(text(i,'ids'));c.inviteAllow=text(i,'invite').split(/[\s,]+/).filter(Boolean);c.blockedDomains=text(i,'domains').toLowerCase().split(/[\s,]+/).filter(Boolean);if(c.blockedDomains.some(d=>!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)))throw Error('กรอกเฉพาะชื่อโดเมน');}
        else throw Error('ไม่พบเมนู');
      }else if(action==='automationRules'){
        const keys=['dailySummary','unclaimedAlert','autoBackup'] as const;
        if(i.values.some((k:string)=>!keys.includes(k as typeof keys[number])))throw Error('ไม่พบระบบอัตโนมัติ');for(const key of keys)c.advanced[key]=i.values.includes(key);
      }else if(action==='incidentToggle'){
        c.advanced.groupIncidents=!c.advanced.groupIncidents;
      }else if(action==='salesPeriod'){
        const page=i.customId.split(':')[2],period=i.values[0] as Period;
        if(!['serverSales','staffSales','report'].includes(page)||!PERIODS.includes(period))throw Error('ช่วงเวลาไม่ถูกต้อง');
        this.store.set('opsPeriod',period);await this.render(g,c,page);await responses.silent(i);return;
      }else if(action==='rules'){const page=i.customId.split(':')[2];if(!Object.hasOwn(groups,page)||i.values.some((x:string)=>!groups[page].includes(x as Rule)))throw Error('หมวดระบบไม่ถูกต้อง');for(const k of groups[page])c.enabled[k]=i.values.includes(k);}
      else if(action==='paymentView'){
        const path=join(this.dir,'payment-image');if(!c.paymentImage||!existsSync(path))throw Error('ยังไม่มีรูปชำระเงิน');
        await i.editReply({content:'รูปชำระเงินปัจจุบัน',files:[new AttachmentBuilder(path,{name:'payment.'+c.paymentImage})],components:[row(btn('dismiss-export','ปิด'))]});await responses.keepExport(i,'paymentView');return;
      }
      else if(action==='payment-image'||action==='welcome-image'){const b=await attachmentBytes(i.options.getAttachment('image',true),5*1024*1024);const ext=imageExt(b),path=join(this.dir,action);writeFileSync(path+'.tmp',b,{mode:0o600});renameSync(path+'.tmp',path);if(action==='payment-image')c.paymentImage=ext;else c.welcomeImage=ext;}
      else if(action==='config-import'){

        const b=await attachmentBytes(i.options.getAttachment('file',true),1024*1024);
        const data=JSON.parse(b.toString('utf8')).config;
        if(!data||typeof data!=='object'||Array.isArray(data))throw Error('ไฟล์ไม่ใช่ Srisrawat Bot backup');
        const next=defaults();
        // Import only recognized fields and validate references against this guild.
        for(const k of ['settingsChannel','accountingChannel','securityChannel','welcomeChannel','ticketBotId'] as const){if(typeof data[k]!=='string')throw Error('ข้อมูล '+k+' ไม่ถูกต้อง');next[k]=idOrEmpty(data[k]);}
        if(next.settingsChannel!==c.settingsChannel)throw Error('ตั้งค่า ID ห้องตั้งค่าปัจจุบันให้ตรงก่อนนำเข้า');
        for(const k of ['ticketCategories','staffRoles','managerRoles','whitelist','lockdownChannels'] as const){if(!Array.isArray(data[k])||data[k].some((v:unknown)=>typeof v!=='string'))throw Error('ข้อมูล '+k+' ไม่ถูกต้อง');next[k]=ids(data[k].join(' '));}
        if(data.ticketSalesPrefixes!==undefined){
          if(!Array.isArray(data.ticketSalesPrefixes)||data.ticketSalesPrefixes.some((v:unknown)=>typeof v!=='string'))throw Error('คำนำหน้า Ticket ไม่ถูกต้อง');
          next.ticketSalesPrefixes=ticketPrefixes(data.ticketSalesPrefixes.join('\n'));
        }else next.ticketSalesPrefixes=[...c.ticketSalesPrefixes];
        for(const k of ['inviteAllow','blockedDomains'] as const){if(!Array.isArray(data[k])||data[k].length>1000||data[k].some((v:unknown)=>typeof v!=='string'||v.length>253))throw Error('ข้อมูล '+k+' ไม่ถูกต้อง');next[k]=data[k];}
        if(!data.rates||typeof data.rates!=='object'||Array.isArray(data.rates)||Object.keys(data.rates).length>25)throw Error('เรทไม่ถูกต้อง');
        for(const [k,v] of Object.entries(data.rates) as [string,ServerRate][]){if(!/^[a-f0-9]{8}$/.test(k)||!v||typeof v.name!=='string'||!v.name.trim()||v.name.length>100||!Number.isInteger(v.satang)||v.satang<1||v.satang>100000000)throw Error('เรทไม่ถูกต้อง');if(v.satangK!==undefined&&(!Number.isInteger(v.satangK)||v.satangK<1||v.satangK>100000000))throw Error('เรท K ไม่ถูกต้อง');next.rates[k]={name:v.name,satang:v.satang,satangK:v.satangK??v.satang};}
        for(const k of SECURITY){if(typeof data.enabled?.[k]!=='boolean')throw Error('สถานะ Security ไม่ถูกต้อง');next.enabled[k]=data.enabled[k];}
        for(const k of Object.keys(next.thresholds)){const n=data.thresholds?.[k];if(!Number.isInteger(n)||n<1||n>100)throw Error('เกณฑ์ไม่ถูกต้อง');next.thresholds[k]=n;}
        for(const [k,max] of [['raidCount',100],['raidSeconds',120],['raidTimeoutMinutes',60]] as const){if(!Number.isInteger(data[k])||data[k]<1||data[k]>max)throw Error('เกณฑ์ Raid ไม่ถูกต้อง');next[k]=data[k];}
        if(!['alert','restrict'].includes(data.response)||typeof data.welcomeText!=='string'||data.welcomeText.length>1500||!Number.isInteger(data.welcomeColor)||data.welcomeColor<0||data.welcomeColor>0xffffff)throw Error('ค่าตั้งค่าไม่ถูกต้อง');
        next.advanced={...c.advanced};
        if(data.advanced!==undefined){
          if(!data.advanced||typeof data.advanced!=='object'||Array.isArray(data.advanced))throw Error('Advanced config ไม่ถูกต้อง');
          for(const k of ['adminAbuse','groupIncidents','dailySummary','unclaimedAlert','autoBackup'] as const){if(typeof data.advanced[k]!=='boolean')throw Error('Advanced '+k+' ไม่ถูกต้อง');next.advanced[k]=data.advanced[k];}
          for(const [k,max] of [['adminActions',100],['unclaimedMinutes',1440],['backupDays',14]] as const){const n=data.advanced[k];if(!Number.isInteger(n)||n<1||n>max)throw Error('Advanced '+k+' ไม่ถูกต้อง');next.advanced[k]=n;}
        }
        next.response=data.response;next.welcomeText=data.welcomeText;next.welcomeColor=data.welcomeColor;
        next.paymentImage=c.paymentImage;next.welcomeImage=c.welcomeImage;
        if(!next.managerRoles.length)throw Error('Backup ต้องมี Manager Role อย่างน้อยหนึ่งยศ');await this.checkChannels(g,next);const rs=await g.roles.fetch();if([...next.managerRoles,...next.staffRoles].some(x=>x===g.id||!rs.has(x)))throw Error('ยศใน Backup ไม่ตรงกับเซิร์ฟเวอร์');
        if(next.ticketBotId&&!(await g.members.fetch(next.ticketBotId)).user.bot)throw Error('ID Ticket Tool ไม่ถูกต้อง');
        c=next;
      }
      else if(action==='csv'){
        const file=salesCSV(this.ops.periodOrders());await i.editReply({content:'ยอดขาย '+periodLabels[this.ops.period()]+' • จำนวน K และบาท • ข้อมูลจากรายการรับชำระแล้ว',files:[new AttachmentBuilder(file,{name:'srisrawat-sales.csv'})],components:[row(btn('dismiss-export','ปิด'))]});await responses.keepExport(i,'csv');return;
      }
      else if(action==='permissionExport'){
        const h=this.store.get<Health|null>('opsHealth',null);if(!h)throw Error('กรุณาตรวจสิทธิ์ก่อน');
        const file=Buffer.from('Permission Checker '+dateText(h.at)+'\nตรวจ '+h.checks+' รายการ\n'+(h.issues.join('\n')||'ไม่พบปัญหาในการตรวจ'),'utf8');
        await i.editReply({content:'ผลตรวจสิทธิ์',files:[new AttachmentBuilder(file,{name:'srisrawat-permissions.txt'})],components:[row(btn('dismiss-export','ปิด'))]});await responses.keepExport(i,'permissionExport');return;
      }
      else if(action==='healthCheck'||action==='databaseCheck'){
        const page=action==='databaseCheck'?'database':this.page()==='permissions'?'permissions':'health';await this.refreshView(g,page);await this.render(g,c,page);await responses.silent(i);return;
      }
      else if(action==='backupToday'){
        await this.ops.backup(Date.now(),true);await this.render(g,c,'autoBackup');await responses.success(i);return;
      }
      else if(action==='ticketRecovery'||action==='unclaimedScan'){
        if(!this.tickets)throw Error('Ticket service ไม่พร้อม');
        if(action==='ticketRecovery'){await this.ops.recover(g,this.tickets,true);await this.render(g,c,'recovery');}
        else{await this.ops.unclaimed(g,this.tickets);await this.render(g,c,'unclaimed');}
        await responses.silent(i);return;
      }
      else if(action==='stafflogs'){const r=this.store.db.prepare("SELECT * FROM logs WHERE event IN ('claim','transfer','payment','completed','cancel','config','quote','ticket-bind','payment-pin-set','payment-pin-remove','order-adjustment','emergency-lockdown') ORDER BY id DESC LIMIT 50").all();await i.editReply({content:'Staff Logs ล่าสุด 50 รายการ',files:[new AttachmentBuilder(Buffer.from(JSON.stringify(r,null,2)),{name:'staff-logs.json'})],components:[row(btn('dismiss-export','ปิด'))]});await responses.keepExport(i,'stafflogs');return;}
      else if(action==='backup'){if(!c.enabled.backup)throw Error('Backup ถูกปิด');const b=await this.security.backup(g);const files=[new AttachmentBuilder(Buffer.from(JSON.stringify({config:c,structure:b},null,2)),{name:'srisrawat-backup.json'})];for(const [k,ext] of [['payment-image',c.paymentImage],['welcome-image',c.welcomeImage]])if(ext&&existsSync(join(this.dir,k)))files.push(new AttachmentBuilder(join(this.dir,k),{name:k+'.'+ext}));
        await i.editReply({content:'Backup โครงสร้างและค่าตั้งค่า (ไม่รวมฐานข้อมูลยอดขาย) · ใช้ /config-import เพื่อนำเข้าการตั้งค่าในเซิร์ฟเวอร์เดิม · Restore จะสร้างเฉพาะสิ่งที่หายและจำกัดสิทธิ์โดยค่าเริ่มต้น',files,components:[row(btn('restore','ยืนยันกู้คืนสิ่งที่หาย',ButtonStyle.Danger),btn('dismiss-export','ปิด'))]});await responses.keepExport(i,'backup');return;}
      else if(action==='restore'){if(!c.enabled.backup)throw Error('Backup ถูกปิด');const r=await this.security.restore(g);this.store.log('restore',m.id,r);await responses.notice(i,'สร้างใหม่ '+r.created+' รายการ · ข้าม '+r.skipped+' รายการ ตรวจสิทธิ์และจัดลำดับยศด้วยตนเอง',RESPONSE_TIMES.error);return;}
      else if(action==='unlock'){await responses.notice(i,'ปลดล็อกแล้ว รายการที่ต้องตรวจด้วยตนเอง: '+await this.security.unlock(g),RESPONSE_TIMES.error);return;}
      else throw Error('ไม่พบเมนู');
      if(JSON.stringify(c)!==old){this.store.set('config',c);this.store.log('config',m.id,{action:i.customId||action,before:JSON.parse(old),after:c});}
      if(c.settingsChannel!==JSON.parse(old).settingsChannel){
        // Moving the settings channel is explicit; keep the old message inert.
        const previous=await g.channels.fetch(JSON.parse(old).settingsChannel).catch(()=>null);
        if(previous?.type===ChannelType.GuildText){const msg=await previous.messages.fetch(this.store.get('controlMessage','')).catch(()=>null);if(msg&&msg.author.id===g.client.user?.id)await msg.edit({content:'ย้าย Control Center แล้ว',embeds:[],components:[]}).catch(()=>{});}
        this.store.set('controlMessage','');const ch=await g.channels.fetch(c.settingsChannel);if(ch?.type===ChannelType.GuildText){const sent=await ch.send(this.panel(c,'home'));this.store.set('controlMessage',sent.id);this.store.set('controlPage','home');}
      }else await this.render(g,c,this.page(),i);
      await responses.success(i);
    });
  }
}
