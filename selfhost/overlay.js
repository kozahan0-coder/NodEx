// Reuse existing MLS room and one-use invite UI.
let selfHostCall=null,selfHostOpening=false,selfHostGlobalPtt=false,selfHostPttPending=false,selfHostPttGeneration=0,selfHostPttArmed=false,selfHostMicLossNotified=false;
function stopGlobalPtt(){
 ++selfHostPttGeneration;const active=selfHostGlobalPtt||selfHostPttPending;
 selfHostGlobalPtt=false;selfHostPttPending=false;selfHostPttArmed=false;
 selfHostCall?.release();if(active)void window.kozzyNative?.pttStop().catch(()=>{});
}
function selfHostNativePtt(down){
 if(!selfHostCall||(!selfHostGlobalPtt&&!selfHostPttPending))return;
 if(down===null){++selfHostPttGeneration;selfHostGlobalPtt=false;selfHostPttPending=false;selfHostPttArmed=false;selfHostCall.release();selfHostControls(selfHostCall.state());}
 else if(!down){selfHostPttArmed=true;selfHostCall.release();}
 else if(selfHostGlobalPtt&&selfHostPttArmed)selfHostCall.press();
}
window.kozzyNative?.onPtt(selfHostNativePtt);
async function toggleSelfHostPtt(call){
 await call.togglePtt();
 if(!call.state().ptt){stopGlobalPtt();selfHostControls(call.state());return;}
 if(window.kozzyNative){
  const generation=++selfHostPttGeneration;selfHostPttPending=true;selfHostPttArmed=false;
  const started=await window.kozzyNative.pttStart().catch(()=>false);
  if(generation!==selfHostPttGeneration)return;
  selfHostPttPending=false;
  if(selfHostCall!==call||!call.state().ptt){stopGlobalPtt();return;}
  selfHostGlobalPtt=started;selfHostControls(call.state());
  if(!started)toast('Global bas-konuş bu oturumda desteklenmiyor; pencere içinde V kullan.','error');
 }
}
async function selfHostExternalEpoch(commit,info,roomId,currentEpoch){
 const groupId=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('kozzychat-v4-room:'+roomId))).subarray(0,16);
 const envelope=b64urlToBytes(commit);
 if(info==null)return KozzyExternalEpoch.readEpoch(envelope,'commit',groupId);
 // OpenMLS already validated GroupInfo when creating this external commit; framing
 // only corrects the transport metadata, never the signed/encrypted MLS payload.
 return KozzyExternalEpoch.externalCommitEpoch(envelope,b64urlToBytes(info),groupId,currentEpoch);
}
function selfBinding(){
 const r=state.roomStatus?.room;
 if(!r||r.id!==state.selectedRoom?.id||r.cryptoState!=='ACTIVE'||state.roomStatus.pendingCommit||!membershipActive()||state.verifiedCryptoEpoch!==r.currentEpoch||state.verifiedCryptoRoomId!==r.id)throw Error('Önce güvenli oda üyeliği gerekli.');
 const active=state.roomStatus.members.filter(m=>m.state==='ACTIVE'&&!m.revoked).map(m=>m.deviceId).sort();
 if(active.length>4||!active.includes(state.identity.deviceId))throw Error('Oda üyeliği doğrulanamadı');
 return {roomId:r.id,epoch:r.currentEpoch,hash:r.groupInfoHash,active};
}
function sameSelfBinding(b){if(JSON.stringify(selfBinding())!==JSON.stringify(b))throw Error('MLS üyeliği değişti.');}
async function selfSignal(message){
 const b=selfBinding();if(message.roomId!==b.roomId||message.epoch!==b.epoch||message.hash!==b.hash)throw Error('Eski medya sinyali');
 // Presence is a short-lived signed-command hint, not an MLS event. SDP remains encrypted and authenticated by MLS.
 if(message.kind==='hello'||message.kind==='bye')return api(ACTION.ROOM_EVENT_READ,{roomId:b.roomId,presence:{op:message.kind,sessionId:message.sessionId,epoch:b.epoch,hash:b.hash}});
 const eventId=await rpc('id.random',{prefix:'evt'});
 const encrypted=await rpc('mls.createMessage',{roomId:b.roomId,plaintext:JSON.stringify(message),eventId,epoch:b.epoch});
 await api(ACTION.ROOM_EVENT_APPEND,{eventId,roomId:b.roomId,kind:'mls.application',epoch:b.epoch,payload:encrypted.messageBytes,payloadHash:await hashPayload(encrypted.messageBytes),metadata:{}});
 await rpc('outbox.ack',{id:eventId});
}
async function selfHostName(){
 return new Promise((resolve,reject)=>openModal({title:'NodEx görüşmesine katıl',html:'<div class="stack"><label>Takma adın<input name="nickname" maxlength="48" required autofocus></label><p>Hesap açman veya program kurman gerekmiyor.</p></div>',submit:'Devam et',onSubmit:async f=>{const n=String(f.get('nickname')).trim();if(!n)throw Error('Takma ad gerekli');resolve(n);},onCancel:()=>reject(Error('Katılım iptal edildi'))}));
}
async function bootstrapSelfHost(){
 if(!state.capabilities.selfHosted)return;selfHostSettingsUi();if(!state.identity.isInstanceAdmin)return;
 if(!state.groups.length){
  const groupId=await rpc('id.random',{prefix:'grp'});await rpc('label.set',{id:groupId,name:'Arkadaşlar'});
  await api(ACTION.GROUP_CREATE,{groupId});await refreshGroups();
 }
 if(!state.selectedRoom){
  const groupId=state.groups[0].id;
  await selectGroup(groupId);
  if(!state.rooms.length){
   const roomId=await rpc('id.random',{prefix:'room'});await rpc('label.set',{id:roomId,name:'Genel'});
   const m=await rpc('mls.createRoom',{roomId});
   await api(ACTION.ROOM_CREATE,{roomId,groupId,kind:'voice',visibility:'open',epoch:Number(m.epoch),groupInfo:m.groupInfoBytes,groupInfoHash:await hashGroupInfo(m.groupInfoBytes)});
   await refreshRooms();
  }
  await selectRoom(state.rooms[0].id);
 }
 const b=createButton('Davet bağlantısı oluştur',()=>openGroupInviteModal(),'primary');b.id='selfhost-invite';els.adminButton.after(b);
}
function selfHostControls(s){
 document.getElementById('hold-to-talk').hidden=!s.ptt;
 if(s.micLost){if(selfHostGlobalPtt||selfHostPttPending)stopGlobalPtt();if(!selfHostMicLossNotified){selfHostMicLossNotified=true;toast('Mikrofon bağlantısı kesildi. Ses kapatıldı; ayarlardan aygıt seçip mikrofonu veya bas-konuşu yeniden aç.','error');}}else selfHostMicLossNotified=false;
 els.joinRoom.classList.add('hidden');els.leaveMedia.classList.remove('hidden');els.renewMedia.classList.add('hidden');
 els.mic.disabled=s.ptt;els.ptt.disabled=false;els.camera.disabled=true;els.screen.disabled=false;
 els.mic.textContent=s.micOn?'🔇 Mikrofonu kapat':'🎙 Mikrofonu aç';els.ptt.textContent=s.ptt?'Bas-konuşu kapat':'Bas-konuş (V)';els.screen.textContent=s.screen?'🖥 Paylaşımı durdur':'🖥 Ekran paylaş';
 els.mediaStatus.textContent=s.micLost?'Mikrofon bağlantısı kesildi · aygıtı seçip yeniden aç':s.error||('Doğrudan şifreli bağlantı · '+s.connected+' bağlı / '+s.peers+' eş · '+(s.ptt?(selfHostGlobalPtt?'Global kısayol (varsayılan F8)':(matchMedia('(pointer:coarse)').matches?'Basılı tutarak konuş':'V ile konuş')):'mikrofon '+(s.micOn?'açık':'kapalı'))+(s.noiseMode==='rnnoise'?' · RNNoise':s.noiseMode==='browser'?' · Tarayıcı gürültü engelleme':'')+(s.screen?(s.systemAudio?' · Ekran + sistem sesi':' · Ekran (sistem sesi yok)'):''));
}
function stopSelfHost(){const c=selfHostCall;selfHostCall=null;c?.close();}
async function connectSelfHost(){
 if(selfHostCall||selfHostOpening||!membershipActive())return;
 selfHostOpening=true;
 try{
  if(!await verifyRoomCryptoState(state.roomStatus.room,{force:true}))throw Error('MLS oda doğrulaması gerekli');
  const roomId=selfBinding().roomId;
  openModal({title:'Sesli görüşme',html:'<div class="stack"><p>Doğrudan bağlantıda katılımcılar birbirlerinin IP adreslerini görebilir. Onay verdiğinde aynı odanın güncel, doğrulanmış üyeleriyle bağlantı kurulur. Mikrofon başlangıçta kapalıdır. Ücretsiz STUN ile bağlantı mümkün değilse görüşme kurulamayabilir. İsteğe bağlı kendi TURN röleni ayarlardan tanımlayabilirsin.</p></div>',submit:'Görüşmeye katıl',onSubmit:async()=>{
   if(selfHostCall)return;
   // An invitation may have opened this consent dialog at an older epoch.
   // Consent is for the current verified members of this same room, never a
   // captured stale MLS epoch or a different room.
   if(state.selectedRoom?.id!==roomId)throw Error('Oda değişti; görüşmeye yeniden katıl.');
   await refreshRoomStatusOnly();
   if(state.selectedRoom?.id!==roomId||!membershipActive())throw Error('Oda üyeliği değişti.');
   if(!await verifyRoomCryptoState(state.roomStatus.room,{force:true}))throw Error('Güncel MLS oda doğrulaması gerekli.');
   const binding=selfBinding();if(binding.roomId!==roomId)throw Error('Oda değişti.');
   if(selfHostCall)return;
   const tiles=new Map();
   const call=createSelfHostCall({deviceId:state.identity.deviceId,binding,send:selfSignal,check:sameSelfBinding,members:()=>binding.active,
    onTrack(id,track,kind){
     if(!track){for(const [key,t] of tiles)if(key.startsWith(id+':')){t.remove();tiles.delete(key);}updateMediaEmpty();return;}
     const key=id+':'+kind;if(tiles.has(key))tiles.get(key).remove();
     const tile=document.createElement('div');tile.className='media-tile';
     const label=document.createElement('strong');label.textContent=shortId(id)+' · '+kind;
     const el=document.createElement(kind==='screen'?'video':'audio');el.autoplay=true;el.playsInline=true;el.controls=true;el.srcObject=new MediaStream([track]);tile.append(label,el);tiles.set(key,tile);els.mediaGrid.append(tile);updateMediaEmpty();
     selfHostApplySpeaker(el).catch(()=>{});el.play().catch(()=>els.audioUnlock.classList.remove('hidden'));
    },onState:selfHostControls,onClose(reason){document.getElementById('hold-to-talk').hidden=true;setRoomPane('chat');clearInterval(selfHostStatsTimer);const t=document.querySelector('#v6-quality-status');if(t)t.textContent='Görüşme sona erdi.';stopGlobalPtt();if(selfHostCall===call)selfHostCall=null;for(const t of tiles.values())t.remove();tiles.clear();updateMediaEmpty();els.joinRoom.classList.remove('hidden');els.leaveMedia.classList.add('hidden');els.mediaStatus.textContent=reason;for(const b of [els.mic,els.ptt,els.screen,els.camera])b.disabled=true;}
   });
   setRoomPane('call');selfHostMicLossNotified=false;selfHostCall=call;try{await call.start();startSelfHostStats();}catch(e){call.close();throw e;}
  }});
 }finally{selfHostOpening=false;}
}
let selfHostStatsTimer=null,selfHostStatsBusy=false;
function startSelfHostStats(){clearInterval(selfHostStatsTimer);selfHostStatsTimer=setInterval(async()=>{const call=selfHostCall;if(!call||selfHostStatsBusy)return;selfHostStatsBusy=true;try{const r=selfHostReport(await call.stats());if(selfHostCall!==call)return;const t=document.querySelector('#v6-quality-status');if(t)t.textContent=r.length?r.map((v,i)=>'Eş '+(i+1)+': '+v.route+' · '+(v.rttMs??'—')+' ms'+(v.outWidth?' · Gönderim '+v.outWidth+'×'+v.outHeight+' '+v.outFps+' FPS ('+v.limit+', '+v.codec+', '+(v.encoder||'bilinmiyor')+', '+(v.powerEfficientEncoder===true?'güç verimli':v.powerEfficientEncoder===false?'güç verimli değil':'verimlilik bilinmiyor')+(v.availableMbps!=null?', '+v.availableMbps+' Mbps ağ tahmini':'')+(v.encodeMs!=null?', '+v.encodeMs+' ms/kare':'')+')':'')+(v.inWidth?' · Alım '+v.inWidth+'×'+v.inHeight+' '+v.inFps+' FPS':'')).join(' | '):'Medya bağlantısı bekleniyor. CGNAT/NAT nedeniyle doğrudan bağlantı kurulamayabilir.';}catch{}finally{selfHostStatsBusy=false;}},3000);}
function selfHostSettingsUi(){if(document.querySelector('#v6-media-settings'))return;const b=createButton('Ses / görüntü ayarları',()=>selfHostOpenSettings().catch(e=>toast(e.message,'error')));b.id='v6-media-settings';els.mediaStatus.after(b);const t=document.createElement('p');t.id='v6-quality-status';t.textContent='';b.after(t);}
function bindSelfHost(){
 const route=(el,fn)=>el.addEventListener('click',e=>{if(!state.capabilities?.selfHosted)return;e.stopImmediatePropagation();if(selfHostCall)Promise.resolve(fn(selfHostCall)).catch(err=>toast(err.message,'error'));},true);
 route(els.mic,c=>c.toggleMic());route(els.ptt,toggleSelfHostPtt);route(els.screen,c=>c.screen());route(els.leaveMedia,c=>c.close());route(els.camera,()=>{});route(els.renewMedia,()=>{});route(els.audioUnlock,()=>{for(const e of els.mediaGrid.querySelectorAll('audio,video'))e.play().catch(()=>{});els.audioUnlock.classList.add('hidden');});
 window.addEventListener('keydown',e=>{if(selfHostCall&&!selfHostGlobalPtt&&e.code==='KeyV'&&!e.repeat&&!PushToTalk.editable(e.target)){e.preventDefault();selfHostCall.press();}});
 window.addEventListener('keyup',e=>{if(e.code==='KeyV'&&!selfHostGlobalPtt)selfHostCall?.release();});
 window.addEventListener('blur',()=>{if(!selfHostGlobalPtt)selfHostCall?.release();});window.addEventListener('offline',()=>{selfHostCall?.release();els.mediaStatus.textContent='Ağ kesildi; bağlantı yeniden deneniyor…';});window.addEventListener('online',()=>selfHostCall?.recover());window.addEventListener('pagehide',()=>{stopSelfHost();selfHostSettings.turnSecret='';selfHostSettings.turnUser='';});document.addEventListener('visibilitychange',()=>{if(document.hidden&&!selfHostGlobalPtt)selfHostCall?.release();});document.addEventListener('focusin',e=>{if(PushToTalk.editable(e.target)&&!selfHostGlobalPtt)selfHostCall?.release();});
}
bindSelfHost();

// Branding only, no protocol or storage identifier changes.
document.title='NodEx';
