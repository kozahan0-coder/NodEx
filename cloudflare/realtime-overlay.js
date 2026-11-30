// Loaded by the existing renderer, never by remote HTML.
// The current deployed Worker advertises mediaActive:false.
async function connectCloudflareMedia(){
 if(state.cfMedia||mediaConnecting||!membershipActive()||state.capabilities?.mediaActive!==true||state.capabilities?.realtimeProtocol!==1)return;
 const {createMediaUi}=await import('/realtime-ui.mjs');
 if(state.cfMedia||mediaConnecting||!membershipActive())return;
 mediaConnecting=true;
 try{
  await refreshRoomStatusOnly();
  const room=state.roomStatus.room;
  if(!await verifyRoomCryptoState(room,{force:true}))throw Error('MLS oda doğrulaması gerekli');
  const snap=MediaSession.snapshot(state.roomStatus,room.id,state.identity.deviceId);
  const binding={roomId:room.id,epoch:Number(room.currentEpoch),groupInfoHash:room.groupInfoHash};
  const activeDevices=()=>state.roomStatus.members.filter(m=>m.state==='ACTIVE'&&!m.revoked).map(m=>m.deviceId).sort();
  const devices=Object.freeze(activeDevices());
  const assertBinding=()=>{
   if(state.capabilities?.mediaActive!==true||state.selectedRoom?.id!==binding.roomId||state.roomStatus?.room?.groupInfoHash!==binding.groupInfoHash)throw Error('Medya oda durumu değişti');
   MediaSession.assertSame(snap,MediaSession.snapshot(state.roomStatus,binding.roomId,state.identity.deviceId));
   if(JSON.stringify(activeDevices())!==JSON.stringify(devices))throw Error('Medya cihaz üyeliği değişti');
  };
  openModal({title:'Güvenli sesli görüşme',html:'<div class="stack"><label><input type="checkbox" name="microphone" checked> Mikrofon hazırla (başlangıçta kapalı)</label><label><input type="checkbox" name="screen"> Ekran paylaş</label><label><input type="checkbox" name="systemAudio"> Paylaşılabilir sistem sesi</label><p>Pilot görüşme en fazla 2 dakika sürer. Linux sistem sesi henüz desteklenmiyor. Mikrofon ve ekran seçimi bu görüşme için geçerlidir. Kamera kapalı. Medya TURN üzerinden taşınır.</p></div>',submit:'Katıl',onCancel:()=>stopCloudflareMedia('Katılım iptal edildi'),onSubmit:async form=>{
   assertBinding();
   if(state.cfMedia)throw Error('Görüşme zaten açık');
   const controller=createMediaUi({rpc,command:api,binding,deviceId:state.identity.deviceId,activeDeviceIds:()=>devices,assertBinding,
    onTrack:({track,kind,deviceId})=>{
     const tile=document.createElement('div');tile.className='media-tile';
     const name=document.createElement('strong');name.textContent=deviceId.slice(0,12)+' · '+kind;tile.append(name);
     const el=document.createElement(kind==='screen'?'video':'audio');el.autoplay=true;el.playsInline=true;el.srcObject=new MediaStream([track]);el.controls=true;tile.append(el);els.mediaGrid.append(tile);updateMediaEmpty();el.play().catch(()=>els.audioUnlock.classList.remove('hidden'));
    },
    onClosed:reason=>{if(state.cfMedia===controller){state.cfMedia=null;state.cfAssertBinding=null;}els.mediaGrid.querySelectorAll('.media-tile').forEach(el=>el.remove());updateMediaEmpty();els.mediaStatus.textContent=reason;els.joinRoom.classList.remove('hidden');els.leaveMedia.classList.add('hidden');els.mic.disabled=true;els.ptt.disabled=true;els.screen.disabled=true;},
    onState:s=>{els.mic.disabled=!s.microphone||s.ptt===true;els.ptt.disabled=!s.microphone;els.mic.textContent=s.mic?'🔇 Mikrofonu kapat':'🎙 Mikrofon';els.ptt.textContent=s.ptt?'Bas konuşu kapat':'Bas konuşu aç';}
   });
   state.cfMedia=controller;state.cfAssertBinding=assertBinding;
   try{await controller.start({microphone:form.has('microphone'),screen:form.has('screen'),systemAudio:form.has('screen')&&form.has('systemAudio')});els.mediaStatus.textContent='Şifreli medya oturumu açık';els.joinRoom.classList.add('hidden');els.leaveMedia.classList.remove('hidden');els.screen.disabled=false;els.screen.textContent='🖥 Paylaşım ayarlarını değiştir';}
   catch(e){controller.close();throw e;}
  }});
 }finally{mediaConnecting=false;}
}
function stopCloudflareMedia(reason){state.cfMedia?.close(reason);state.cfMedia=null;state.cfAssertBinding=null;}
function bindCloudflareMediaControls(){
 const handle=(el,fn)=>el.addEventListener('click',event=>{if(!state.cfMedia)return;event.stopImmediatePropagation();try{fn(state.cfMedia);}catch(e){toast(e.message,'error');}},true);
 handle(els.mic,c=>c.toggleMic());handle(els.ptt,c=>c.togglePtt());handle(els.leaveMedia,c=>c.close());handle(els.screen,c=>{c.close('Paylaşım seçimini değiştirmek için tekrar katıl');void connectCloudflareMedia().catch(e=>toast(e.message,'error'));});
 handle(els.audioUnlock,()=>{for(const el of els.mediaGrid.querySelectorAll('audio,video'))el.play().catch(()=>{});els.audioUnlock.classList.add('hidden');});
 window.addEventListener('keydown',e=>{if(state.cfMedia&&e.code==='KeyV'&&!e.repeat&&!PushToTalk.editable(e.target)){e.preventDefault();state.cfMedia.press();}});
 window.addEventListener('keyup',e=>{if(e.code==='KeyV')state.cfMedia?.release();});
 for(const event of ['blur','pagehide','offline'])window.addEventListener(event,()=>{if(event==='blur')state.cfMedia?.release();else stopCloudflareMedia('Görüşme kapatıldı');});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)state.cfMedia?.release();});
 document.addEventListener('focusin',e=>{if(PushToTalk.editable(e.target))state.cfMedia?.release();});
}
bindCloudflareMediaControls();
