import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createBudget,POLICY} from './budget.mjs';
function storage(db){
 return {sql:{exec(s,...args){const stmt=db.prepare(s);return {toArray:()=>stmt.all(...args)};}},transactionSync(fn){db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}};
}
const setup=(policy=POLICY,at=Date.UTC(2026,10,20))=>{
 const db=new DatabaseSync(':memory:');let t=at;
 const make=()=>createBudget(storage(db),{policy,now:()=>t});
 return {db,make,b:make(),advance:n=>t+=n};
};
test('persistent typed reservations and no refund; duplicate admission costs twice',()=>{
 const f=setup(),b=f.b;
 try{
  b.reserve({transport:1});b.reserve({kinds:['mic','screen']});
  const r=f.make().status();assert.equal(r.transportBytes,POLICY.transportBytes);assert.equal(r.audioBytes,POLICY.audioBytes);assert.equal(r.videoBytes,POLICY.videoBytes);
  assert.equal(r.reservedBytes,POLICY.transportBytes+POLICY.audioBytes+POLICY.videoBytes);
  b.reserve({transport:1});assert.equal(f.make().status().transportBytes,2*POLICY.transportBytes);
 }finally{f.db.close();}
});
test('warning, voice-only, ceiling enforced atomically; no caller supplied byte count',()=>{
 const p={...POLICY,warning:360_000_000,voiceOnly:720_000_000,stop:738_000_000};
 const f=setup(p),b=f.b;
 try{
  assert.equal(b.reserve({kinds:['screen']}).level,'warning');
  assert.equal(b.reserve({kinds:['screen']}).level,'voice-only');
  assert.throws(()=>b.reserve({kinds:['screen']}),/limit/);
  assert.throws(()=>b.reserve({kinds:['bad']}));assert.throws(()=>b.reserve({transport:-1}));
  b.reserve({kinds:['mic']});assert.equal(b.reserve({kinds:['system-audio']}).level,'stop');
  assert.throws(()=>b.reserve({transport:1}),/limit/);
  assert.equal(b.status().reservedBytes,p.stop);
 }finally{f.db.close();}
});
test('cross-month reservations persist in both months; ordinary rollover resets',()=>{
 const f=setup(POLICY,Date.UTC(2026,10,30,23,59,59));try{
  f.b.reserve({kinds:['screen']});f.advance(1000);
  assert.equal(f.make().status().videoBytes,POLICY.videoBytes);
  f.advance(32*86400000);assert.equal(f.make().status().reservedBytes,0);
 }finally{f.db.close();}
});
test('daily command gate persists and rolls over UTC; backwards clock rejected',()=>{
 const f=setup({...POLICY,dailyCommands:2});try{
  assert.equal(f.b.consumeCommand().commands,1);assert.equal(f.make().consumeCommand().commands,2);
  assert.throws(()=>f.b.consumeCommand(),/limit/);
  f.advance(86400000);assert.equal(f.make().consumeCommand().commands,1);
  f.advance(-1000);assert.throws(()=>f.b.consumeCommand(),/backwards/);
 }finally{f.db.close();}
});

test('pilot admissions are capped at four per UTC day across restarts; regular commands unaffected',()=>{
 const f=setup();try{
  for(let i=0;i<4;i++)f.make().reserve({transport:1,pilot:true});
  assert.throws(()=>f.make().reserve({transport:1,pilot:true}),/limit/);
  assert.equal(f.b.status().transportBytes,4*POLICY.transportBytes);
  assert.equal(f.b.consumeCommand().commands,1);
  f.advance(86400000);f.make().reserve({transport:1,pilot:true});
  assert.equal(f.b.status().transportBytes,5*POLICY.transportBytes);
 }finally{f.db.close();}
});
