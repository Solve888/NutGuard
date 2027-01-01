import { AuditLogEvent, ChannelType, EmbedBuilder, PermissionFlagsBits, type Guild, type GuildMember, type GuildAuditLogsEntry, type Message, type GuildTextBasedChannel } from 'discord.js';
import { type Store, type Config, type Rule, WindowCounter, Serial, canStaff } from './core.ts';
import { createHash } from 'node:crypto';
const safe={parse:[] as never[]};
const dangerous=PermissionFlagsBits.Administrator|PermissionFlagsBits.ManageGuild|PermissionFlagsBits.ManageRoles|PermissionFlagsBits.ManageChannels|PermissionFlagsBits.ManageWebhooks|PermissionFlagsBits.BanMembers|PermissionFlagsBits.KickMembers|PermissionFlagsBits.ModerateMembers;
type Lock={id:string;allow:boolean;deny:boolean;existed:boolean;applied:boolean};
type IncidentGroup={message:string;count:number;rules:Record<string,number>;details:string[];first:number;last:number};
type Backup={at:number;roles:{id:string;name:string;color:number;hoist:boolean;mentionable:boolean;permissions:string}[];channels:{id:string;name:string;type:number;parent:string|null;position:number;overwrites:{id:string;type:number;allow:string;deny:string}[]}[]};
export class Security {
  store:Store; counter=new WindowCounter(); serial=new Serial(); recent:GuildMember[]=[]; cooldown=new Map<string,number>();incidentGroups=new Map<string,IncidentGroup>();auditSeen=new Map<string,number>();
  constructor(store:Store){this.store=store;}
  trusted(g:Guild,id:string,c:Config){return id===g.ownerId||id===g.client.user?.id||(c.enabled.whitelist&&c.whitelist.includes(id));}
  async log(g:Guild,rule:string,actor:string,detail:string){
    this.store.log(rule,actor,detail);const c=this.store.config();if(!c.enabled.logs||!c.securityChannel)return;
    const ch=await g.channels.fetch(c.securityChannel).catch(()=>null);if(ch?.type!==ChannelType.GuildText)return;
    if(ch.permissionsFor(g.roles.everyone)?.has(PermissionFlagsBits.ViewChannel)!==false)return;
    if(!c.advanced.groupIncidents){
      await ch.send({embeds:[new EmbedBuilder().setColor(0xe67e22).setTitle('Srisrawat Bot Security • '+rule).setDescription(detail.slice(0,3500)).addFields({name:'Actor / ID',value:actor||'unknown'}).setTimestamp()],allowedMentions:safe}).catch(e=>console.error('Security log failed',String(e)));
      return;
    }
    // Full events remain in SQLite, while nearby events from the same actor
    // share one message in the configured security channel.
    const now=Date.now(),key=[g.id,ch.id,actor,Math.floor(now/60000)].join(':');
    await this.serial.run('incident:'+key,async()=>{
      for(const [k,v] of this.incidentGroups)if(now-v.last>120000)this.incidentGroups.delete(k);
      let group=this.incidentGroups.get(key);
      if(!group){group={message:'',count:0,rules:{},details:[],first:now,last:now};this.incidentGroups.set(key,group);}
      group.count++;group.rules[rule]=(group.rules[rule]||0)+1;group.details.push(rule+' · '+detail.slice(0,220));group.details=group.details.slice(-8);group.last=now;
      const embed=new EmbedBuilder().setColor(0xe67e22).setTitle('Srisrawat Bot • Security Incident').setDescription(group.details.join('\n')).addFields({name:'Actor / ID',value:actor||'unknown',inline:true},{name:'เหตุการณ์',value:String(group.count),inline:true},{name:'ประเภท',value:Object.entries(group.rules).map(([r,n])=>r+' ×'+n).join(' · ').slice(0,1000)}).setTimestamp(group.last).setFooter({text:'รวมเหตุการณ์ในช่วง 1 นาที • ข้อมูลเต็มในฐานข้อมูล'});
      try{
        if(group.message){const msg=await ch.messages.fetch(group.message);if(msg.author.id===g.client.user?.id)await msg.edit({embeds:[embed],allowedMentions:safe});}
        else{const msg=await ch.send({embeds:[embed],allowedMentions:safe,nonce:'i'+createHash('sha256').update(key).digest('hex').slice(0,22),enforceNonce:true});group.message=msg.id;}
      }catch(e){console.error('Security incident display failed',String(e));}
    });
  }
  async incident(g:Guild,rule:Rule,id:string,detail:string,restrict=false){
    const key=rule+':'+id;const now=Date.now();if((this.cooldown.get(key)||0)>now-15000)return;this.cooldown.set(key,now);
    await this.log(g,rule,id,detail);
    const c=this.store.config();if(!restrict||c.response!=='restrict'||this.trusted(g,id,c))return;
    const m=await g.members.fetch(id).catch(()=>null);if(!m)return;
    if(!m.manageable){await this.log(g,'restriction-failed',id,'บอทไม่สามารถจัดการยศของผู้ใช้นี้');return;}
    // Remove only roles carrying dangerous permissions, never ordinary roles.
    const roles=m.roles.cache.filter(r=>r.editable&&!r.managed&&r.id!==g.id&&(r.permissions.bitfield&dangerous)!==0n);
    if(roles.size)await m.roles.remove([...roles.keys()],'Srisrawat Bot security incident').catch(e=>this.log(g,'restriction-failed',id,String(e)));
    if(m.moderatable&&!m.user.bot)await m.timeout(10*60000,'Srisrawat Bot security incident').catch(e=>this.log(g,'restriction-failed',id,String(e)));
  }
  async lock(g:Guild,manual=false){
    return this.serial.run('lock',async()=>{
      const c=this.store.config();if(!manual&&!c.enabled.lockdown)return 0;let applied=0;let locks=this.store.get<Lock[]>('locks',[]);
      for(const id of c.lockdownChannels){
        if([c.accountingChannel,c.settingsChannel,c.securityChannel].includes(id)||locks.some(l=>l.id===id&&l.applied))continue;
        const ch=await g.channels.fetch(id).catch(()=>null);if(ch?.type!==ChannelType.GuildText||c.ticketCategories.includes(ch.parentId||''))continue;
        const old=ch.permissionOverwrites.cache.get(g.id);if(old?.deny.has(PermissionFlagsBits.SendMessages))continue;const snap:Lock={id,allow:old?.allow.has(PermissionFlagsBits.SendMessages)||false,deny:old?.deny.has(PermissionFlagsBits.SendMessages)||false,existed:!!old,applied:false};
        locks=locks.filter(l=>l.id!==id);locks.push(snap);this.store.set('locks',locks);
        try{await ch.permissionOverwrites.edit(g.id,{SendMessages:false},{reason:manual?'Srisrawat Bot manager-approved emergency lockdown':'Srisrawat Bot anti-raid'});snap.applied=true;applied++;this.store.set('locks',locks);}
        catch(e){await this.log(g,'lock-failed','system',id+' '+String(e));}
      }return applied;
    });
  }
  async unlock(g:Guild){
    return this.serial.run('lock',async()=>{const locks=this.store.get<Lock[]>('locks',[]);const remaining:Lock[]=[];
      for(const l of locks){if(!l.applied){remaining.push(l);continue;}const ch=await g.channels.fetch(l.id).catch(()=>null);if(ch?.type!==ChannelType.GuildText){remaining.push(l);continue;}
        const cur=ch.permissionOverwrites.cache.get(g.id);if(!cur?.deny.has(PermissionFlagsBits.SendMessages)||cur.allow.has(PermissionFlagsBits.SendMessages)){remaining.push(l);continue;}
        try{await ch.permissionOverwrites.edit(g.id,{SendMessages:l.allow?true:l.deny?false:null},{reason:'Srisrawat Bot unlock'});}catch{remaining.push(l);}
      }this.store.set('locks',remaining);return remaining.length;});
  }
  async join(m:GuildMember){const g=m.guild,c=this.store.config();if(m.user.bot||this.trusted(g,m.id,c))return;
    await this.impersonation(m);if(!c.enabled.raid)return;
    this.recent=this.recent.filter(x=>Date.now()-(x.joinedTimestamp||0)<c.raidSeconds*1000);this.recent.push(m);
    if(this.counter.hit('raid',c.raidCount,c.raidSeconds*1000)){
      this.store.set('raidUntil',Date.now()+c.raidSeconds*1000);
      await this.incident(g,'raid','system','พบสมาชิกเข้า '+this.recent.length+' คนภายใน '+c.raidSeconds+' วินาที');
      await this.lock(g);
      for(const x of this.recent)if(x.moderatable&&Date.now()-x.user.createdTimestamp<7*86400000&&!x.isCommunicationDisabled())await x.timeout(c.raidTimeoutMinutes*60000,'Srisrawat Bot: recent account during raid').catch(e=>this.log(g,'raid-timeout-failed',x.id,String(e)));
    }
  }
  async impersonation(m:GuildMember){
    const c=this.store.config();if(!c.enabled.impersonation||this.trusted(m.guild,m.id,c)||canStaff(m.guild.ownerId,m.id,[...m.roles.cache.keys()],c))return;
    const norm=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu,'');
    const name=norm(m.displayName);if(name.length<3)return;
    const match=m.guild.members.cache.find(x=>x.id!==m.id&&canStaff(m.guild.ownerId,x.id,[...x.roles.cache.keys()],c)&&norm(x.displayName)===name);
    if(match)await this.incident(m.guild,'impersonation',m.id,'ชื่อแสดงผลคล้ายแอดมิน '+match.id+' (ตรวจสอบด้วยตนเอง)');
  }
  async adminAbuse(e:GuildAuditLogsEntry,g:Guild,c:Config,actor:string){
    if(!c.advanced.adminAbuse||this.trusted(g,actor,c))return;
    const suspicious=[AuditLogEvent.MemberBanAdd,AuditLogEvent.MemberKick,AuditLogEvent.MemberPrune,AuditLogEvent.ChannelDelete,AuditLogEvent.RoleDelete,AuditLogEvent.RoleUpdate,AuditLogEvent.MemberRoleUpdate,AuditLogEvent.BotAdd,AuditLogEvent.WebhookCreate,AuditLogEvent.WebhookDelete,AuditLogEvent.ChannelOverwriteCreate,AuditLogEvent.ChannelOverwriteUpdate,AuditLogEvent.ChannelOverwriteDelete,AuditLogEvent.GuildUpdate];
    if(!suspicious.includes(e.action))return;
    const now=Date.now();
    for(const [id,at] of this.auditSeen)if(at<now-120000)this.auditSeen.delete(id);
    if(e.id&&this.auditSeen.has(e.id))return;
    if(e.id)this.auditSeen.set(e.id,now);
    const member=await g.members.fetch(actor).catch(()=>null);
    if(!member||member.user.bot)return;
    if(!canStaff(g.ownerId,member.id,[...member.roles.cache.keys()],c)&&(member.permissions.bitfield&dangerous)===0n)return;
    if(this.counter.hit('admin-abuse:'+actor,c.advanced.adminActions,60000,now)){
      const key='admin-abuse:'+actor;if((this.cooldown.get(key)||0)>now-60000)return;
      this.cooldown.set(key,now);
      await this.log(g,'admin-abuse',actor,'พบการแก้ไขสิทธิ์หรือโครงสร้างหลายครั้งใน 60 วินาที • ตรวจสอบ Audit Log (แจ้งเตือนเท่านั้น) • action '+e.action+' target '+(e.targetId||'-'));
    }
  }
  async audit(e:GuildAuditLogsEntry,g:Guild){
    const c=this.store.config(),actor=e.executorId;if(!actor||this.trusted(g,actor,c))return;
    const target=e.targetId||'';if(actor===c.ticketBotId&&(e.action===AuditLogEvent.ChannelCreate||e.action===AuditLogEvent.ChannelDelete)){
      const ch=g.channels.cache.get(target);if(this.store.ticket(target)||(ch&&'parentId' in ch&&c.ticketCategories.includes(ch.parentId||'')))return;
    }
    await this.adminAbuse(e,g,c,actor).catch(()=>{});
    const map:Partial<Record<AuditLogEvent,Rule>>={
      [AuditLogEvent.MemberBanAdd]:'massBan',[AuditLogEvent.MemberKick]:'massKick',[AuditLogEvent.ChannelDelete]:'channelDelete',
      [AuditLogEvent.RoleDelete]:'roleDelete',[AuditLogEvent.RoleUpdate]:'roleUpdate',[AuditLogEvent.MemberRoleUpdate]:'roleUpdate',
      [AuditLogEvent.BotAdd]:'botAdd',[AuditLogEvent.WebhookCreate]:'webhook',[AuditLogEvent.WebhookUpdate]:'webhook',[AuditLogEvent.WebhookDelete]:'webhook'
    };
    let rule=map[e.action];if(rule==='roleUpdate'&&e.action===AuditLogEvent.RoleUpdate&&!e.changes?.some(x=>x.key==='permissions'))rule=undefined;
    if(rule&&c.enabled[rule]){
      const detail='Audit action '+e.action+' target '+target;
      if(this.counter.hit(rule+':'+actor,c.thresholds[rule]||1,15000))await this.incident(g,rule,actor,detail,true);
      else await this.log(g,rule+'-observed',actor,detail);
    }
    const destructive=rule||[AuditLogEvent.ChannelCreate,AuditLogEvent.RoleCreate,AuditLogEvent.ChannelOverwriteCreate,AuditLogEvent.ChannelOverwriteUpdate,AuditLogEvent.ChannelOverwriteDelete,AuditLogEvent.GuildUpdate].includes(e.action);
    if(destructive&&c.enabled.nuke&&this.counter.hit('nuke:'+actor,c.thresholds.nuke||4,15000))await this.incident(g,'nuke',actor,'หลายการเปลี่ยนแปลงด้านสิทธิ์หรือโครงสร้างใน 15 วินาที',true);
  }
  async message(m:Message){
    if(!m.inGuild())return;const c=this.store.config();if(m.author.bot||this.trusted(m.guild,m.author.id,c))return;
    const checks:Rule[]=[];if(c.enabled.spam&&this.counter.hit('spam:'+m.author.id,c.thresholds.spam||6,5000))checks.push('spam');
    if(c.enabled.mention&&(m.mentions.users.size+m.mentions.roles.size>=(c.thresholds.mention||5)||m.mentions.everyone))checks.push('mention');
    const invites=[...m.content.matchAll(/(?:discord\.gg\/|discord(?:app)?\.com\/invite\/)([\w-]+)/gi)].map(x=>x[1].toLowerCase());
    if(c.enabled.invite&&invites.some(x=>!c.inviteAllow.map(y=>y.toLowerCase()).includes(x)))checks.push('invite');
    if(c.enabled.phishing){for(const match of m.content.matchAll(/https?:\/\/[^\s<>]+/gi)){
      try{const u=new URL(match[0]);const h=u.hostname.toLowerCase();const official=h==='discord.com'||h.endsWith('.discord.com')||h==='discord.gg'||h==='discord.gift'||h==='discordapp.com'||h.endsWith('.discordapp.com');
      if(c.blockedDomains.some(d=>h===d||h.endsWith('.'+d))||(!official&&(/discord|d1scord|disc0rd/.test(h)||h.includes('xn--')))){checks.push('phishing');break;}}catch{}
    }}
    for(const rule of new Set(checks)){await this.incident(m.guild,rule,m.author.id,'ห้อง '+m.channelId+' · message '+m.id,false);}
    if(checks.length&&c.response==='restrict'){
      if(m.deletable)await m.delete().catch(()=>{});if(m.member?.moderatable&&checks.includes('spam'))await m.member.timeout(60000,'Srisrawat Bot spam').catch(()=>{});
    }
  }
  async backup(g:Guild){
    const roles=await g.roles.fetch(),channels=await g.channels.fetch();const b:Backup={at:Date.now(),roles:roles.filter(r=>r.id!==g.id&&!r.managed).map(r=>({id:r.id,name:r.name,color:r.color,hoist:r.hoist,mentionable:r.mentionable,permissions:String(r.permissions.bitfield)})),
      channels:channels.filter(ch=>!!ch&&[ChannelType.GuildText,ChannelType.GuildVoice,ChannelType.GuildCategory,ChannelType.GuildAnnouncement].includes(ch.type)).map(ch=>({id:ch!.id,name:ch!.name,type:ch!.type,parent:ch!.parentId,position:ch!.rawPosition,overwrites:ch!.permissionOverwrites.cache.map(o=>({id:o.id,type:o.type,allow:String(o.allow.bitfield),deny:String(o.deny.bitfield)}))}))};
    this.store.set('backup',b);return b;
  }
  async restore(g:Guild){
    const b=this.store.get<Backup|null>('backup',null);if(!b)throw Error('ยังไม่มี Backup');const mapping=this.store.get<Record<string,string>>('restoreMap',{});let created=0,skipped=0;
    // Restore missing structure only; never overwrite live resources or re-grant dangerous permissions.
    for(const r of b.roles){if(g.roles.cache.has(r.id)||g.roles.cache.has(mapping[r.id]))continue;
      try{const nr=await g.roles.create({name:r.name,colors:{primaryColor:r.color},hoist:r.hoist,mentionable:r.mentionable,permissions:BigInt(r.permissions)&~dangerous,reason:'Srisrawat Bot manager-approved restore'});mapping[r.id]=nr.id;this.store.set('restoreMap',mapping);created++;}catch{skipped++;}
    }
    for(const x of [...b.channels].sort((a,b)=>(a.type===ChannelType.GuildCategory?0:1)-(b.type===ChannelType.GuildCategory?0:1)||a.position-b.position)){
      if(g.channels.cache.has(x.id)||g.channels.cache.has(mapping[x.id]))continue;
      const parent=x.parent?(g.channels.cache.has(x.parent)?x.parent:mapping[x.parent]):undefined;
      if(x.parent&&!parent){skipped++;continue;}
      try{const o=x.overwrites.map(y=>({id:y.type===0?(g.roles.cache.has(y.id)?y.id:mapping[y.id]):y.id,type:y.type,allow:BigInt(y.allow)&~dangerous,deny:BigInt(y.deny)}));
        if(o.some(y=>!y.id)){skipped++;continue;}
        // Require a private default for restored channels; owner reviews the original permission map.
        const overwrites=o.filter(y=>y.id!==g.id);overwrites.push({id:g.id,type:0,allow:0n,deny:PermissionFlagsBits.ViewChannel});
        const ch=await g.channels.create({name:x.name,type:x.type as any,parent,permissionOverwrites:overwrites as any,reason:'Srisrawat Bot manager-approved restore'});mapping[x.id]=ch.id;this.store.set('restoreMap',mapping);created++;
      }catch{skipped++;}
    }return {created,skipped};
  }
}
