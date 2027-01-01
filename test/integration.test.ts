import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Collection, ChannelType, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { Store, blankTicket, claim, applyQuote, markPaid } from '../src/core.ts';
import { TicketService } from '../src/ticket.ts';
import { Control } from '../src/control.ts';
import { Security } from '../src/security.ts';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const paid=()=>{const t=blankTicket('123456789012345678','234567890123456789');claim(t,'345678901234567890','staff');applyQuote(t,'a',{name:'FiveM',satang:1000},50000);t.stage='awaiting';markPaid(t,'345678901234567890','acc');return t;};
test('account log idempotency and completion edits same log with TXT',async()=>{
  const s=new Store(':memory:');const service=new TicketService(s,'.');const t=paid();s.save(t);let sent=0,edited:any;const m={id:'log',edit:async(p:any)=>{edited=p;}};
  const account={type:ChannelType.GuildText,messages:{fetch:async(arg:any)=>typeof arg==='string'?m:new Collection()},send:async()=>{sent++;return m;}};
  const g:any={channels:{fetch:async()=>account},client:{user:{id:'bot'}}};
  await service.account(g,t);await service.account(g,t);assert.equal(sent,1);
  const chat={author:{tag:'Customer',id:'cust'},createdTimestamp:Date.now(),content:'paid',attachments:new Collection(),embeds:[]};
  const ch:any={guild:g,messages:{fetch:async()=>new Collection([['1',chat]])},send:async()=>{}};
  service.panel=async()=>{};await service.complete(ch,t);
  assert.equal(s.ticket(t.id)!.stage,'completed');assert.equal(sent,1);assert.equal(edited.files[0].name,'ticket-'+t.id+'.txt');assert.match(edited.files[0].attachment.toString(),/Customer.*paid/);s.db.close();
});
test('account uncertainty refuses blind duplicate',async()=>{const s=new Store(':memory:');const service=new TicketService(s,'.');const t=paid();t.logPending=true;s.save(t);let sends=0;const g:any={channels:{fetch:async()=>({type:ChannelType.GuildText,messages:{fetch:async()=>new Collection()},send:async()=>{sends++;}})},client:{user:{id:'bot'}}};await assert.rejects(()=>service.account(g,t));assert.equal(sends,0);s.db.close();});
test('Control Center and ticket panels serialize Discord components',()=>{const s=new Store(':memory:');const c=s.config();c.rates.x={name:'Server A',satang:1000};const control=new Control(s,new Security(s),'.');const p=control.panel(c);assert.equal(p.components.length,2);for(const page of ['home','shop','rate','sales','report','security','raid','server','messages','tools','admin','pin','system','operations','adminAbuse','incidents','health','permissions','serverSales','staffSales','history','unclaimed','recovery','botStatus','database','autoBackup','errors','automation']){const view=control.panel(c,page);assert.ok(view.components.length<=5);view.components.forEach(x=>x.toJSON());view.embeds.forEach(e=>e.toJSON());}const service=new TicketService(s,'.');const t=blankTicket('1','2');service.components(t,c).forEach(x=>x.toJSON());s.db.close();});
test('detect only private category and one owner, fail closed for ambiguity',async()=>{const s=new Store(':memory:');const c=s.config();c.ticketCategories=['cat'];c.ticketBotId='tt';c.staffRoles=['staff'];s.set('config',c);const service=new TicketService(s,'.');const user=(id:string)=>({id,user:{bot:false},roles:{cache:new Collection()}});const guild:any={id:'g',ownerId:'owner',members:{fetch:async(id:string)=>user(id)}};const perm=(id:string)=>({id,type:1,allow:{has:()=>true}});const ch:any={type:ChannelType.GuildText,parentId:'cat',guild,permissionOverwrites:{cache:new Collection<string,any>([['g',{deny:{has:()=>true},type:0}],['u',perm('u')]])}};assert.equal(service.candidate(ch,c),true);assert.equal(await service.infer(ch,c),'u');ch.permissionOverwrites.cache.set('v',perm('v'));assert.equal(await service.infer(ch,c),null);ch.parentId='other';assert.equal(service.candidate(ch,c),false);s.db.close();});
test('lockdown preserves pre-existing permission and restores after lock',async()=>{const s=new Store(':memory:');const c=s.config();c.lockdownChannels=['channel','already'];s.set('config',c);const sec=new Security(s);let deny=false,edits=0;const mk=(always:boolean)=>({type:ChannelType.GuildText,parentId:null,permissionOverwrites:{cache:{get:()=>({allow:{has:()=>false},deny:{has:()=>always||deny}})},edit:async(_id:string,p:any)=>{edits++;deny=p.SendMessages===false;}}});
  const g:any={id:'g',channels:{fetch:async(id:string)=>mk(id==='already')}};await sec.lock(g);assert.equal(deny,true);assert.equal(edits,1);assert.equal(await sec.unlock(g),0);assert.equal(deny,false);assert.equal(edits,2);s.db.close();});

test('payment confirmation rejects customers, stale cards and old button; valid PIN accounts exactly once',async()=>{
  const s=new Store(':memory:');const c=s.config();c.staffRoles=['staff'];c.accountingChannel='acc';s.set('config',c);
  const svc=new TicketService(s,'.');const t=blankTicket('ticket','customer');claim(t,'admin','Admin');applyQuote(t,'a',{name:'FiveM',satang:12000},100);t.stage='awaiting';t.paymentMessage='p1';s.save(t);s.setPaymentPin('admin','785');
  let accounts=0,panels=0,deletions=0,updates=0;
  svc.account=async()=>{accounts++;return {} as any;};svc.panel=async()=>{panels++;};svc.refreshPayment=async()=>{};
  const guild={ownerId:'owner',members:{fetch:async({user}:any)=>({id:user,displayName:user,roles:{cache:new Collection(user==='admin'?[['staff',{}]]:[])}})}};
  const ch={id:'ticket',type:ChannelType.GuildText,guild};
  function interaction(user:string,customId:string,pin='785',message='p1'){return {user:{id:user},customId,message:{id:message},channel:ch,fields:{getTextInputValue:()=>pin},deferReply:async()=>{},deferUpdate:async()=>{updates++;},deleteReply:async()=>{deletions++;},showModal:async(m:any)=>{const modal=m.toJSON();assert.equal(modal.components[0].components[0].min_length,3);assert.equal(modal.components[0].components[0].max_length,12);}};}
  await assert.rejects(()=>svc.interact(interaction('customer','t:confirm-payment')),/เฉพาะ/);
  await assert.rejects(()=>svc.interact(interaction('admin','t:paid')),/payment/);
  await assert.rejects(()=>svc.interact(interaction('admin','t:payment-pin:stale:1')),/ไม่พร้อม/);
  await assert.rejects(()=>svc.interact(interaction('customer','t:payment-pin:p1:1')),/เฉพาะ/);
  await assert.rejects(()=>svc.interact(interaction('admin','t:payment-pin:p1:1','111111')),/ไม่ถูกต้อง/);
  assert.equal(s.ticket('ticket')!.stage,'awaiting');
  assert.ok(!JSON.stringify(svc.components(t,c)).includes('t:paid'));
  assert.match(JSON.stringify(svc.paymentComponents(t)),/t:confirm-payment/);
  await svc.interact(interaction('admin','t:confirm-payment'));
  await svc.interact(interaction('admin','t:payment-pin:p1:1'));
  await assert.rejects(()=>svc.interact(interaction('admin','t:payment-pin:p1:1')),/ไม่พร้อม/);
  assert.equal(s.ticket('ticket')!.stage,'paid');assert.equal(accounts,1);assert.equal(panels,1);assert.equal(deletions,0);assert.equal(updates,5);
  assert.deepEqual(s.report(0,Date.now()+1),{count:1,total:1200});
  assert.deepEqual(s.db.prepare('SELECT event, actor, detail FROM logs').all().map(r=>[r.event,r.actor,JSON.parse(String(r.detail))]),[['payment','admin',{ticket:'ticket',total:1200}]]);
  s.db.close();
});
test('control navigation and save edits a single dashboard; security groups do not change unrelated rules',async()=>{
  const s=new Store(':memory:');const c=s.config();c.settingsChannel='settings';c.managerRoles=['manager'];s.set('config',c);s.set('controlMessage','panel');
  const control=new Control(s,new Security(s),'.');let edits=0,deletes=0,updates=0,notices=0;let last:any;
  const panel={author:{id:'bot'},edit:async(p:any)=>{edits++;last=p;}};
  const guild={ownerId:'owner',roles:{everyone:{}},client:{user:{id:'bot'}},members:{fetch:async({user}:any)=>({id:user,roles:{cache:new Collection([['manager',{}]])}})},channels:{fetch:async()=>({type:ChannelType.GuildText,permissionsFor:()=>({has:()=>false}),messages:{fetch:async()=>panel}})}};
  const i=(customId:string,values:string[]=[])=>({guild,user:{id:'manager'},channelId:'settings',customId,values,message:{id:'panel'},deferReply:async()=>{throw Error('unexpected private reply');},deferUpdate:async()=>{updates++;},followUp:async()=>{notices++;return {id:'success'};},webhook:{deleteMessage:async()=>{}},deleteReply:async()=>{deletes++;}});
  await control.interact(i('c:nav:raid'));assert.equal(s.get('controlPage',''),'raid');assert.match(last.embeds[0].data.title,/Raid/);
  await control.interact(i('c:rules:raid',['raid']));assert.equal(s.config().enabled.lockdown,false);assert.equal(s.config().enabled.nuke,true);
  await control.interact(i('c:nav:report'));assert.equal(edits,3);assert.equal(updates,3);assert.equal(deletes,0);assert.equal(notices,1);
  s.db.close();
});

test('payment card uses right side section button and reuses the same message',async()=>{
  const d=mkdtempSync(join(tmpdir(),'nutguard-payment-'));const s=new Store(':memory:');try{
    writeFileSync(join(d,'payment-image'),Buffer.from([137,80,78,71,13,10,26,10]));
    const c=s.config();c.paymentImage='png';s.set('config',c);
    const t=blankTicket('ticket','customer');claim(t,'admin','Admin');applyQuote(t,'a',{name:'FiveM',satang:12000},100);s.save(t);
    const svc=new TicketService(s,d);const m:any={id:'p1',author:{id:'bot'},attachments:new Collection([['file',{name:'payment.png'}]]),embeds:[],flags:{has:(flag:number)=>flag===MessageFlags.IsComponentsV2},components:[],edit:async(p:any)=>{m.components=p.components;last=p;edits++;}};
    let sends=0,edits=0,last:any;
    const ch:any={client:{user:{id:'bot'}},messages:{fetch:async(arg:any)=>typeof arg==='string'?m:new Collection()},send:async(p:any)=>{sends++;last=p;m.components=p.components;return m;}};
    await svc.payment(ch,t);assert.equal(sends,1);assert.equal(t.paymentMessage,'p1');assert.equal(last.flags,MessageFlags.IsComponentsV2);
    const card=last.components[0].toJSON();assert.equal(card.components[1].type,12);assert.equal(card.components[2].type,9);assert.equal(card.components[2].accessory.custom_id,'t:confirm-payment');
    await svc.payment(ch,t);assert.equal(sends,1);assert.equal(edits,1);assert.equal(svc.isPaymentCard(ch,t,m),true);
    t.stage='paid';await svc.refreshPayment(ch,t);assert.equal(last.components[0].toJSON().components[2].type,10);assert.doesNotMatch(JSON.stringify(last.components),/t:confirm-payment/);assert.equal(svc.isPaymentCard(ch,t,m),true);
  }finally{s.db.close();rmSync(d,{recursive:true,force:true});}
});

test('quote, claim and transfer refresh the same ticket; only the temporary picker is deleted',async()=>{
  const s=new Store(':memory:');try{
    const c=s.config();c.staffRoles=['staff'];c.rates.a={name:'FiveM',satang:12000};s.set('config',c);
    const t=blankTicket('ticket-clean','customer');t.panelMessage='summary';s.save(t);
    const svc=new TicketService(s,'.');let panels=0,publicUpdates=0,privateUpdates=0,pickerReplies=0,pickerDeletes=0;
    svc.panel=async()=>{panels++;};
    const member=(id:string)=>({id,user:{bot:false},displayName:id,roles:{cache:new Collection(id==='customer'?[]:[['staff',{}]])}});
    const guild={ownerId:'owner',members:{fetch:async(arg:any)=>member(typeof arg==='string'?arg:arg.user)}};
    const ch={id:t.id,type:ChannelType.GuildText,guild,permissionsFor:()=>({has:()=>true})};
    const interaction=(id:string,customId:string,ephemeral=false)=>({user:{id},customId,channel:ch,message:{id:ephemeral?'picker':'summary',flags:{has:(flag:number)=>ephemeral&&flag===MessageFlags.Ephemeral}},fields:{getTextInputValue:()=> '100K'},values:['next'],deferReply:async()=>{throw Error('unexpected private acknowledgement');},deferUpdate:async()=>{if(ephemeral)privateUpdates++;else publicUpdates++;},reply:async(p:any)=>{assert.equal(p.flags,MessageFlags.Ephemeral);pickerReplies++;},deleteReply:async()=>{assert.equal(ephemeral,true);pickerDeletes++;}});
    await svc.interact(interaction('customer','t:amount:a'));await svc.interact(interaction('admin','t:claim'));
    await svc.interact(interaction('admin','t:transfer'));await svc.interact(interaction('admin','t:transferTo',true));
    assert.equal(s.ticket(t.id)?.total,1200);assert.equal(s.ticket(t.id)?.staff,'next');
    assert.deepEqual([panels,publicUpdates,privateUpdates,pickerReplies,pickerDeletes],[3,2,1,1,1]);
  }finally{s.db.close();}
});

test('paid and completed summaries move to the bottom exactly once; old summary removed, customer chat retained',async()=>{
  const s=new Store(':memory:');try{
    const c=s.config();const t=blankTicket('123456789012345678','customer');
    claim(t,'staff','Staff');applyQuote(t,'a',{name:'FiveM',satang:10000},1000);t.stage='awaiting';s.save(t);
    const svc=new TicketService(s,'.'),messages=new Collection<string,any>();let sends=0;
    function make(id:string,author:string,p:any){
      const m:any={id,author:{id:author},embeds:p.embeds.map((e:any)=>e.toJSON()),components:p.components,edit:async(q:any)=>{m.embeds=q.embeds.map((e:any)=>e.toJSON());m.components=q.components;m.content=q.content;},delete:async()=>{messages.delete(id);}};
      messages.set(id,m);return m;
    }
    const ch:any={client:{user:{id:'bot'}},messages:{fetch:async(arg:any)=>{if(typeof arg!=='string')return messages;const m=messages.get(arg);if(!m)throw Object.assign(Error('gone'),{code:10008});return m;}},send:async(p:any)=>make('panel'+(++sends),'bot',p)};
    await svc.panel(ch,t);const oldest=t.panelMessage;
    make('customer1','customer',{embeds:[],components:[]});
    markPaid(t,'staff','account');s.save(t);
    await svc.panel(ch,t);assert.deepEqual([...messages.keys()],['customer1','panel2']);assert.notEqual(t.panelMessage,oldest);
    assert.equal(messages.last().embeds[0].title,'Srisrawat Bot • ชำระแล้ว รอส่งเงิน');assert.equal(t.panelMovePending,undefined);assert.equal(t.stalePanels,undefined);
    await svc.panel(ch,t);assert.equal(sends,2);
    make('customer2','customer',{embeds:[],components:[]});
    t.stage='completed';t.panelMovePending='completed';s.save(t);
    await svc.panel(ch,t);assert.deepEqual([...messages.keys()],['customer1','customer2','panel3']);assert.match(messages.last().embeds[0].title,/เสร็จสิ้น/);assert.equal(messages.last().components.length,0);
    await svc.panel(ch,t);assert.equal(sends,3);assert.equal(s.ticket(t.id)?.panelMessage,'panel3');
  }finally{s.db.close();}
});

test('uncertain send of moved summary is reconciled; stale buttons cannot initiate another action',async()=>{
  const s=new Store(':memory:');try{
    const t=blankTicket('123456789012345678','customer');claim(t,'staff','Staff');applyQuote(t,'a',{name:'FiveM',satang:10000},1000);t.stage='awaiting';s.save(t);
    const c=s.config();c.staffRoles=['staff'];s.set('config',c);
    const svc=new TicketService(s,'.'),messages=new Collection<string,any>();let sends=0;
    const ch:any={id:t.id,type:ChannelType.GuildText,guild:{ownerId:'owner',members:{fetch:async({user}:any)=>({id:user,roles:{cache:new Collection([['staff',{}]])}})}},client:{user:{id:'bot'}},messages:{fetch:async(arg:any)=>{if(typeof arg!=='string')return messages;const m=messages.get(arg);if(!m)throw Object.assign(Error('gone'),{code:10008});return m;}},send:async(p:any)=>{
      const id='panel'+(++sends),m={id,author:{id:'bot'},embeds:p.embeds.map((e:any)=>e.toJSON()),edit:async()=>{},delete:async()=>{messages.delete(id);}};messages.set(id,m);if(sends===2)throw Error('network uncertain');return m;
    }};
    await svc.panel(ch,t);markPaid(t,'staff','account');s.save(t);
    await assert.rejects(()=>svc.panel(ch,t),/network/);
    const recovered=s.ticket(t.id)!;assert.equal(recovered.panelMovePending,'paid');
    await svc.panel(ch,recovered);assert.equal(sends,2);assert.equal(recovered.panelMessage,'panel2');assert.deepEqual([...messages.keys()],['panel2']);
    await assert.rejects(()=>svc.interact({channel:ch,user:{id:'staff'},customId:'t:transfer',message:{id:'panel1'}}),/การ์ดสรุปรายการล่าสุด/);
  }finally{s.db.close();}
});

test('new sales panel removes only marked shortcuts, keeps reports, and packs buttons to the Discord limit',()=>{
  const s=new Store(':memory:');try{
    const control=new Control(s,new Security(s),'.'),c=s.config();
    const home=control.panel(c,'home'),sales=control.panel(c,'sales'),report=control.panel(c,'report'),ops=control.panel(c,'operations');
    const ids=(p:any)=>p.components.flatMap((r:any)=>r.toJSON().components.map((b:any)=>b.custom_id));
    assert.equal(home.components[0].toJSON().components.length,5);
    assert.equal(sales.components[0].toJSON().components.length,5);
    for(const id of ['c:nav:serverSales','c:nav:staffSales','c:nav:automation'])assert.ok(!ids(sales).includes(id));
    assert.ok(ids(report).includes('c:nav:serverSales'));assert.ok(ids(report).includes('c:nav:staffSales'));assert.ok(ids(ops).includes('c:nav:automation'));
    for(const view of [home,sales,report,ops]){assert.match(view.embeds[0].data.title||'',/^Srisrawat Bot/);for(const r of view.components)assert.ok(r.toJSON().components.length<=5);}
  }finally{s.db.close();}
});

test('renamed accounting markers reconcile legacy records without posting duplicates',async()=>{
  const s=new Store(':memory:');try{
    const svc=new TicketService(s,'.'),t=paid();s.save(t);let sends=0;
    const existing={id:'old-log',author:{id:'bot'},embeds:[{footer:{text:'NutGuard account '+t.id}}],createdTimestamp:Date.now()};
    const g:any={client:{user:{id:'bot'}},channels:{fetch:async()=>({type:ChannelType.GuildText,messages:{fetch:async()=>new Collection([['old-log',existing]])},send:async()=>{sends++;}})}};
    await svc.account(g,t);assert.equal(sends,0);assert.equal(s.ticket(t.id)?.accountMessage,'old-log');
  }finally{s.db.close();}
});
