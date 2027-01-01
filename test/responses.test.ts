import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MessageFlags } from 'discord.js';
import { CleanResponses, RESPONSE_TIMES } from '../src/responses.ts';

function harness(){
  const timers:{ms:number;run:()=>void;cancelled:boolean}[]=[];
  const responses=new CleanResponses((run,ms)=>{const timer={ms,run,cancelled:false};timers.push(timer);return ()=>{timer.cancelled=true;};});
  const events:string[]=[];let followId=0;
  const interaction=(name:string,message?:{id:string;ephemeral?:boolean})=>{
    const i:any={guildId:'g',channelId:'ch',user:{id:'u'},deferred:false,replied:false,
      message:message?{id:message.id,flags:{has:(flag:number)=>flag===MessageFlags.Ephemeral&&!!message.ephemeral}}:undefined,
      deferReply:async(p:any)=>{assert.equal(p.flags,MessageFlags.Ephemeral);i.deferred=true;events.push(name+':defer-reply');},
      deferUpdate:async()=>{i.deferred=true;events.push(name+':defer-update');},
      reply:async(p:any)=>{assert.equal(p.flags,MessageFlags.Ephemeral);i.replied=true;events.push(name+':reply');},
      editReply:async()=>{i.replied=true;events.push(name+':edit-reply');},
      deleteReply:async()=>{events.push(name+':delete-original');},
      followUp:async(p:any)=>{assert.equal(p.flags,MessageFlags.Ephemeral);const id='f'+(++followId);events.push(name+':follow:'+id);return {id};},
      webhook:{deleteMessage:async(id:string)=>{events.push(name+':delete-follow:'+id);}}
    };return i;
  };
  const expire=(ms:number)=>{for(const t of timers)if(!t.cancelled&&t.ms===ms){t.cancelled=true;t.run();}};
  return {responses,events,interaction,timers,expire};
}

test('public card updates are silent; error follow-ups expire without touching the original',async()=>{
  const h=harness(),i=h.interaction('public',{id:'card'});
  await h.responses.acknowledge(i,['card']);
  await h.responses.silent(i);
  assert.deepEqual(h.events,['public:defer-update']);
  await h.responses.notice(i,'ทดสอบข้อผิดพลาด');
  assert.deepEqual(h.events,['public:defer-update','public:follow:f1']);
  h.expire(RESPONSE_TIMES.error);
  assert.deepEqual(h.events,['public:defer-update','public:follow:f1','public:delete-follow:f1']);
});

test('only the latest private feedback remains; success lasts 3 seconds and errors 10 seconds',async()=>{
  const h=harness(),a=h.interaction('first',{id:'panel'}),b=h.interaction('second',{id:'panel'});
  await h.responses.acknowledge(a,['panel']);await h.responses.success(a);
  await h.responses.acknowledge(b,['panel']);await h.responses.notice(b,'error');
  assert.ok(h.events.includes('first:delete-follow:f1'));
  assert.equal(h.timers[0].ms,3000);assert.equal(h.timers[0].cancelled,true);
  assert.equal(h.timers[1].ms,10000);h.expire(10000);
  assert.ok(h.events.includes('second:delete-follow:f2'));
  assert.ok(!h.events.some(x=>x.includes('delete-original')||x.includes('edit-reply')));
});

test('slash and old-card interactions use private acknowledgements; silent replies are deleted',async()=>{
  const h=harness(),a=h.interaction('slash'),b=h.interaction('old',{id:'stale'});
  await h.responses.acknowledge(a);await h.responses.silent(a);
  await h.responses.acknowledge(b,['current']);await h.responses.success(b);
  assert.deepEqual(h.events,['slash:defer-reply','slash:delete-original','old:defer-reply','old:edit-reply']);
  h.expire(3000);assert.ok(h.events.includes('old:delete-original'));
});

test('transfer picker is replaced or expires; incorrect selection does not erase the picker',async()=>{
  const h=harness(),a=h.interaction('picker1'),b=h.interaction('picker2');
  await h.responses.menu(a,'เลือก',[]);await h.responses.menu(b,'เลือก',[]);
  assert.ok(h.events.includes('picker1:delete-original'));
  const selected=h.interaction('select',{id:'picker2',ephemeral:true});
  await h.responses.acknowledge(selected,[],true);await h.responses.notice(selected,'invalid');
  assert.ok(h.events.includes('select:follow:f1'));
  assert.ok(!h.events.includes('select:delete-original'));
  h.expire(60000);assert.ok(h.events.includes('picker2:delete-original'));
  await h.responses.silent(selected);assert.ok(h.events.includes('select:delete-original'));
});

test('exports remain available until dismissed or replaced, no deletion of shared dashboard',async()=>{
  const h=harness(),a=h.interaction('backup1'),b=h.interaction('backup2');
  await h.responses.acknowledge(a);await h.responses.keepExport(a,'backup');
  await h.responses.acknowledge(b);await h.responses.keepExport(b,'backup');
  assert.ok(h.events.includes('backup1:delete-original'));
  h.expire(RESPONSE_TIMES.exportTracking);assert.ok(!h.events.includes('backup2:delete-original'));
  const shared=h.interaction('dashboard',{id:'panel'});
  await assert.rejects(()=>h.responses.dismiss(shared),/ข้อความส่วนตัว/);
  const privateReply=h.interaction('dismiss',{id:'export2',ephemeral:true});
  await h.responses.dismiss(privateReply);
  assert.ok(h.events.includes('dismiss:delete-original'));
  assert.ok(!h.events.includes('dashboard:delete-original'));
});
