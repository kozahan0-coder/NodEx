// Realtime transport driver. Not a standalone UI and never an automatic fallback.
// command() must sign the exact body with the existing device identity.
// sealDescriptor/openDescriptor must bind to the verified MLS exporter and device identity;
// no plaintext/unauthenticated descriptor fallback is provided.
import {freshStreamContext} from './frame-crypto.mjs';
const TURN=new Set(['turn:turn.cloudflare.com:3478?transport=udp','turn:turn.cloudflare.com:443?transport=udp','turn:turn.cloudflare.com:3478?transport=tcp','turn:turn.cloudflare.com:80?transport=tcp','turns:turn.cloudflare.com:5349?transport=tcp','turns:turn.cloudflare.com:443?transport=tcp']);
const opaque=(v,p)=>typeof v==='string'&&new RegExp('^'+p+'_[A-Za-z0-9_-]{16,64}$').test(v);
const mid=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,32}$/.test(v);
const waitGather=(pc,signal)=>new Promise((resolve,reject)=>{
 let timer;
 const finish=e=>{clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',change);signal.removeEventListener('abort',abort);e?reject(e):resolve();};
 const change=()=>{if(pc.iceGatheringState==='complete')finish();};
 const abort=()=>finish(Error('ICE cancelled'));
 timer=setTimeout(()=>finish(Error('ICE gathering timeout')),8000);
 pc.addEventListener('icegatheringstatechange',change);signal.addEventListener('abort',abort,{once:true});
 if(signal.aborted)abort();else change();
});
function relaySDP(d,type){
 if(d?.type!==type||typeof d.sdp!=='string'||d.sdp.length>131072||!d.sdp.startsWith('v=0'))throw Error('Invalid local SDP');
 const lines=d.sdp.split(/\r?\n/),c=lines.filter(x=>x.startsWith('a=candidate:'));
 if(!c.length||c.some(x=>!/\btyp relay(?:\s|$)/.test(x)||/\braddr (?!0\.0\.0\.0\b|::\s)/.test(x)))throw Error('Local candidate disclosure');
 return {type,sdp:d.sdp};
}
export function relayConfiguration(relay,now=Date.now()){
 if(relay?.provider!=='cloudflare'||relay.iceTransportPolicy!=='relay'||!Number.isSafeInteger(relay.expiresAt)||relay.expiresAt*1000<=now+30000||relay.expiresAt*1000>now+310000||relay.iceServers?.length!==1)throw Error('Invalid relay authorization');
 const e=relay.iceServers[0];
 if(!Array.isArray(e.urls)||!e.urls.length||e.urls.some(x=>!TURN.has(x))||typeof e.username!=='string'||e.username.length<16||e.username.length>256||typeof e.credential!=='string'||e.credential.length<16||e.credential.length>256)throw Error('Invalid relay credentials');
 return {iceTransportPolicy:'relay',iceServers:[{urls:[...new Set(e.urls)],username:e.username,credential:e.credential}],bundlePolicy:'max-bundle'};
}
export function inspectRelayStats(stats){
 let count=0;
 for(const s of stats.values()){
  if(s.type!=='transport'||!s.selectedCandidatePairId)continue;
  const pair=stats.get(s.selectedCandidatePairId),local=pair&&stats.get(pair.localCandidateId);
  if(!pair||pair.state!=='succeeded'||local?.candidateType!=='relay')throw Error('Unverified selected ICE route');
  count++;
 }
 return count;
}
export function createRealtimeClient({command,binding,deviceId,sealDescriptor,openDescriptor,installSender,installReceiver,onTrack,onClosed=()=>{},assertBinding,now=Date.now,peerFactory=c=>new RTCPeerConnection(c),codecCaps=k=>RTCRtpSender.getCapabilities(k).codecs,actionPrefix='media.realtime.'}){
 if(!opaque(binding?.roomId,'room')||!opaque(deviceId,'dev')||!Number.isSafeInteger(binding.epoch)||binding.epoch<0||!/^[A-Za-z0-9_-]{43}$/.test(binding.groupInfoHash)||[command,sealDescriptor,openDescriptor,installSender,installReceiver,assertBinding,onTrack].some(f=>typeof f!=='function'))throw Error('Secure media dependencies required');
 const bound=Object.freeze({...binding}),aborter=new AbortController(),local=new Set(),remote=new Set(),received=new Set(),transforms=new Set(),expected=new Map();
 let pc=null,id=null,deadline=0,closing=false,started=false,queue=Promise.resolve(),timer=null,watchdog=null,routePending=false,renewPending=false;
 const pendingTracks=[];
 const serial=fn=>{const p=queue.then(fn);queue=p.catch(()=>{});return p;};
 const live=()=>{if(closing||aborter.signal.aborted||(deadline&&now()>=deadline))throw Error('Media lease expired');assertBinding(bound);};
 function adopt(r){
  if(!r||!opaque(r.mediaId,'med')||(id&&id!==r.mediaId)||r.roomId!==bound.roomId||r.epoch!==bound.epoch||r.groupInfoHash!==bound.groupInfoHash||!Number.isSafeInteger(r.leaseExpiresAt)||r.leaseExpiresAt<=now()||r.leaseExpiresAt>now()+25500)throw Error('Unverified media lease');
  id=r.mediaId;deadline=r.leaseExpiresAt;live();return r;
 }
 async function send(a,b={},opts={}){
  live();const r=await command(actionPrefix+a,{roomId:bound.roomId,...(id?{mediaId:id}:{}),...b},{signal:AbortSignal.any([aborter.signal,AbortSignal.timeout(10000)]),...opts});live();return r;
 }
 function close(reason='closed'){
  if(closing)return;closing=true;aborter.abort();clearInterval(timer);clearInterval(watchdog);
  for(const t of [...local,...remote])try{t.stop();}catch{}
  for(const t of transforms)try{t.close();}catch{}
  try{pc?.close();}catch{}
  // Do not wait for network to stop capture/decryption. Server lease is the backstop.
  if(id)Promise.resolve().then(()=>command(actionPrefix+'close',{roomId:bound.roomId,mediaId:id},{signal:AbortSignal.timeout(5000)})).catch(()=>{});
  onClosed(reason);
 }
 const fail=e=>{close('secure media stopped');throw e;};
 function configure(t,kind,codec){
  const choices=codecCaps(kind).filter(c=>c.mimeType.toLowerCase()===kind+'/'+codec.toLowerCase());
  if(!choices.length)throw Error('Required codec unavailable');t.setCodecPreferences(choices);
 }
 function trackEvent(e){
  try{
   live();const m=e.transceiver.mid,p=expected.get(m);
   if(!p||received.has(p.publicationId)||e.track.kind!==(p.context.kind==='screen'?'video':'audio'))throw Error('Unexpected incoming track');
   // installReceiver is synchronous: set encoded transform BEFORE rendering.
   const transform=installReceiver(e.receiver,p.context,p.auth);if(typeof transform?.close!=='function')throw Error('Receiver transform missing');
   transforms.add(transform);remote.add(e.track);received.add(p.publicationId);
   pendingTracks.push({track:e.track,deviceId:p.context.deviceId,kind:p.context.kind,publicationId:p.publicationId});
  }catch{try{e.track.stop();}catch{}close('unauthenticated incoming track');}
 }
 async function confirmRoute(){
  const until=performance.now()+8000;
  while(performance.now()<until){
   live();
   if(pc.connectionState==='connected'){
    if(inspectRelayStats(await pc.getStats())>0){
     live();for(const t of pendingTracks.splice(0))onTrack(t);return;
    }
   }
   if(['failed','closed','disconnected'].includes(pc.connectionState))throw Error('ICE connection failed');
   await new Promise(r=>setTimeout(r,100));
  }
  throw Error('Selected relay connection not established');
 }
 async function start(tracks=[]){
  return serial(async()=>{
   try{
    if(started||!Array.isArray(tracks)||tracks.length>3)throw Error('Invalid start');started=true;live();
    const kinds=new Set();
    for(const entry of tracks){
     if(!entry?.track||!['mic','screen','system-audio'].includes(entry.kind)||kinds.has(entry.kind)||entry.track.kind!==(entry.kind==='screen'?'video':'audio')||entry.track.readyState!=='live')throw Error('Invalid local capture');
     kinds.add(entry.kind);local.add(entry.track);
    }
    const auth=adopt(await send('open',{epoch:bound.epoch,groupInfoHash:bound.groupInfoHash}));
    pc=peerFactory(relayConfiguration(auth.relay,now()));
    pc.addEventListener('track',trackEvent);
    pc.addEventListener('connectionstatechange',()=>{if(['failed','closed','disconnected'].includes(pc.connectionState))close('media route lost');});
    watchdog=setInterval(()=>{try{live();if(pc.connectionState==='connected'&&!routePending){routePending=true;Promise.resolve(pc.getStats()).then(s=>{if(!inspectRelayStats(s))throw Error('Missing selected relay');}).catch(()=>close('relay validation failed')).finally(()=>routePending=false);}}catch{close('lease or membership changed');}},500);
    timer=setInterval(()=>{if(closing||!id||renewPending)return;renewPending=true;void serial(async()=>{try{adopt(await send('renew',{epoch:bound.epoch,groupInfoHash:bound.groupInfoHash}));}catch{close('lease renewal failed');}finally{renewPending=false;}});},4000);
    if(!tracks.length)return {listening:true};
    const publications=[];
    for(const entry of tracks){
     const codec=entry.kind==='screen'?'VP8':'opus';
     const context=freshStreamContext({roomId:bound.roomId,epoch:bound.epoch,deviceId,kind:entry.kind,codec});
     const options={direction:'sendonly',sendEncodings:[{maxBitrate:entry.kind==='screen'?2500000:64000,...(entry.kind==='screen'?{maxFramerate:30}:{})}]};
     const t=pc.addTransceiver(entry.track,options);configure(t,entry.track.kind,codec);
     const transform=await installSender(t.sender,context);live();
     if(typeof transform?.close!=='function'||!transform.publicKey)throw Error('Authenticated sender transform missing');
     transforms.add(transform);
     const descriptor=await sealDescriptor({context,publicKey:transform.publicKey,groupInfoHash:bound.groupInfoHash});
     if(typeof descriptor!=='string'||descriptor.length<1||descriptor.length>16384)throw Error('Missing authenticated descriptor');
     publications.push({t,kind:entry.kind,descriptor});
    }
    await pc.setLocalDescription(await pc.createOffer());await waitGather(pc,aborter.signal);
    const tracksOut=publications.map(p=>{if(!mid(p.t.mid))throw Error('Invalid local MID');return {mid:p.t.mid,kind:p.kind,descriptor:p.descriptor};});
    const r=adopt(await send('publish',{offer:relaySDP(pc.localDescription,'offer'),tracks:tracksOut}));
    await pc.setRemoteDescription(r.sessionDescription);await confirmRoute();adopt(await send('ready'));return {listening:false};
   }catch(e){return fail(e);}
  });
 }
 async function pull(){
  return serial(async()=>{
   try{
    live();if(!pc)throw Error('Not started');
    const list=await send('list');if(!Array.isArray(list)||list.length>21)throw Error('Invalid publication list');
    const wanted=[];
    for(const p of list){
     if(!opaque(p.publicationId,'pub')||!opaque(p.deviceId,'dev')||p.deviceId===deviceId||!['mic','screen','system-audio'].includes(p.kind))throw Error('Invalid publication');
     if(received.has(p.publicationId)||[...expected.values()].some(x=>x.publicationId===p.publicationId))continue;
     const auth=await openDescriptor(p.descriptor,p.deviceId,bound);
     const c=auth?.context;
     if(!c||c.roomId!==bound.roomId||c.epoch!==bound.epoch||c.deviceId!==p.deviceId||c.kind!==p.kind||c.codec!==(p.kind==='screen'?'VP8':'opus')||!auth.publicKey||auth.groupInfoHash!==bound.groupInfoHash)throw Error('Unverified remote stream descriptor');
     if(wanted.some(x=>x.publicationId===p.publicationId))throw Error('Duplicate publication');
     wanted.push({publicationId:p.publicationId,context:c,auth});
    }
    if(!wanted.length)return 0;
    const r=adopt(await send('subscribe',{publications:wanted.map(p=>p.publicationId)}));
    if(!Array.isArray(r.tracks)||r.tracks.length!==wanted.length)throw Error('Incomplete subscription');
    for(const t of r.tracks){
     const p=wanted.find(x=>x.publicationId===t.publicationId);
     if(!p||!mid(t.mid)||expected.has(t.mid)||[...expected.values()].some(x=>x.publicationId===p.publicationId))throw Error('Unexpected subscription mapping');
     expected.set(t.mid,p);
    }
    await pc.setRemoteDescription(r.sessionDescription);
    for(const t of pc.getTransceivers()){const p=expected.get(t.mid);if(p)configure(t,t.receiver.track.kind,p.context.codec);}
    await pc.setLocalDescription(await pc.createAnswer());await waitGather(pc,aborter.signal);
    adopt(await send('answer',{answer:relaySDP(pc.localDescription,'answer')}));
    await confirmRoute();adopt(await send('ready'));return wanted.length;
   }catch(e){return fail(e);}
  });
 }
 function setMicEnabled(enabled){live();for(const t of local)if(t.kind==='audio'&&t===micTrack)t.enabled=!!enabled;}
 let micTrack=null;
 return Object.freeze({start:tracks=>{micTrack=tracks?.find?.(t=>t.kind==='mic')?.track??null;return start(tracks);},pull,setMicEnabled,close,state:()=>({started,closed:closing,leaseExpiresAt:deadline})});
}
