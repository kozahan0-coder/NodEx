(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.NodExRemoval=factory();})(globalThis,function(){
 'use strict';
 function roomMatches(room,want){return room?.id===want.roomId&&room.cryptoState==='ACTIVE'&&Number(room.currentEpoch)===want.epoch&&room.groupInfoHash===want.groupInfoHash;}
 function resultMatches(result,want){const c=result?.commit;return result?.finalized===true&&roomMatches(result.room,want)&&c?.envelopeId===want.envelopeId&&c?.purpose==='remove'&&c?.targetDeviceId===want.targetDeviceId&&Number(c?.epoch)===want.epoch;}
 async function complete(candidate,want,{confirm,readStatus}){
  if(candidate?.finalized){if(!resultMatches(candidate,want))throw Error('Kesinleşen çıkarma bilgisi eşleşmedi.');return;}
  try{
   const result=await confirm();
   if(!resultMatches(result,want))throw Error('Çıkarma commit’i kesinleşmedi.');
  }catch(error){
   if(error?.code!=='NOT_FOUND')throw error;
   // Another verified previous-epoch member may have finalized between candidate
   // and confirmation. A 404 alone is NOT success: reconcile exact epoch/hash
   // and target removal, otherwise preserve the original failure.
   const status=await readStatus();
   if(!roomMatches(status?.room,want)||!Array.isArray(status.members)||status.members.some(m=>m.deviceId===want.targetDeviceId&&m.state==='ACTIVE'))throw error;
  }
 }
 return Object.freeze({complete});
});
