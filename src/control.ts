import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, ChannelType, AttachmentBuilder, type Guild } from 'discord.js';
import { SECURITY, defaults, type Config, type Rule, type Store, decimal, ids, thb, canManage, Serial } from './core.ts';
import { Security } from './security.ts';
import { randomUUID } from 'node:crypto';
import { writeFileSync, renameSync, existsSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
const safe={parse:[] as never[]};
const btn=(id:string,label:string,style=ButtonStyle.Secondary)=>new ButtonBuilder().setCustomId('c:'+id).setLabel(label).setStyle(style);
const row=(...buttons:ButtonBuilder[])=>new ActionRowBuilder<ButtonBuilder>().addComponents(buttons);
const field=(id:string,label:string,value='',long=false,required=false)=>new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId(id).setLabel(label.slice(0,45)).setStyle(long?TextInputStyle.Paragraph:TextInputStyle.Short).setRequired(required).setMaxLength(long?1500:200).setValue(value.slice(0,long?1500:200)));
const modal=(id:string,title:string,fields:ActionRowBuilder<TextInputBuilder>[])=>new ModalBuilder().setCustomId('c:save:'+id).setTitle(title).addComponents(fields);
const idOrEmpty=(s:string)=>{const a=ids(s);if(a.length>1)throw Error('ใส่ ID เดียว');return a[0]||'';};
const text=(i:any,k:string)=>i.fields.getTextInputValue(k).trim();
const formatRates=(c:Config)=>Object.entries(c.rates).map(([k,r])=>k+' · '+r.name+' — '+thb(r.satang)+'/M').join('\n').slice(0,3500)||'ยังไม่มีเรท';
const descriptions:Record<Rule,string>={raid:'การเข้าพร้อมกัน',nuke:'การทำลายโครงสร้าง',spam:'ข้อความรัว',massBan:'แบนหมู่',massKick:'เตะหมู่',channelDelete:'ลบห้อง',roleDelete:'ลบยศ',roleUpdate:'เปลี่ยนสิทธิ์ยศ',botAdd:'เพิ่มบอท',webhook:'Webhook',mention:'แท็กหมู่',phishing:'ลิงก์น่าสงสัย',invite:'ลิงก์เชิญ',impersonation:'เลียนแบบชื่อ',lockdown:'ล็อกดาวน์',whitelist:'Whitelist',backup:'Backup',logs:'Log'};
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
  constructor(s:Store,sec:Security,dir:string){this.store=s;this.security=sec;this.dir=dir;}
  panel(c:Config){
    const embed=new EmbedBuilder().setColor(0xeab308).setTitle('NutGuard Control Center').setDescription('จัดการร้านและความปลอดภัย • เฉพาะผู้ได้รับสิทธิ์').addFields({name:'เรท',value:Object.keys(c.rates).length+' เซิร์ฟเวอร์',inline:true},{name:'ช่องทางชำระ',value:c.paymentImage?'ตั้งแล้ว':'ยังไม่ตั้ง',inline:true},{name:'Security',value:SECURITY.filter(k=>c.enabled[k]).length+'/18',inline:true},{name:'บัญชี',value:c.accountingChannel?'<#'+c.accountingChannel+'>':'ยังไม่ตั้ง',inline:true},{name:'Ticket Tool',value:c.ticketBotId&&c.ticketCategories.length?'ตั้งแล้ว':'ยังไม่ตั้ง',inline:true});
    return {embeds:[embed],components:[row(btn('rate','เรท / เซิร์ฟเวอร์'),btn('channels','ตั้งค่าห้อง'),btn('ticket','Ticket Tool'),btn('roles','สิทธิ์แอดมิน')),row(btn('image','รูปชำระเงิน'),btn('welcome','Welcome'),btn('security','Security'),btn('threshold','เกณฑ์ Security')),row(btn('allow','Whitelist / ลิงก์'),btn('report','ยอดขาย'),btn('stafflogs','Staff Logs'),btn('backup','Backup')),row(btn('unlock','ปลด Lockdown',ButtonStyle.Danger),btn('refresh','รีเฟรช'))],allowedMentions:safe};
  }
  async checkChannels(g:Guild, c:Config){
    const items=[c.settingsChannel,c.accountingChannel,c.securityChannel,c.welcomeChannel,...c.lockdownChannels].filter(Boolean);
    const channels=await g.channels.fetch();if(items.some(id=>channels.get(id)?.type!==ChannelType.GuildText))throw Error('ID ห้องต้องเป็นห้องข้อความในเซิร์ฟเวอร์นี้');
    if(c.ticketCategories.some(id=>channels.get(id)?.type!==ChannelType.GuildCategory))throw Error('ID Category ไม่ถูกต้อง');
    if([c.settingsChannel,c.accountingChannel,c.securityChannel].filter(Boolean).length!==new Set([c.settingsChannel,c.accountingChannel,c.securityChannel].filter(Boolean)).size)throw Error('ห้องตั้งค่า บัญชี และ Security ต้องแยกกัน');
    for(const id of [c.settingsChannel,c.accountingChannel,c.securityChannel].filter(Boolean)){const ch=channels.get(id);if(ch&&ch.permissionsFor(g.roles.everyone)?.has('ViewChannel'))throw Error('ห้องตั้งค่า/บัญชี/ความปลอดภัยต้องเป็นห้องส่วนตัว');}
  }
  async interact(i:any){
    const g=i.guild as Guild;const m=await g.members.fetch(i.user.id);const roles=[...m.roles.cache.keys()];let c=this.store.config();const owner=g.ownerId===m.id;
    if(!canManage(g.ownerId,m.id,roles,c))throw Error('เฉพาะ Owner หรือ Manager');
    if(i.channelId!==c.settingsChannel)throw Error('ใช้ในห้องตั้งค่าบอทเท่านั้น');
    const action=i.customId?.split(':')[1]||i.commandName;
    if(action==='nutguard'){await i.deferReply({flags:64});const ch=await g.channels.fetch(c.settingsChannel);if(ch?.type!==ChannelType.GuildText)throw Error('ห้องตั้งค่าไม่ถูกต้อง');await this.checkChannels(g,c);const old=this.store.get<string>('controlMessage','');const msg=old?await ch.messages.fetch(old).catch(()=>null):null;if(msg)await msg.edit(this.panel(c));else{const sent=await ch.send(this.panel(c));this.store.set('controlMessage',sent.id);}await i.editReply('แสดง Control Center แล้ว');return;}
    if(action==='rate'){await i.reply({content:formatRates(c),components:[row(btn('rateAdd','เพิ่ม/แก้เรท'),btn('rateRemove','ลบเรท',ButtonStyle.Danger))],flags:64});return;}
    if(action==='rateAdd'){await i.showModal(modal('rateAdd','เพิ่มหรือแก้ไขเรท',[field('key','รหัสเดิม หรือเว้นว่างเพื่อเพิ่ม'),field('name','ชื่อเซิร์ฟเวอร์','',false,true),field('rate','บาทต่อ M','',false,true)]));return;}
    if(action==='rateRemove'){await i.showModal(modal('rateRemove','ลบเรท',[field('key','รหัสเรทตามรายการ','',false,true)]));return;}
    if(action==='channels'){if(!owner)throw Error('เฉพาะ Owner เปลี่ยนห้อง');await i.showModal(modal('channels','กำหนดห้องที่มีอยู่แล้ว',[field('settings','ID ห้องตั้งค่า',c.settingsChannel,false,true),field('account','ID ห้องบัญชี',c.accountingChannel),field('security','ID ห้อง Security',c.securityChannel),field('welcome','ID ห้อง Welcome',c.welcomeChannel),field('lock','ID ห้องที่จะล็อก (คั่นด้วยช่องว่าง)',c.lockdownChannels.join(' '),true)]));return;}
    if(action==='ticket'){if(!owner)throw Error('เฉพาะ Owner');await i.showModal(modal('ticket','ตั้งค่า Ticket Tool',[field('bot','ID Ticket Tool',c.ticketBotId,false,true),field('categories','ID Category Ticket (คั่นด้วยช่องว่าง)',c.ticketCategories.join(' '),true,true)]));return;}
    if(action==='roles'){if(!owner)throw Error('เฉพาะ Owner');await i.showModal(modal('roles','กำหนดสิทธิ์แอดมิน',[field('manager','ID ยศ Manager',c.managerRoles.join(' '),true),field('staff','ID ยศ Staff',c.staffRoles.join(' '),true)]));return;}
    if(action==='image'){await i.reply({content:'ใช้ /payment-image และแนบรูป PNG/JPG/WebP ไม่เกิน 5 MB ในห้องนี้ • รูปเดิมจะถูกแทนที่',flags:64});return;}
    if(action==='welcome'){await i.showModal(modal('welcome','ตั้งค่า Welcome',[field('text','ข้อความ {mention} {server} {members}',c.welcomeText,true,true),field('color','สี HEX เช่น EAB308',c.welcomeColor.toString(16).padStart(6,'0'),false,true)]));return;}
    if(action==='security'){await i.reply({content:'เลือกทุกระบบที่ต้องการเปิด (ไม่เลือก = ปิด) | การตอบสนอง: '+c.response,components:[new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder().setCustomId('c:rules').setPlaceholder('เลือกระบบที่เปิด').setMinValues(0).setMaxValues(18).addOptions(SECURITY.map(x=>({label:x+' · '+descriptions[x],value:x,default:c.enabled[x]})))),row(btn('response','โหมดตอบสนอง'))],flags:64});return;}
    if(action==='response'){await i.showModal(modal('response','โหมดตอบสนอง',[field('value','alert หรือ restrict',c.response,false,true)]));return;}
    if(action==='threshold'){await i.showModal(modal('threshold','เกณฑ์ระบบ Security',[field('count','จำนวนคนเข้าที่ถือเป็น Raid',String(c.raidCount),false,true),field('seconds','ช่วงเวลา Raid (วินาที)',String(c.raidSeconds),false,true),field('minutes','Timeout บัญชีใหม่ (นาที)',String(c.raidTimeoutMinutes),false,true),field('other','ค่าเกณฑ์ JSON (จำนวนเหตุการณ์)',JSON.stringify(c.thresholds),true,true)]));return;}
    if(action==='allow'){await i.showModal(modal('allow','Whitelist และลิงก์',[field('ids','ID ผู้ใช้/บอทที่อนุญาต',c.whitelist.join(' '),true),field('invite','รหัส invite ที่อนุญาต',c.inviteAllow.join(' '),true),field('domains','โดเมนที่บล็อก (คั่นด้วยช่องว่าง)',c.blockedDomains.join(' '),true)]));return;}
    await i.deferReply({flags:64});
    await this.serial.run('config',async()=>{
      c=this.store.config();if(!canManage(g.ownerId,m.id,roles,c)||i.channelId!==c.settingsChannel)throw Error('สิทธิ์หรือห้องตั้งค่าเปลี่ยนแล้ว');const old=JSON.stringify(c);
      if(action==='save'){
        const kind=i.customId.split(':')[2];
        if(['channels','ticket','roles'].includes(kind)&&!owner)throw Error('เฉพาะ Owner');
        if(kind==='rateAdd'){let key=text(i,'key');if(key&&!Object.hasOwn(c.rates,key))throw Error('ไม่พบรหัสเดิม');if(!key){if(Object.keys(c.rates).length>=25)throw Error('รองรับ 25 เซิร์ฟเวอร์');key=randomUUID().slice(0,8);}const name=text(i,'name');if(!name||name.length>100)throw Error('ชื่อไม่ถูกต้อง');c.rates[key]={name,satang:decimal(text(i,'rate'),2,100000000)};}
        else if(kind==='rateRemove'){const key=text(i,'key');if(!Object.hasOwn(c.rates,key))throw Error('ไม่พบเรท');delete c.rates[key];}
        else if(kind==='channels'){c.settingsChannel=idOrEmpty(text(i,'settings'));c.accountingChannel=idOrEmpty(text(i,'account'));c.securityChannel=idOrEmpty(text(i,'security'));c.welcomeChannel=idOrEmpty(text(i,'welcome'));c.lockdownChannels=ids(text(i,'lock'));await this.checkChannels(g,c);}
        else if(kind==='ticket'){c.ticketBotId=idOrEmpty(text(i,'bot'));if(!c.ticketBotId||(await g.members.fetch(c.ticketBotId)).user.bot!==true)throw Error('ID ต้องเป็นบอทในเซิร์ฟเวอร์');c.ticketCategories=ids(text(i,'categories'));await this.checkChannels(g,c);}
        else if(kind==='roles'){c.managerRoles=ids(text(i,'manager'));c.staffRoles=ids(text(i,'staff'));const rs=await g.roles.fetch();if([...c.managerRoles,...c.staffRoles].some(x=>x===g.id||!rs.has(x)))throw Error('ยศไม่ถูกต้อง');}
        else if(kind==='welcome'){c.welcomeText=text(i,'text');if(!/^[0-9a-f]{6}$/i.test(text(i,'color')))throw Error('สีไม่ถูกต้อง');c.welcomeColor=parseInt(text(i,'color'),16);}
        else if(kind==='response'){const v=text(i,'value');if(v!=='alert'&&v!=='restrict')throw Error('ใช้ alert หรือ restrict');c.response=v;}
        else if(kind==='threshold'){c.raidCount=decimal(text(i,'count'),0,100);c.raidSeconds=decimal(text(i,'seconds'),0,120);c.raidTimeoutMinutes=decimal(text(i,'minutes'),0,60);const x=JSON.parse(text(i,'other'));for(const k of Object.keys(c.thresholds)){if(!Number.isInteger(x[k])||x[k]<1||x[k]>100)throw Error('เกณฑ์ '+k+' ต้องเป็น 1–100');c.thresholds[k]=x[k];}}
        else if(kind==='allow'){c.whitelist=ids(text(i,'ids'));c.inviteAllow=text(i,'invite').split(/[\s,]+/).filter(Boolean);c.blockedDomains=text(i,'domains').toLowerCase().split(/[\s,]+/).filter(Boolean);if(c.blockedDomains.some(d=>!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)))throw Error('กรอกเฉพาะชื่อโดเมน');}
        else throw Error('ไม่พบเมนู');
      }else if(action==='rules'){if(i.values.some((x:string)=>!SECURITY.includes(x as Rule)))throw Error('ไม่พบ rule');for(const k of SECURITY)c.enabled[k]=i.values.includes(k);}
      else if(action==='payment-image'||action==='welcome-image'){const b=await attachmentBytes(i.options.getAttachment('image',true),5*1024*1024);const ext=imageExt(b),path=join(this.dir,action);writeFileSync(path+'.tmp',b,{mode:0o600});renameSync(path+'.tmp',path);if(action==='payment-image')c.paymentImage=ext;else c.welcomeImage=ext;}
      else if(action==='config-import'){
        if(!owner)throw Error('เฉพาะ Owner');
        const b=await attachmentBytes(i.options.getAttachment('file',true),1024*1024);
        const data=JSON.parse(b.toString('utf8')).config;
        if(!data||typeof data!=='object'||Array.isArray(data))throw Error('ไฟล์ไม่ใช่ NutGuard backup');
        const next=defaults();
        // Import only recognized fields and validate references against this guild.
        for(const k of ['settingsChannel','accountingChannel','securityChannel','welcomeChannel','ticketBotId'] as const){if(typeof data[k]!=='string')throw Error('ข้อมูล '+k+' ไม่ถูกต้อง');next[k]=idOrEmpty(data[k]);}
        if(next.settingsChannel!==c.settingsChannel)throw Error('ตั้งค่า ID ห้องตั้งค่าปัจจุบันให้ตรงก่อนนำเข้า');
        for(const k of ['ticketCategories','staffRoles','managerRoles','whitelist','lockdownChannels'] as const){if(!Array.isArray(data[k])||data[k].some((v:unknown)=>typeof v!=='string'))throw Error('ข้อมูล '+k+' ไม่ถูกต้อง');next[k]=ids(data[k].join(' '));}
        for(const k of ['inviteAllow','blockedDomains'] as const){if(!Array.isArray(data[k])||data[k].length>1000||data[k].some((v:unknown)=>typeof v!=='string'||v.length>253))throw Error('ข้อมูล '+k+' ไม่ถูกต้อง');next[k]=data[k];}
        if(!data.rates||typeof data.rates!=='object'||Array.isArray(data.rates)||Object.keys(data.rates).length>25)throw Error('เรทไม่ถูกต้อง');
        for(const [k,v] of Object.entries(data.rates) as [string,{name:string;satang:number}][]){if(!/^[a-f0-9]{8}$/.test(k)||!v||typeof v.name!=='string'||!v.name.trim()||v.name.length>100||!Number.isInteger(v.satang)||v.satang<1||v.satang>100000000)throw Error('เรทไม่ถูกต้อง');next.rates[k]={name:v.name,satang:v.satang};}
        for(const k of SECURITY){if(typeof data.enabled?.[k]!=='boolean')throw Error('สถานะ Security ไม่ถูกต้อง');next.enabled[k]=data.enabled[k];}
        for(const k of Object.keys(next.thresholds)){const n=data.thresholds?.[k];if(!Number.isInteger(n)||n<1||n>100)throw Error('เกณฑ์ไม่ถูกต้อง');next.thresholds[k]=n;}
        for(const [k,max] of [['raidCount',100],['raidSeconds',120],['raidTimeoutMinutes',60]] as const){if(!Number.isInteger(data[k])||data[k]<1||data[k]>max)throw Error('เกณฑ์ Raid ไม่ถูกต้อง');next[k]=data[k];}
        if(!['alert','restrict'].includes(data.response)||typeof data.welcomeText!=='string'||data.welcomeText.length>1500||!Number.isInteger(data.welcomeColor)||data.welcomeColor<0||data.welcomeColor>0xffffff)throw Error('ค่าตั้งค่าไม่ถูกต้อง');
        next.response=data.response;next.welcomeText=data.welcomeText;next.welcomeColor=data.welcomeColor;
        next.paymentImage=c.paymentImage;next.welcomeImage=c.welcomeImage;
        await this.checkChannels(g,next);const rs=await g.roles.fetch();if([...next.managerRoles,...next.staffRoles].some(x=>x===g.id||!rs.has(x)))throw Error('ยศใน Backup ไม่ตรงกับเซิร์ฟเวอร์');
        if(next.ticketBotId&&!(await g.members.fetch(next.ticketBotId)).user.bot)throw Error('ID Ticket Tool ไม่ถูกต้อง');
        c=next;
      }
      else if(action==='report'){const now=Date.now(),bangkok=new Date(now+7*3600000);const y=bangkok.getUTCFullYear(),mo=bangkok.getUTCMonth(),d=bangkok.getUTCDate();const periods=[['วันนี้',Date.UTC(y,mo,d)-7*3600000],['เดือนนี้',Date.UTC(y,mo,1)-7*3600000],['ปีนี้',Date.UTC(y,0,1)-7*3600000]] as const;await i.editReply(periods.map(([label,from])=>{const r=this.store.report(from,now+1);return label+': '+thb(r.total)+' ('+r.count+' รายการ)';}).join('\n'));return;}
      else if(action==='stafflogs'){const r=this.store.db.prepare("SELECT * FROM logs WHERE event IN ('claim','transfer','payment','completed','cancel','config','quote','ticket-bind') ORDER BY id DESC LIMIT 50").all();await i.editReply({content:'Staff Logs ล่าสุด 50 รายการ',files:[new AttachmentBuilder(Buffer.from(JSON.stringify(r,null,2)),{name:'staff-logs.json'})]});return;}
      else if(action==='backup'){if(!c.enabled.backup)throw Error('Backup ถูกปิด');const b=await this.security.backup(g);const files=[new AttachmentBuilder(Buffer.from(JSON.stringify({config:c,structure:b},null,2)),{name:'nutguard-backup.json'})];for(const [k,ext] of [['payment-image',c.paymentImage],['welcome-image',c.welcomeImage]])if(ext&&existsSync(join(this.dir,k)))files.push(new AttachmentBuilder(join(this.dir,k),{name:k+'.'+ext}));
        await i.editReply({content:'Backup โครงสร้างและค่าตั้งค่า (ไม่รวมฐานข้อมูลยอดขาย) · ใช้ /config-import เพื่อนำเข้าการตั้งค่าในเซิร์ฟเวอร์เดิม · Restore จะสร้างเฉพาะสิ่งที่หายและจำกัดสิทธิ์โดยค่าเริ่มต้น',files,components:owner?[row(btn('restore','ยืนยันกู้คืนสิ่งที่หาย',ButtonStyle.Danger))]:[]});return;}
      else if(action==='restore'){if(!owner||!c.enabled.backup)throw Error('เฉพาะ Owner');const r=await this.security.restore(g);this.store.log('restore',m.id,r);await i.editReply('สร้างใหม่ '+r.created+' รายการ · ข้าม '+r.skipped+' รายการ ตรวจสิทธิ์และจัดลำดับยศด้วยตนเอง');return;}
      else if(action==='unlock'){if(!owner)throw Error('เฉพาะ Owner');await i.editReply('ปลดล็อกแล้ว รายการที่ต้องตรวจด้วยตนเอง: '+await this.security.unlock(g));return;}
      else if(action==='refresh'){await i.editReply(this.panel(c));return;}
      else throw Error('ไม่พบเมนู');
      if(JSON.stringify(c)!==old){this.store.set('config',c);this.store.log('config',m.id,{action:i.customId||action,before:JSON.parse(old),after:c});}
      const channel=await g.channels.fetch(c.settingsChannel);if(channel?.type===ChannelType.GuildText){const msg=await channel.messages.fetch(this.store.get('controlMessage','')).catch(()=>null);if(msg)await msg.edit(this.panel(c)).catch(()=>{});}
      await i.editReply('บันทึกการตั้งค่าแล้ว');
    });
  }
}
