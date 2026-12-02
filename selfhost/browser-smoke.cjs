'use strict';
const {app,BrowserWindow,session}=require('electron');
const {decodedFrames,decodedAfter}=require('./video-fixture.cjs');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');
app.disableHardwareAcceleration();
const root=path.resolve('source/kozzychat-v5.0.0-beta.8');
const {createApplication,configFromEnv}=require(path.join(root,'server.js'));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kozzy-v6-fixture-')),code=crypto.randomBytes(32).toString('base64url');
const config={...configFromEnv(),dbFile:path.join(dir,'room.sqlite'),instanceAccessCode:code,mediaTransportPolicy:'standard',relay:null,livekitApiKey:'',livekitApiSecret:'',selfHostInstance:'b'.repeat(32),publicOrigin:'https://fixture.trycloudflare.com',trustProxy:0,maxGroups:1,maxRoomsPerGroup:1,maxGroupMembers:4};
const service=createApplication({config}),server=service.app.listen(0,'127.0.0.1');
const wins=[],checks=[],fixtureNames=new Map(),traces=new Map();let publicTunnel=null;
const publicBinary=process.env.KOZZY_PUBLIC_BROWSER||'',meshMode=process.env.KOZZY_MESH4==='1',relayMode=process.env.KOZZY_TEST_RELAY==='1';
const soakMs=Math.max(60000,Math.min(7200000,Number(process.env.KOZZY_SOAK_MS)||60000));
const delay=n=>new Promise(r=>setTimeout(r,n)),js=(w,s)=>w.webContents.executeJavaScript(s,true);
async function membershipSnapshot(w){return await js(w,`(()=>{const r=state.roomStatus?.room,p=state.roomStatus?.pendingCommit;return {selectedRoom:!!state.selectedRoom,selectedGroup:!!state.selectedGroup,active:membershipActive(),verifiedEpoch:state.verifiedCryptoEpoch??null,verifiedRoomMatches:state.verifiedCryptoRoomId===r?.id,roomEpoch:r?.currentEpoch??null,cryptoState:r?.cryptoState??null,pendingCommit:!!p,pendingEpoch:p?.epoch??p?.targetEpoch??null,members:(state.roomStatus?.members||[]).map(m=>({self:m.deviceId===state.identity?.deviceId,state:m.state,revoked:!!m.revoked,role:m.role||null})),modal:els.modal.open?els.modalTitle.textContent:null,connection:document.querySelector('#connection-status')?.textContent,toast:document.querySelector('#toast')?.textContent};})()`).catch(()=>({unavailable:true}));}
async function meshSnapshot(stage){for(const w of wins){console.log('V6_MESH_DIAGNOSTIC '+JSON.stringify({stage,participant:fixtureNames.get(w),state:await membershipSnapshot(w),requests:(traces.get(w)||[]).slice(-30)}));}}
async function until(w,expr,label,ms=45000){
 const end=Date.now()+ms;while(Date.now()<end){if(await js(w,expr).catch(()=>false)){checks.push(label);return;}await delay(250);}
 const d=await js(w,'({connection:document.querySelector("#connection-status")?.textContent,toast:document.querySelector("#toast")?.textContent,media:document.querySelector("#media-status")?.textContent})').catch(()=>({}));
 throw Error(label+' timeout '+JSON.stringify(d));
}
async function open(origin,name,hash){
 const ses=session.fromPartition('v6-test-'+name);
 ses.setPermissionRequestHandler((_w,p,done,d)=>done(p==='media'&&d.mediaTypes?.every(t=>t==='audio')));
 ses.webRequest.onBeforeRequest({urls:['<all_urls>']},(d,cb)=>cb({cancel:!d.url.startsWith(origin+'/')&&!d.url.startsWith('blob:'+origin+'/')}));
 const w=new BrowserWindow({show:false,webPreferences:{session:ses,sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
 wins.push(w);fixtureNames.set(w,name);const trace=[];traces.set(w,trace);
 if(meshMode){ses.webRequest.onCompleted({urls:['<all_urls>']},d=>{try{const u=new URL(d.url);if(u.pathname.startsWith('/api/')){trace.push({method:d.method,path:u.pathname.replace(/[A-Za-z0-9_-]{20,}/g,'[id]'),status:d.statusCode});if(trace.length>80)trace.shift();}}catch{}});}
 await w.loadURL(origin+'/'+hash);await until(w,'document.title.includes("NodEx")','NodEx browser branding');return w;
}
async function noExternalIce(w){const options=relayMode?{iceServers:[{urls:'turn:127.0.0.1:34789?transport=udp',username:'fixture',credential:'fixture-local-only'}],iceTransportPolicy:'relay'}:{iceServers:[],iceTransportPolicy:'all'};await js(w,'(()=>{const original=createSelfHostCall;createSelfHostCall=o=>original({...o,...'+JSON.stringify(options)+'});const PC=window.RTCPeerConnection;window.testPeers=[];window.RTCPeerConnection=class extends PC{constructor(...a){super(...a);window.testPeers.push(this);}};return true;})()');}
async function submit(w,name,value){
 await until(w,'!!document.querySelector("input[name='+name+']")','form '+name);
 await js(w,'document.querySelector("input[name='+name+']").value='+JSON.stringify(value)+';document.querySelector("#modal-submit").click();true');
}
async function run(){
 if(!server.listening)await new Promise((r,j)=>{server.once('listening',r);server.once('error',j);});
 const origin='http://127.0.0.1:'+server.address().port;
 if(publicBinary){publicTunnel=await require('./tunnel.cjs').startTunnelWithRetry({binary:publicBinary,port:server.address().port,instance:config.selfHostInstance});config.publicOrigin=publicTunnel.origin;}
 const caps=await (await fetch(origin+'/api/v4/capabilities')).json();assert.equal(caps.selfHosted,true);assert.equal(caps.publicOrigin,config.publicOrigin);assert.equal((await fetch(origin+'/readyz')).status,200);
 const alice=await open(origin,'host','#host='+code);
 await until(alice,'!!document.querySelector("#selfhost-invite") && membershipActive() && state.verifiedCryptoEpoch===0','host auto registered and created room');
 await noExternalIce(alice);
 await js(alice,'selfHostOpenSettings()');
 await until(alice,'!!els.modal.querySelector("[name=profile]")','RC1 media settings form');
 await js(alice,'els.modal.querySelector("[name=profile]").value="gaming";els.modalSubmit.click();true');
 await until(alice,'!els.modal.open && selfHostSettings.profile==="gaming"','RC1 media settings saved');
 const invite=await js(alice,"(async()=>{const s=await rpc('invite.secret');await api(ACTION.INSTANCE_QUICK_INVITE_CREATE,{inviteId:await rpc('id.random',{prefix:'qinv'}),tokenHash:s.tokenHash,groupId:state.selectedGroup.id,roomId:state.selectedRoom.id,role:'member',expiresAt:Date.now()+600000});return s.token})()");
 const bob=await open(publicTunnel?.origin||origin,'guest','#quick='+invite);await submit(bob,'nickname','Test misafir');
 await until(bob,'membershipActive() && state.verifiedCryptoEpoch===1','guest joined MLS without access code',75000);
 await until(alice,'membershipActive() && state.verifiedCryptoEpoch===1','host confirmed guest MLS epoch');
 await noExternalIce(bob);
 if(meshMode){
  await meshSnapshot('epoch-1-verified');
  const participants=[alice,bob];
  for(let i=2;i<4;i++){
   const token=await js(alice,"(async()=>{const s=await rpc('invite.secret');await api(ACTION.INSTANCE_QUICK_INVITE_CREATE,{inviteId:await rpc('id.random',{prefix:'qinv'}),tokenHash:s.tokenHash,groupId:state.selectedGroup.id,roomId:state.selectedRoom.id,role:'member',expiresAt:Date.now()+600000});return s.token})()");
   const w=await open(origin,'guest'+i,'#quick='+token);await submit(w,'nickname','Test '+i);participants.push(w);await noExternalIce(w);
   // Require every client to reach the same authenticated epoch; never bypass verification.
   try{await Promise.all(participants.map(participant=>until(participant,'membershipActive() && state.verifiedCryptoEpoch==='+i,'mesh MLS epoch '+i+' '+fixtureNames.get(participant),75000)));}catch(err){await meshSnapshot('epoch-'+i+'-failed');throw err;}
   await meshSnapshot('epoch-'+i+'-verified');
   const cursor=await js(w,"rpc('cursor.get',{roomId:state.selectedRoom.id})");assert.ok(Number(cursor)>=i,'new member cursor includes own join commit');
   const msg='before-next-join-'+crypto.randomBytes(8).toString('hex');await js(alice,'els.chatInput.value='+JSON.stringify(msg)+';sendChat({preventDefault(){}})');for(const other of participants.filter(x=>x!==alice))await until(other,'els.messages.textContent.includes('+JSON.stringify(msg)+')','post-join chat at epoch '+i);
  }
  for(const w of participants){
   const text='mesh-epoch3-'+crypto.randomBytes(8).toString('hex');
   await js(w,'els.chatInput.value='+JSON.stringify(text)+';sendChat({preventDefault(){}})');
   for(const other of participants.filter(x=>x!==w))await until(other,'els.messages.textContent.includes('+JSON.stringify(text)+')','epoch 3 MLS message delivered to '+fixtureNames.get(other));
  }
  try{
   // Retain the existing guest consent dialogs deliberately: they were opened
   // at earlier MLS epochs. Submitting each must bind to the current room.
   for(const w of participants){await js(w,'(async()=>{if(!els.modal.open&&!selfHostCall)await connectSelfHost();return true;})()');await until(w,'els.modal.open && els.modalTitle.textContent==="Sesli görüşme"','mesh participant consent '+fixtureNames.get(w));await js(w,'els.modalSubmit.click();true');
    await until(w,'selfHostCall?.binding.epoch===3 && selfHostCall.binding.active.length===4 && !els.modal.open','consent bound to current verified four-member MLS room '+fixtureNames.get(w),20000);
   }
   await Promise.all(participants.map(w=>until(w,'selfHostCall?.state().connected===3','four participant mesh connected '+fixtureNames.get(w),90000)));
  }catch(err){
   for(const w of participants){const d=await js(w,"({call:selfHostCall?{epoch:selfHostCall.binding.epoch,memberCount:selfHostCall.binding.active.length,state:selfHostCall.state()}:null,modal:els.modal.open,modalTitle:els.modalTitle.textContent,pcs:(window.testPeers||[]).map(p=>({connection:p.connectionState,ice:p.iceConnectionState,signaling:p.signalingState}))})").catch(()=>({unavailable:true}));console.log('V6_MESH_MEDIA_DIAGNOSTIC '+JSON.stringify({participant:fixtureNames.get(w),...d}));}
   throw err;
  }
  for(const w of participants)await js(w,'selfHostCall.toggleMic()');
  for(const w of participants)await until(w,"selfHostCall.stats().then(a=>a.filter(s=>Array.from(s.values()).some(r=>r.type==='inbound-rtp'&&r.kind==='audio'&&r.bytesReceived>1000)).length===3)",'three incoming audio routes per participant',45000);
  const before=process.memoryUsage().rss;
  // Measure the entire Electron process tree, not only the main process.
  const metrics=()=>{const rows=app.getAppMetrics();return {processes:rows.length,workingSetKiB:rows.reduce((n,r)=>n+(r.memory?.workingSetSize||0),0),privateKiB:rows.reduce((n,r)=>n+(r.memory?.privateBytes||0),0)};};
  async function sample(){
   const results=await Promise.all(participants.map(w=>js(w,`(async()=>{const call=selfHostCall;if(!call||call.state().connected!==3||!call.state().micOn||call.binding.epoch!==3)return null;
    const pcs=window.testPeers.filter(p=>p.connectionState==='connected');return Promise.all(pcs.map(async p=>{const r=await p.getTransceivers()[0].receiver.getStats();return Array.from(r.values()).filter(x=>x.type==='inbound-rtp'&&x.kind==='audio').reduce((n,x)=>n+(x.bytesReceived||0),0);}));
   })()`)));
   for(const r of results)assert.ok(Array.isArray(r)&&r.length===3&&r.every(n=>Number.isFinite(n)&&n>0),'all 12 incoming microphone RTP routes remain active');
   return results;
  }
  const started=Date.now(),initial=metrics();let peak=initial.workingSetKiB,previous=await sample(),samples=0,lastLog=started;
  while(Date.now()-started<soakMs){
   await delay(Math.min(10000,Math.max(1,soakMs-(Date.now()-started))));
   const current=await sample();
   for(let i=0;i<4;i++)for(let j=0;j<3;j++)assert.ok(current[i][j]>previous[i][j],'microphone RTP stopped during soak: participant '+i+' route '+j);
   previous=current;samples++;const m=metrics();peak=Math.max(peak,m.workingSetKiB);
   if(Date.now()-lastLog>=60000||Date.now()-started>=soakMs){console.log('V6_SOAK_SAMPLE '+JSON.stringify({elapsedMs:Date.now()-started,samples,...m,peakWorkingSetKiB:peak}));lastLog=Date.now();}
  }
  console.log('V6_SOAK_SUMMARY '+JSON.stringify({elapsedMs:Date.now()-started,samples,initial,final:metrics(),peakWorkingSetKiB:peak,scope:'synthetic local four participant RTP; samples every 10 seconds'}));
  for(const w of participants)await until(w,'selfHostCall?.state().connected===3','four participant soak connection',30000);
  console.log('V6_MESH4_RESULT '+JSON.stringify({pass:true,checks,soakMs,mainRssBefore:before,mainRssAfter:process.memoryUsage().rss,scope:'four local Electron renderers, synthetic microphone; no real hardware or WAN'}));return;
 }
 const message='v6-browser-'+crypto.randomBytes(8).toString('hex');
 await js(alice,'els.chatInput.value='+JSON.stringify(message)+';sendChat({preventDefault(){}})');
 await until(bob,'els.messages.textContent.includes('+JSON.stringify(message)+')','encrypted chat decrypted');
 const reply='v6-reply-'+crypto.randomBytes(8).toString('hex');
 await js(bob,'els.chatInput.value='+JSON.stringify(reply)+';sendChat({preventDefault(){}})');
 await until(alice,'els.messages.textContent.includes('+JSON.stringify(reply)+')','guest encrypted reply decrypted');
 if(publicTunnel){assert.equal(await js(bob,'window.isSecureContext'),true);console.log('V6_PUBLIC_BROWSER_RESULT '+JSON.stringify({pass:true,checks,scope:'real HTTPS guest through Quick Tunnel; MLS chat both directions; no cross-network media'}));return;}
 // Both explicitly consent to a direct connection. No real STUN/TURN provider.
 await js(alice,'connectSelfHost()');
 await until(alice,'els.modal.open && els.modalTitle.textContent==="Sesli görüşme"','host media consent');
 await js(alice,'els.modalSubmit.click();true');
 // Guest explicitly joins rather than depending on unsolicited consent prompts.
 await js(bob,'(async()=>{if(!els.modal.open&&!selfHostCall)await connectSelfHost();return true;})()');
 await until(bob,'els.modal.open && els.modalTitle.textContent==="Sesli görüşme"','guest media consent',40000);
 await js(bob,'els.modalSubmit.click();true');
 for(const w of [alice,bob])await until(w,'selfHostCall?.state().connected===1','actual local WebRTC connection',60000);
 if(relayMode){for(const w of [alice,bob])await until(w,"selfHostCall.stats().then(selfHostReport).then(r=>r.length===1&&r[0].route==='relay/relay')",'forced TURN relay pair',30000);}
 if(process.env.KOZZY_VIDEO_MATRIX==='1'){
  const profiles=[['qhd',2560,1440],['ultrawide',3440,1440],['uhd',3840,2160]],results=[];
  for(const [name,width,height] of profiles){
   // Real WebRTC RTP from a synthetic source; record achieved rather than assume target.
   await js(alice,`(()=>{selfHostSettings.profile=${JSON.stringify(name)};selfHostSettings.uploadMbps=0;navigator.mediaDevices.getDisplayMedia=async options=>{
    const c=document.createElement('canvas');c.width=${width};c.height=${height};const ctx=c.getContext('2d');let n=0;
    window.rc4CaptureOptions=options;const draw=()=>{ctx.fillStyle='#182433';ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='#9fc9f5';ctx.fillRect((n++*17)%c.width,40,300,180);ctx.font='36px sans-serif';ctx.fillText('KozzyChat RC4 '+n,40,280);};draw();
    const timer=setInterval(draw,16),stream=c.captureStream(60),track=stream.getVideoTracks()[0],stop=track.stop.bind(track);track.stop=()=>{clearInterval(timer);stop();};return stream;
   };return true;})()`);
   const before=await js(bob,decodedFrames);
   await js(alice,'selfHostCall.screen()');
   assert.deepEqual(await js(alice,'window.rc4CaptureOptions.video'),{width:{ideal:width},height:{ideal:height},frameRate:{ideal:60,max:60}});
   const actual=await js(alice,"window.testPeers.find(p=>p.connectionState==='connected').getTransceivers()[1].sender.getParameters().encodings[0]");
   assert.equal(actual.maxFramerate,60);assert.equal(actual.scaleResolutionDownBy,1);
   assert.equal(actual.maxBitrate,await js(alice,'KozzyVideoPolicy.profile(selfHostSettings.profile).bitrate'));
   try{await until(bob,decodedAfter(before),'RC4 actual '+name+' video received',45000);}
   catch(err){const sender=await js(alice,'selfHostCall.stats().then(selfHostReport)').catch(()=>[]),receiver=await js(bob,'selfHostCall.stats().then(selfHostReport)').catch(()=>[]),decoded=await js(bob,decodedFrames).catch(()=>null);console.log('V6_RC4_VIDEO_FAILURE '+JSON.stringify({profile:name,baseline:before,decoded,sender,receiver}));throw err;}
   await delay(12000);
   const measured=await js(bob,"selfHostCall.stats().then(a=>a.flatMap(s=>Array.from(s.values()).filter(r=>r.type==='inbound-rtp'&&r.kind==='video').map(r=>({width:r.frameWidth,height:r.frameHeight,fps:r.framesPerSecond||0,frames:r.framesDecoded||0,bytes:r.bytesReceived||0}))).filter(r=>r.frames>0))");
   const sender=await js(alice,'selfHostCall.stats().then(selfHostReport)');
   const targetReached=measured.some(r=>r.width===width&&r.height===height&&r.fps>=55);
   const result={profile:name,target:{width,height,fps:60},measured,sender,targetReached};
   results.push(result);console.log('V6_RC4_VIDEO_PROFILE '+JSON.stringify(result));
   await js(alice,'selfHostCall.screen()');await until(alice,'!selfHostCall.state().screen','RC4 '+name+' share stopped');
  }
  console.log('V6_RC4_VIDEO_MATRIX '+JSON.stringify({pass:true,results,scope:'synthetic local RTP/profile functional test; targetReached is measured separately; no physical GPU or WAN'}));return;
 }
 await js(alice,'selfHostCall.toggleMic()');
 await until(alice,'selfHostCall?.state().micOn===true','synthetic microphone active');
 await until(alice,'selfHostCall?.state().noiseMode==="rnnoise"','bundled RNNoise active',15000);
 await until(bob,"selfHostCall.stats().then(a=>a.some(s=>Array.from(s.values()).some(r=>r.type==='inbound-rtp'&&r.kind==='audio'&&r.bytesReceived>1000)))",'actual audio RTP received',25000);
 await js(alice,'selfHostCall.togglePtt()');
 await until(alice,'selfHostCall?.state().ptt===true && selfHostCall.state().micOn===false','push-to-talk starts muted');
 await js(alice,'selfHostCall.press();true');
 await until(alice,'selfHostCall?.state().micOn===true','push-to-talk press unmutes');
 await js(alice,'selfHostCall.release();true');
 await until(alice,'selfHostCall?.state().micOn===false','push-to-talk release mutes');
 // A deterministic animated canvas and synthetic audio exercise the actual screen/system RTP paths.
 await js(alice,`(()=>{navigator.mediaDevices.getDisplayMedia=async()=>{const c=document.createElement('canvas');c.width=1920;c.height=1080;const x=c.getContext('2d');let n=0;const timer=setInterval(()=>{x.fillStyle='rgb('+n++%255+',40,90)';x.fillRect(0,0,c.width,c.height);},16);const stream=c.captureStream(60);const ac=new AudioContext();const osc=ac.createOscillator();const dest=ac.createMediaStreamDestination();osc.connect(dest);osc.start();await ac.resume();stream.addTrack(dest.stream.getAudioTracks()[0]);const stop=stream.getVideoTracks()[0].stop.bind(stream.getVideoTracks()[0]);stream.getVideoTracks()[0].stop=()=>{clearInterval(timer);osc.stop();void ac.close();stop();};return stream;};return true;})()`);
 await js(alice,'selfHostCall.screen()');
 await until(alice,'selfHostCall?.state().screen && selfHostCall.state().systemAudio','synthetic screen and system audio started');
 await until(bob,"selfHostCall.stats().then(a=>a.some(s=>Array.from(s.values()).some(r=>r.type==='inbound-rtp'&&r.kind==='video'&&r.framesDecoded>5)))",'actual video RTP decoded',30000);
 await until(bob,"Promise.all(window.testPeers.filter(p=>p.connectionState==='connected').map(p=>p.getTransceivers()[2].receiver.getStats())).then(a=>a.some(s=>Array.from(s.values()).some(r=>r.type==='inbound-rtp'&&r.bytesReceived>1000)))",'separate system audio RTP received',25000);
 await delay(15000);
 const video=await js(bob,"selfHostCall.stats().then(a=>a.flatMap(s=>Array.from(s.values()).filter(r=>r.type==='inbound-rtp'&&r.kind==='video').map(r=>({width:r.frameWidth,height:r.frameHeight,fps:r.framesPerSecond,frames:r.framesDecoded,bytes:r.bytesReceived}))))");console.log('V6_SYNTHETIC_VIDEO '+JSON.stringify(video));
 const sanitized=await js(alice,'selfHostCall.stats().then(selfHostReport)');assert.ok(sanitized.length);assert.ok(sanitized.every(x=>!('address' in x)&&!('ip' in x)));console.log('V6_QUALITY_SUMMARY '+JSON.stringify(sanitized));
 await js(alice,'selfHostCall.screen()');
 await until(alice,'!selfHostCall.state().screen && !selfHostCall.state().systemAudio','screen and system audio stopped');
 const initiator=(await js(alice,'state.identity.deviceId')).localeCompare(await js(bob,'state.identity.deviceId'))<0?alice:bob;
 await js(initiator,"(()=>{const p=window.testPeers.find(p=>p.connectionState==='connected');if(!p)throw Error('no connection');p.close();p.onconnectionstatechange?.();return true;})()");
 await until(initiator,"window.testPeers.length>=2 && selfHostCall?.state().connected===1",'mesh reconnects after lost peer',60000);
 for(const w of [alice,bob])await until(w,'selfHostCall?.state().connected===1','both peers recovered',30000);
 await delay(soakMs);
 for(const w of [alice,bob])await until(w,'selfHostCall?.state().connected===1','60 second recovered call remains connected');
 if(!relayMode){
  await js(alice,'selfHostOpenSettings()');
  await until(alice,'!!els.modal.querySelector("[name=relayOnly]")','TURN privacy settings form');
  await js(alice,'els.modal.querySelector("[name=turnUrl]").value="turns:relay.example:5349?transport=tcp";els.modal.querySelector("[name=turnUser]").value="fixture";els.modal.querySelector("[name=turnSecret]").value="fixture-local-only";els.modal.querySelector("[name=relayOnly]").checked=true;els.modalSubmit.click();true');
  await until(alice,'!selfHostCall && !els.modal.open && selfHostSettings.relayOnly && selfHostIceOptions().iceTransportPolicy==="relay" && selfHostIceOptions().iceServers.length===1','changing relay privacy closes existing direct call');
  await until(alice,'window.testPeers.every(p=>p.connectionState==="closed")','old direct peer connections closed');
 }else await js(alice,'stopSelfHost();true');
 await until(bob,'selfHostCall?.state().connected===0','peer withdrawal stops call',30000);
 console.log('V6_BROWSER_RESULT '+JSON.stringify({pass:true,checks,scope:'local two Electron renderers, synthetic microphone and screen/audio, local reconnect, no real tunnel or cross-network media'}));
}
function end(code){publicTunnel?.stop();for(const w of wins)if(!w.isDestroyed())w.destroy();server.closeAllConnections();server.close(()=>{try{service.close();fs.rmSync(dir,{recursive:true,force:true});}catch{}app.exit(code);});setTimeout(()=>app.exit(code),3000).unref();}
const watchdog=setTimeout(()=>{console.error('V6 browser timeout',JSON.stringify(checks));end(1);},Math.max(360000,soakMs+360000));
app.whenReady().then(run).then(()=>{clearTimeout(watchdog);end(0);}).catch(e=>{clearTimeout(watchdog);console.error('V6 browser integration failed:',String(e.message).replace(/#(?:host|quick)=[A-Za-z0-9_-]+/g,'#[redacted]'),JSON.stringify(checks));end(1);});
