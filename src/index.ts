import { Client, Options, GatewayIntentBits, Events, ChannelType, SlashCommandBuilder, EmbedBuilder, AttachmentBuilder, type TextChannel, type GuildMember } from 'discord.js';
import { Store, canManage } from './core.ts';
import { TicketService, isTicketChannel } from './ticket.ts';
import { Security } from './security.ts';
import { Control } from './control.ts';
import { join } from 'node:path';
import { existsSync, mkdirSync } from 'node:fs';
const token=process.env.DISCORD_TOKEN, guildId=process.env.GUILD_ID,dir=process.env.DATA_DIR||'./data';
if(!token||!guildId||!/^\d{17,20}$/.test(guildId))throw Error('ตั้ง DISCORD_TOKEN และ GUILD_ID ก่อนเริ่ม');
mkdirSync(dir,{recursive:true,mode:0o700});
const store=new Store(join(dir,'nutguard.sqlite'));
const settings=process.env.SETTINGS_CHANNEL_ID;if(!store.config().settingsChannel&&settings){const c=store.config();c.settingsChannel=settings;store.set('config',c);}
const bound=store.get('guildId',guildId);if(bound!==guildId)throw Error('ฐานข้อมูลนี้เป็นของ Discord Server อื่น');store.set('guildId',guildId);
const security=new Security(store), tickets=new TicketService(store,dir),control=new Control(store,security,dir);
const client=new Client({makeCache:Options.cacheWithLimits({...Options.DefaultMakeCacheSettings,MessageManager:25,PresenceManager:0,ReactionManager:0}),intents:[GatewayIntentBits.Guilds,GatewayIntentBits.GuildMembers,GatewayIntentBits.GuildModeration,GatewayIntentBits.GuildMessages,GatewayIntentBits.MessageContent],allowedMentions:{parse:[]}});
const isGuild=(g?:string|null)=>g===guildId;
const error=(label:string,e:unknown)=>{const s=String(e).replaceAll(token,'[redacted]');console.error(label,s);try{store.log('error','system',{label,error:s.slice(0,1000)});}catch{}};
const handle=(label:string,fn:()=>Promise<unknown>)=>{void fn().catch(e=>error(label,e));};
const commands=[
  new SlashCommandBuilder().setName('nutguard').setDescription('แสดง Control Center ในห้องตั้งค่า'),
  new SlashCommandBuilder().setName('payment').setDescription('แสดงช่องทางชำระเงินใน Ticket'),
  new SlashCommandBuilder().setName('payment-image').setDescription('ตั้งรูปช่องทางชำระเงิน').addAttachmentOption(o=>o.setName('image').setDescription('PNG / JPG / WebP').setRequired(true)),
  new SlashCommandBuilder().setName('welcome-image').setDescription('ตั้งรูป Welcome').addAttachmentOption(o=>o.setName('image').setDescription('PNG / JPG / WebP').setRequired(true)),
  new SlashCommandBuilder().setName('config-import').setDescription('นำเข้าค่าตั้งค่าจาก Backup (Owner)').addAttachmentOption(o=>o.setName('file').setDescription('nutguard-backup.json').setRequired(true)),
  new SlashCommandBuilder().setName('ticket-bind').setDescription('ผูก Ticket ที่ตรวจเจ้าของอัตโนมัติไม่ได้').addUserOption(o=>o.setName('customer').setDescription('เจ้าของ Ticket').setRequired(true)),
].map(x=>x.toJSON());
client.once(Events.ClientReady,()=>handle('ready',async()=>{
  const g=await client.guilds.fetch(guildId);await g.commands.set(commands);console.log('NutGuard online:',client.user?.tag);
  if(store.config().settingsChannel&&store.get('controlMessage',''))await control.render(g,store.config(),'home').catch(e=>error('control-recover',e));
  const available=await g.channels.fetch();for(const ch of available.values()){
    if(isTicketChannel(ch)&&tickets.candidate(ch,store.config())){await tickets.detect(ch,false,true).catch(e=>error('ticket-recover',e));}
  }
  const active=await g.channels.fetchActiveThreads();
  for(const ch of active.threads.values())if(isTicketChannel(ch)&&tickets.candidate(ch,store.config()))await tickets.detect(ch,false,true).catch(e=>error('thread-recover',e));
}));
client.on(Events.ThreadCreate,ch=>{if(isTicketChannel(ch)&&isGuild(ch.guildId))handle('ticket-thread-create',async()=>{await new Promise(r=>setTimeout(r,1500));await tickets.detect(ch);});});
client.on(Events.ChannelCreate,ch=>{if(ch.type===ChannelType.GuildText&&isGuild(ch.guildId))handle('ticket-create',async()=>{await new Promise(r=>setTimeout(r,1500));await tickets.detect(ch);});});
client.on(Events.ChannelDelete,ch=>{if('guildId' in ch&&isGuild(ch.guildId)){const t=store.ticket(ch.id);if(t&&t.stage!=='completed'&&t.stage!=='cancelled')handle('premature-close',()=>security.log(ch.guild,'ticket-closed-early','system','Ticket '+ch.id+' ถูกปิดก่อนบันทึก TXT; ไม่สามารถรับประกันการกู้ข้อความ'));}});
client.on(Events.MessageCreate,m=>{if(!m.inGuild()||!isGuild(m.guildId))return;handle('message',async()=>{const c=store.config();if(m.author.bot&&m.author.id===c.ticketBotId&&isTicketChannel(m.channel))await tickets.detect(m.channel,true);else await security.message(m);});});
client.on(Events.GuildAuditLogEntryCreate,(e,g)=>{if(isGuild(g.id))handle('audit',()=>security.audit(e,g));});
client.on(Events.GuildMemberUpdate,(_old,m)=>{if(isGuild(m.guild.id))handle('impersonation',()=>security.impersonation(m));});
client.on(Events.GuildMemberAdd,m=>{if(!isGuild(m.guild.id))return;handle('join',async()=>{await security.join(m);await welcome(m);});});
async function welcome(m:GuildMember){
  const c=store.config();if(!c.welcomeChannel||m.user.bot||m.isCommunicationDisabled()||store.get('raidUntil',0)>Date.now())return;const ch=await m.guild.channels.fetch(c.welcomeChannel);if(ch?.type!==ChannelType.GuildText)return;
  const desc=c.welcomeText.replaceAll('{mention}','<@'+m.id+'>').replaceAll('{server}',m.guild.name).replaceAll('{members}',String(m.guild.memberCount));
  const embed=new EmbedBuilder().setTitle('ยินดีต้อนรับ').setDescription(desc).setColor(c.welcomeColor).setThumbnail(m.user.displayAvatarURL());
  const files:AttachmentBuilder[]=[];if(c.welcomeImage&&existsSync(join(dir,'welcome-image'))){const name='welcome.'+c.welcomeImage;files.push(new AttachmentBuilder(join(dir,'welcome-image'),{name}));embed.setImage('attachment://'+name);}
  await ch.send({embeds:[embed],files,allowedMentions:{parse:[],users:[m.id]}});
}
client.on(Events.InteractionCreate,i=>{if(!isGuild(i.guildId)||!i.inGuild())return;handle('interaction',async()=>{
  try{
    if(i.isChatInputCommand()){
      if(i.commandName==='payment')await tickets.interact(i);
      else if(i.commandName==='ticket-bind'){
        await i.deferReply({flags:64});const g=i.guild!;const m=await g.members.fetch(i.user.id);if(!canManage(g.ownerId,m.id,[...m.roles.cache.keys()],store.config()))throw Error('เฉพาะ Manager หรือ Owner');
        if(!isTicketChannel(i.channel))throw Error('ต้องใช้ในห้อง Ticket');await tickets.bind(i.channel,i.options.getUser('customer',true).id,m.id);await i.deleteReply();
      }else await control.interact(i);
    }else if(i.isButton()||i.isStringSelectMenu()||i.isUserSelectMenu()||i.isModalSubmit()){
      if(i.customId.startsWith('t:'))await tickets.interact(i);else if(i.customId.startsWith('c:'))await control.interact(i);
    }
  }catch(e){
    const sensitive=i.isModalSubmit()&&(i.customId.startsWith('t:payment-pin:')||i.customId.startsWith('c:save:pinSet:'));
    const raw=String(e instanceof Error?e.message:e);
    const allowedPinErrors=['รหัสยืนยันต้องเป็นตัวเลข 3–12 หลัก','ยังไม่ได้ตั้งรหัสยืนยันส่วนตัว ให้ Owner ตั้งในแผงควบคุม','ลองรหัสผิดหลายครั้ง กรุณารอ 10 นาทีหรือติดต่อ Owner','รหัสยืนยันไม่ถูกต้อง','เฉพาะผู้รับงานหรือ Manager','รายการนี้ไม่พร้อมยืนยันยอด','รายการยังไม่พร้อมยืนยันยอด','เฉพาะ Owner','สมาชิกไม่มีสิทธิ์แอดมิน','ห้องบัญชีไม่พร้อม'];
    const content='⚠️ '+(sensitive&&!allowedPinErrors.includes(raw)?'ดำเนินการไม่สำเร็จ กรุณาตรวจสถานะ Ticket และลองใหม่':raw.replaceAll(token,'[redacted]').slice(0,1500));
    if(i.isRepliable()){
      // Ticket transfer's deferred update applies only to its own ephemeral menu.
      if(i.deferred){await i.editReply({content}).catch(()=>{});setTimeout(()=>void i.deleteReply().catch(()=>{}),20000).unref();}
      else if(i.replied){const msg=await i.followUp({content,flags:64}).catch(()=>null);if(msg)setTimeout(()=>void i.webhook.deleteMessage(msg.id).catch(()=>{}),20000).unref();}
      else{await i.reply({content,flags:64}).catch(()=>{});setTimeout(()=>void i.deleteReply().catch(()=>{}),20000).unref();}
    }
    if(sensitive)error('interaction failure',Error('การดำเนินการรหัสยืนยันไม่สำเร็จ'));else error('interaction failure',e);
  }
});});
client.on(Events.Error,e=>error('discord',e));
setInterval(()=>{security.counter.prune();for(const [k,v] of security.cooldown)if(v<Date.now()-3600000)security.cooldown.delete(k);},60000).unref();
for(const sig of ['SIGTERM','SIGINT'] as const)process.once(sig,()=>{client.destroy();store.db.close();process.exit(0);});
await client.login(token);
