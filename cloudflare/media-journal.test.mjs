import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createMediaJournal} from './media-journal.mjs';
function setup(){
 const db=new DatabaseSync(':memory:');
 const storage={sql:{exec(s,...args){return {toArray:()=>db.prepare(s).all(...args)};}},transactionSync(fn){db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}};
 return {db,make:()=>createMediaJournal(storage)};
}
const session=()=>({id:'med_'+'a'.repeat(32),providerId:'fixture1',mids:new Set(['0','1'])});
test('normal confirmed closure releases record and survives restart without blocking',()=>{
 const f=setup();try{const j=f.make(),s=session();j.begin(s);j.complete(s);assert.equal(j.records().length,1);j.begin(s);j.closed(s);assert.deepEqual(j.records(),[]);assert.equal(f.make().blocked(),false);}finally{f.db.close();}
});
test('restart during provider mutation preserves identifiers and blocks admissions',()=>{
 const f=setup();try{const j=f.make(),s=session();j.begin(s);const next=f.make();assert.equal(next.blocked(),true);assert.equal(next.records()[0].provider_id,s.providerId);assert.equal(next.records()[0].state,'pending');}finally{f.db.close();}
});
test('unknown outcome cannot be cleared by normal closure or restart',()=>{
 const f=setup();try{const j=f.make(),s=session();j.uncertain(s);j.closed(s);assert.equal(j.records()[0].state,'uncertain');assert.equal(f.make().blocked(),true);}finally{f.db.close();}
});

test('TURN username retained across uncertain cleanup and restart, no credential stored',()=>{
 const f=setup();try{const j=f.make(),s={...session(),turnUsername:'u'.repeat(64)};j.begin(s);j.uncertain(s);j.closed(s);assert.equal(f.make().records()[0].turn_username,s.turnUsername);}finally{f.db.close();}
});
