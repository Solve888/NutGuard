import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store, blankTicket, defaults, decimal, quote, claim, transfer, applyQuote, markPaid, WindowCounter, Serial, canManage, canStaff, seedManagerRoles, SECURITY, parseAmount, displayAmount } from '../src/core.ts';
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
test('permissions fail closed',()=>{const c=defaults();c.managerRoles=['manager'];c.staffRoles=['staff'];assert.equal(SECURITY.length,18);assert.equal(canManage('owner','u',['staff'],c),false);assert.equal(canStaff('owner','u',['staff'],c),true);assert.equal(canStaff('owner','x',[],c),false);assert.equal(canManage('owner','owner',[],c),false);assert.equal(canManage('owner','owner',['manager'],c),true);});
test('SQLite persistence and report only paid once',()=>{const d=mkdtempSync(join(tmpdir(),'nutguard-'));try{const file=join(d,'db.sqlite');let s=new Store(file);const c=s.config();c.rates.x={name:'x',satang:500};s.set('config',c);const t=blankTicket('1','c');claim(t,'a','a');applyQuote(t,'x',c.rates.x,10000);t.stage='awaiting';markPaid(t,'a','acc',100);s.save(t);s.save(t);s.log('payment','a',t.id);s.db.close();s=new Store(file);assert.equal(s.config().rates.x.satang,500);assert.equal(s.ticket('1')!.total,5000);assert.deepEqual(s.report(0,200),{count:1,total:5000});assert.deepEqual(s.report(101,200),{count:0,total:0});s.db.close();}finally{rmSync(d,{recursive:true,force:true});}});
test('window threshold and expiry',()=>{const w=new WindowCounter();assert.equal(w.hit('raid',3,500,1000),false);assert.equal(w.hit('raid',3,500,1100),false);assert.equal(w.hit('raid',3,500,1200),true);assert.equal(w.hit('raid',3,500,1700),false);});
test('serialized concurrent requests including errors',async()=>{const q=new Serial();const a:number[]=[];await Promise.allSettled([q.run('x',async()=>{await new Promise(r=>setTimeout(r,10));a.push(1);throw Error('x');}),q.run('x',async()=>{a.push(2);}),q.run('x',async()=>{a.push(3);})]);assert.deepEqual(a,[1,2,3]);});

test('K/M amount parsing and exact satang calculation',()=>{
  for(const [input,n] of [['100K',100],['500k',500],['1.5M',1500],['0.1m',100],['2',2000],['100 K',100],['1K',1]] as const)assert.equal(parseAmount(input),n);
  assert.equal(quote(12000,parseAmount('100K')),1200);assert.equal(quote(15000,parseAmount('500K')),7500);
  assert.equal(displayAmount(100),'100 K');assert.equal(displayAmount(1500),'1.5 M');
  for(const x of ['0K','-100K','NaN','1e3','1.5K','1.0001M','100B','100000000000K'])assert.throws(()=>parseAmount(x));
});
test('personal payment PIN: salted hashes, independent identities, lockout and revoke',()=>{
  const s=new Store(':memory:');
  assert.throws(()=>s.verifyPaymentPin('a','123456'));
  for(const bad of ['12','1234567890123','12a',''])assert.throws(()=>s.setPaymentPin('a',bad));
  s.setPaymentPin('short','007');s.verifyPaymentPin('short','007');
  s.setPaymentPin('long','012345678912');s.verifyPaymentPin('long','012345678912');
  s.setPaymentPin('a','987654');s.setPaymentPin('b','987654');
  assert.notDeepEqual(s.get('payment-pin:a',null),s.get('payment-pin:b',null));
  assert.ok(!JSON.stringify(s.get('payment-pin:a',null)).includes('987654'));
  assert.ok(!JSON.stringify(s.config()).includes('payment-pin'));
  for(let j=0;j<5;j++)assert.throws(()=>s.verifyPaymentPin('a','111111',1000+j),/ไม่ถูกต้อง/);
  assert.throws(()=>s.verifyPaymentPin('a','987654',1005),/หลายครั้ง/);
  s.verifyPaymentPin('b','987654',1005);s.verifyPaymentPin('a','987654',601005);
  s.removePaymentPin('a');assert.equal(s.hasPaymentPin('a'),false);
  s.db.close();
});

test('Manager role bootstrap works without Owner; never grants @everyone or overwrites valid roles',()=>{
  const c=defaults(),g='123456789012345678',role='234567890123456789',other='345678901234567890';
  const valid=new Set([g,role,other]);
  assert.throws(()=>seedManagerRoles(c,g,g,valid),/@everyone/);
  assert.throws(()=>seedManagerRoles(c,'999999999999999999',g,valid));
  assert.equal(seedManagerRoles(c,role,g,valid),true);
  assert.equal(canManage('owner','manager',[role],c),true);
  assert.equal(canManage('owner','owner',[],c),false);
  assert.equal(seedManagerRoles(c,other,g,valid),false);
  assert.deepEqual(c.managerRoles,[role]);
  assert.equal(seedManagerRoles(c,other,g,new Set([g,other])),true);
  assert.deepEqual(c.managerRoles,[other]);
});
