// Local-only settings and numeric telemetry; never display or export candidate IPs.
const selfHostProfiles=Object.freeze({
 economy:{width:1280,height:720,fps:30,bitrate:2500000,hint:'motion',preference:'balanced'},
 gaming:{width:1920,height:1080,fps:60,bitrate:8500000,hint:'motion',preference:'maintain-framerate'},
 detail:{width:1920,height:1080,fps:30,bitrate:6000000,hint:'detail',preference:'maintain-resolution'}
});
const selfHostSettings={profile:'gaming',mic:'',speaker:'',noise:true,codec:'auto',turnUrl:'',turnUser:'',turnSecret:'',relayOnly:false};
function selfHostIceOptions(){
 const servers=[{urls:'stun:stun.cloudflare.com:3478'},{urls:'stun:stun.l.google.com:19302'}];
 if(selfHostSettings.turnUrl)servers.push({urls:selfHostSettings.turnUrl,username:selfHostSettings.turnUser,credential:selfHostSettings.turnSecret});
 return {iceServers:servers,iceTransportPolicy:selfHostSettings.relayOnly&&selfHostSettings.turnUrl?'relay':'all'};
}
function selfHostValidateTurn(url,user,secret){
 if(!url){if(user||secret)throw Error('TURN adresi gerekli');return;}
 if(!/^turns?:[a-zA-Z0-9.-]+(?::[0-9]{1,5})?(?:\\?transport=(?:udp|tcp))?$/.test(url)||url.length>256||user.length>256||secret.length>512||!user||!secret)throw Error('Geçerli TURN adresi, kullanıcı adı ve parola gerekli.');
}
function selfHostPreferCodec(transceiver){
 const pref=selfHostSettings.codec;if(pref==='auto'||typeof transceiver.setCodecPreferences!=='function')return;
 const list=RTCRtpReceiver.getCapabilities('video')?.codecs||[];const name='video/'+pref;
 const chosen=list.filter(c=>c.mimeType.toLowerCase()===name.toLowerCase());if(chosen.length)try{transceiver.setCodecPreferences([...chosen,...list.filter(c=>!chosen.includes(c))]);}catch{}
}
function selfHostVideoProfile(){return selfHostProfiles[selfHostSettings.profile]||selfHostProfiles.gaming;}
async function selfHostTuneVideo(sender,peerCount){
 if(!sender.track)return;
 const q=selfHostVideoProfile(),v=sender.getParameters();
 if(!v.encodings?.length)return;
 const source=sender.track.getSettings();
 v.encodings[0].scaleResolutionDownBy=Math.max(1,(source.width||q.width)/q.width,(source.height||q.height)/q.height);
 v.encodings[0].maxBitrate=Math.min(q.bitrate,Math.floor(16000000/Math.max(1,peerCount)));
 v.encodings[0].maxFramerate=q.fps;
 v.degradationPreference=q.preference;
 try{await sender.setParameters(v);}catch{const fallback=sender.getParameters();if(fallback.encodings?.length){fallback.encodings[0].maxBitrate=v.encodings[0].maxBitrate;fallback.encodings[0].maxFramerate=q.fps;await sender.setParameters(fallback).catch(()=>{});}}
}
function selfHostReport(reports){
 const result=[];
 for(const s of reports){
  const pair=[...s.values()].find(r=>r.type==='transport'&&r.selectedCandidatePairId);
  const selected=pair?s.get(pair.selectedCandidatePairId):null;
  const outbound=[...s.values()].find(r=>r.type==='outbound-rtp'&&r.kind==='video');
  const inbound=[...s.values()].find(r=>r.type==='inbound-rtp'&&r.kind==='video');
  const local=selected?s.get(selected.localCandidateId):null,remote=selected?s.get(selected.remoteCandidateId):null;
  result.push({rttMs:Number.isFinite(selected?.currentRoundTripTime)?Math.round(selected.currentRoundTripTime*1000):null,route:local?.candidateType&&remote?.candidateType?local.candidateType+'/'+remote.candidateType:'pending',outWidth:outbound?.frameWidth||0,outHeight:outbound?.frameHeight||0,outFps:Math.round(outbound?.framesPerSecond||0),inWidth:inbound?.frameWidth||0,inHeight:inbound?.frameHeight||0,inFps:Math.round(inbound?.framesPerSecond||0),limit:outbound?.qualityLimitationReason||'none',encoder:outbound?.encoderImplementation||'unknown',codec:outbound?.codecId?s.get(outbound.codecId)?.mimeType||'unknown':'unknown',powerEfficientEncoder:outbound?.powerEfficientEncoder??null});
 }
 return result;
}
async function selfHostApplySpeaker(el){if(typeof el.setSinkId==='function')await el.setSinkId(selfHostSettings.speaker);}
async function selfHostOpenSettings(){
 const devices=await navigator.mediaDevices.enumerateDevices();
 const html='<div class="stack"><label>Görüntü profili<select name="profile"><option value="gaming">Oyun · 1080p60 hedefi</option><option value="detail">Metin · 1080p30 hedefi</option><option value="economy">Ekonomik · 720p30</option></select></label><label>Video kodlayıcı tercihi<select name="codec"><option value="auto">Otomatik (önerilen)</option><option value="H264">H.264 (donanım desteği varsa)</option><option value="VP9">VP9</option><option value="AV1">AV1 (destek varsa)</option></select></label><label>Mikrofon<select name="mic"></select></label><label>Ses çıkışı<select name="speaker"></select></label><label><input type="checkbox" name="noise"> RNNoise (kapalıysa tarayıcı filtresi)</label><details><summary>İsteğe bağlı TURN rölesi</summary><p>Varsayılan ücretsiz bağlantı doğrudandır. Kendi TURN sunucun varsa yalnız bu oturum için gir; kimlik bilgileri diğer katılımcılara gönderilmez. Röle operatörü bağlantı bilgilerini görebilir.</p><label>TURN adresi<input name="turnUrl" placeholder="turns:relay.example:5349?transport=tcp" autocomplete="off"></label><label>Kullanıcı adı<input name="turnUser" autocomplete="off"></label><label>Parola<input type="password" name="turnSecret" autocomplete="new-password"></label><label><input type="checkbox" name="relayOnly"> Yalnız röle (doğrudan IP adaylarını kapat)</label></details><p>Ses aygıtı ve filtre değişikliği sonraki mikrofon açılışında uygulanır. Paylaşım profilini değiştirmek için paylaşımı, kodlayıcı tercihi için görüşmeyi yeniden başlat.</p></div>';
 openModal({title:'Ses ve görüntü ayarları',html,submit:'Kaydet',onSubmit:async form=>{
  const p=String(form.get('profile'));if(!(p in selfHostProfiles))throw Error('Geçersiz profil');
  const turnUrl=String(form.get('turnUrl')||'').trim(),turnUser=String(form.get('turnUser')||''),turnSecret=String(form.get('turnSecret')||'');selfHostValidateTurn(turnUrl,turnUser,turnSecret);if(form.get('relayOnly')==='on'&&!turnUrl)throw Error('Yalnız röle için TURN adresi gerekli.');Object.assign(selfHostSettings,{turnUrl,turnUser,turnSecret,relayOnly:form.get('relayOnly')==='on'});
  selfHostSettings.profile=p;const codec=String(form.get('codec'));selfHostSettings.codec=['auto','H264','VP9','AV1'].includes(codec)?codec:'auto';selfHostSettings.mic=String(form.get('mic')||'');selfHostSettings.speaker=String(form.get('speaker')||'');selfHostSettings.noise=form.get('noise')==='on';
  let failures=0;for(const el of els.mediaGrid.querySelectorAll('audio,video'))try{await selfHostApplySpeaker(el);}catch{failures++;}
  if(failures)toast('Seçilen ses çıkışı kullanılamadı; tarayıcı izinlerini kontrol et.','error');
 }});
 const root=els.modal;
 root.querySelector('[name=profile]').value=selfHostSettings.profile;
 root.querySelector('[name=codec]').value=selfHostSettings.codec;
 root.querySelector('[name=noise]').checked=selfHostSettings.noise;
 for(const k of ['turnUrl','turnUser','turnSecret'])root.querySelector('[name='+k+']').value=selfHostSettings[k];root.querySelector('[name=relayOnly]').checked=selfHostSettings.relayOnly;
 for(const [name,kind] of [['mic','audioinput'],['speaker','audiooutput']]){
  const select=root.querySelector('[name='+name+']');select.add(new Option('Sistem varsayılanı',''));let n=0;
  for(const d of devices.filter(d=>d.kind===kind&&d.deviceId&&d.deviceId!=='default'))select.add(new Option(d.label||('Aygıt '+(++n)),d.deviceId));
  select.value=selfHostSettings[name];if(select.selectedIndex<0)select.selectedIndex=0;
  if(name==='speaker'&&typeof HTMLMediaElement.prototype.setSinkId!=='function')select.disabled=true;
 }
}
