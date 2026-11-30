// Renderer integration for the explicitly enabled Realtime protocol.
// No capture before consent, no silent retry or downgrade to another media service.
import {createRealtimeClient} from './realtime-client.mjs';
const bytes=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
export function createMediaUi({rpc,command,binding,deviceId,activeDeviceIds,assertBinding,onTrack,onClosed,onState=()=>{},mediaDevices=navigator.mediaDevices,workerFactory=()=>new Worker('/frame-transform-worker.mjs',{type:'module'}),clientFactory=createRealtimeClient}){
 let closed=false,driver=null,frameKey=null,poll=null,busy=false,ptt=false,mic=false,micTrack=null;
 const capture=new Set(),workers=new Set();
 function close(reason='Görüşme sona erdi'){
  if(closed)return;closed=true;clearInterval(poll);
  for(const track of capture)try{track.stop();}catch{}
  for(const worker of workers){try{worker.postMessage({type:'revoke'});worker.terminate();}catch{}}
  frameKey?.fill(0);frameKey=null;driver?.close(reason);onClosed(reason);
 }
 function assertLive(){if(closed)throw Error('Görüşme kapalı');assertBinding(binding);}
 function add(stream,kind,expected){
  assertLive();
  const tracks=stream.getTracks();for(const t of tracks)capture.add(t);
  const chosen=tracks.filter(t=>t.kind===expected);
  if(chosen.length!==1){for(const t of tracks)t.stop();throw Error('Yakalama aygıtı geçersiz');}
  const t=chosen[0];t.addEventListener('ended',()=>close('Yakalama sona erdi'),{once:true});return {kind,track:t};
 }
 async function obtain(promise){
  const stream=await promise;
  if(closed){stream.getTracks().forEach(t=>t.stop());throw Error('Yakalama iptal edildi');}
  for(const t of stream.getTracks())capture.add(t);assertLive();return stream;
 }
 function transform(endpoint,context,mode,extra){
  assertLive();if(!frameKey)throw Error('MLS anahtarı yok');
  const w=workerFactory();workers.add(w);w.onmessage=e=>{if(e.data?.type==='fatal')close('Şifreli medya dönüştürücüsü durdu');};w.onerror=()=>close('Medya worker hatası');
  endpoint.transform=new RTCRtpScriptTransform(w,{mode,context,frameKey:frameKey.slice(),signed:true,...extra});
  return {close(){w.postMessage({type:'revoke'});w.terminate();workers.delete(w);}};
 }
 async function start({microphone=false,screen=false,systemAudio=false}={}){
  if(busy||driver||closed)throw Error('Görüşme zaten hazırlanıyor');
  busy=true;
  try{
   assertLive();
   if(!globalThis.isSecureContext||typeof RTCRtpScriptTransform!=='function')throw Error('Şifreli medya desteği yok');
   const tracks=[];
   // getDisplayMedia is invoked directly from the user's explicit click.
   if(screen){
    const stream=await obtain(mediaDevices.getDisplayMedia({video:{width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30,max:30}},audio:systemAudio}));
    tracks.push(add(stream,'screen','video'));
    const audio=stream.getAudioTracks();
    if(systemAudio){if(audio.length!==1)throw Error('Seçilen ekranın sistem sesi kullanılamıyor');tracks.push(add(stream,'system-audio','audio'));}
    else audio.forEach(t=>t.stop());
   }
   if(microphone){
    const stream=await obtain(mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false}));
    const entry=add(stream,'mic','audio');micTrack=entry.track;micTrack.enabled=false;tracks.push(entry);
   }
   const f=await rpc('mls.exportFrameKey',{roomId:binding.roomId});assertLive();
   if(Number(f.epoch)!==binding.epoch)throw Error('MLS epoch uyuşmuyor');frameKey=bytes(f.frameKeyBytes);if(frameKey.length!==32)throw Error('MLS anahtarı geçersiz');
   driver=clientFactory({command,binding,deviceId,assertBinding,
    sealDescriptor:p=>rpc('media.sealDescriptor',{binding,...p}),
    openDescriptor:(descriptor,expectedDeviceId)=>rpc('media.openDescriptor',{binding,descriptor,expectedDeviceId,activeDeviceIds:activeDeviceIds()}),
    installSender:async(sender,c)=>{
     const pair=await crypto.subtle.generateKey('Ed25519',false,['sign','verify']);assertLive();
     const publicKey=new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey));assertLive();
     return {...transform(sender,c,'send',{signingKey:pair.privateKey}),publicKey};
    },
    installReceiver:(receiver,c,auth)=>transform(receiver,c,'receive',{publicKey:auth.publicKey}),
    onTrack,onClosed:reason=>close(reason)
   });
   await driver.start(tracks);assertLive();
   // Await each pull; never queue unbounded negotiations.
   let pulling=false;
   poll=setInterval(async()=>{if(pulling||closed)return;pulling=true;try{assertLive();await driver.pull();}catch{close('Medya bağlantısı kesildi');}finally{pulling=false;}},2500);
   onState({microphone:!!micTrack,screen,systemAudio,mic:false,ptt:false});
  }catch(e){close('Görüşme başlatılamadı');throw e;}finally{busy=false;}
 }
 function setMic(enabled){assertLive();if(!micTrack||!driver)throw Error('Mikrofon katılım sırasında hazırlanmadı');mic=!!enabled;driver.setMicEnabled(mic);onState({mic,ptt,microphone:true});}
 function setPtt(enabled){assertLive();if(!micTrack)throw Error('Mikrofon hazır değil');ptt=!!enabled;setMic(false);}
 return Object.freeze({start,close,toggleMic(){if(ptt)return;setMic(!mic);},togglePtt(){setPtt(!ptt);},press(){if(ptt)setMic(true);},release(){if(ptt&&!closed)setMic(false);},state:()=>({closed,mic,ptt,microphone:!!micTrack})});
}
