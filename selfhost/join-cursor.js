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
 // cursor.advance intentionally refuses jumps. Only the verified own join
 // receipt authorizes initializing the prefix, and only before activation.
 async function initialize({sequence,read,advance}){
  if(!Number.isSafeInteger(sequence)||sequence<1||sequence>20000)throw Error('Invalid MLS join cursor boundary');
  let current=Number(await read())||0;
  if(!Number.isSafeInteger(current)||current<0||current>sequence)throw Error('Invalid local MLS join cursor');
  while(current<sequence){
   await advance(current+1);
   const next=Number(await read());
   if(next!==current+1)throw Error('MLS join cursor was not persisted sequentially');
   current=next;
  }
  return current;
 }
 return Object.freeze({validate,initialize});
});
