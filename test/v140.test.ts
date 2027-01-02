import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Collection,ChannelType,MessageFlags} from 'discord.js';
import {Store,blankTicket,applyQuote,adjustQuote,parseAmount} from '../src/core.ts';
import {Control} from '../src/control.ts';
import {Security} from '../src/security.ts';
import {existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';

test('two tiers apply to entire amount, boundary, legacy fallback and locked tier snapshots',()=>{
  const rate={name:'A',satang:8000,satangK:10000};
  for(const [input,selected,total] of [['100K',10000,1000],['999K',10000,9990],['1M',8000,8000],['2.5M',8000,20000],['2000M',8000,16000000]] as const){
    const t=blankTicket('id','u');applyQuote(t,'a',rate,parseAmount(input));assert.equal(t.rate,selected);assert.equal(t.total,total);
  }
  const t=blankTicket('id','u');assert.throws(()=>applyQuote(t,'a',rate,99),/100K/);assert.equal(t.stage,'draft');
  applyQuote(t,'a',rate,999);rate.satang=99999;adjustQuote(t,1000,'manager','cross tier');assert.equal(t.rate,8000);
  adjustQuote(t,100,'manager','cross back');assert.equal(t.rate,10000);assert.throws(()=>adjustQuote(t,99,'manager','too low'),/100K/);assert.equal(t.total,1000);
  const legacy=blankTicket('legacy','u');applyQuote(legacy,'a',{name:'A',satang:12000},100);delete legacy.rateSnapshot;
  adjustQuote(legacy,1000,'manager','legacy');assert.equal(legacy.rate,12000);
  const s=new Store(':memory:');const c=s.config();c.rates.a={name:'A',satang:12345};s.set('config',c);applyQuote(t,'a',s.config().rates.a,100);assert.equal(t.rate,12345);s.db.close();
});

test('Payment dashboard Manager upload, replace, view, invalid input and confirmed delete',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'srisrawat-payment-'));const s=new Store(':memory:');
  const c=s.config();c.settingsChannel='settings';c.managerRoles=['manager'];s.set('config',c);s.set('controlMessage','panel');s.set('controlPage','payment');
  const control=new Control(s,new Security(s),dir);let modal:any,reply:any;
  const message={id:'panel',author:{id:'bot'},edit:async()=>{}};
  const channel={id:'settings',type:ChannelType.GuildText,permissionsFor:()=>({has:()=>false}),messages:{fetch:async()=>message}};
  const guild={ownerId:'owner',roles:{everyone:{}},client:{user:{id:'bot'}},channels:{fetch:async()=>channel},members:{fetch:async({user}:any)=>({id:user,roles:{cache:new Collection(user==='manager'?[['manager',{}]]:[])}})}};
  const image={size:8,url:'https://cdn.discordapp.com/attachments/a/b/payment.png'};
  const i=(customId:string,user='manager',confirm='DELETE')=>({guild,channel,channelId:'settings',message,user:{id:user},customId,fields:{getTextInputValue:()=>confirm,getUploadedFiles:()=>new Collection([['image',image]])},showModal:async(m:any)=>{modal=m.toJSON();},deferUpdate:async()=>{},deferReply:async(p:any)=>assert.equal(p.flags,MessageFlags.Ephemeral),editReply:async(p:any)=>{reply=p;},followUp:async()=>({id:'success'}),webhook:{deleteMessage:async()=>{}},deleteReply:async()=>{}});
  const original=globalThis.fetch;let bytes=Buffer.from([137,80,78,71,13,10,26,10]);
  globalThis.fetch=async()=>new Response(new Uint8Array(bytes));
  try{
    control.panel(c,'payment').components.forEach(x=>x.toJSON());
    const rateForm=(key:string,name:string,k:string,m:string)=>({...i('c:save:rateAdd'),fields:{getTextInputValue:(id:string)=>({key,name,rateK:k,rate:m} as Record<string,string>)[id]}});
    await control.interact(rateForm('','Server A','100','80'));await control.interact(rateForm('','Server B','200','160'));
    const a=Object.entries(s.config().rates).find(([,r])=>r.name==='Server A')!,b=Object.entries(s.config().rates).find(([,r])=>r.name==='Server B')!;assert.equal(a[1].satangK,10000);assert.equal(b[1].satang,16000);
    await control.interact(rateForm(a[0],'Server A','120','95'));assert.equal(s.config().rates[a[0]].satangK,12000);assert.equal(s.config().rates[b[0]].satang,16000);
    await assert.rejects(()=>control.interact(rateForm(a[0],'Server A','0','95')),/ศูนย์/);assert.equal(s.config().rates[a[0]].satangK,12000);

    await assert.rejects(()=>control.interact(i('c:paymentUpload','owner')),/เฉพาะ Manager/);
    await control.interact(i('c:paymentUpload'));assert.equal(modal.components[0].component.type,19);
    await control.interact(i('c:save:paymentUpload'));assert.equal(s.config().paymentImage,'png');assert.deepEqual(readFileSync(join(dir,'payment-image')),bytes);
    bytes=Buffer.from([255,216,255,1]);await control.interact(i('c:save:paymentUpload'));assert.equal(s.config().paymentImage,'jpg');
    bytes=Buffer.from('invalid');await assert.rejects(()=>control.interact(i('c:save:paymentUpload')),/PNG/);assert.equal(s.config().paymentImage,'jpg');
    await control.interact(i('c:paymentView'));assert.equal(reply.files[0].name,'payment.jpg');
    await assert.rejects(()=>control.interact(i('c:save:paymentDelete','manager','NO')),/การยืนยัน/);
    await control.interact(i('c:save:paymentDelete'));assert.equal(s.config().paymentImage,'');assert.equal(existsSync(join(dir,'payment-image')),false);
  }finally{globalThis.fetch=original;s.db.close();rmSync(dir,{recursive:true,force:true});}
});

test('navigation acknowledges before network checks and reuses current dashboard message',async()=>{
  const s=new Store(':memory:');const c=s.config();c.settingsChannel='settings';c.managerRoles=['manager'];s.set('config',c);s.set('controlMessage','panel');
  const control=new Control(s,new Security(s),'.');const calls:string[]=[];const delay=()=>new Promise(r=>setTimeout(r,15));
  const message={id:'panel',author:{id:'bot'},edit:async()=>{calls.push('edit');await delay();}};
  const channel={id:'settings',type:ChannelType.GuildText,permissionsFor:()=>({has:()=>false}),messages:{fetch:async()=>{calls.push('message');await delay();return message;}}};
  const guild={ownerId:'owner',roles:{everyone:{}},client:{user:{id:'bot'}},channels:{fetch:async()=>{calls.push('channel');await delay();return channel;}},members:{fetch:async({user}:any)=>{calls.push('member');await delay();return {id:user,roles:{cache:new Collection(user==='manager'?[['manager',{}]]:[])}};}}};
  const i=(user='manager')=>({guild,channel,channelId:'settings',message,user:{id:user},customId:'c:nav:shop',deferUpdate:async()=>{calls.push('ack');await delay();}});
  const started=performance.now();await control.interact(i());console.log('navigation mocked elapsed ms:',Math.round(performance.now()-started));
  assert.deepEqual(calls,['ack','member','edit']);assert.equal(s.get('controlPage',''),'shop');
  calls.length=0;await assert.rejects(()=>control.interact(i('owner')),/เฉพาะ Manager/);assert.deepEqual(calls,['ack','member']);s.db.close();
});
