// Direct WebRTC mesh, with SDP and presence carried in existing MLS ciphertext.
// No paid relay. Peers see IP addresses; a restrictive NAT may prevent media.
function createSelfHostCall({deviceId,binding,send,check,members,onTrack,onState,onClose,iceServers=selfHostIceOptions().iceServers,iceTransportPolicy=selfHostIceOptions().iceTransportPolicy}){
 const sessionId=crypto.randomUUID(),peers=new Map(),local={mic:null,screen:null,system:null},kinds=['mic','screen','system'];
 let closed=false,timer,queue=Promise.resolve(),micOn=false,ptt=false,busy=false,micPipeline=null,systemPipeline=null,signalFailures=0;
 const failed=()=>{if(++signalFailures>=12)close('Sinyalleşme uzun süre kesildi; yeniden katıl.');else onState({...state(),error:'Bağlantı kesildi, yeniden deneniyor…'});};
 const state=()=>({micOn,ptt,screen:!!local.screen,systemAudio:!!local.system,noiseMode:micPipeline?.mode||'off',connected:[...peers.values()].filter(p=>p.pc.connectionState==='connected').length,peers:peers.size});
 const emit=()=>onState(state());
 const live=()=>{if(closed)throw Error('Görüşme kapandı');check(binding);};
 const publish=(kind,fields={})=>{const job=queue.then(()=>{live();return send({type:'p2p-v6',kind,sessionId,roomId:binding.roomId,epoch:binding.epoch,hash:binding.hash,at:Date.now(),...fields});});queue=job.catch(()=>{});return job;};
 function remove(id,expected){const p=peers.get(id);if(!p||(expected&&p!==expected))return;peers.delete(id);p.pc.onconnectionstatechange=null;p.pc.close();onTrack(id,null);emit();}
 function close(reason='Görüşme kapandı'){
  if(closed)return;
  try{check(binding);void send({type:'p2p-v6',kind:'bye',sessionId,roomId:binding.roomId,epoch:binding.epoch,hash:binding.hash,at:Date.now()}).catch(()=>{});}catch{}
  closed=true;clearInterval(timer);
  micPipeline?.stop();micPipeline=null;systemPipeline?.stop();systemPipeline=null;void window.kozzyNative?.audioStop().catch(()=>{});for(const t of Object.values(local))t?.stop();for(const id of [...peers.keys()])remove(id);onClose(reason);
 }
 async function gather(pc){
  if(pc.iceGatheringState==='complete')return;
  await new Promise(resolve=>{let timeout;const end=()=>{clearTimeout(timeout);pc.removeEventListener('icegatheringstatechange',change);resolve();};const change=()=>{if(pc.iceGatheringState==='complete')end();};timeout=setTimeout(end,iceServers.some(s=>String(s.urls).startsWith('turn'))?10000:7000);pc.addEventListener('icegatheringstatechange',change);change();});
  live();
 }
 function makePeer(id,remoteSession,initiator){
  if(peers.size>=3)throw Error('En fazla dört katılımcı desteklenir.');
  const pc=new RTCPeerConnection({iceServers,iceTransportPolicy,bundlePolicy:'max-bundle'}),p={pc,remoteSession,last:Date.now(),created:Date.now(),slots:[],chain:Promise.resolve(),attempt:crypto.randomUUID(),disconnectedAt:0};
  peers.set(id,p);
  pc.onconnectionstatechange=()=>{if(closed)return;if(['failed','closed'].includes(pc.connectionState)){remove(id,p);onState({...state(),error:'Doğrudan bağlantı kesildi; yeniden deneniyor.'});}else {p.disconnectedAt=pc.connectionState==='disconnected'?(p.disconnectedAt||Date.now()):0;emit();}};
  pc.ontrack=e=>{if(!closed&&peers.get(id)===p){const index=pc.getTransceivers().indexOf(e.transceiver);if(index>=0&&index<3)onTrack(id,e.track,kinds[index]);}};
  if(initiator)for(const k of kinds){const t=pc.addTransceiver(k==='screen'?'video':'audio',{direction:'sendrecv'});if(k==='screen')selfHostPreferCodec(t);p.slots.push(t);}
  return p;
 }
 async function tracks(p){
  for(let i=0;i<kinds.length;i++){
   const t=p.slots[i];if(!t)throw Error('Medya kanalı eksik');
   await t.sender.replaceTrack(local[kinds[i]]);
   if(kinds[i]==='screen')await selfHostTuneVideo(t.sender,binding.active.length-1);
  }
 }
 async function offer(id,p){
  await tracks(p);await p.pc.setLocalDescription(await p.pc.createOffer());await gather(p.pc);
  if(peers.get(id)!==p)return;await publish('offer',{to:id,toSession:p.remoteSession,attempt:p.attempt,sdp:p.pc.localDescription.toJSON()});
 }
 async function receive(m,id){
  if(closed)return;live();
  if(!m||m.type!=='p2p-v6'||m.roomId!==binding.roomId||m.epoch!==binding.epoch||m.hash!==binding.hash||!Number.isFinite(m.at)||Math.abs(Date.now()-m.at)>30000||typeof m.sessionId!=='string'||!/^[a-f0-9-]{36}$/.test(m.sessionId)||id===deviceId||!members().includes(id))return;
  if(m.kind==='hello'){
   let p=peers.get(id);
   if(p&&p.remoteSession!==m.sessionId){remove(id);p=null;}
   if(p){p.last=Date.now();return;}
   if(deviceId.localeCompare(id)<0){
    p=makePeer(id,m.sessionId,true);p.chain=offer(id,p).catch(()=>{remove(id,p);onState({...state(),error:'Ses bağlantısı hazırlanamadı.'});});
   }
   return;
  }
  const p=peers.get(id);
  if(m.kind==='bye'){if(p?.remoteSession===m.sessionId)remove(id);return;}
  if(m.to!==deviceId||m.toSession!==sessionId||typeof m.attempt!=='string'||! /^[a-f0-9-]{36}$/.test(m.attempt)||!m.sdp||typeof m.sdp.sdp!=='string'||m.sdp.sdp.length>100000)return;
  if(m.kind==='offer'&&m.sdp.type==='offer'&&deviceId.localeCompare(id)>0){
   if(p?.remoteSession===m.sessionId&&p.attempt===m.attempt)return;
   if(p)remove(id,p);
   const q=makePeer(id,m.sessionId,false);q.attempt=m.attempt;
   q.chain=(async()=>{await q.pc.setRemoteDescription(m.sdp);q.slots=q.pc.getTransceivers();if(q.slots.length!==3||q.slots[0].receiver.track.kind!=='audio'||q.slots[1].receiver.track.kind!=='video'||q.slots[2].receiver.track.kind!=='audio')throw Error('Unexpected track layout');for(const t of q.slots)t.direction='sendrecv';selfHostPreferCodec(q.slots[1]);await tracks(q);await q.pc.setLocalDescription(await q.pc.createAnswer());await gather(q.pc);if(peers.get(id)===q)await publish('answer',{to:id,toSession:q.remoteSession,attempt:q.attempt,sdp:q.pc.localDescription.toJSON()});})().catch(()=>remove(id,q));
  }else if(m.kind==='answer'&&m.sdp.type==='answer'&&p?.remoteSession===m.sessionId&&p.attempt===m.attempt&&deviceId.localeCompare(id)<0){
   p.chain=p.chain.then(async()=>{if(p.pc.signalingState==='have-local-offer')await p.pc.setRemoteDescription(m.sdp);}).catch(()=>remove(id,p));
  }
 }
 const announce=()=>{if(!closed)void publish('hello').then(()=>{signalFailures=0;}).catch(failed);};
 function recover(){if(closed)return;for(const [id,p] of peers)if(p.pc.connectionState!=='connected')remove(id,p);announce();}
 async function start(){
  live();await publish('hello');if(closed)return;timer=setInterval(()=>{try{live();for(const [id,p] of peers)if(!members().includes(id)||Date.now()-p.last>20000||p.pc.connectionState!=='connected'&&Date.now()-p.created>25000||p.disconnectedAt&&Date.now()-p.disconnectedAt>8000)remove(id,p);announce();}catch{close('MLS üyeliği değişti; yeniden katıl');}},5000);emit();
 }
 async function updateTracks(){live();for(const p of peers.values()){if(p.slots.length===3)await tracks(p);}emit();}
 async function prepareMic(){
  live();if(local.mic)return;
  const audio={echoCancellation:true,noiseSuppression:true,autoGainControl:true};if(selfHostSettings.mic)audio.deviceId={exact:selfHostSettings.mic};
  const stream=await navigator.mediaDevices.getUserMedia({audio,video:false});
  if(closed){stream.getTracks().forEach(t=>t.stop());throw Error('Görüşme kapandı');}
  const raw=stream.getAudioTracks()[0];if(!raw)throw Error('Mikrofon bulunamadı');raw.enabled=false;
  micPipeline=selfHostSettings.noise?await createSelfHostNoisePipeline(stream):{track:raw,mode:'browser',setEnabled:v=>{raw.enabled=!!v;},stop:()=>raw.stop()};
  if(closed){micPipeline.stop();micPipeline=null;return;}
  local.mic=micPipeline.track;local.mic.enabled=false;raw.onended=()=>{micPipeline?.stop();micPipeline=null;local.mic=null;micOn=false;emit();};await updateTracks();
 }
 function mic(value){if(closed||!local.mic)return;micOn=!!value;micPipeline?.setEnabled(micOn);local.mic.enabled=micOn;emit();}
 async function once(fn){if(busy||closed)return;busy=true;try{await fn();}finally{busy=false;}}
 function toggleMic(){return once(async()=>{if(ptt)return;if(micOn){mic(false);micPipeline?.stop();micPipeline=null;local.mic=null;await updateTracks();return;}await prepareMic();mic(true);});}
 function togglePtt(){return once(async()=>{if(!ptt)await prepareMic();ptt=!ptt;mic(false);if(!ptt){micPipeline?.stop();micPipeline=null;local.mic=null;await updateTracks();}emit();});}
 function screen(){return once(async()=>{
  live();
  if(local.screen){local.screen.onended=null;local.screen.stop();systemPipeline?.stop();systemPipeline=null;local.system?.stop();local.screen=local.system=null;return updateTracks();}
  const q=selfHostVideoProfile();
  const stream=await navigator.mediaDevices.getDisplayMedia({video:{width:{ideal:q.width},height:{ideal:q.height},frameRate:{ideal:q.fps,max:q.fps}},audio:true});
  if(closed){stream.getTracks().forEach(t=>t.stop());return;}
  local.screen=stream.getVideoTracks()[0];local.system=stream.getAudioTracks()[0]||null;
  if(!local.screen){stream.getTracks().forEach(t=>t.stop());throw Error('Ekran seçilmedi');}
  local.screen.contentHint=q.hint;
  if(!local.system&&window.kozzyNative?.platform==='linux'){
   systemPipeline=await createSelfHostLinuxAudio(()=>{local.system=null;systemPipeline=null;if(!closed)void updateTracks().catch(()=>close());});
   if(closed||!local.screen||local.screen.readyState==='ended'){systemPipeline?.stop();systemPipeline=null;stream.getTracks().forEach(t=>t.stop());local.screen=local.system=null;return;}
   local.system=systemPipeline?.track||null;
  }
  if(local.system)local.system.onended=()=>{local.system=null;if(!closed)void updateTracks().catch(()=>close());};
  local.screen.onended=()=>{systemPipeline?.stop();systemPipeline=null;local.system?.stop();local.screen=local.system=null;if(!closed)void updateTracks().catch(()=>close());};await updateTracks();
 });}
 return {binding,start,receive,close,recover,toggleMic,togglePtt,press:()=>{if(ptt)mic(true);},release:()=>{if(ptt)mic(false);},screen,state,stats:async()=>Promise.all([...peers.values()].map(p=>p.pc.getStats()))};
}
