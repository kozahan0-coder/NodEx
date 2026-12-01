'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{validate,initialize}=require('./join-cursor.js');
const expected={eventId:'evt_join',roomId:'room_test',deviceId:'dev_self',baseEpoch:2};
const own={id:expected.eventId,roomId:expected.roomId,senderDeviceId:expected.deviceId,kind:'mls.commit',epoch:2,sequence:19};
test('late join starts at its own committed sequence, not zero or latest event',()=>{assert.equal(validate(own,expected),19);assert.equal(validate({...own,sequence:1},expected),1);});
test('reject invalid sequence, other device, other room, wrong event and wrong epoch',()=>{for(const patch of [{sequence:0},{sequence:1.5},{sequence:undefined},{id:'evt_other'},{roomId:'room_other'},{senderDeviceId:'dev_other'},{epoch:3},{kind:'mls.application'}])assert.throws(()=>validate({...own,...patch},expected));});

test('real cursor contract rejects jumps; initialize only the verified join prefix',async()=>{
 let stored=0;const seen=[];const read=async()=>stored,advance=async n=>{assert.equal(n,stored+1,'cursor.advance must be contiguous');stored=n;seen.push(n);};
 await assert.rejects(advance(19));
 assert.equal(await initialize({sequence:validate(own,expected),read,advance}),19);
 assert.deepEqual(seen,Array.from({length:19},(_,i)=>i+1));
 await assert.rejects(initialize({sequence:18,read,advance}));
 await assert.rejects(initialize({sequence:20001,read,advance}));
});
test('interrupted initialization can resume from persisted prefix, never skip an unpersisted step',async()=>{
 let stored=4;
 assert.equal(await initialize({sequence:7,read:async()=>stored,advance:async n=>{assert.equal(n,stored+1);stored=n;}}),7);
 await assert.rejects(initialize({sequence:8,read:async()=>stored,advance:async()=>{}}));
});
