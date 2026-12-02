// Local-only settings and numeric telemetry; never display or export candidate IPs.
const selfHostProfiles=KozzyVideoPolicy.profiles;
const selfHostSettings={profile:'gaming',uploadMbps:0,hardwareChoice:null,mic:'',speaker:'',noise:true,codec:'auto',turnUrl:'',turnUser:'',turnSecret:'',relayOnly:false};
function selfHostIceOptions(){return KozzyNetworkPolicy.ice(selfHostSettings);}
function selfHostPreferCodec(transceiver){
 const pref=selfHostSettings.codec==='hardware'?selfHostSettings.hardwareChoice:selfHostSettings.codec;if(!pref||pref==='auto'||typeof transceiver.setCodecPreferences!=='function')return;
 const list=RTCRtpReceiver.getCapabilities('video')?.codecs||[];const name='video/'+pref;
 const chosen=list.filter(c=>c.mimeType.toLowerCase()===name.toLowerCase());if(chosen.length)try{transceiver.setCodecPreferences([...chosen,...list.filter(c=>!chosen.includes(c))]);}catch{}
}
function selfHostVideoProfile(){return KozzyVideoPolicy.profile(selfHostSettings.profile);}
async function selfHostProbeHardware(name){
 const q=KozzyVideoPolicy.profile(name),mc=navigator.mediaCapabilities;if(!mc?.encodingInfo)return [];
 const offered=RTCRtpSender.getCapabilities('video')?.codecs||[];
 return await Promise.all(['AV1','H264','VP9','VP8'].filter(c=>offered.some(v=>v.mimeType.toLowerCase()===('video/'+c).toLowerCase())).map(async codec=>{
  try{const r=await Promise.race([mc.encodingInfo({type:'webrtc',video:{contentType:'video/'+codec,width:q.width,height:q.height,bitrate:q.bitrate,framerate:q.fps}}),new Promise(resolve=>setTimeout(()=>resolve(null),1800))]);return {codec,supported:!!r?.supported,smooth:!!r?.smooth,powerEfficient:!!r?.powerEfficient};}catch{return {codec,supported:false,smooth:false,powerEfficient:false};}
 }));
}
async function selfHostTuneVideo(sender,peerCount){
 if(!sender.track)return;
 const q=selfHostVideoProfile(),v=sender.getParameters();
 if(!v.encodings?.length)return;
 const source=sender.track.getSettings();
 Object.assign(v.encodings[0],KozzyVideoPolicy.encoding(selfHostSettings.profile,source,Math.max(1,peerCount),selfHostSettings.uploadMbps));
 v.degradationPreference=q.preference;
 try{await sender.setParameters(v);}catch{const fallback=sender.getParameters();if(fallback.encodings?.length){Object.assign(fallback.encodings[0],{maxBitrate:v.encodings[0].maxBitrate,maxFramerate:q.fps,scaleResolutionDownBy:v.encodings[0].scaleResolutionDownBy});await sender.setParameters(fallback).catch(()=>{});}}
}
function selfHostReport(reports){
 const result=[];
 for(const s of reports){
  const pair=[...s.values()].find(r=>r.type==='transport'&&r.selectedCandidatePairId);
  const selected=pair?s.get(pair.selectedCandidatePairId):null;
  const outbound=[...s.values()].find(r=>r.type==='outbound-rtp'&&r.kind==='video');
  const inbound=[...s.values()].find(r=>r.type==='inbound-rtp'&&r.kind==='video');
  const local=selected?s.get(selected.localCandidateId):null,remote=selected?s.get(selected.remoteCandidateId):null;
  result.push({rttMs:Number.isFinite(selected?.currentRoundTripTime)?Math.round(selected.currentRoundTripTime*1000):null,route:local?.candidateType&&remote?.candidateType?local.candidateType+'/'+remote.candidateType:'pending',outWidth:outbound?.frameWidth||0,outHeight:outbound?.frameHeight||0,outFps:Math.round(outbound?.framesPerSecond||0),inWidth:inbound?.frameWidth||0,inHeight:inbound?.frameHeight||0,inFps:Math.round(inbound?.framesPerSecond||0),limit:outbound?.qualityLimitationReason||'none',encoder:outbound?.encoderImplementation||'unknown',codec:outbound?.codecId?s.get(outbound.codecId)?.mimeType||'unknown':'unknown',powerEfficientEncoder:outbound?.powerEfficientEncoder??null,availableMbps:Number.isFinite(selected?.availableOutgoingBitrate)?Math.round(selected.availableOutgoingBitrate/100000)/10:null,encodeMs:outbound?.framesEncoded&&Number.isFinite(outbound.totalEncodeTime)?Math.round(10000*outbound.totalEncodeTime/outbound.framesEncoded)/10:null});
 }
 return result;
}
async function selfHostApplySpeaker(el){if(typeof el.setSinkId==='function')await el.setSinkId(selfHostSettings.speaker);}
async function selfHostOpenSettings(){
 const devices=await navigator.mediaDevices.enumerateDevices();
 const html='<div class="stack"><label>Görüntü profili<select name="profile"><option value="gaming">Oyun · 1080p60 hedefi</option><option value="detail">Metin · 1080p30 hedefi</option><option value="economy">Ekonomik · 720p30</option><option value="qhd">2K QHD · 2560×1440 / 60 FPS</option><option value="ultrawide">Ultrawide · 3440×1440 / 60 FPS</option><option value="uhd">4K UHD · 3840×2160 / 60 FPS</option></select></label><label>Toplam video yükleme sınırı<select name="uploadMbps"><option value="0">Profile göre otomatik</option><option value="8">8 Mbps</option><option value="16">16 Mbps</option><option value="32">32 Mbps</option><option value="48">48 Mbps</option><option value="64">64 Mbps</option><option value="84">84 Mbps</option><option value="100">100 Mbps</option></select></label><p>Her izleyici için ayrı akış gönderilir. 2K/UW/4K 60 FPS bir hedeftir; kaynak ekran, GPU ve bağlantı belirler. Gerçek aktarım aşağıdaki istatistiklerde gösterilir.</p><label>Video kodlayıcı tercihi<select name="codec"><option value="auto">Otomatik (önerilen)</option><option value="hardware">Donanım verimliliği öncelikli (varsa)</option><option value="H264">H.264 (donanım desteği varsa)</option><option value="VP9">VP9</option><option value="AV1">AV1 (destek varsa)</option><option value="VP8">VP8</option></select></label><p id="v6-hardware-probe">Donanım kodlayıcı önceliği, tarayıcının bildirdiği yeteneklere göre belirlenir; gerçek kodlayıcı görüşme sırasında ölçülür.</p><label>Mikrofon<select name="mic"></select></label><label>Ses çıkışı<select name="speaker"></select></label><label><input type="checkbox" name="noise"> RNNoise (kapalıysa tarayıcı filtresi)</label><details><summary>İsteğe bağlı TURN rölesi</summary><p>Varsayılan ücretsiz bağlantı doğrudandır. Kendi TURN sunucun varsa yalnız bu oturum için gir; kimlik bilgileri diğer katılımcılara gönderilmez. Röle operatörü bağlantı bilgilerini görebilir.</p><label>TURN adresi<input name="turnUrl" placeholder="turns:relay.example:5349?transport=tcp" autocomplete="off"></label><label>Kullanıcı adı<input name="turnUser" autocomplete="off"></label><label>Parola<input type="password" name="turnSecret" autocomplete="new-password"></label><label><input type="checkbox" name="relayOnly"> Yalnız röle (doğrudan IP adaylarını kapat)</label></details><p>Ses aygıtı ve filtre değişikliği sonraki mikrofon açılışında uygulanır. Paylaşım profilini değiştirmek için paylaşımı, kodlayıcı tercihi için görüşmeyi yeniden başlat. TURN veya röle gizlilik ayarı değişirse mevcut görüşme kapatılır; yeni bağlantı için tekrar onay ver.</p></div>';
 openModal({title:'Ses ve görüntü ayarları',html,submit:'Kaydet',onSubmit:async form=>{
  const p=String(form.get('profile'));KozzyVideoPolicy.profile(p);const uploadMbps=KozzyVideoPolicy.uploadCap(Number(form.get('uploadMbps')));
  const nextNetwork={turnUrl:String(form.get('turnUrl')||'').trim(),turnUser:String(form.get('turnUser')||''),turnSecret:String(form.get('turnSecret')||''),relayOnly:form.get('relayOnly')==='on'};
  KozzyNetworkPolicy.validate(nextNetwork.turnUrl,nextNetwork.turnUser,nextNetwork.turnSecret,nextNetwork.relayOnly);
  const reconnect=KozzyNetworkPolicy.changed(selfHostSettings,nextNetwork)&&!!selfHostCall;
  if(reconnect)stopSelfHost();
  Object.assign(selfHostSettings,nextNetwork);
  if(reconnect)toast('Ağ ayarı değişti. Yeni bağlantı için görüşmeye tekrar katıl.');
  selfHostSettings.profile=p;selfHostSettings.uploadMbps=uploadMbps;const codec=String(form.get('codec'));selfHostSettings.codec=['auto','hardware','H264','VP9','AV1','VP8'].includes(codec)?codec:'auto';selfHostSettings.hardwareChoice=selfHostSettings.codec==='hardware'?KozzyVideoPolicy.chooseEfficient(await selfHostProbeHardware(p)):null;selfHostSettings.mic=String(form.get('mic')||'');selfHostSettings.speaker=String(form.get('speaker')||'');selfHostSettings.noise=form.get('noise')==='on';
  let failures=0;for(const el of els.mediaGrid.querySelectorAll('audio,video'))try{await selfHostApplySpeaker(el);}catch{failures++;}
  if(failures)toast('Seçilen ses çıkışı kullanılamadı; tarayıcı izinlerini kontrol et.','error');
 }});
 const root=els.modal;
 root.querySelector('[name=profile]').value=selfHostSettings.profile;root.querySelector('[name=uploadMbps]').value=String(selfHostSettings.uploadMbps);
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
