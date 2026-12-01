(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.KozzyJoinCursor=factory();})(globalThis,function(){
 'use strict';
 function validate(event,{eventId,roomId,deviceId,baseEpoch}){
  if(!event||!Number.isSafeInteger(event.sequence)||event.sequence<1||
    (event.id!==undefined&&event.id!==eventId)||
    (event.roomId!==undefined&&event.roomId!==roomId)||
    (event.senderDeviceId!==undefined&&event.senderDeviceId!==deviceId)||
    (event.epoch!==undefined&&Number(event.epoch)!==baseEpoch)||
    (event.kind!==undefined&&event.kind!=='mls.commit'))
   throw Error('MLS üyelik olayının başlangıç sırası doğrulanamadı.');
  return event.sequence;
 }
 return Object.freeze({validate});
});
