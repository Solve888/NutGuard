import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Collection, ChannelType, MessageFlags } from 'discord.js';
import { Store, blankTicket, claim, applyQuote, ticketPrefixes } from '../src/core.ts';
import { TicketService } from '../src/ticket.ts';
import { Operations } from '../src/operations.ts';

test('sales-only allowlist blocks unrelated create/message/recovery/bind paths and retains existing records',async()=>{
  const s=new Store(':memory:');
  try{
    const c=s.config();c.ticketBotId='kanopi';c.ticketCategories=['sales-cat'];c.ticketSalesPrefixes=ticketPrefixes('BUY-\norder-,buy-');s.set('config',c);
    assert.deepEqual(c.ticketSalesPrefixes,['buy-','order-']);
    const svc=new TicketService(s,'.');let panels=0,fetches=0,inferences=0;
    svc.panel=async()=>{panels++;};svc.infer=async()=>{inferences++;return 'customer';};
    const mk=(id:string,name:string,parentId:string,thread=false):any=>({id,name,type:thread?ChannelType.PrivateThread:ChannelType.GuildText,parentId,parent:{parentId},ownerId:'kanopi',guild:{id:'g'},permissionOverwrites:{cache:{get:()=>({deny:{has:()=>true}})}},messages:{fetch:async()=>{fetches++;return new Collection([['opener',{author:{id:'kanopi',bot:true}}]]);}}});
    const other=mk('support','support-customer','sales-cat'),wrongCat=mk('noncat','buy-customer','other-cat'),sales=mk('sale','buy-customer','sales-cat'),thread=mk('thread','order-customer','sales-cat',true),otherThread=mk('othert','report-customer','sales-cat',true);
    await svc.detect(other);await svc.detect(other,true);await svc.detect(wrongCat,true);await svc.detect(otherThread,true);
    assert.equal(panels,0);assert.equal(fetches,0);assert.equal(inferences,0);assert.equal(s.all().length,0);
    await assert.rejects(()=>svc.bind(other,'customer','manager'),/ไม่ใช่ Ticket ซื้อขาย/);
    await svc.detect(sales);await svc.detect(thread,true);
    assert.equal(panels,2);assert.equal(inferences,2);assert.equal(s.all().length,2);
    const channels=new Collection([[other.id,other],[wrongCat.id,wrongCat],[otherThread.id,otherThread]]);
    const g:any={channels:{cache:channels,fetch:async()=>channels,fetchActiveThreads:async()=>({threads:new Collection()})}};
    const r=await new Operations(s,'.').recover(g,svc,true);assert.equal(r.checked,0);assert.equal(s.all().length,2);
    // A previously registered order will not be erased if filters change.
    const t=s.ticket(sales.id)!;c.ticketSalesPrefixes=['new-prefix-'];s.set('config',c);assert.deepEqual(s.ticket(sales.id),t);
    c.ticketSalesPrefixes=[];s.set('config',c);
    await svc.detect(mk('new','any-name','sales-cat'),true);
    assert.equal(s.all().length,3);
  }finally{s.db.close();}
});

test('correct PIN removes the V2 payment button using the existing gallery; failed edit is retried without double payment',async()=>{
  const s=new Store(':memory:');
  try{
    const c=s.config();c.staffRoles=['staff'];c.accountingChannel='acc';c.ticketBotId='kanopi';c.ticketCategories=['cat'];s.set('config',c);
    const svc=new TicketService(s,'.');
    const t=blankTicket('ticket','customer');claim(t,'admin','Admin');applyQuote(t,'a',{name:'FiveM',satang:12000},100);t.stage='awaiting';t.paymentMessage='payment';t.panelMessage='panel';s.save(t);s.setPaymentPin('admin','785');
    const image='https://cdn.discordapp.com/attachments/1/2/payment.png';
    let fail=true,edits=0,accounts=0,notices=0;
    const card:any={id:'payment',author:{id:'bot'},attachments:new Collection(),embeds:[],flags:{has:(flag:number)=>flag===MessageFlags.IsComponentsV2},components:svc.paymentComponents(t,image),
      edit:async(p:any)=>{edits++;assert.equal('content' in p,false);assert.equal('embeds' in p,false);assert.equal('flags' in p,false);if(fail)throw Error('network unavailable');card.components=p.components;}};
    const guild:any={id:'g',ownerId:'owner',members:{fetch:async({user}:any)=>({id:user,roles:{cache:new Collection([['staff',{}]])}})}};
    const ch:any={id:t.id,name:'buy-customer',type:ChannelType.GuildText,parentId:'cat',guild,client:{user:{id:'bot'}},permissionOverwrites:{cache:{get:()=>({deny:{has:()=>true}})}},messages:{fetch:async()=>card}};
    guild.channels={cache:new Collection([[ch.id,ch]])};
    svc.panel=async(_ch,current)=>{delete current.panelMovePending;s.save(current);};
    svc.account=async(_g,current)=>{accounts++;current.accountMessage='account';s.save(current);return {} as any;};
    const i=(pin:string)=>({user:{id:'admin'},customId:'t:payment-pin:payment:1',channel:ch,message:card,fields:{getTextInputValue:()=>pin},deferUpdate:async()=>{},followUp:async()=>{notices++;return {id:'notice'};},webhook:{deleteMessage:async()=>{}}});
    await assert.rejects(()=>svc.interact(i('111')),/ไม่ถูกต้อง/);
    assert.equal(edits,0);assert.equal(s.ticket(t.id)?.stage,'awaiting');assert.match(JSON.stringify(card.components),/t:confirm-payment/);
    await svc.interact(i('785'));
    assert.equal(s.ticket(t.id)?.stage,'paid');assert.equal(s.ticket(t.id)?.paymentRefreshPending,true);assert.equal(accounts,1);assert.equal(notices,1);
    await assert.rejects(()=>svc.interact(i('785')),/ไม่พร้อม/);
    fail=false;
    const repaired=await new Operations(s,'.').recover(guild,svc,false);assert.deepEqual(repaired,{checked:1,failed:0});
    assert.equal(edits,2);assert.doesNotMatch(JSON.stringify(card.components),/t:confirm-payment/);assert.match(JSON.stringify(card.components),/ยืนยันการรับเงินจริงแล้ว/);
    assert.equal(card.components[0].toJSON().components[1].items[0].media.url,image);
    assert.equal(s.ticket(t.id)?.paymentRefreshPending,undefined);assert.equal(accounts,1);
    assert.deepEqual(s.report(0,Date.now()+1),{count:1,total:1200});
    assert.equal(s.db.prepare("SELECT COUNT(*) n FROM logs WHERE event='payment'").get()?.n,1);
    const second=await new Operations(s,'.').recover(guild,svc,false);assert.equal(second.checked,0);
  }finally{s.db.close();}
});

test('paid payment cards with missing or invalid media still lose their button; missing message is reconciled',async()=>{
  const s=new Store(':memory:');try{
    const svc=new TicketService(s,'.');const t=blankTicket('ticket','customer');t.stage='paid';t.total=1000;t.paymentMessage='p';s.save(t);
    let edits=0;let last:any;
    const m:any={author:{id:'bot'},flags:{has:()=>true},attachments:new Collection(),embeds:[],components:svc.paymentComponents({...t,stage:'awaiting'},'https://example.com/expired.png'),
      edit:async(p:any)=>{edits++;const json=p.components[0].toJSON();if(json.components.some((x:any)=>x.type===12))throw Object.assign(Error('invalid media'),{code:50035});last=json;}};
    const ch:any={client:{user:{id:'bot'}},messages:{fetch:async()=>m}};
    await svc.refreshPayment(ch,t);assert.equal(edits,2);assert.doesNotMatch(JSON.stringify(last),/t:confirm-payment/);
    m.components=[];await svc.refreshPayment(ch,t);assert.equal(edits,3);
    ch.messages.fetch=async()=>{throw Object.assign(Error('deleted'),{code:10008});};
    await svc.refreshPayment(ch,t);assert.equal(s.ticket(t.id)?.paymentRefreshPending,undefined);
  }finally{s.db.close();}
});
