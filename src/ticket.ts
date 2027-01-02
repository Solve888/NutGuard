import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, UserSelectMenuBuilder, PermissionFlagsBits, ChannelType, AttachmentBuilder, ContainerBuilder, SectionBuilder, TextDisplayBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags, type Guild, type TextChannel, type PrivateThreadChannel, type Interaction } from 'discord.js';
import { type Store, type Ticket, type Config, brandedMarker, matchesMarker, parseAmount, displayAmount, thb, claim, transfer, applyQuote, adjustQuote, markPaid, blankTicket, canStaff, canManage, normalizeTicketName, Serial } from './core.ts';
import { join } from 'node:path';
import { responses } from './responses.ts';
import { existsSync } from 'node:fs';
export type TicketChannel=TextChannel|PrivateThreadChannel;
export function isTicketChannel(ch: any): ch is TicketChannel {return ch?.type===ChannelType.GuildText||ch?.type===ChannelType.PrivateThread;}
const safe={parse:[] as never[]};
const button=(id:string,label:string,style=ButtonStyle.Secondary,disabled=false)=>new ButtonBuilder().setCustomId('t:'+id).setLabel(label).setStyle(style).setDisabled(disabled);
const row=(...b:ButtonBuilder[])=>new ActionRowBuilder<ButtonBuilder>().addComponents(b);
const statuses={draft:'เลือกรายการ',quoted:'สรุปราคา',awaiting:'รอชำระ / ตรวจยอด',paid:'ชำระแล้ว รอส่งเงิน',completed:'เสร็จสิ้น',cancelled:'ยกเลิก'};
const stamp=(ms:number)=>ms?new Date(ms).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'}):'-';
const summary=(t:Ticket)=>new EmbedBuilder().setColor(t.stage==='completed'||t.stage==='paid'?0x22c55e:0xeab308).setTitle('Srisrawat Bot • '+statuses[t.stage]).addFields(
  {name:'ลูกค้า',value:'<@'+t.customer+'>',inline:true},{name:'ผู้รับงาน',value:t.staff?'<@'+t.staff+'> · '+t.staffName.slice(0,120):'ยังไม่มี',inline:true},
  {name:'เซิร์ฟเวอร์',value:t.serverName||'-',inline:true},{name:'จำนวน',value:t.amountMilli?displayAmount(t.amountMilli):'-',inline:true},
  {name:'เรท',value:t.rate?thb(t.rate)+'/M':'-',inline:true},{name:'ยอดสุทธิ',value:t.total?thb(t.total):'-',inline:true}).setFooter({text:'Ticket '+t.id}).setDescription(t.stage==='completed'?'บันทึกบัญชีและ TXT แล้ว · ปิดห้องด้วยบอท Ticket ได้':t.stage==='draft'?'เลือกเซิร์ฟเวอร์ แล้วกรอกจำนวน เช่น 100K หรือ 1.5M':t.stage==='awaiting'?(t.lastAdjustment?'อัปเดตยอดแล้ว • ตรวจยอดใหม่ในรูปชำระเงินก่อนโอน':'ชำระเงินตามรูปด้านล่าง'):t.stage==='paid'?'รอแอดมินส่งเงิน':t.lastAdjustment?'ยอดถูกปรับแล้ว • ใช้ /payment เพื่อเปิดยอดชำระใหม่':'ใบสรุปรายการซื้อขาย');
export class TicketService {
  store:Store; serial=new Serial(); dir:string;
  constructor(store:Store,dir:string){this.store=store;this.dir=dir;}
  candidate(ch:TicketChannel,c:Config){if(ch.type===ChannelType.PrivateThread)return !!ch.parent&&c.ticketCategories.includes(ch.parent.parentId??'')&&ch.ownerId===c.ticketBotId&&!ch.archived&&!ch.locked;return ch.type===ChannelType.GuildText&&!!ch.parentId&&c.ticketCategories.includes(ch.parentId)&&ch.permissionOverwrites.cache.get(ch.guild.id)?.deny.has(PermissionFlagsBits.ViewChannel)===true;}
  matchesSalesTopic(ch:TicketChannel,c:Config){
    return !c.ticketSalesPrefixes.length||c.ticketSalesPrefixes.some(prefix=>normalizeTicketName(ch.name||'').startsWith(prefix));
  }
  async infer(ch:TicketChannel,c:Config){
    if(ch.type===ChannelType.PrivateThread){
      const messages=await ch.messages.fetch({limit:30});
      const owners=new Set<string>();
      for(const m of messages.values()){
        if(m.author.id!==c.ticketBotId||!m.author.bot)continue;
        for(const e of m.embeds)for(const field of e.fields){
          if(!['คนเปิด','ผู้เปิด','opened by','ticket owner'].includes(field.name.trim().toLowerCase()))continue;
          const match=field.value.trim().match(/^<@!?(\d{17,20})>$/);
          if(match)owners.add(match[1]);
        }
      }
      if(owners.size!==1)return null;
      const id=[...owners][0];const member=await ch.guild.members.fetch(id).catch(()=>null);
      if(!member||member.user.bot||!await ch.members.fetch(id).catch(()=>null))return null;
      return id;
    }
    const candidates=ch.permissionOverwrites.cache.filter(o=>o.type===1&&o.allow.has(PermissionFlagsBits.ViewChannel));
    const members=await Promise.all(candidates.map(async o=>ch.guild.members.fetch(o.id).catch(()=>null)));
    if(members.some(m=>!m))return null;
    const customers=members.filter(m=>m&&!m.user.bot&&!canStaff(ch.guild.ownerId,m.id,[...m.roles.cache.keys()],c));
    return customers.length===1?customers[0]!.id:null;
  }
  async detect(ch:TicketChannel,verified=false,refresh=false){
    return this.serial.run(ch.id,async()=>{
      const c=this.store.config();if(!this.candidate(ch,c)||!c.ticketBotId)return;
      let t=this.store.ticket(ch.id);if(t){
        let repairError:unknown;
        if(refresh&&t.paymentMessage&&['paid','completed','cancelled'].includes(t.stage)){
          try{await this.refreshPayment(ch,t);}catch(e){repairError=e;}
        }
        if(!t.panelMessage||t.panelMovePending||t.stalePanels?.length||refresh&&!['completed','cancelled'].includes(t.stage))await this.panel(ch,t);
        if(refresh&&t.stage==='awaiting'){
          const known=t.paymentMessage?await ch.messages.fetch(t.paymentMessage).catch(e=>{if((e as any)?.code===10008)return null;throw e;}):null;
          if(known){
            if(known.author.id!==ch.client.user?.id)throw Error('ข้อความชำระเงินไม่ถูกต้อง');
            await this.refreshPayment(ch,t);
          }else{
            const recent=await ch.messages.fetch({limit:50});const old=recent.find(m=>this.isPaymentCard(ch,t!,m));
            if(old&&this.paymentImageURL(old)){
              await this.editPaymentCard(old,t,this.paymentImageURL(old)!);t.paymentMessage=old.id;this.store.save(t);
            }else await this.payment(ch,t);
          }
        }
        if(refresh&&t.stage==='paid'&&!t.accountMessage)await this.account(ch.guild,t);
        if(repairError)throw repairError;
        return;
      }
      if(!this.matchesSalesTopic(ch,c))return;
      if(!verified){
        // Require an actual Ticket Tool message, not an untrusted channel name.
        const messages=await ch.messages.fetch({limit:30});
        if(!messages.some(m=>m.author.id===c.ticketBotId&&m.author.bot))return;
      }
      const owner=await this.infer(ch,c);if(!owner){this.store.log('ticket-owner-ambiguous','system',ch.id);return;}
      t=blankTicket(ch.id,owner);this.store.save(t);await this.panel(ch,t);
    });
  }
  async bind(ch:TicketChannel,id:string,actor:string){
    return this.serial.run(ch.id,async()=>{const c=this.store.config();if(!this.candidate(ch,c))throw Error('ต้องอยู่ในห้อง Ticket ส่วนตัวที่ตั้งค่าไว้');if(this.store.ticket(ch.id))throw Error('ห้องนี้ผูก Ticket แล้ว');if(!this.matchesSalesTopic(ch,c))throw Error('ห้องนี้ไม่ใช่ Ticket ซื้อขายที่ตั้งค่าไว้');
      const m=await ch.guild.members.fetch(id);if(m.user.bot||!ch.permissionsFor(m)?.has(PermissionFlagsBits.ViewChannel)||(ch.type===ChannelType.PrivateThread&&!await ch.members.fetch(id).catch(()=>null)))throw Error('ลูกค้าไม่มีสิทธิ์เข้าห้อง');const t=blankTicket(ch.id,id);this.store.save(t);this.store.log('ticket-bind',actor,{id:ch.id,customer:id});await this.panel(ch,t);});
  }
  components(t:Ticket,c:Config){
    const comps:any[]=[];
    if(['draft','quoted'].includes(t.stage)&&Object.keys(c.rates).length){
      const select=new StringSelectMenuBuilder().setCustomId('t:server').setPlaceholder('เลือกเซิร์ฟเวอร์ FiveM').addOptions(Object.entries(c.rates).slice(0,25).map(([value,r])=>({label:r.name.slice(0,100),value,description:'K: '+thb(r.satangK??r.satang)+'/M · M: '+thb(r.satang)+'/M'})));
      comps.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select));
    }
    if(!['completed','cancelled'].includes(t.stage)){
      comps.push(row(button('claim','รับงาน',ButtonStyle.Success,!!t.staff),button('transfer','โอนงาน',ButtonStyle.Secondary,!t.staff),button('cancel','ยกเลิกงาน',ButtonStyle.Danger,t.stage==='paid')));
      if(['quoted','awaiting'].includes(t.stage))comps.push(row(button('adjust','แก้จำนวน / ยอด',ButtonStyle.Secondary)));
      if(t.stage==='paid')comps.push(row(button('complete','ส่งเงินแล้ว / ปิดงาน',ButtonStyle.Success),button('sync','ซิงก์บัญชี')));
    }
    return comps;
  }
  async cleanupPanels(ch:TicketChannel,t:Ticket){
    if(!t.stalePanels?.length)return;
    const remaining:string[]=[];
    for(const id of t.stalePanels){
      if(id===t.panelMessage)continue;
      try{
        const old=await ch.messages.fetch(id);
        if(old&&old.author.id===ch.client.user?.id&&(old.embeds.some(e=>e.footer?.text==='Ticket '+t.id)||old.content==='อัปเดตสถานะแล้ว ดูสรุปล่าสุดด้านล่าง')){
          try{await old.delete();}catch{
            await old.edit({content:'อัปเดตสถานะแล้ว ดูสรุปล่าสุดด้านล่าง',embeds:[],components:[],allowedMentions:safe}).catch(()=>{});
            remaining.push(id);
          }
        }
      }catch(e){if((e as any)?.code!==10008)remaining.push(id);}
    }
    if(remaining.length)t.stalePanels=remaining;else delete t.stalePanels;
    this.store.save(t);
  }
  async panel(ch:TicketChannel,t:Ticket){
    const payload={embeds:[summary(t)],components:this.components(t,this.store.config()),allowedMentions:safe};
    // Discord cannot reorder a message. Send the next stage summary at the
    // newest position and remove the previous one only after the new ID is saved.
    // A pending move survives failure/restart, and reconciles an uncertain send.
    if(t.panelMovePending){
      const previous=t.panelMessage, pending=t.panelMovePending;
      const title=payload.embeds[0].data.title;
      const recent=await ch.messages.fetch({limit:50});
      let next=recent.find(m=>m.id!==previous&&m.author.id===ch.client.user?.id&&m.embeds.some(e=>e.footer?.text==='Ticket '+t.id&&e.title===title));
      if(next)await next.edit(payload);
      else next=await ch.send({...payload,nonce:'p'+t.id+(pending==='paid'?'r':'c'),enforceNonce:true});
      t.panelMessage=next.id;delete t.panelMovePending;
      if(previous&&previous!==next.id)t.stalePanels=[...new Set([...(t.stalePanels||[]),previous])];
      this.store.save(t);
      await this.cleanupPanels(ch,t);
      return;
    }
    await this.cleanupPanels(ch,t);
    if(t.panelMessage){const p=await ch.messages.fetch(t.panelMessage).catch(e=>{if((e as any)?.code===10008)return null;throw e;});if(p&&p.author.id===ch.client.user?.id){await p.edit(payload);return;}}
    const recent=await ch.messages.fetch({limit:50});const p=recent.find(m=>m.author.id===ch.client.user?.id&&m.embeds.some(e=>e.footer?.text==='Ticket '+t.id));
    if(p){t.panelMessage=p.id;this.store.save(t);await p.edit(payload);return;}
    const sent=await ch.send({...payload,nonce:'p'+t.id,enforceNonce:true});t.panelMessage=sent.id;this.store.save(t);
  }
  async account(g:Guild,t:Ticket){
    const ch=await g.channels.fetch(t.accountChannel);if(!ch||ch.type!==ChannelType.GuildText)throw Error('ห้องบัญชีไม่พร้อม');
    const embed=summary(t).setTitle(t.stage==='completed'?'รายการขายสำเร็จ':'รับเงินแล้ว').addFields({name:'รับงาน',value:stamp(t.claimed),inline:true},{name:'รับเงิน',value:stamp(t.paid),inline:true},{name:'ปิดงาน',value:stamp(t.completed),inline:true},{name:'ผู้ยืนยันยอด',value:'<@'+t.paymentActor+'>'}).setFooter({text:brandedMarker('account '+t.id)});
    if(t.accountMessage){const m=await ch.messages.fetch(t.accountMessage);return {ch,m,embed};}
    // Reconcile an uncertain network result before retrying; never blindly post duplicates.
    let before:string|undefined; let found:any;let complete=false;
    for(let page=0;page<100;page++){
      const list=await ch.messages.fetch({limit:100,...(before?{before}:{})});for(const m of list.values())if(m.author.id===g.client.user?.id&&m.embeds.some(e=>matchesMarker(e.footer?.text,'account '+t.id))){found=m;break;}
      const oldest=list.last();if(found||list.size<100||!oldest||oldest.createdTimestamp<t.paid-60000){complete=true;break;}before=oldest.id;
    }
    if(found){t.accountMessage=found.id;t.logPending=false;this.store.save(t);return {ch,m:found,embed};}
    if(!complete)throw Error('ค้นหาบัญชีเดิมไม่ครบ กรุณาตรวจสอบ Log ก่อนลองใหม่');
    if(t.logPending)throw Error('ส่งบัญชีครั้งก่อนยังไม่ยืนยันผล ไม่สร้างซ้ำอัตโนมัติ ให้ผู้ดูแลตรวจสอบ');
    t.logPending=true;this.store.save(t);
    const m=await ch.send({embeds:[embed],allowedMentions:safe,nonce:'a'+t.id,enforceNonce:true});t.accountMessage=m.id;t.logPending=false;this.store.save(t);return {ch,m,embed};
  }
  isPaymentCard(ch:TicketChannel,t:Ticket,m:any):boolean{
    if(m.author.id!==ch.client.user?.id)return false;
    if(m.flags?.has(MessageFlags.IsComponentsV2)){
      const components=JSON.stringify(m.components.map((c:any)=>c.toJSON()));
      return components.includes('ช่องทางชำระเงิน')&&components.includes('Ticket '+t.id);
    }
    return m.embeds.some((e:any)=>e.title==='ช่องทางชำระเงิน'&&(
      matchesMarker(e.footer?.text,'payment '+t.id)||
      (!e.footer&&e.image&&e.description==='ยอดที่ต้องชำระ: **'+thb(t.total)+'**\nโปรดชำระแล้วแจ้งแอดมิน')));
  }
  paymentImageURL(m:any):string|undefined{
    const a=m.attachments?.find((x:any)=>/^payment\.(png|jpg|webp)$/i.test(x.name||''));
    if(a)return a.url||'attachment://'+a.name;
    for(const component of m.components??[]){
      const card=typeof component.toJSON==='function'?component.toJSON():component;
      for(const child of card.components??[]){
        if(child.type===12&&child.items?.[0]?.media?.url)return child.items[0].media.url;
      }
    }
    return m.embeds?.find((e:any)=>e.title==='ช่องทางชำระเงิน')?.image?.url;
  }
  paymentComponents(t:Ticket,image:string|null='attachment://payment.png'){
    const paid=t.stage==='paid'||t.stage==='completed';
    const cancelled=t.stage==='cancelled';
    const status=paid?'✅ แอดมินยืนยันการรับเงินจริงแล้ว':cancelled?'รายการถูกยกเลิก':t.stage==='quoted'?'ยอดถูกปรับ • รอแอดมินเปิดชำระใหม่':'เฉพาะแอดมินผู้มีสิทธิ์';
    const card=new ContainerBuilder().setAccentColor(paid?0x22c55e:cancelled?0xef4444:0xeab308)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent('## ช่องทางชำระเงิน\nยอด'+(paid||cancelled?'รายการ':'ที่ต้องชำระ')+': **'+thb(t.total)+'**'+(t.stage==='awaiting'?'\nโปรดชำระแล้วแจ้งแอดมิน':t.stage==='quoted'?'\nยังไม่เปิดรับยอดนี้':'')));
    if(image)card.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(image)));
    const footer=new TextDisplayBuilder().setContent(status+'\n-# Ticket '+t.id);
    // Only an awaiting order has a confirmation button. Paid/completed/cancelled
    // cards retain the receipt image and status, with no inactive button.
    if(t.stage==='awaiting')card.addSectionComponents(new SectionBuilder().addTextDisplayComponents(footer).setButtonAccessory(button('confirm-payment','ชำระเงินสำเร็จ',ButtonStyle.Success)));
    else card.addTextDisplayComponents(footer);
    return [card];
  }
  async editPaymentCard(p:any,t:Ticket,image:string|null){
    const payload={components:this.paymentComponents(t,image),allowedMentions:safe};
    // An existing V2 message must not be edited with legacy content/embeds.
    await p.edit(p.flags?.has(MessageFlags.IsComponentsV2)?payload:{...payload,flags:MessageFlags.IsComponentsV2,content:null,embeds:[]});
  }
  async refreshPayment(ch:TicketChannel,t:Ticket){
    if(!t.paymentMessage)return;
    const terminal=['paid','completed','cancelled'].includes(t.stage);
    if(terminal&&!t.paymentRefreshPending){t.paymentRefreshPending=true;this.store.save(t);}
    try{
      const p=await ch.messages.fetch(t.paymentMessage).catch(e=>{if((e as any)?.code===10008)return null;throw e;});
      if(p){
        if(p.author.id!==ch.client.user?.id)throw Error('ข้อความชำระเงินไม่ถูกต้อง');
        const image=this.paymentImageURL(p);
        if(!image&&!terminal)throw Error('ไม่พบรูปชำระเงิน');
        try{await this.editPaymentCard(p,t,image??null);}catch(e){
          // If Discord rejects an unusable image, prioritize removing the
          // confirmation action. Do not retry on network/permission failures.
          if(!terminal||!image||(e as any)?.code!==50035)throw e;
          await this.editPaymentCard(p,t,null);
        }
      }
      if(terminal){delete t.paymentRefreshPending;this.store.save(t);}
    }catch(e){
      if(terminal)this.store.log('error','system',{label:'payment-card-refresh',error:'Payment card refresh pending',ticket:t.id});
      throw e;
    }
  }
  async payment(ch:TicketChannel,t:Ticket){
    if(!['quoted','awaiting'].includes(t.stage)||!t.staff||!t.total)throw Error('ต้องคำนวณราคาและรับงานก่อน');const c=this.store.config();
    const file=join(this.dir,'payment-image');if(!c.paymentImage||!existsSync(file))throw Error('กรุณาตั้งรูปชำระเงินในห้องตั้งค่าก่อน');
    // Keep a stable payment card and a single authorization target per ticket.
    let p=t.paymentMessage?await ch.messages.fetch(t.paymentMessage).catch(e=>{if((e as any)?.code===10008)return null;throw e;}):null;
    if(p&&p.author.id!==ch.client.user?.id)throw Error('ข้อความชำระเงินไม่ถูกต้อง');
    if(!p){const recent=await ch.messages.fetch({limit:50});p=recent.find(m=>this.isPaymentCard(ch,t,m))??null;}
    const next={...t,stage:'awaiting' as const};
    const payload={flags:MessageFlags.IsComponentsV2 as const,files:[new AttachmentBuilder(file,{name:'payment.'+c.paymentImage})],components:this.paymentComponents(next,'attachment://payment.'+c.paymentImage),allowedMentions:safe};
    if(p)await p.edit({...payload,attachments:[],...(p.flags?.has(MessageFlags.IsComponentsV2)?{}:{content:null,embeds:[]})});else p=await ch.send({...payload,nonce:'m'+t.id,enforceNonce:true});
    t.stage='awaiting';t.paymentMessage=p.id;delete t.paymentRefreshPending;this.store.save(t);
  }
  async transcript(ch:TicketChannel,t:Ticket){
    const lines:string[]=[];let before:string|undefined;
    for(let page=0;;page++){
      if(page>=1000)throw Error('ประวัติยาวเกิน 100,000 ข้อความ ไม่ได้ปิดงาน');
      const batch=await ch.messages.fetch({limit:100,...(before?{before}:{})});if(!batch.size)break;
      for(const m of batch.values())lines.push('['+new Date(m.createdTimestamp).toISOString()+'] '+m.author.tag+' ('+m.author.id+'): '+m.content+'\n'+m.attachments.map(a=>'[attachment] '+a.name+' '+a.url).join('\n')+(m.embeds.length?'\n[embed] '+m.embeds.map(e=>JSON.stringify(e.toJSON())).join('\n'):'')+(m.flags?.has(MessageFlags.IsComponentsV2)?'\n[components] '+m.components.map(e=>JSON.stringify(e.toJSON())).join('\n'):''));
      if(batch.size<100)break;before=batch.last()!.id;
    }
    const b=Buffer.from('SRISRAWAT BOT TICKET TRANSCRIPT\n'+JSON.stringify(t,null,2)+'\n\nCHAT HISTORY (UTC)\n'+lines.reverse().join('\n\n'),'utf8');
    if(b.length>7*1024*1024)throw Error('ไฟล์ TXT เกิน 7 MB ไม่ปิดงานจนกว่าจะจัดการประวัติ');
    return new AttachmentBuilder(b,{name:'ticket-'+t.id+'.txt'});
  }
  async complete(ch:TicketChannel,t:Ticket){
    if(t.stage!=='paid')throw Error('ต้องยืนยันการชำระก่อน');
    const a=await this.account(ch.guild,t);const next={...t,stage:'completed' as const,completed:Date.now(),panelMovePending:'completed' as const};const file=await this.transcript(ch,next);
    const embed=a.embed.setTitle('รายการขายสำเร็จ').setDescription('ส่งเงินและบันทึกประวัติ Ticket แล้ว').setColor(0x22c55e);embed.spliceFields(8,1,{name:'ปิดงาน',value:stamp(next.completed),inline:true});
    await a.m.edit({embeds:[embed],files:[file],attachments:[],allowedMentions:safe});
    this.store.save(next);this.store.log('completed',t.staff,t.id);
    await this.panel(ch,next);
  }
  async interact(i:any){
    const ch=i.channel;if(!isTicketChannel(ch))throw Error('ใช้ในห้อง Ticket เท่านั้น');
    let t=this.store.ticket(ch.id);if(!t)throw Error('ไม่พบ Ticket');
    const c=this.store.config();const m=await ch.guild.members.fetch({user:i.user.id,force:true});const roles=[...m.roles.cache.keys()];
    const staff=canStaff(ch.guild.ownerId,m.id,roles,c), manager=canManage(ch.guild.ownerId,m.id,roles,c);
    const assigned=staff&&(t.staff===m.id||manager);const action=i.customId?.split(':')[1]||i.commandName;
    if(['server','claim','adjust','transfer','cancel','complete','sync'].includes(action)&&t.panelMessage&&i.message?.id!==t.panelMessage)throw Error('ใช้การ์ดสรุปรายการล่าสุดด้านล่าง');
    if(action==='server'){
      if(i.user.id!==t.customer&&!assigned)throw Error('เฉพาะลูกค้าหรือผู้รับงาน');if(!['draft','quoted'].includes(t.stage))throw Error('เรทถูกล็อกแล้ว');
      const key=i.values[0];const r=Object.hasOwn(c.rates,key)?c.rates[key]:undefined;if(!r)throw Error('เรทไม่มีแล้ว');
      const modal=new ModalBuilder().setCustomId('t:amount:'+key).setTitle('จำนวน K / M · '+r.name.slice(0,28)).addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId('amount').setLabel('ขั้นต่ำ 100K เช่น 1.5M หรือ 2').setPlaceholder('100K = 0.1M • 2 = 2M').setStyle(TextInputStyle.Short).setMaxLength(20).setRequired(true)));
      await i.showModal(modal);return;
    }
    if(action==='paid')throw Error('ใช้ /payment เพื่อเปิดปุ่มยืนยันยอดแบบใหม่');
    if(action==='confirm-payment'){
      if(!assigned)throw Error('เฉพาะแอดมินผู้รับงานหรือ Manager');
      if(t.stage!=='awaiting'||i.message?.id!==t.paymentMessage)throw Error('รายการนี้ไม่พร้อมยืนยันยอด');
      if(!c.accountingChannel)throw Error('ยังไม่ได้ตั้งค่าห้องบัญชี');
      if(!this.store.hasPaymentPin(m.id))throw Error('ยังไม่ได้ตั้งรหัสยืนยันส่วนตัว ให้ Manager ตั้งในแผงควบคุม');
      await i.showModal(new ModalBuilder().setCustomId('t:payment-pin:'+t.paymentMessage+':'+(t.revision||0)).setTitle('ยืนยันการรับเงินจริง').addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId('pin').setLabel('รหัสยืนยันส่วนตัว (3–12 ตัวเลข)').setStyle(TextInputStyle.Short).setMinLength(3).setMaxLength(12).setRequired(true))));return;
    }
    if(action==='adjust'){
      if(!assigned)throw Error('เฉพาะผู้รับงานหรือ Manager');
      if(!['quoted','awaiting'].includes(t.stage))throw Error('แก้จำนวนได้เฉพาะรายการที่ยังไม่ยืนยันชำระเงิน');
      const modal=new ModalBuilder().setCustomId('t:adjust-save:'+(t.revision||0)).setTitle('แก้จำนวนก่อนชำระเงิน').addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId('amount').setLabel('จำนวนใหม่ เช่น 100K, 2M').setStyle(TextInputStyle.Short).setMaxLength(20).setRequired(true)),
        new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId('reason').setLabel('เหตุผลการแก้ยอด').setStyle(TextInputStyle.Paragraph).setMaxLength(300).setRequired(true)),
        new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId('confirm').setLabel('ยังไม่ได้ชำระเงินจริง • พิมพ์ ADJUST').setStyle(TextInputStyle.Short).setMaxLength(10).setRequired(true)));
      await i.showModal(modal);return;
    }
    if(action==='dismiss-transfer'){await responses.dismiss(i);return;}
    if(action==='transfer'){
      if(!assigned||!t.staff)throw Error('ไม่มีสิทธิ์โอนงาน');
      await responses.menu(i,'เลือกแอดมินผู้รับงานต่อ',[new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(new UserSelectMenuBuilder().setCustomId('t:transferTo').setPlaceholder('เลือกแอดมิน')),row(button('dismiss-transfer','ปิด'))]);return;
    }
    await responses.acknowledge(i,[t.panelMessage,t.paymentMessage],action==='transferTo');
    await this.serial.run(ch.id,async()=>{
      t=this.store.ticket(ch.id)!;const live=this.store.config();const fresh=await ch.guild.members.fetch({user:m.id,force:true});const liveRoles=[...fresh.roles.cache.keys()];const currentStaff=canStaff(ch.guild.ownerId,m.id,liveRoles,live);const currentManager=canManage(ch.guild.ownerId,m.id,liveRoles,live);const currentAssigned=currentStaff&&(t.staff===m.id||currentManager);
      if(action==='amount'){
        if(i.user.id!==t.customer&&!currentAssigned)throw Error('ไม่มีสิทธิ์');const key=i.customId.split(':')[2];const rates=this.store.config().rates;const rate=Object.hasOwn(rates,key)?rates[key]:undefined;if(!rate)throw Error('เรทถูกลบแล้ว');
        applyQuote(t,key,rate,parseAmount(i.fields.getTextInputValue('amount')));this.store.save(t);this.store.log('quote',m.id,{id:t.id,total:t.total});
      }else if(action==='adjust-save'){
        if(!currentAssigned)throw Error('เฉพาะผู้รับงานหรือ Manager');
        if(i.customId.split(':')[2]!==String(t.revision||0))throw Error('ยอดถูกแก้ไขแล้ว กรุณาเปิดปุ่มใหม่');
        if(i.fields.getTextInputValue('confirm').trim()!=='ADJUST')throw Error('ต้องยืนยันว่าลูกค้ายังไม่ได้ชำระเงินจริง');
        const waiting=t.stage==='awaiting';
        const change=adjustQuote(t,parseAmount(i.fields.getTextInputValue('amount')),m.id,i.fields.getTextInputValue('reason'));
        this.store.saveLogged(t,'order-adjustment',m.id,{id:t.id,...change});
        // Persist the locked-out old revision first. Stale PIN modals cannot
        // confirm a newly adjusted amount, even if refreshing Discord fails.
        await this.panel(ch,t);
        if(waiting){
          try{await this.payment(ch,t);}catch(e){await this.refreshPayment(ch,t).catch(()=>{});throw e;}
          await this.panel(ch,t);
        }
        await responses.silent(i);return;
      }else if(action==='claim'){if(!currentStaff)throw Error('เฉพาะแอดมิน');claim(t,m.id,m.displayName);this.store.save(t);this.store.log('claim',m.id,t.id);}
      else if(action==='transferTo'){if(!currentAssigned)throw Error('ไม่มีสิทธิ์โอน');const dest=await ch.guild.members.fetch(i.values[0]);if(dest.user.bot||!canStaff(ch.guild.ownerId,dest.id,[...dest.roles.cache.keys()],this.store.config())||!ch.permissionsFor(dest)?.has(PermissionFlagsBits.ViewChannel)||(ch.type===ChannelType.PrivateThread&&!await ch.members.fetch(dest.id).catch(()=>null)))throw Error('ปลายทางไม่ใช่แอดมินที่เข้าห้องได้');const old=t.staff;transfer(t,dest.id,dest.displayName);this.store.save(t);this.store.log('transfer',m.id,{id:t.id,old,next:dest.id});}
      else if(action==='payment'){if(!currentAssigned)throw Error('เฉพาะผู้รับงานหรือ Manager');await this.payment(ch,t);}
      else if(action==='payment-pin'){
        if(!currentAssigned)throw Error('เฉพาะผู้รับงานหรือ Manager');
        if(t.stage!=='awaiting'||!t.paymentMessage||i.customId.split(':')[2]!==t.paymentMessage||i.customId.split(':')[3]!==String(t.revision||0)||i.message?.id!==t.paymentMessage)throw Error('รายการนี้ไม่พร้อมยืนยันยอด');
        this.store.verifyPaymentPin(m.id,i.fields.getTextInputValue('pin'));
        if(markPaid(t,m.id,live.accountingChannel)){this.store.saveLogged(t,'payment',m.id,{ticket:t.id,total:t.total});}
        let refreshFailed=false;
        try{await this.refreshPayment(ch,t);}catch{refreshFailed=true;}
        await this.panel(ch,t);
        await this.account(ch.guild,t);
        if(refreshFailed)await responses.notice(i,'✅ บันทึกยอดชำระแล้ว • ระบบจะลองซ่อนปุ่มอีกครั้งอัตโนมัติ').catch(()=>{});
        else await responses.silent(i);
        return;
      }
      else if(action==='sync'){if(!currentAssigned||t.stage!=='paid')throw Error('ไม่มีสิทธิ์');await this.account(ch.guild,t);if(t.paymentRefreshPending)await this.refreshPayment(ch,t);}
      else if(action==='complete'){if(!currentAssigned)throw Error('ไม่มีสิทธิ์');await this.complete(ch,t);await responses.silent(i);return;}
      else if(action==='cancel'){if(!currentAssigned||['paid','completed','cancelled'].includes(t.stage))throw Error('ยกเลิกไม่ได้');t.stage='cancelled';if(t.paymentMessage)t.paymentRefreshPending=true;this.store.save(t);this.store.log('cancel',m.id,t.id);await this.refreshPayment(ch,t).catch(()=>{});}
      else throw Error('คำสั่งไม่รองรับ');
      await this.panel(ch,t);await responses.silent(i);
    });
  }
}
