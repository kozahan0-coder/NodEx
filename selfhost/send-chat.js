let chatSending=false;
async function sendChat(event) {
 event.preventDefault();
 const draft=els.chatInput.value;
 const text=draft.trim();
 const room=state.roomStatus?.room;
 if(chatSending||!text||!membershipActive()||room?.cryptoState!=='ACTIVE')return;
 chatSending=true;
 const status=document.getElementById('chat-send-status');
 status.textContent='Gönderiliyor…';
 try {
  if(!await verifyRoomCryptoState(room,{force:true})||state.selectedRoom?.id!==room.id)return;
  const message={type:'chat',id:crypto.randomUUID(),text,sender:state.identity.displayName,sentAt:Date.now()};
  const eventId=await rpc('id.random',{prefix:'evt'});
  const encrypted=await rpc('mls.createMessage',{roomId:room.id,plaintext:JSON.stringify(message),eventId,epoch:room.currentEpoch});
  const payloadHash=await hashPayload(encrypted.messageBytes);
  await api(ACTION.ROOM_EVENT_APPEND,{eventId,roomId:room.id,kind:'mls.application',epoch:room.currentEpoch,payload:encrypted.messageBytes,payloadHash,metadata:{}});
  if(state.selectedRoom?.id===room.id){
   appendChat(message,true);
   if(els.chatInput.value===draft)els.chatInput.value='';
  }
  await rpc('outbox.ack',{id:eventId});
 } finally {
  chatSending=false;
  status.textContent='';
 }
}
