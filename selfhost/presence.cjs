'use strict';
const {performance}=require('node:perf_hooks');
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const TTL=20000;
function createPresence({clock=()=>performance.now(),maxRooms=16,maxDevices=4}={}){
 const rooms=new Map();
 function prune(now){for(const [id,bucket] of rooms){for(const [dev,row] of bucket.rows)if(row.expires<=now)bucket.rows.delete(dev);if(!bucket.rows.size)rooms.delete(id);}}
 function exchange({roomId,deviceId,epoch,hash,sessionId,op}){
  if(!UUID.test(sessionId)||!['hello','bye'].includes(op))throw Error('Invalid presence request');
  const now=clock();prune(now);
  let bucket=rooms.get(roomId);
  if(bucket&&(bucket.epoch!==epoch||bucket.hash!==hash)){rooms.delete(roomId);bucket=null;}
  if(!bucket){if(op==='bye')return [];if(rooms.size>=maxRooms)throw Error('Presence room limit');bucket={epoch,hash,rows:new Map()};rooms.set(roomId,bucket);}
  const rows=bucket.rows;
  if(op==='hello'){
   if(!rows.has(deviceId)&&rows.size>=maxDevices)throw Error('Presence device limit');
   rows.set(deviceId,{sessionId,expires:now+TTL});
  }else if(rows.get(deviceId)?.sessionId===sessionId)rows.delete(deviceId);
  if(!rows.size)rooms.delete(roomId);
  return [...rows].map(([deviceId,r])=>({deviceId,sessionId:r.sessionId}));
 }
 // Only verified members of the active MLS epoch may exchange presence.
 function authorized(repository,request){
  const {room}=repository.requireRoomMember(request.roomId,request.deviceId);
  if(room.cryptoState!=='ACTIVE'||room.currentEpoch!==request.epoch||room.groupInfoHash!==request.hash)throw Error('Stale presence epoch');
  return exchange(request);
 }
 return Object.freeze({authorized,prune:()=>prune(clock())});
}
module.exports={createPresence,TTL};
