import {freshStreamContext} from './frame-crypto.mjs';
const delay=n=>new Promise(r=>setTimeout(r,n));
function waitGather(pc){if(pc.iceGatheringState==='complete')return Promise.resolve();return new Promise((resolve,reject)=>{const timeout=setTimeout(()=>{pc.removeEventListener('icegatheringstatechange',change);reject(Error('ICE timeout'));},10000);function change(){if(pc.iceGatheringState==='complete'){clearTimeout(timeout);pc.removeEventListener('icegatheringstatechange',change);resolve();}}pc.addEventListener('icegatheringstatechange',change);});}
window.runEncodedSmoke=async function(fixture){
 if(!globalThis.isSecureContext||typeof RTCRtpScriptTransform!=='function')throw Error('Encoded transforms unavailable');
 const sendWorker=new Worker('/frame-transform-worker.mjs',{type:'module'}),recvWorker=new Worker('/frame-transform-worker.mjs',{type:'module'});
 const stats=new Map();let fatal=false;
 for(const worker of [sendWorker,recvWorker]){
  worker.onmessage=e=>{if(e.data.type==='fatal')fatal=true;else if(e.data.type==='stats')stats.set(e.data.mode+':'+e.data.id,e.data);};
  worker.onerror=()=>fatal=true;
 }
 const a=new RTCPeerConnection({iceServers:[]}),b=new RTCPeerConnection({iceServers:[]});
 const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;const ctx=canvas.getContext('2d');let tick=0;
 const draw=()=>{ctx.fillStyle='rgb('+(tick++%255)+',55,110)';ctx.fillRect(0,0,320,180);ctx.fillStyle='white';ctx.fillRect(tick%280,30,40,40);};
 draw();const timer=setInterval(draw,33);
 const video=canvas.captureStream(30).getVideoTracks()[0];
 const audioContext=new AudioContext(),osc=audioContext.createOscillator(),dest=audioContext.createMediaStreamDestination();
 const gain=audioContext.createGain();gain.gain.value=.05;osc.frequency.value=440;osc.connect(gain).connect(dest);osc.start();await audioContext.resume();
 const audio=dest.stream.getAudioTracks()[0],contexts={};
 try{
  for(const [track,kind,codec] of [[video,'screen','VP8'],[audio,'mic','opus']]){
   const c=freshStreamContext({roomId:'room_'+'R'.repeat(24),deviceId:fixture.aliceId,epoch:1,kind,codec});
   contexts[track.kind]=c;
   const t=a.addTransceiver(track,{direction:'sendonly'});
   const choices=RTCRtpSender.getCapabilities(track.kind).codecs.filter(x=>x.mimeType.toLowerCase()===track.kind+'/'+codec.toLowerCase());
   if(!choices.length)throw Error('Required codec unavailable');
   t.setCodecPreferences(choices);
   t.sender.transform=new RTCRtpScriptTransform(sendWorker,{mode:'send',context:c,frameKey:new Uint8Array(fixture.alice)});
  }
  b.ontrack=e=>{
   const c=contexts[e.track.kind];
   e.receiver.transform=new RTCRtpScriptTransform(recvWorker,{mode:'receive',context:c,frameKey:new Uint8Array(fixture.bob)});
   const el=document.getElementById(e.track.kind==='video'?'video':'audio');
   el.srcObject=new MediaStream([e.track]);void el.play().catch(()=>{});
  };
  await a.setLocalDescription(await a.createOffer());await waitGather(a);
  await b.setRemoteDescription(a.localDescription);
  for(const t of b.getTransceivers()){
   const kind=t.receiver.track.kind,codec=contexts[kind].codec;
   t.setCodecPreferences(RTCRtpReceiver.getCapabilities(kind).codecs.filter(x=>x.mimeType.toLowerCase()===kind+'/'+codec.toLowerCase()));
  }
  await b.setLocalDescription(await b.createAnswer());await waitGather(b);
  await a.setRemoteDescription(b.localDescription);
  async function measures(){
   let frames=0,packets=0,samples=0,width=0,height=0;
   for(const r of (await b.getStats()).values()){
    if(r.type==='inbound-rtp'&&r.kind==='video'){frames=r.framesDecoded||0;width=r.frameWidth||0;height=r.frameHeight||0;}
    if(r.type==='inbound-rtp'&&r.kind==='audio'){packets=r.packetsReceived||0;samples=r.totalSamplesReceived||0;}
   }
   const sentVideo=stats.get('send:'+contexts.video.streamId)?.count||0,recvVideo=stats.get('receive:'+contexts.video.streamId)?.count||0,sentAudio=stats.get('send:'+contexts.audio.streamId)?.count||0,recvAudio=stats.get('receive:'+contexts.audio.streamId)?.count||0;
   return {frames,packets,samples,width,height,sentVideo,recvVideo,sentAudio,recvAudio};
  }
  let m;
  for(let i=0;i<60;i++){
   if(fatal)throw Error('Encoded transform failed');
   m=await measures();
   if(m.frames>=10&&m.samples>0&&m.packets>=20&&m.recvVideo>=10&&m.recvAudio>=20&&m.sentVideo>=10&&m.sentAudio>=20)break;
   await delay(250);
  }
  if(!m||m.frames<10||m.samples<=0||m.packets<20||m.recvVideo<10||m.recvAudio<20||m.sentVideo<10||m.sentAudio<20||m.width!==320||m.height!==180||fatal)throw Error('Encoded media did not decode: '+JSON.stringify(m));
  // Stop decrypting immediately on local epoch invalidation.
  recvWorker.postMessage({type:'revoke'});await delay(800);
  const before=await measures();await delay(1400);const after=await measures();
  if(after.frames>before.frames+1||after.recvVideo!==before.recvVideo||after.recvAudio!==before.recvAudio)throw Error('Revocation allowed new decoded frames');
  return {pass:true,transport:'local peer-to-peer fixture (not SFU or TURN)',media:m,revocation:{before,after}};
 }finally{
  clearInterval(timer);video.stop();audio.stop();a.close();b.close();sendWorker.terminate();recvWorker.terminate();osc.stop();await audioContext.close();
  fixture.alice.fill(0);fixture.bob.fill(0);
 }
};
