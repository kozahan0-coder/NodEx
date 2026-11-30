import test from 'node:test';
import assert from 'node:assert/strict';
import {createMediaController} from './media-controller.mjs';
import {fixtureProvider} from './fixture-provider.mjs';
const id=(p,c)=>p+'_'+c.repeat(24),A=id('dev','A'),B=id('dev','B'),C=id('dev','C'),R=id('room','R'),X=id('room','X'),H='H'.repeat(43);
function setup(budget=null,journal=null){
 let clock=1000000,epoch=1,pending=false,revoked=false,role='member',otherRoom=false;
 const now=()=>clock,provider=fixtureProvider(now);
 const repository={
  roomForLiveKit(roomId,deviceId){
   if(pending||revoked||![A,B,C].includes(deviceId)||(deviceId===C&&!otherRoom)||(deviceId===C?roomId!==X:roomId!==R))throw Error('Membership denied');
   return {room:{id:roomId,cryptoState:'ACTIVE',currentEpoch:epoch,groupInfoHash:H},member:{role:deviceId===B?role:'owner'},device:{}};
  },
  roomStatus(roomId){return {pendingCommit:null,members:(roomId===R?[A,B]:[C]).map(deviceId=>({deviceId,state:'ACTIVE',revoked:false}))};}
 };
 const c=createMediaController(repository,provider,{now,budget,journal});
 const send=(d,a,b)=>c.dispatch(d,'media.fixture.'+a,b);
 const open=(d,r=R)=>send(d,'open',{roomId:r,epoch,groupInfoHash:H});
 const payload=(s,extra={})=>({roomId:s.roomId,mediaId:s.mediaId,...extra});
 const publish=async(d,s)=>{await send(d,'publish',payload(s,{offer:{type:'offer',sdp:'fixture'},tracks:[{kind:'mic',mid:'0'}]}));await send(d,'ready',payload(s));};
 return {c,provider,send,open,payload,publish,advance:n=>clock+=n,epoch:()=>epoch++,pending:()=>pending=true,revoke:()=>revoked=true,guest:()=>role='guest',allowOther:()=>otherRoom=true};
}
test('owner and epoch binding, no foreign session or cross-room publication, sequential SDP',async()=>{
 const f=setup();f.allowOther();const a=await f.open(A),b=await f.open(B),c=await f.open(C,X);
 await assert.rejects(f.send(B,'list',f.payload(a)));
 await f.publish(A,a);await f.publish(B,b);await f.publish(C,c);
 const list=await f.send(B,'list',f.payload(b));assert.equal(list.length,1);assert.equal(list[0].deviceId,A);
 assert.ok(!JSON.stringify(list).includes('fixture1'));
 const other=await f.send(C,'list',f.payload(c));assert.deepEqual(other,[]);
 await assert.rejects(f.send(C,'subscribe',f.payload(c,{publications:[list[0].publicationId]})));
 const pulled=await f.send(B,'subscribe',f.payload(b,{publications:[list[0].publicationId]}));assert.equal(pulled.phase,'ANSWER_REQUIRED');
 await assert.rejects(f.send(B,'subscribe',f.payload(b,{publications:[list[0].publicationId]})));
 await f.send(B,'answer',f.payload(b,{answer:{type:'answer',sdp:'fixture'}}));
 await f.send(B,'ready',f.payload(b));
 await assert.rejects(f.send(B,'subscribe',f.payload(b,{publications:[list[0].publicationId]})));
 assert.equal(f.provider.events.filter(e=>e[0]==='subscribe').length,1);
});
test('no publication before client acknowledgement; guest cannot publish',async()=>{
 const f=setup();f.guest();const a=await f.open(A),b=await f.open(B);
 await f.send(A,'publish',f.payload(a,{offer:{},tracks:[{kind:'mic',mid:'0'}]}));
 assert.deepEqual(await f.send(B,'list',f.payload(b)),[]);
 await f.send(A,'ready',f.payload(a));
 assert.equal((await f.send(B,'list',f.payload(b))).length,1);
 await assert.rejects(f.send(B,'publish',f.payload(b,{offer:{},tracks:[{kind:'mic',mid:'0'}]})));
});
test('epoch, pending commit, revocation and lease expiry withdraw and close known tracks',async()=>{
 for(const change of [f=>f.epoch(),f=>f.pending(),f=>f.revoke(),f=>f.advance(12000)]){
  const f=setup(),a=await f.open(A);await f.publish(A,a);change(f);await f.c.sweep();
  assert.equal(f.c.stats().sessions,0);assert.equal(f.provider.events.filter(e=>e[0]==='close').length,1);
  await assert.rejects(f.send(A,'renew',f.payload(a,{epoch:1,groupInfoHash:H})));
 }
});
test('inflight membership change retires session; uncertain mutation blocks admissions',async()=>{
 const f=setup(),a=await f.open(A);const original=f.provider.publish;
 f.provider.publish=async(...args)=>{const r=await original(...args);f.epoch();return r;};
 await assert.rejects(f.publish(A,a));assert.equal(f.c.stats().blocked,true);assert.equal(f.c.stats().sessions,0);
 await assert.rejects(f.open(B));assert.equal(f.provider.events.filter(e=>e[0]==='close').length,1);
});
test('valid renew extends lease but not after expiry, one session per device, no client-supplied provider IDs',async()=>{
 const f=setup(),a=await f.open(A);
 await assert.rejects(f.open(A));
 await assert.rejects(f.send(A,'publish',f.payload(a,{providerId:'attacker',offer:{},tracks:[{kind:'mic',mid:'0'}]})));
 f.advance(10000);const renew=await f.send(A,'renew',f.payload(a,{epoch:1,groupInfoHash:H}));assert.ok(renew.leaseExpiresAt>a.leaseExpiresAt);
 f.advance(12000);await assert.rejects(f.send(A,'renew',f.payload(a,{epoch:1,groupInfoHash:H})));
});

test('admission denied before provider call when budget exhausted',async()=>{
 const f=setup({reserve(){throw Error('budget limit');},status(){return {level:'stop'};}});
 await assert.rejects(f.open(A),/budget limit/);assert.equal(f.provider.events.length,0);assert.equal(f.c.stats().sessions,0);
});

test('closing a publisher retires subscribed peers and closes their known tracks',async()=>{
 const f=setup(),a=await f.open(A),b=await f.open(B);await f.publish(A,a);await f.publish(B,b);
 const list=await f.send(B,'list',f.payload(b));
 await f.send(B,'subscribe',f.payload(b,{publications:[list[0].publicationId]}));
 await f.send(B,'answer',f.payload(b,{answer:{type:'answer',sdp:'fixture'}}));
 await f.send(B,'ready',f.payload(b));
 await f.send(A,'close',f.payload(a));
 assert.equal(f.c.stats().sessions,0);assert.equal(f.provider.events.filter(e=>e[0]==='close').length,2);
});
test('persistent journal admission gate prevents any provider request',async()=>{
 const f=setup(null,{blocked:()=>true});await assert.rejects(f.open(A));assert.deepEqual(f.provider.events,[]);
});

test('listen-only subscriber starts from NEW without a microphone or fake publication',async()=>{
 const f=setup(),a=await f.open(A),b=await f.open(B);await f.publish(A,a);
 const list=await f.send(B,'list',f.payload(b));assert.equal(list.length,1);
 await f.send(B,'subscribe',f.payload(b,{publications:[list[0].publicationId]}));
 await f.send(B,'answer',f.payload(b,{answer:{type:'answer',sdp:'fixture'}}));
 await f.send(B,'ready',f.payload(b));
 assert.equal(f.provider.events.filter(e=>e[0]==='publish').length,1);
 await f.send(B,'close',f.payload(b));
 assert.equal(f.provider.events.filter(e=>e[0]==='revoke-turn').length,1);
});
test('TURN is revoked even when SFU closure fails and admissions remain blocked',async()=>{
 const f=setup(),a=await f.open(A);await f.publish(A,a);f.provider.forceClose=async()=>{throw Error('uncertain');};
 await assert.rejects(f.send(A,'close',f.payload(a)),/cleanup unconfirmed/);
 assert.equal(f.provider.events.filter(e=>e[0]==='revoke-turn').length,1);
 assert.equal(f.c.stats().blocked,true);
 await assert.rejects(f.open(B));
});

test('real namespace cannot be instantiated without required security dependencies',()=>{
 assert.throws(()=>createMediaController({},fixtureProvider(),{actionPrefix:'media.realtime.'}),/security dependencies/);
});
test('fixture forwards opaque encrypted descriptor without provider credentials',async()=>{
 const f=setup(),a=await f.open(A),b=await f.open(B);
 await f.send(A,'publish',f.payload(a,{offer:{},tracks:[{kind:'mic',mid:'0',descriptor:'opaque-mls-envelope'}]}));await f.send(A,'ready',f.payload(a));
 const list=await f.send(B,'list',f.payload(b));assert.equal(list[0].descriptor,'opaque-mls-envelope');assert.ok(!JSON.stringify(list).includes('fixture1'));
});
