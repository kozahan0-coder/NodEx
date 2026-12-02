'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{createPresence}=require('./presence.cjs');
const {randomUUID}=require('node:crypto');
test('four members for eight fake hours: 23040 heartbeats never append durable events',()=>{
 let time=0,epoch=3,hash='hash3';const devices=['a','b','c','d'],sessions=devices.map(()=>randomUUID()),durable=[1,2,3],p=createPresence({clock:()=>time});
 const repository={requireRoomMember(room,id){assert.equal(room,'room');if(!devices.includes(id))throw Error('not member');return {room:{cryptoState:'ACTIVE',currentEpoch:epoch,groupInfoHash:hash}};},appendRoomEvent(){throw Error('presence must not append durable events');}};
 const request=(i,op='hello')=>p.authorized(repository,{roomId:'room',deviceId:devices[i],epoch,hash,sessionId:sessions[i],op});
 for(let tick=0;tick<5760;tick++){time=tick*5000;for(let i=0;i<4;i++)request(i);assert.equal(request(3).length,4);}
 assert.deepEqual(durable,[1,2,3]);assert.equal(request(1,'bye').length,3);
 time+=21000;p.prune();assert.equal(request(0).length,1);
 epoch++;hash='hash4';assert.equal(request(2).length,1);
 assert.throws(()=>p.authorized(repository,{roomId:'room',deviceId:'a',epoch:3,hash:'hash3',sessionId:sessions[0],op:'hello'}));
 assert.throws(()=>p.authorized(repository,{roomId:'room',deviceId:'intruder',epoch,hash,sessionId:sessions[0],op:'hello'}));
});
test('stale bye cannot clear replacement session; expiry is monotonic',()=>{let time=0;const p=createPresence({clock:()=>time}),repository={requireRoomMember(){return {room:{cryptoState:'ACTIVE',currentEpoch:1,groupInfoHash:'h'}}}};const old=randomUUID(),next=randomUUID();const send=(sessionId,op='hello')=>p.authorized(repository,{roomId:'r',deviceId:'a',epoch:1,hash:'h',sessionId,op});send(old);send(next);assert.throws(()=>send(old));assert.deepEqual(send(old,'bye'),[{deviceId:'a',sessionId:next}]);time=21000;assert.deepEqual(send(old,'bye'),[]);});
