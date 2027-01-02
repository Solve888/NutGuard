import { brandedMarker, matchesMarker } from './core.ts';
import { backup as sqliteBackup, DatabaseSync } from 'node:sqlite';
import { ChannelType, EmbedBuilder, PermissionFlagsBits, type Guild } from 'discord.js';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { SECURITY, Serial, type Config, type Store, type Ticket, displayAmount, thb } from './core.ts';
import { isTicketChannel, type TicketService } from './ticket.ts';

const safe={parse:[] as never[]};
const TZ=7*3600000;
const DAY=86400000;
const MAX_BACKUP_BYTES=128*1024*1024;
export const PERIODS=['today','month','year','all'] as const;
export type Period=typeof PERIODS[number];
export const periodLabels:Record<Period,string>={today:'วันนี้',month:'เดือนนี้',year:'ปีนี้',all:'ทั้งหมด'};
export function thaiDay(now=Date.now()){
  const d=new Date(now+TZ),start=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate())-TZ;
  return {start,end:start+DAY,key:new Date(start+TZ).toISOString().slice(0,10)};
}
export function periodStart(period:Period,now=Date.now()){
  const d=new Date(now+TZ);
  return period==='all'?0:period==='today'?thaiDay(now).start:Date.UTC(d.getUTCFullYear(),period==='year'?0:d.getUTCMonth(),1)-TZ;
}
export function paidTickets(store:Store,from:number,to:number){
  return store.all().filter(t=>t.paid>0&&t.paid>=from&&t.paid<to&&['paid','completed'].includes(t.stage));
}
export function breakdown(tickets:Ticket[],by:'server'|'staff'){
  const groups=new Map<string,{id:string;name:string;count:number;total:number}>();
  for(const t of tickets){
    const id=by==='server'?(t.server||'unknown'):(t.paidStaff||t.staff||'unknown');
    const name=by==='server'?(t.serverName||'ไม่ทราบเซิร์ฟเวอร์'):(t.paidStaffName||t.staffName||id);
    const r=groups.get(id)||{id,name,count:0,total:0};r.count++;r.total+=t.total;
    if(!Number.isSafeInteger(r.total))throw Error('ยอดรวมเกินขอบเขตการคำนวณ');groups.set(id,r);
  }
  return [...groups.values()].sort((a,b)=>b.total-a.total||a.id.localeCompare(b.id));
}
function csvCell(input:unknown,asText=false){
  let s=String(input??'');
  // Excel formula injection protection for text (including snowflake IDs).
  if(asText&&(/^\s*[=+\-@]/.test(s)||/^\d{17,20}$/.test(s)||/^[\t\r\n]/.test(s)))s="'"+s;
  return '"'+s.replaceAll('"','""')+'"';
}
export function salesCSV(tickets:Ticket[]){
  const rows=['Ticket ID,Customer ID,Server,Amount K,Rate (THB/M),Total (THB),Staff ID at payment,Staff name,Payment actor ID,Paid at (UTC),Stage'];
  for(const t of tickets.sort((a,b)=>a.paid-b.paid||a.id.localeCompare(b.id))){
    const text=[t.id,t.customer,t.serverName];
    const cols=[...text.map(x=>csvCell(x,true)),csvCell(t.amountMilli),csvCell((t.rate/100).toFixed(2)),csvCell((t.total/100).toFixed(2)),csvCell(t.paidStaff||t.staff,true),csvCell(t.paidStaffName||t.staffName,true),csvCell(t.paymentActor,true),csvCell(new Date(t.paid).toISOString(),true),csvCell(t.stage,true)];
    rows.push(cols.join(','));
  }
  const b=Buffer.from('\ufeff'+rows.join('\r\n'),'utf8');if(b.length>7*1024*1024)throw Error('ไฟล์ CSV ใหญ่เกิน 7 MB กรุณาเลือกช่วงเวลาที่สั้นลง');return b;
}
export function orderEvents(s:Store,id:string){
  return s.db.prepare("SELECT event,actor,detail,at FROM logs WHERE event IN ('quote','claim','transfer','payment','completed','cancel','ticket-bind','order-adjustment') AND (json_extract(detail,'$.id')=? OR json_extract(detail,'$.ticket')=? OR json_extract(detail,'$')=?) ORDER BY id DESC LIMIT 20").all(id,id,id);
}
export function recentIncidents(s:Store){
  const rules=[...SECURITY,'admin-abuse','emergency-lockdown','restriction-failed','lock-failed','raid-timeout-failed','ticket-closed-early'];
  const names=[...rules,...SECURITY.map(r=>r+'-observed')];
  return s.db.prepare("SELECT event,actor,at FROM logs WHERE event IN ("+names.map(()=>'?').join(',')+") ORDER BY id DESC LIMIT 50").all(...names);
}
export function recentErrors(s:Store){
  // Only show labels and timestamps: API error bodies may contain private data.
  return s.db.prepare("SELECT at,json_extract(detail,'$.label') AS label,json_extract(detail,'$.error') AS raw FROM logs WHERE event='error' ORDER BY id DESC LIMIT 20").all().map(r=>{
    const raw=String(r.raw||'');const summary=/Missing Permissions|50013|สิทธิ์ไม่พอ/i.test(raw)?'สิทธิ์ไม่พอ':/Unknown Channel|10003/i.test(raw)?'ไม่พบห้อง':/Unknown Message|10008/i.test(raw)?'ไม่พบข้อความ':/Missing Access|50001/i.test(raw)?'เข้าถึงไม่ได้':/timed? ?out|ETIMEDOUT/i.test(raw)?'เชื่อมต่อเกินเวลา':/SQLITE|ฐานข้อมูล/i.test(raw)?'ฐานข้อมูล':'ตรวจรายละเอียดใน Log โฮสต์';
    return {at:r.at,label:r.label,summary};
  });
}
export type Health={at:number;issues:string[];checks:number;ping:number};
const requiredGuild=[['ViewAuditLog',PermissionFlagsBits.ViewAuditLog],['ManageRoles',PermissionFlagsBits.ManageRoles],['ManageChannels',PermissionFlagsBits.ManageChannels],['ModerateMembers',PermissionFlagsBits.ModerateMembers]] as const;
const requiredChannel=[['ViewChannel',PermissionFlagsBits.ViewChannel],['SendMessages',PermissionFlagsBits.SendMessages],['ReadMessageHistory',PermissionFlagsBits.ReadMessageHistory],['EmbedLinks',PermissionFlagsBits.EmbedLinks],['AttachFiles',PermissionFlagsBits.AttachFiles]] as const;
export async function permissionCheck(g:Guild,c:Config):Promise<Health>{
  const issues:string[]=[];let checks=0;
  const me=await g.members.fetchMe({force:true}),channels=await g.channels.fetch(),roles=await g.roles.fetch();
  const check=(ok:boolean,label:string)=>{checks++;if(!ok)issues.push(label);};
  for(const [name,bit] of requiredGuild)check(me.permissions.has(bit),'เซิร์ฟเวอร์: ขาด '+name);
  if(c.response==='restrict')check(me.permissions.has(PermissionFlagsBits.ManageMessages),'เซิร์ฟเวอร์: ขาด ManageMessages (โหมด restrict)');
  for(const [label,id,optional] of [['ตั้งค่า',c.settingsChannel,false],['บัญชี',c.accountingChannel,false],['Security',c.securityChannel,false],['Welcome',c.welcomeChannel,true]] as const){
    if(!id){if(!optional)check(false,'ยังไม่ได้กำหนดห้อง'+label);continue;}
    const ch=channels.get(id);check(ch?.type===ChannelType.GuildText,'ห้อง'+label+' ไม่พบหรือไม่ใช่ห้องข้อความ');
    if(ch?.type!==ChannelType.GuildText)continue;
    if(!optional)check(ch.permissionsFor(g.roles.everyone)?.has(PermissionFlagsBits.ViewChannel)===false,'ห้อง'+label+' เปิดให้ @everyone เห็น');
    for(const [name,bit] of requiredChannel)check(ch.permissionsFor(me)?.has(bit)===true,'ห้อง'+label+': ขาด '+name);
  }
  check(!!c.ticketBotId,'ยังไม่ได้ตั้ง Ticket Bot ID');
  if(c.ticketBotId){const ticketBot=await g.members.fetch(c.ticketBotId).catch(()=>null);check(ticketBot?.user.bot===true,'ไม่พบ Ticket Bot ที่กำหนด');}
  check(c.ticketCategories.length>0,'ยังไม่ได้ตั้ง Category ของ Ticket');
  for(const id of c.ticketCategories){
    check(channels.get(id)?.type===ChannelType.GuildCategory,'Category Ticket '+id+' ไม่พบ');
    for(const ch of channels.values())if(ch?.type===ChannelType.GuildText&&ch.parentId===id){
      for(const [name,bit] of [...requiredChannel,['ManageThreads',PermissionFlagsBits.ManageThreads],['SendMessagesInThreads',PermissionFlagsBits.SendMessagesInThreads]] as const)
        check(ch.permissionsFor(me)?.has(bit)===true,'Ticket '+ch.name+': ขาด '+name);
    }
  }
  for(const id of c.lockdownChannels){const ch=channels.get(id);check(ch?.type===ChannelType.GuildText,'ห้อง Lockdown '+id+' ไม่พบ');if(ch?.type===ChannelType.GuildText)check(ch.permissionsFor(me)?.has(PermissionFlagsBits.ManageRoles)===true,'ห้อง '+ch.name+': ขาด ManageRoles สำหรับ Lockdown');}
  for(const id of new Set([...c.managerRoles,...c.staffRoles])){const r=roles.get(id);check(!!r,'ไม่พบยศแอดมิน '+id);if(r)check(me.roles.highest.comparePositionTo(r)>0,'ยศบอทต่ำกว่าหรือเท่ายศ '+r.name+' (จำกัดสิทธิ์อาจไม่ได้)');}
  return {at:Date.now(),issues,checks,ping:g.client.ws.ping};
}

type DailyState={day:string;channel:string;message:string;attempted:number};
type BackupState={day:string;at:number;bytes:number;status:'ok'|'failed';message?:string};
type AlertState={channel:string;message:string;signature:string};
export class Operations {
  readonly serial=new Serial();
  private nextRecovery=0;
  private dailyRecheck=0;
  private running=false;
  private readonly lastFailure=new Map<string,number>();
  readonly store:Store;readonly dir:string;
  constructor(store:Store,dir:string){this.store=store;this.dir=dir;}
  period(){const p=this.store.get<Period>('opsPeriod','month');return PERIODS.includes(p)?p:'month';}
  periodOrders(now=Date.now()){return paidTickets(this.store,periodStart(this.period(),now),now+1);}
  async health(g:Guild){const h=await permissionCheck(g,this.store.config());this.store.set('opsHealth',h);return h;}
  databaseHealth(){
    const result=this.store.db.prepare('PRAGMA quick_check').all();
    const ok=result.length===1&&String(Object.values(result[0])[0])==='ok';
    const page=Number(this.store.db.prepare('PRAGMA page_count').get()?.page_count||0),size=Number(this.store.db.prepare('PRAGMA page_size').get()?.page_size||0);
    const current={at:Date.now(),ok,bytes:page*size,tickets:Number(this.store.db.prepare('SELECT COUNT(*) n FROM tickets').get()?.n||0),logs:Number(this.store.db.prepare('SELECT COUNT(*) n FROM logs').get()?.n||0)};
    this.store.set('opsDBHealth',current);return current;
  }
  async privateText(g:Guild,id:string){
    if(!id)return null;
    const ch=await g.channels.fetch(id).catch(()=>null);
    if(ch?.type!==ChannelType.GuildText||ch.permissionsFor(g.roles.everyone)?.has(PermissionFlagsBits.ViewChannel)!==false)return null;
    return ch;
  }
  async dailySummary(g:Guild,now=Date.now()){
    const c=this.store.config();if(!c.advanced.dailySummary||!c.accountingChannel)return;
    const today=thaiDay(now);if(now<today.start+5*60000)return;
    const previous=thaiDay(today.start-1);const key='opsDaily';let state=this.store.get<DailyState|null>(key,null);
    if(state?.day===previous.key&&state.message)return;
    if(state?.day===previous.key&&state.attempted&&now<this.dailyRecheck)return;
    this.dailyRecheck=now+15*60000;
    const ch=await this.privateText(g,c.accountingChannel);if(!ch)throw Error('ห้องบัญชีต้องเป็นห้องข้อความส่วนตัว');
    const marker=brandedMarker('daily '+previous.key);
    // Reconcile previous attempts by footer, never blindly re-send an uncertain payment report.
    if(state?.day===previous.key&&state.channel!==ch.id)return;
    let before:string|undefined;
    for(let n=0;n<20;n++){
      const batch=await ch.messages.fetch({limit:100,...(before?{before}:{})});
      const found=batch.find(m=>m.author.id===g.client.user?.id&&m.embeds.some(e=>matchesMarker(e.footer?.text,'daily '+previous.key)));
      if(found){this.store.set(key,{day:previous.key,channel:ch.id,message:found.id,attempted:state?.attempted||now});return;}
      const oldest=batch.last();if(batch.size<100||!oldest||oldest.createdTimestamp<today.start)break;before=oldest.id;
    }
    if(state?.day===previous.key&&state.attempted)return;
    const tickets=paidTickets(this.store,previous.start,previous.end);const total=tickets.reduce((sum,t)=>sum+t.total,0);
    if(!Number.isSafeInteger(total))throw Error('ยอดรวมเกินขอบเขต');
    const servers=breakdown(tickets,'server').slice(0,10).map(r=>r.name+' · '+thb(r.total)+' ('+r.count+')').join('\n')||'ไม่มีรายการ';
    const embed=new EmbedBuilder().setTitle('สรุปยอดขายรายวัน • '+previous.key).setColor(0x22c55e).addFields({name:'ยอดรับชำระ',value:thb(total),inline:true},{name:'จำนวนรายการ',value:String(tickets.length),inline:true},{name:'แยกเซิร์ฟเวอร์ (สูงสุด 10)',value:servers.slice(0,1000)}).setFooter({text:marker}).setTimestamp(now);
    state={day:previous.key,channel:ch.id,message:'',attempted:now};this.store.set(key,state);
    const message=await ch.send({embeds:[embed],allowedMentions:safe,nonce:'daily'+previous.key.replaceAll('-',''),enforceNonce:true});
    this.store.set(key,{...state,message:message.id});
  }
  async backup(now=Date.now(),force=false){
    return this.serial.run('backup',async()=>{
      const c=this.store.config();if(!c.advanced.autoBackup&&!force)return;
      const day=thaiDay(now).key,root=join(this.dir,'auto-backups'),target=join(root,day);
      const prior=this.store.get<BackupState|null>('opsBackup',null);
      if(existsSync(join(target,'nutguard.sqlite'))){if(prior?.day!==day||prior.status!=='ok')this.store.set('opsBackup',{day,at:now,bytes:readdirSync(target,{withFileTypes:true}).filter(e=>e.isFile()).reduce((sum,e)=>sum+statSync(join(target,e.name)).size,0),status:'ok'});return;}
      if(!force&&prior?.day===day&&prior.status==='failed'&&now-prior.at<3600000)return;
      mkdirSync(root,{recursive:true,mode:0o700});
      for(const e of readdirSync(root,{withFileTypes:true}))if(e.isDirectory()&&/^\.tmp-[A-Za-z0-9]+$/.test(e.name)&&now-statSync(join(root,e.name)).mtimeMs>DAY)rmSync(join(root,e.name),{recursive:true,force:true});
      const health=this.databaseHealth();
      const images=['payment-image','welcome-image'].filter(name=>existsSync(join(this.dir,name)));
      const imageState=images.map(name=>({name,mtime:statSync(join(this.dir,name)).mtimeMs,size:statSync(join(this.dir,name)).size}));
      const estimate=health.bytes+images.reduce((n,name)=>n+statSync(join(this.dir,name)).size,0);
      if(!health.ok||estimate>MAX_BACKUP_BYTES){this.store.set('opsBackup',{day,at:now,bytes:estimate,status:'failed',message:'ฐานข้อมูลไม่ผ่าน quick_check หรือสำรองเกิน 128 MB'});throw Error('Auto Backup ถูกระงับ: ฐานข้อมูลหรือขนาดไม่พร้อม');}
      const temp=mkdtempSync(join(root,'.tmp-'));
      try{
        const dbPath=join(temp,'nutguard.sqlite');await sqliteBackup(this.store.db,dbPath);chmodSync(dbPath,0o600);
        const check=new DatabaseSync(dbPath,{readOnly:true});try{const result=check.prepare('PRAGMA quick_check').all();if(result.length!==1||String(Object.values(result[0])[0])!=='ok')throw Error('Backup ไม่ผ่าน quick_check');}finally{check.close();}
        for(const item of imageState){copyFileSync(join(this.dir,item.name),join(temp,item.name));chmodSync(join(temp,item.name),0o600);const live=statSync(join(this.dir,item.name));if(live.mtimeMs!==item.mtime||live.size!==item.size)throw Error('รูปตั้งค่าถูกเปลี่ยนระหว่างสำรอง');}
        const liveConfig=this.store.config();if(liveConfig.paymentImage!==c.paymentImage||liveConfig.welcomeImage!==c.welcomeImage)throw Error('ค่ารูปเปลี่ยนระหว่างสำรอง');
        const bytes=readdirSync(temp).reduce((n,name)=>n+statSync(join(temp,name)).size,0);
        if(bytes>MAX_BACKUP_BYTES)throw Error('Backup เกินขนาดที่กำหนด');
        renameSync(temp,target);
        // Only rotate directories created by NutGuard; preserve the newest valid snapshot.
        const entries=readdirSync(root,{withFileTypes:true}).filter(e=>e.isDirectory()&&/^\d{4}-\d{2}-\d{2}$/.test(e.name)&&existsSync(join(root,e.name,'nutguard.sqlite'))).sort((a,b)=>b.name.localeCompare(a.name));
        let kept=0,used=0;
        for(const e of entries){const folder=join(root,e.name);const n=readdirSync(folder,{withFileTypes:true}).filter(x=>x.isFile()).reduce((sum,x)=>sum+statSync(join(folder,x.name)).size,0);if(e.name===day||kept<c.advanced.backupDays&&used+n<=MAX_BACKUP_BYTES){kept++;used+=n;}else rmSync(folder,{recursive:true,force:true});}
        this.store.set('opsBackup',{day,at:now,bytes,status:'ok'});this.store.log('auto-backup','system',{day,bytes});
      }catch(e){rmSync(temp,{recursive:true,force:true});this.store.set('opsBackup',{day,at:now,bytes:0,status:'failed',message:'สำรองไม่สำเร็จ'});throw e;}
    });
  }
  async unclaimed(g:Guild,tickets:TicketService,now=Date.now()){
    const c=this.store.config(),old=this.store.get<AlertState|null>('opsUnclaimed',null);
    if(!c.settingsChannel)return;
    if(!c.advanced.unclaimedAlert){
      if(old?.message&&old.signature!=='disabled'&&old.channel===c.settingsChannel){
        const ch=await this.privateText(g,old.channel),m=await ch?.messages.fetch(old.message).catch(()=>null);
        if(m?.author.id===g.client.user?.id){await m.edit({embeds:[new EmbedBuilder().setTitle('Srisrawat Bot • Ticket ยังไม่มีผู้รับงาน').setColor(0x64748b).setDescription('ปิดการแจ้งเตือน')],allowedMentions:safe});this.store.set('opsUnclaimed',{...old,signature:'disabled'});}
      }return;
    }
    // Only alert open, currently visible ticket channels. Never report a deleted/archived ticket.
    const outstanding=this.store.all().filter(t=>!t.staff&&!t.closedAt&&['draft','quoted'].includes(t.stage)&&now-t.created>=c.advanced.unclaimedMinutes*60000).filter(t=>{const ch=g.channels.cache.get(t.id);return isTicketChannel(ch)&&tickets.candidate(ch,c);}).sort((a,b)=>a.created-b.created);
    const signature=outstanding.map(t=>t.id).join(',');
    if(old?.channel===c.settingsChannel&&old.signature===signature)return;
    if(!outstanding.length&&!old)return;
    const ch=await this.privateText(g,c.settingsChannel);if(!ch)throw Error('ห้องตั้งค่าต้องเป็นห้องข้อความส่วนตัว');
    const embed=new EmbedBuilder().setTitle('Srisrawat Bot • Ticket ยังไม่มีผู้รับงาน').setColor(outstanding.length?0xeab308:0x22c55e).setDescription(outstanding.length?outstanding.slice(0,25).map(t=>'<#'+t.id+'> · เปิดเมื่อ <t:'+Math.floor(t.created/1000)+':R>').join('\n'):'ไม่มี Ticket ที่ยังไม่ได้รับงานเกินเกณฑ์').setFooter({text:'งานที่พบ '+outstanding.length+' • เกณฑ์ '+c.advanced.unclaimedMinutes+' นาที'}).setTimestamp(now);
    let message=old?.channel===ch.id&&old.message?await ch.messages.fetch(old.message).catch(e=>{if((e as any)?.code===10008)return null;throw e;}):null;
    if(message&&message.author.id!==g.client.user?.id)message=null;
    const prevIds=new Set(old?.channel===ch.id?old.signature.split(','):[]);
    const isNew=outstanding.some(t=>!prevIds.has(t.id));
    if(isNew){
      const previous=message;
      const nonce='u'+createHash('sha256').update(ch.id+'|'+signature+'|'+Math.floor(now/60000)).digest('hex').slice(0,22);
      message=await ch.send({embeds:[embed],allowedMentions:safe,nonce,enforceNonce:true});
      this.store.set('opsUnclaimed',{channel:ch.id,message:message.id,signature});
      if(previous&&previous.id!==message.id&&previous.embeds.some(e=>['Srisrawat Bot • Ticket ยังไม่มีผู้รับงาน','NutGuard • Ticket ยังไม่มีผู้รับงาน'].includes(e.title||'')))await previous.delete().catch(()=>{});
    }else if(message){await message.edit({embeds:[embed],allowedMentions:safe});this.store.set('opsUnclaimed',{channel:ch.id,message:message.id,signature});}
    else if(outstanding.length){message=await ch.send({embeds:[embed],allowedMentions:safe});this.store.set('opsUnclaimed',{channel:ch.id,message:message.id,signature});}
  }
  async recover(g:Guild,tickets:TicketService,full=false){
    return this.serial.run('recovery',async()=>{
      const c=this.store.config();let checked=0,failed=0;
      const channels=full?await g.channels.fetch():g.channels.cache;
      const threads=full?await g.channels.fetchActiveThreads().then(r=>r.threads).catch(()=>{failed++;return undefined;}):undefined;
      const seen=new Set<string>();
      for(const ch of [...channels.values(),...(threads?.values()||[])]){
        if(!isTicketChannel(ch)||seen.has(ch.id)||!tickets.candidate(ch,c))continue;seen.add(ch.id);
        const t=this.store.ticket(ch.id);
        if(!t&&!tickets.matchesSalesTopic(ch,c))continue;
        if(!full&&(!t||t.panelMessage&&!t.panelMovePending&&!t.stalePanels?.length&&!t.paymentRefreshPending&&!(t.stage==='paid'&&!t.accountMessage)&&!(t.stage==='awaiting'&&!t.paymentMessage)))continue;
        checked++;try{await tickets.detect(ch,false,true);}catch{failed++;}
      }
      this.store.set('opsRecovery',{at:Date.now(),checked,failed});return {checked,failed};
    });
  }
  async tick(g:Guild,tickets:TicketService,now=Date.now()){
    if(this.running)return;this.running=true;try{await this.serial.run('maintenance',async()=>{
      for(const [name,fn] of [['daily',()=>this.dailySummary(g,now)],['backup',()=>this.backup(now)],['unclaimed',()=>this.unclaimed(g,tickets,now)],['recovery',async()=>{if(now>=this.nextRecovery){this.nextRecovery=now+10*60000;await this.recover(g,tickets);}}]] as const){
        try{await fn();}catch{if((this.lastFailure.get(name)||0)<now-15*60000){this.lastFailure.set(name,now);this.store.log('error','system',{label:'operations:'+name,error:'ดำเนินการไม่สำเร็จ; ตรวจสอบการตั้งค่าและสิทธิ์'});}}
      }
    });}finally{this.running=false;}
  }
}
