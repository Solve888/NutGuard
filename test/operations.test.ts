import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Collection, ChannelType, AuditLogEvent, PermissionFlagsBits } from 'discord.js';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync, existsSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Store, blankTicket, applyQuote, adjustQuote, claim, markPaid, transfer, defaults } from '../src/core.ts';
import { Operations, thaiDay, periodStart, paidTickets, breakdown, salesCSV, orderEvents, recentIncidents, recentErrors, permissionCheck } from '../src/operations.ts';
import { TicketService } from '../src/ticket.ts';
import { Security } from '../src/security.ts';
import { Control } from '../src/control.ts';

const now=Date.parse('2027-01-01T17:06:00Z'); // 00:06 in Thailand on Jan 2.
function paidOrder(id:string,at=now-3600000){
  const t=blankTicket(id,'customer');claim(t,'staff1','Staff one');applyQuote(t,'shark',{name:'=FORMULA()',satang:12000},100);
  t.stage='awaiting';markPaid(t,'manager','acc',at);return t;
}
test('legacy config loads all selected features without changing old settings',()=>{
  const s=new Store(':memory:');const {advanced,...old}=defaults();old.rates.ab={name:'A',satang:12000};s.set('config',old);
  const c=s.config();assert.equal(c.rates.ab.satang,12000);assert.equal(c.advanced.dailySummary,true);assert.equal(c.advanced.backupDays,7);
  assert.equal(c.advanced.adminActions,4);assert.equal(c.enabled.raid,true);s.db.close();
});
test('order correction keeps locked rate, records before/after, and rejects post-payment edits',()=>{
  const s=new Store(':memory:');const t=blankTicket('order','customer');claim(t,'staff','Staff');
  applyQuote(t,'a',{name:'Shark',satang:12000},100);t.stage='awaiting';const rev=t.revision!;
  const diff=adjustQuote(t,250,'staff','ลูกค้าขอเพิ่มจำนวน',now);
  assert.equal(t.total,3000);assert.equal(t.rate,12000);assert.equal(t.stage,'quoted');assert.equal(t.revision,rev+1);
  s.saveLogged(t,'order-adjustment','staff',{id:t.id,...diff});assert.equal(orderEvents(s,t.id).length,1);
  assert.deepEqual(JSON.parse(String(orderEvents(s,t.id)[0].detail)).before,{amountMilli:100,total:1200,stage:'awaiting',rate:12000});
  t.stage='awaiting';markPaid(t,'staff','account',now);
  assert.throws(()=>adjustQuote(t,500,'staff','later'),/ยังไม่ยืนยัน/);
  assert.equal(t.total,3000);s.db.close();
});
test('staff sales attribution uses paid snapshot; CSV escapes formula and Discord IDs; Thailand date boundaries',()=>{
  const s=new Store(':memory:');const t=paidOrder('123456789012345678');
  transfer(t,'staff2','Staff two');s.save(t);const unpaid=blankTicket('unpaid','customer');s.save(unpaid);
  assert.equal(thaiDay(now).key,'2027-01-02');assert.equal(periodStart('today',now),Date.parse('2027-01-01T17:00:00Z'));
  const data=paidTickets(s,thaiDay(now).start-86400000,thaiDay(now).start);assert.equal(data.length,1);
  assert.equal(breakdown(data,'staff')[0].id,'staff1');assert.equal(breakdown(data,'server')[0].total,1200);
  const csv=salesCSV(data).toString();assert.ok(csv.startsWith('\ufeff'));assert.ok(csv.includes("'=FORMULA()"));assert.ok(csv.includes("'123456789012345678"));assert.ok(csv.includes('"12.00"'));
  s.db.close();
});
test('daily report uses yesterday in Thai time, is idempotent across restart and preserves paid history',async()=>{
  const s=new Store(':memory:');const c=s.config();c.accountingChannel='acc';s.set('config',c);s.save(paidOrder('order'));
  const messages=new Collection<string,any>();let sends=0;
  const ch:any={id:'acc',type:ChannelType.GuildText,permissionsFor:()=>({has:()=>false}),messages:{fetch:async()=>messages},send:async(p:any)=>{sends++;const m={id:'d'+sends,author:{id:'bot'},embeds:p.embeds.map((e:any)=>e.toJSON()),createdTimestamp:now};messages.set(m.id,m);return m;}};
  const g:any={roles:{everyone:{}},client:{user:{id:'bot'}},channels:{fetch:async()=>ch}};
  await new Operations(s,'.').dailySummary(g,now-2*60000);assert.equal(sends,0);
  await new Operations(s,'.').dailySummary(g,now);await new Operations(s,'.').dailySummary(g,now+60000);
  assert.equal(sends,1);assert.equal(messages.first().embeds[0].footer.text,'Srisrawat Bot daily 2027-01-01');assert.match(messages.first().embeds[0].fields[0].value,/12/);
  assert.equal(s.report(0,now).total,1200);
  s.db.close();
});
test('daily report reconciles uncertain Discord send without duplicate',async()=>{
  const s=new Store(':memory:');const c=s.config();c.accountingChannel='acc';s.set('config',c);
  const messages=new Collection<string,any>();let sends=0;
  const ch:any={id:'acc',type:ChannelType.GuildText,permissionsFor:()=>({has:()=>false}),messages:{fetch:async()=>messages},send:async(p:any)=>{sends++;messages.set('id',{id:'id',author:{id:'bot'},embeds:p.embeds.map((e:any)=>e.toJSON()),createdTimestamp:now});throw Error('connection lost after send');}};
  const g:any={roles:{everyone:{}},client:{user:{id:'bot'}},channels:{fetch:async()=>ch}};
  await assert.rejects(()=>new Operations(s,'.').dailySummary(g,now));await new Operations(s,'.').dailySummary(g,now+60000);
  assert.equal(sends,1);assert.equal(s.get<any>('opsDaily',{}).message,'id');s.db.close();
});
test('automatic SQLite backup is consistent, private and rotates only owned snapshots',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'nutguard-ops-'));const s=new Store(join(dir,'nutguard.sqlite'));
  try{
    const c=s.config();c.advanced.backupDays=2;s.set('config',c);s.save(paidOrder('order'));writeFileSync(join(dir,'payment-image'),'sample');
    const ops=new Operations(s,dir);const root=join(dir,'auto-backups');
    await ops.backup(now);const first=join(root,'2027-01-02','nutguard.sqlite');assert.ok(existsSync(first));assert.equal(statSync(first).mode&0o777,0o600);
    const db=new DatabaseSync(first,{readOnly:true});assert.equal(Number(db.prepare('SELECT COUNT(*) n FROM tickets').get()?.n),1);db.close();
    assert.ok(existsSync(join(root,'2027-01-02','payment-image')));
    await ops.backup(now+86400000);await ops.backup(now+2*86400000);assert.equal(existsSync(first),false);assert.ok(existsSync(join(root,'2027-01-04','nutguard.sqlite')));
    assert.ok(existsSync(join(dir,'nutguard.sqlite')));assert.equal(ops.databaseHealth().ok,true);
  }finally{s.db.close();rmSync(dir,{recursive:true,force:true});}
});
test('unclaimed alert is one message, clears on claim, and ignores closed ticket',async()=>{
  const s=new Store(':memory:');const c=s.config();c.settingsChannel='settings';c.advanced.unclaimedMinutes=10;s.set('config',c);
  const t=blankTicket('ticket','customer');t.created=now-20*60000;s.save(t);
  const closed=blankTicket('closed','customer');closed.created=t.created;closed.closedAt=now;s.save(closed);
  const svc=new TicketService(s,'.');svc.candidate=()=>true;
  const cache=new Collection<string,any>([['ticket',{id:'ticket',type:ChannelType.GuildText}],['closed',{id:'closed',type:ChannelType.GuildText}]]);
  let sends=0,edits=0,last:any;
  const m={id:'alert',author:{id:'bot'},edit:async(p:any)=>{edits++;last=p;}};
  const ch={id:'settings',type:ChannelType.GuildText,permissionsFor:()=>({has:()=>false}),messages:{fetch:async()=>m},send:async(p:any)=>{sends++;last=p;return m;}};
  const g:any={roles:{everyone:{}},client:{user:{id:'bot'}},channels:{cache,fetch:async()=>ch}};
  const ops=new Operations(s,'.');await ops.unclaimed(g,svc,now);await ops.unclaimed(g,svc,now+1000);assert.equal(sends,1);
  assert.match(last.embeds[0].data.description,/<#ticket>/);assert.doesNotMatch(last.embeds[0].data.description,/<#closed>/);
  claim(t,'admin','Admin');s.save(t);await ops.unclaimed(g,svc,now+2000);assert.equal(sends,1);assert.equal(edits,1);assert.match(last.embeds[0].data.description,/ไม่มี Ticket/);s.db.close();
});
test('incident reporting combines messages but keeps each original event in SQLite',async()=>{
  const s=new Store(':memory:');const c=s.config();c.securityChannel='sec';s.set('config',c);
  let sends=0,edits=0;let last:any;const m={id:'incident',author:{id:'bot'},edit:async(p:any)=>{edits++;last=p;}};
  const g:any={id:'g',roles:{everyone:{}},client:{user:{id:'bot'}},channels:{fetch:async()=>({id:'sec',type:ChannelType.GuildText,permissionsFor:()=>({has:()=>false}),messages:{fetch:async()=>m},send:async(p:any)=>{sends++;last=p;return m;}})}};
  const sec=new Security(s);await sec.log(g,'massBan-observed','staff','one');await sec.log(g,'roleUpdate-observed','staff','two');
  assert.equal(sends,1);assert.equal(edits,1);assert.match(last.embeds[0].data.description,/one/);assert.match(last.embeds[0].data.description,/two/);assert.equal(recentIncidents(s).length,2);s.db.close();
});
test('anti-admin abuse detects distinct actions only; does not punish owner or trusted users',async()=>{
  const s=new Store(':memory:');const c=s.config();c.staffRoles=['staff'];c.advanced.adminActions=2;c.whitelist=['trusted'];s.set('config',c);
  const member=(id:string)=>({id,user:{bot:false},roles:{cache:new Collection([['staff',{}]])},permissions:{bitfield:PermissionFlagsBits.ManageRoles}});
  const g:any={ownerId:'owner',client:{user:{id:'bot'}},members:{fetch:async(id:string)=>member(id)}};
  const sec=new Security(s);const event=(id:string)=>({id,action:AuditLogEvent.RoleDelete,targetId:'role'} as any);
  await sec.adminAbuse(event('event1'),g,c,'staff1');await sec.adminAbuse(event('event1'),g,c,'staff1');assert.equal(recentIncidents(s).length,0);
  await sec.adminAbuse(event('event2'),g,c,'staff1');assert.equal(recentIncidents(s).length,1);
  await sec.adminAbuse(event('event3'),g,c,'owner');await sec.adminAbuse(event('event4'),g,c,'trusted');assert.equal(recentIncidents(s).length,1);s.db.close();
});
test('emergency lockdown requires explicit manual operation, excludes private operations and ticket categories',async()=>{
  const s=new Store(':memory:');const c=s.config();c.enabled.lockdown=false;c.settingsChannel='settings';c.accountingChannel='acc';c.securityChannel='sec';c.lockdownChannels=['settings','acc','sec','ticket','general'];c.ticketCategories=['ticketcat'];s.set('config',c);
  const sec=new Security(s);const changes:string[]=[];let deny=false;
  const g:any={id:'g',channels:{fetch:async(id:string)=>({type:ChannelType.GuildText,parentId:id==='ticket'?'ticketcat':null,permissionOverwrites:{cache:{get:()=>({allow:{has:()=>false},deny:{has:()=>deny}})},edit:async(_id:string,p:any)=>{changes.push(id);deny=p.SendMessages===false;}}})}};
  assert.equal(await sec.lock(g),0);assert.equal(await sec.lock(g,true),1);assert.deepEqual(changes,['general']);assert.equal(await sec.unlock(g),0);assert.deepEqual(changes,['general','general']);s.db.close();
});
test('permission checker identifies missing permissions, health and error monitor reveal no secret error details',async()=>{
  const s=new Store(':memory:');const c=s.config();c.settingsChannel='settings';c.accountingChannel='acc';c.securityChannel='sec';c.ticketCategories=['cat'];c.ticketBotId='kanopi';s.set('config',c);
  const everyone={},me={permissions:{has:(p:bigint)=>p!==PermissionFlagsBits.ViewAuditLog},roles:{highest:{comparePositionTo:()=>1}}};
  const channels=new Collection<string,any>(['settings','acc','sec'].map(id=>[id,{id,type:ChannelType.GuildText,permissionsFor:(m:any)=>({has:(p:bigint)=>m!==everyone&&p!==PermissionFlagsBits.AttachFiles})}]));
  channels.set('cat',{type:ChannelType.GuildCategory});
  const g:any={roles:{everyone,fetch:async()=>new Collection()},members:{fetchMe:async()=>me,fetch:async()=>({user:{bot:true}})},channels:{fetch:async()=>channels},client:{ws:{ping:40}}};
  const h=await permissionCheck(g,c);assert.ok(h.issues.some(x=>x.includes('ViewAuditLog')));assert.ok(h.issues.some(x=>x.includes('AttachFiles')));assert.equal(h.ping,40);
  const ops=new Operations(s,'.');await ops.health(g);assert.ok(s.get<any>('opsHealth',null).checks>0);assert.ok(ops.databaseHealth().ok);
  s.log('error','system',{label:'discord',error:'SECRET_TOKEN_VALUE'});assert.match(JSON.stringify(recentErrors(s)),/discord/);assert.doesNotMatch(JSON.stringify(recentErrors(s)),/SECRET_TOKEN_VALUE/);s.db.close();
});
test('ticket recovery repairs missing accounting state for open paid tickets',async()=>{
  const s=new Store(':memory:');const c=s.config();c.ticketBotId='kanopi';s.set('config',c);const t=paidOrder('ticket');t.panelMessage='panel';s.save(t);
  const svc=new TicketService(s,'.');svc.candidate=()=>true;let panels=0,account=0;svc.panel=async()=>{panels++;};svc.account=async(_g,ticket)=>{account++;ticket.accountMessage='account';s.save(ticket);return {} as any;};
  const ch:any={id:t.id,type:ChannelType.GuildText,guild:{}};const cache=new Collection([[ch.id,ch]]);
  const g:any={channels:{fetch:async()=>cache,cache,fetchActiveThreads:async()=>({threads:new Collection()})}};
  const ops=new Operations(s,'.');const first=await ops.recover(g,svc,true);assert.equal(first.checked,1);assert.equal(first.failed,0);assert.equal(account,1);assert.equal(panels,1);
  await ops.recover(g,svc,false);assert.equal(account,1);s.db.close();
});
test('order adjustment in waiting ticket invalidates pre-adjustment payment PIN modal',async()=>{
  const s=new Store(':memory:');const c=s.config();c.staffRoles=['staff'];c.accountingChannel='acc';s.set('config',c);const t=blankTicket('t','customer');
  claim(t,'admin','Admin');applyQuote(t,'a',{name:'A',satang:12000},100);t.stage='awaiting';t.panelMessage='panel';t.paymentMessage='payment';s.save(t);s.setPaymentPin('admin','785');
  const svc=new TicketService(s,'.');svc.panel=async()=>{};svc.payment=async(_ch,current)=>{current.stage='awaiting';s.save(current);};
  const guild={ownerId:'owner',members:{fetch:async({user}:any)=>({id:user,roles:{cache:new Collection([['staff',{}]])}})}};
  const ch={id:t.id,type:ChannelType.GuildText,guild};const i=(customId:string,message:string,fields:Record<string,string>)=>({customId,user:{id:'admin'},channel:ch,message:{id:message},fields:{getTextInputValue:(key:string)=>fields[key]},deferUpdate:async()=>{},deferReply:async()=>{},deleteReply:async()=>{throw Error('cannot delete shared card');}});
  await svc.interact(i('t:adjust-save:1','panel',{amount:'200K',reason:'ลูกค้าขอเพิ่ม',confirm:'ADJUST'}));
  assert.equal(s.ticket(t.id)?.total,2400);assert.equal(s.ticket(t.id)?.revision,2);
  await assert.rejects(()=>svc.interact(i('t:payment-pin:payment:1','payment',{pin:'785'})),/ไม่พร้อม/);
  assert.equal(s.ticket(t.id)?.stage,'awaiting');assert.equal(orderEvents(s,t.id).filter(r=>r.event==='order-adjustment').length,1);s.db.close();
});
test('only Manager can open emergency lock, automation and role settings modals',async()=>{
  const s=new Store(':memory:');const c=s.config();c.settingsChannel='settings';c.managerRoles=['manager'];s.set('config',c);
  const control=new Control(s,new Security(s),'.');const guild={ownerId:'owner',members:{fetch:async({user}:any)=>({id:user,roles:{cache:new Collection(user==='manager'?[['manager',{}]]:[])}})}};
  const i=(customId:string,id='manager')=>({customId,user:{id},guild,channelId:'settings',showModal:async(modal:any)=>{modal.toJSON();}});
  for(const action of ['emergency','automationSettings','adminAbuseSettings','roles','channels','ticket']){await assert.rejects(()=>control.interact(i('c:'+action,'owner')),/เฉพาะ Manager/);await control.interact(i('c:'+action));}s.db.close();
});

test('new unclaimed batch replaces only the bot operational alert',async()=>{
  const s=new Store(':memory:');const c=s.config();c.settingsChannel='settings';s.set('config',c);
  const svc=new TicketService(s,'.');svc.candidate=()=>true;
  const cache=new Collection<string,any>();const messages=new Collection<string,any>();let sends=0,deletes=0;
  const ch:any={id:'settings',type:ChannelType.GuildText,permissionsFor:()=>({has:()=>false}),messages:{fetch:async(id:string)=>messages.get(id)},send:async(p:any)=>{sends++;const id='alert'+sends;const m={id,author:{id:'bot'},embeds:p.embeds.map((e:any)=>e.toJSON()),delete:async()=>{deletes++;messages.delete(id);},edit:async()=>{}};messages.set(id,m);return m;}};
  const g:any={roles:{everyone:{}},client:{user:{id:'bot'}},channels:{cache,fetch:async()=>ch}};
  const ops=new Operations(s,'.');
  for(const id of ['ticket1','ticket2']){const t=blankTicket(id,'customer');t.created=now-20*60000;s.save(t);cache.set(id,{id,type:ChannelType.GuildText});await ops.unclaimed(g,svc,now);}
  assert.equal(sends,2);assert.equal(deletes,1);assert.equal(messages.size,1);s.db.close();
});
test('private dashboard is suspended if settings room becomes public',async()=>{
  const s=new Store(':memory:');const c=s.config();c.settingsChannel='settings';s.set('config',c);s.set('controlMessage','panel');
  let last:any;const panel={author:{id:'bot'},edit:async(p:any)=>{last=p;}};
  const guild:any={roles:{everyone:{}},client:{user:{id:'bot'}},channels:{fetch:async()=>({type:ChannelType.GuildText,permissionsFor:()=>({has:()=>true}),messages:{fetch:async()=>panel}})}};
  const control=new Control(s,new Security(s),'.');await assert.rejects(()=>control.render(guild,c,'history'),/ห้องส่วนตัว/);
  assert.equal(last.embeds.length,0);assert.equal(last.components.length,0);s.db.close();
});
