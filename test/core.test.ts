import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store, blankTicket, defaults, decimal, quote, claim, transfer, applyQuote, markPaid, WindowCounter, Serial, canManage, canStaff, SECURITY } from '../src/core.ts';
test('integer money, rounding and invalid inputs',()=>{
  assert.equal(quote(decimal('10.25',2,100000),decimal('12.345',3,100000)),12654);
  assert.equal(quote(1,500),1);assert.equal(quote(1000,100000),100000);
  for(const s of ['0','-1','NaN','1e3','1.234','1,000','999999999999'])assert.throws(()=>decimal(s,2,100000));
  assert.throws(()=>quote(0,1000));assert.throws(()=>quote(1,1));
});
test('claim, transfer, quote snapshot and double payment',()=>{
  const t=blankTicket('1','customer');claim(t,'a','Admin A',1);assert.throws(()=>claim(t,'b','Admin B'));
  transfer(t,'b','Admin B');const r={name:'FiveM',satang:1234};applyQuote(t,'s',r,2000);r.satang=2000;assert.equal(t.total,2468);assert.equal(t.staff,'b');
  assert.throws(()=>markPaid(t,'b','acc'));t.stage='awaiting';assert.throws(()=>applyQuote(t,'s',r,1000));assert.equal(markPaid(t,'b','acc',100),true);assert.equal(markPaid(t,'b','acc',200),false);assert.equal(t.paid,100);
});
test('permissions fail closed',()=>{const c=defaults();c.managerRoles=['manager'];c.staffRoles=['staff'];assert.equal(SECURITY.length,18);assert.equal(canManage('owner','u',['staff'],c),false);assert.equal(canStaff('owner','u',['staff'],c),true);assert.equal(canStaff('owner','x',[],c),false);assert.equal(canManage('owner','owner',[],c),true);});
test('SQLite persistence and report only paid once',()=>{const d=mkdtempSync(join(tmpdir(),'nutguard-'));try{const file=join(d,'db.sqlite');let s=new Store(file);const c=s.config();c.rates.x={name:'x',satang:500};s.set('config',c);const t=blankTicket('1','c');claim(t,'a','a');applyQuote(t,'x',c.rates.x,10000);t.stage='awaiting';markPaid(t,'a','acc',100);s.save(t);s.save(t);s.log('payment','a',t.id);s.db.close();s=new Store(file);assert.equal(s.config().rates.x.satang,500);assert.equal(s.ticket('1')!.total,5000);assert.deepEqual(s.report(0,200),{count:1,total:5000});assert.deepEqual(s.report(101,200),{count:0,total:0});s.db.close();}finally{rmSync(d,{recursive:true,force:true});}});
test('window threshold and expiry',()=>{const w=new WindowCounter();assert.equal(w.hit('raid',3,500,1000),false);assert.equal(w.hit('raid',3,500,1100),false);assert.equal(w.hit('raid',3,500,1200),true);assert.equal(w.hit('raid',3,500,1700),false);});
test('serialized concurrent requests including errors',async()=>{const q=new Serial();const a:number[]=[];await Promise.allSettled([q.run('x',async()=>{await new Promise(r=>setTimeout(r,10));a.push(1);throw Error('x');}),q.run('x',async()=>{a.push(2);}),q.run('x',async()=>{a.push(3);})]);assert.deepEqual(a,[1,2,3]);});
