// Direct WebRTC mesh, with SDP and presence carried in existing MLS ciphertext.
// No paid relay. Peers see IP addresses; a restrictive NAT may prevent media.
function createSelfHostCall({deviceId,binding,send,check,members,onTrack,onState,onClose,iceServers=selfHostIceOptions().iceServers,iceTransportPolicy=selfHostIceOptions().iceTransportPolicy}){
 const sessionId=crypto.randomUUID(),peers=new Map(),presence=new Map(),attempts=new Map(),local={mic:null,screen:null,system:null},kinds=['mic','screen','system'];
 let closed=false,timer,queue=Promise.resolve(),micOn=false,ptt=false,micPipeline=null,rawMic=null,micLost=false,micGeneration=0,trackQueue=Promise.resolve(),systemPipeline=null,signalFailures=0;
 const failed=()=>{if(++signalFailures>=12)close('Sinyalleşme uzun süre kesildi; yeniden katıl.');else onState({...state(),error:'Bağlantı kesildi, yeniden deneniyor…'});};
 const state=()=>({micOn,ptt,micLost,screen:!!local.screen,systemAudio:!!local.system,noiseMode:micPipeline?.mode||'off',connected:[...peers.values()].filter(p=>p.pc.connectionState==='connected').length,peers:peers.size});
 const emit=()=>onState(state());
 const live=()=>{if(closed)throw Error('Görüşme kapandı');check(binding);};
 const publish=(kind,fields={})=>{const job=queue.then(async()=>{live();const result=await send({type:'p2p-v6',kind,sessionId,roomId:binding.roomId,epoch:binding.epoch,hash:binding.hash,...fields});if(kind==='hello'&&!closed){live();observePresence(result);}return result;});queue=job.catch(()=>{});return job;};
 function remove(id,expected){const p=peers.get(id);if(!p||(expected&&p!==expected))return;peers.delete(id);p.pc.onconnectionstatechange=null;p.pc.close();onTrack(id,null);emit();}
 function close(reason='Görüşme kapandı'){
  if(closed)return;
  try{check(binding);void send({type:'p2p-v6',kind:'bye',sessionId,roomId:binding.roomId,epoch:binding.epoch,hash:binding.hash}).catch(()=>{});}catch{}
  closed=true;clearInterval(timer);
  dropMic(false);systemPipeline?.stop();systemPipeline=null;void window.kozzyNative?.audioStop().catch(()=>{});for(const t of Object.values(local))t?.stop();for(const id of [...peers.keys()])remove(id);onClose(reason);
 }
 async function gather(pc){
  if(pc.iceGatheringState==='complete')return;
  await new Promise(resolve=>{let timeout;const end=()=>{clearTimeout(timeout);pc.removeEventListener('icegatheringstatechange',change);resolve();};const change=()=>{if(pc.iceGatheringState==='complete')end();};timeout=setTimeout(end,iceServers.some(s=>String(s.urls).startsWith('turn'))?10000:7000);pc.addEventListener('icegatheringstatechange',change);change();});
  live();
 }
 function makePeer(id,remoteSession,initiator){
  if(peers.size>=3)throw Error('En fazla dört katılımcı desteklenir.');
  const pc=new RTCPeerConnection({iceServers,iceTransportPolicy,bundlePolicy:'max-bundle',iceCandidatePoolSize:1}),p={pc,remoteSession,last:performance.now(),created:performance.now(),slots:[],chain:Promise.resolve(),attempt:crypto.randomUUID(),disconnectedAt:0};
  peers.set(id,p);
  pc.onconnectionstatechange=()=>{if(closed)return;if(['failed','closed'].includes(pc.connectionState)){remove(id,p);onState({...state(),error:'Doğrudan bağlantı kesildi; yeniden deneniyor.'});}else {p.disconnectedAt=pc.connectionState==='disconnected'?(p.disconnectedAt||performance.now()):0;emit();}};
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
 // Only the signed, expiring presence snapshot can introduce a remote session.
 // A historical MLS application event cannot revive an old call.
 function observePresence(rows){
  if(!Array.isArray(rows))throw Error('Invalid presence response');
  const next=new Map(),now=performance.now();
  for(const r of rows){if(r.deviceId!==deviceId&&members().includes(r.deviceId)&&typeof r.sessionId==='string'&&/^[a-f0-9-]{36}$/.test(r.sessionId))next.set(r.deviceId,r.sessionId);}
  for(const [id,p] of peers)if(next.get(id)!==p.remoteSession)remove(id,p);
  for(const [id,remoteSession] of next){
   if(attempts.get(id)?.session!==remoteSession)attempts.delete(id);
   const p=peers.get(id);if(p){p.last=now;continue;}
   if(deviceId.localeCompare(id)<0){const q=makePeer(id,remoteSession,true);q.chain=offer(id,q).catch(()=>{remove(id,q);onState({...state(),error:'Ses bağlantısı hazırlanamadı.'});});}
  }
  presence.clear();for(const [id,s] of next)presence.set(id,s);
 }
 async function receive(m,id){
  if(closed)return;live();
  if(!m||m.type!=='p2p-v6'||m.roomId!==binding.roomId||m.epoch!==binding.epoch||m.hash!==binding.hash||typeof m.sessionId!=='string'||!/^[a-f0-9-]{36}$/.test(m.sessionId)||id===deviceId||!members().includes(id)||!['offer','answer'].includes(m.kind)||m.toSession!==sessionId)return;
  // Resolve an offer arriving before this client's next heartbeat using a fresh
  // server snapshot. The MLS ciphertext, recipient session and attempt still authenticate the SDP.
  try{await publish('hello');}catch{return;}if(closed||presence.get(id)!==m.sessionId)return;live();
  const p=peers.get(id);
  if(m.to!==deviceId||m.toSession!==sessionId||typeof m.attempt!=='string'||! /^[a-f0-9-]{36}$/.test(m.attempt)||!m.sdp||typeof m.sdp.sdp!=='string'||m.sdp.sdp.length>100000)return;
  if(m.kind==='offer'&&m.sdp.type==='offer'&&deviceId.localeCompare(id)>0){
   if(p?.remoteSession===m.sessionId&&p.attempt===m.attempt)return;
   let record=attempts.get(id);if(record?.session!==m.sessionId){record={session:m.sessionId,seen:new Set()};attempts.set(id,record);}const seen=record.seen;if(seen.has(m.attempt)||seen.size>=4096)return;seen.add(m.attempt);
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
  live();await publish('hello');if(closed)return;timer=setInterval(()=>{try{live();for(const [id,p] of peers)if(!members().includes(id)||performance.now()-p.last>20000||p.pc.connectionState!=='connected'&&performance.now()-p.created>25000||p.disconnectedAt&&performance.now()-p.disconnectedAt>8000)remove(id,p);announce();}catch{close('MLS üyeliği değişti; yeniden katıl');}},5000);emit();
 }
 async function updateTracks(){
  const job=trackQueue.then(async()=>{live();for(const p of peers.values()){if(p.slots.length===3)await tracks(p);}emit();});
  trackQueue=job.catch(()=>{});return job;
 }
 function dropMic(lost){
  ++micGeneration;const pipeline=micPipeline,raw=rawMic,track=local.mic;
  micPipeline=null;rawMic=null;local.mic=null;micOn=false;ptt=false;
  if(raw){raw.onended=null;raw.enabled=false;}
  if(track)track.enabled=false;
  try{pipeline?.setEnabled(false);}catch{}
  try{pipeline?.stop();}catch{}
  try{raw?.stop();}catch{}
  if(lost){micLost=true;emit();if(!closed)void updateTracks().catch(()=>{});}
 }
 async function prepareMic(){
  live();if(local.mic&&rawMic?.readyState==='live')return true;
  const generation=++micGeneration;
  const audio={latency:{ideal:0.02},channelCount:{ideal:1},echoCancellation:true,noiseSuppression:true,autoGainControl:true};if(selfHostSettings.mic)audio.deviceId={exact:selfHostSettings.mic};
  const stream=await navigator.mediaDevices.getUserMedia({audio,video:false});
  const raw=stream.getAudioTracks()[0];
  if(closed||generation!==micGeneration||!raw){stream.getTracks().forEach(t=>t.stop());return false;}
  rawMic=raw;raw.enabled=false;
  raw.onended=()=>{if(!closed&&rawMic===raw&&generation===micGeneration)dropMic(true);};
  const pipeline=selfHostSettings.noise?await createSelfHostNoisePipeline(stream):{track:raw,mode:'browser',setEnabled:v=>{raw.enabled=!!v;},stop:()=>raw.stop()};
  if(closed||generation!==micGeneration||raw.readyState!=='live'){
   pipeline.stop();if(!closed&&generation===micGeneration)dropMic(true);return false;
  }
  micPipeline=pipeline;local.mic=pipeline.track;local.mic.enabled=false;micLost=false;
  await updateTracks();return !closed&&generation===micGeneration&&rawMic===raw&&raw.readyState==='live';
 }
 function mic(value){
  if(closed||!local.mic||!rawMic)return;
  if(rawMic.readyState!=='live'){dropMic(true);return;}
  micOn=!!value;micPipeline?.setEnabled(micOn);local.mic.enabled=micOn;emit();
 }
 const pendingControls=new Set();
 async function once(control,fn){
  if(closed||pendingControls.has(control))return;
  pendingControls.add(control);
  try{await fn();}finally{pendingControls.delete(control);}
 }
 function toggleMic(){return once('mic',async()=>{if(ptt)return;if(micOn){dropMic(false);await updateTracks();return;}if(await prepareMic())mic(true);});}
 function togglePtt(){return once('mic',async()=>{if(ptt){dropMic(false);await updateTracks();return;}if(!await prepareMic())return;ptt=true;mic(false);emit();});}
 function screen(){return once('screen',async()=>{
  live();
  if(local.screen){local.screen.onended=null;local.screen.stop();systemPipeline?.stop();systemPipeline=null;local.system?.stop();local.screen=local.system=null;return updateTracks();}
  const q=selfHostVideoProfile();
  const stream=await navigator.mediaDevices.getDisplayMedia({video:KozzyVideoPolicy.constraints(selfHostSettings.profile),audio:true});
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
