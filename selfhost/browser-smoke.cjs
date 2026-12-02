'use strict';
const {app,BrowserWindow,session,clipboard,ipcMain}=require('electron');
const {installInviteClipboard}=require('./invite-clipboard.cjs');
const {createPresence}=require('./presence.cjs');
const {decodedFrames,decodedAfter}=require('./video-fixture.cjs');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const execFileAsync=require('node:util').promisify(require('node:child_process').execFile);
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');
app.disableHardwareAcceleration();
const root=path.resolve('source/kozzychat-v5.0.0-beta.8');
const {createApplication,configFromEnv}=require(path.join(root,'server.js'));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kozzy-v6-fixture-')),code=crypto.randomBytes(32).toString('base64url');
const config={...configFromEnv(),dbFile:path.join(dir,'room.sqlite'),instanceAccessCode:code,mediaTransportPolicy:'standard',relay:null,livekitApiKey:'',livekitApiSecret:'',selfHostInstance:'b'.repeat(32),publicOrigin:'https://fixture.trycloudflare.com',trustProxy:0,maxGroups:1,maxRoomsPerGroup:1,maxGroupMembers:4};
const service=createApplication({config}),server=service.app.listen(0,'127.0.0.1');
const wins=[],checks=[],fixtureNames=new Map(),traces=new Map(),inviteIpc=[];let publicTunnel=null,publicStage='before-tunnel',publicExited=false;
const localInviteMode=process.env.KOZZY_LOCAL_INVITE_CLIPBOARD==='1';
const publicBinary=process.env.KOZZY_PUBLIC_BROWSER||'',meshMode=process.env.KOZZY_MESH4==='1',relayMode=process.env.KOZZY_TEST_RELAY==='1';
const soakMs=Math.max(60000,Math.min(7200000,Number(process.env.KOZZY_SOAK_MS)||60000));
const delay=n=>new Promise(r=>setTimeout(r,n)),js=(w,s)=>w.webContents.executeJavaScript(s,true);
async function membershipSnapshot(w){return await js(w,`(()=>{const r=state.roomStatus?.room,p=state.roomStatus?.pendingCommit;return {selectedRoom:!!state.selectedRoom,selectedGroup:!!state.selectedGroup,active:membershipActive(),verifiedEpoch:state.verifiedCryptoEpoch??null,verifiedRoomMatches:state.verifiedCryptoRoomId===r?.id,roomEpoch:r?.currentEpoch??null,cryptoState:r?.cryptoState??null,pendingCommit:!!p,pendingEpoch:p?.epoch??p?.targetEpoch??null,members:(state.roomStatus?.members||[]).map(m=>({self:m.deviceId===state.identity?.deviceId,state:m.state,revoked:!!m.revoked,role:m.role||null})),modal:els.modal.open?els.modalTitle.textContent:null,connection:document.querySelector('#connection-status')?.textContent,toast:document.querySelector('#toast')?.textContent};})()`).catch(()=>({unavailable:true}));}
async function meshSnapshot(stage){for(const w of wins){console.log('V6_MESH_DIAGNOSTIC '+JSON.stringify({stage,participant:fixtureNames.get(w),state:await membershipSnapshot(w),requests:(traces.get(w)||[]).slice(-30)}));}}
async function until(w,expr,label,ms=45000){
 const end=Date.now()+ms;while(Date.now()<end){if(publicExited)throw Error('Public tunnel exited during '+publicStage);if(await js(w,expr).catch(()=>false)){checks.push(label);return;}await delay(250);}
 const d=await js(w,'({connection:document.querySelector("#connection-status")?.textContent,toast:document.querySelector("#toast")?.textContent,media:document.querySelector("#media-status")?.textContent})').catch(()=>({}));
 throw Error(label+' timeout '+JSON.stringify(d));
}
async function open(origin,name,hash){
 const ses=session.fromPartition('v6-test-'+name);
 ses.setPermissionRequestHandler((_w,p,done,d)=>done(p==='clipboard-sanitized-write'||p==='media'&&d.mediaTypes?.every(t=>t==='audio')));
 ses.webRequest.onBeforeRequest({urls:['<all_urls>']},(d,cb)=>cb({cancel:!d.url.startsWith(origin+'/')&&!d.url.startsWith('blob:'+origin+'/')}));
 const nativeHost=(!!publicBinary||localInviteMode)&&name==='host';
 const w=new BrowserWindow({show:false,webPreferences:{session:ses,sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false,...(nativeHost?{preload:path.resolve('selfhost/native-preload.cjs')}:{})}});
 if(nativeHost)installInviteClipboard({ipcMain,clipboard,win:w,trusted:u=>{try{const x=new URL(u);return x.origin===origin&&x.pathname==='/'&&!x.search;}catch{return false;}},publicOrigin:config.publicOrigin,onDiagnostic:d=>{inviteIpc.push(d.reason);console.log('V6_INVITE_IPC '+JSON.stringify(d));}});
 if(nativeHost)w.webContents.on('preload-error',()=>console.log('V6_INVITE_PRELOAD_ERROR'));
 wins.push(w);fixtureNames.set(w,name);const trace=[];traces.set(w,trace);
 if(meshMode){ses.webRequest.onCompleted({urls:['<all_urls>']},d=>{try{const u=new URL(d.url);if(u.pathname.startsWith('/api/')){trace.push({method:d.method,path:u.pathname.replace(/[A-Za-z0-9_-]{20,}/g,'[id]'),status:d.statusCode});if(trace.length>80)trace.shift();}}catch{}});}
 await w.loadURL(origin+'/'+hash);await until(w,'document.title.includes("NodEx")','NodEx browser branding');return w;
}
async function noExternalIce(w){const options=relayMode?{iceServers:[{urls:'turn:127.0.0.1:34789?transport=udp',username:'fixture',credential:'fixture-local-only'}],iceTransportPolicy:'relay'}:{iceServers:[],iceTransportPolicy:'all'};await js(w,'(()=>{const original=createSelfHostCall;createSelfHostCall=o=>original({...o,...'+JSON.stringify(options)+'});const PC=window.RTCPeerConnection;window.testPeers=[];window.RTCPeerConnection=class extends PC{constructor(...a){super(...a);window.testPeers.push(this);}};return true;})()');}
async function submit(w,name,value){
 await until(w,'!!document.querySelector("input[name='+name+']")','form '+name);
 await js(w,'document.querySelector("input[name='+name+']").value='+JSON.stringify(value)+';document.querySelector("#modal-submit").click();true');
}
async function copyInvite(w,kind,publicOrigin){
 w.show();w.focus();
 if(kind==='enroll'){
  await js(w,'els.adminButton.click();true');
  await until(w,'!els.adminView.classList.contains("hidden")','real administrator panel');
  await js(w,'document.querySelector("#new-device-invite").click();true');
 }else{
  if(await js(w,'!els.adminView.classList.contains("hidden")'))await js(w,'els.chatButton.click();true');
  await until(w,'!!document.querySelector("#selfhost-invite")?.getClientRects().length','visible room invite button');await js(w,'document.querySelector("#selfhost-invite").click();true');
 }
 await until(w,'!!els.modal.querySelector("[name=hours]")','real '+kind+' invitation form');
 await js(w,'els.modalSubmit.click();true');
 await until(w,'els.modal.open && !els.modalSubmit.disabled && !!els.modal.querySelector("[name=shareLink]") && els.modalSubmit.textContent.includes("kopyala")','real '+kind+' generated');
 const link=await js(w,'els.modal.querySelector("[name=shareLink]").value');
 const url=new URL(link);
 assert.ok(url.origin===publicOrigin&&url.protocol==='https:'&&url.hash.startsWith('#'+kind+'='),'public invite address mismatch');
 const bridge=await js(w,'typeof window.kozzyNative?.copyInvite==="function"');assert.ok(bridge,'native invite clipboard bridge missing');
 // Dispatch a real mouse click at the button, rather than a synthetic .click()
 // on a hidden/unfocused dialog. The UI still owns the copy operation.
 const ipcBaseline=inviteIpc.length;await js(w,'window.testInviteSubmit=null;els.modalForm.addEventListener("submit",e=>{window.testInviteSubmit=e.submitter===els.modalSubmit;},{once:true,capture:true});true');
 await clipboard.clear('clipboard');
 const rect=await js(w,'(()=>{const b=els.modalSubmit.getBoundingClientRect();return {x:Math.floor(b.x+b.width/2),y:Math.floor(b.y+b.height/2)}})()');
 w.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...rect});
 w.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...rect});
 let copied='';for(let i=0;i<100;i++){const result=await clipboard.readText('clipboard');copied=typeof result==='string'?result:'';if(copied===link)break;await delay(100);}
 if(copied!==link){const status=await js(w,'({bridge:typeof window.kozzyNative?.copyInvite==="function",open:els.modal.open,disabled:els.modalSubmit.disabled,focused:document.hasFocus(),primarySubmit:window.testInviteSubmit,formValid:els.modalForm.checkValidity(),toast:document.querySelector("#toast")?.textContent?.includes("panoya kopyalanamadı")===true})').catch(()=>({unavailable:true}));console.log('V6_INVITE_COPY_FAILURE '+JSON.stringify({kind,status,clipboardNonempty:!!copied,clipboardMatchesTrimmed:copied.trim()===link,ipc:inviteIpc.slice(ipcBaseline)}));}
 assert.ok(copied===link,'actual clipboard copy failed');assert.equal(await js(w,'window.testInviteSubmit'),true,'primary copy button submitted the form');assert.ok(inviteIpc.slice(ipcBaseline).includes('write-read-match'),'native trusted IPC wrote actual clipboard');
 if(process.platform==='linux'){const osClipboard=await execFileAsync('xclip',['-selection','clipboard','-o'],{timeout:4000});assert.ok(osClipboard.stdout===link,'OS clipboard differs from copied invite');}
 await clipboard.clear('clipboard');
 await until(w,'!els.modal.open','copied invite dialog closed');
 w.hide();checks.push('actual '+kind+' clipboard copied');return copied;
}
async function rejectedInvite(origin,name,fragment,quick){
 const w=await open(origin,name,fragment);
 if(quick)await submit(w,'nickname','Tekrar denemesi');
 await until(w,'els.connection.textContent==="Başlatılamadı" && /davet|kullanıl|geçersiz|süre/i.test(document.querySelector("#toast")?.textContent||"")','one-use '+name+' rejected',45000);
 w.destroy();
}
async function run(){
 if(!server.listening)await new Promise((r,j)=>{server.once('listening',r);server.once('error',j);});
 const origin='http://127.0.0.1:'+server.address().port;
 if(publicBinary){const local=await fetch(origin+'/healthz',{redirect:'error',signal:AbortSignal.timeout(4000)});assert.ok(local.ok&&(await local.json()).selfHostInstance===config.selfHostInstance,'local health identity before tunnel');console.log('V6_PUBLIC_LOCAL_HEALTH_OK');publicStage='tunnel-readiness';publicTunnel=await require('./tunnel.cjs').startTunnelWithRetry({binary:publicBinary,port:server.address().port,instance:config.selfHostInstance,onDiagnostic:d=>console.log('V6_TUNNEL_DIAGNOSTIC '+JSON.stringify(d)),onExit:()=>{publicExited=true;console.log('V6_PUBLIC_TUNNEL_EXIT '+JSON.stringify({stage:publicStage}));}},{onRetry:(attempt,error)=>console.log('V6_TUNNEL_RETRY '+JSON.stringify({attempt,error}))});config.publicOrigin=publicTunnel.origin;publicStage='host-bootstrap';}
 const caps=await (await fetch(origin+'/api/v4/capabilities')).json();assert.equal(caps.selfHosted,true);assert.equal(caps.publicOrigin,config.publicOrigin);assert.equal((await fetch(origin+'/readyz')).status,200);
 const alice=await open(origin,'host','#host='+code);
 await until(alice,'!!document.querySelector("#selfhost-invite") && membershipActive() && state.verifiedCryptoEpoch===0','host auto registered and created room');
 await noExternalIce(alice);
 await js(alice,'selfHostOpenSettings()');
 await until(alice,'!!els.modal.querySelector("[name=profile]")','RC1 media settings form');
 await js(alice,'els.modal.querySelector("[name=profile]").value="gaming";els.modalSubmit.click();true');
 await until(alice,'!els.modal.open && selfHostSettings.profile==="gaming"','RC1 media settings saved');
 if(localInviteMode){await copyInvite(alice,'enroll',config.publicOrigin);await copyInvite(alice,'quick',config.publicOrigin);console.log('V6_LOCAL_INVITE_CLIPBOARD '+JSON.stringify({pass:true,checks,scope:'real desktop UI and native clipboard, fixture public origin only; no public guest claim'}));return;}
 let inviteFragment;
 if(publicTunnel){
  publicStage='enroll-copy';const enroll=await copyInvite(alice,'enroll',publicTunnel.origin);
  publicStage='enroll-open';const enrolled=await open(publicTunnel.origin,'enrolled',new URL(enroll).hash);
  await until(enrolled,'els.connection.textContent.startsWith("Hazır") && !state.identity.isInstanceAdmin && state.groups.length===0 && !state.launchPayload','device invite registered without group access',75000);
  publicStage='enroll-reuse';await rejectedInvite(publicTunnel.origin,'enroll-reuse',new URL(enroll).hash,false);
  publicStage='quick-copy';const quick=await copyInvite(alice,'quick',publicTunnel.origin);inviteFragment=new URL(quick).hash;publicStage='quick-open';
 }else inviteFragment='#quick='+await js(alice,"(async()=>{const s=await rpc('invite.secret');await api(ACTION.INSTANCE_QUICK_INVITE_CREATE,{inviteId:await rpc('id.random',{prefix:'qinv'}),tokenHash:s.tokenHash,groupId:state.selectedGroup.id,roomId:state.selectedRoom.id,role:'member',expiresAt:Date.now()+600000});return s.token})()");
 const bob=await open(publicTunnel?.origin||origin,'guest',inviteFragment);await submit(bob,'nickname','Test misafir');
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
  // Fast-forward the exact production presence handler against the real generated SQLite repository,
  // using the four actual MLS members. No fake durable events or cursor changes are injected.
  const roomId=await js(alice,'state.selectedRoom.id'),binding=await js(alice,'selfBinding()');
  const ids=await Promise.all(participants.map(w=>js(w,'state.identity.deviceId'))),sessionIds=ids.map(()=>crypto.randomUUID());
  const countEvents=()=>service.repository.db.prepare('SELECT COUNT(*) AS n, MAX(sequence) AS seq FROM room_events WHERE room_id=?').get(roomId);
  const durableBefore=countEvents();let fakeNow=0;const fastPresence=createPresence({clock:()=>fakeNow});
  let heartbeats=0;for(let tick=0;tick<5760;tick++){fakeNow=tick*5000;for(let i=0;i<4;i++){const snapshot=fastPresence.authorized(service.repository,{roomId,deviceId:ids[i],epoch:binding.epoch,hash:binding.hash,sessionId:sessionIds[i],op:'hello'});heartbeats++;if(i===3)assert.equal(snapshot.length,4);}}
  assert.equal(heartbeats,23040);assert.deepEqual(countEvents(),durableBefore,'presence must not consume permanent quota or sequence');
  console.log('V6_FAKE_8H '+JSON.stringify({heartbeats,hours:8,durableBefore,durableAfter:countEvents(),scope:'four verified real MLS device identities, fake monotonic clock, production presence handler and real SQLite repository'}));
  const offline=participants[3];
  await until(offline,'state.eventCursor>='+durableBefore.seq,'offline fixture cursor caught up');
  await js(offline,'stopPolling();true');
  const postSoak='after-eight-hours-'+crypto.randomBytes(8).toString('hex'),second=postSoak+'-second';
  for(const message of [postSoak,second]){
   await js(alice,'els.chatInput.value='+JSON.stringify(message)+';sendChat({preventDefault(){}})');
   for(const w of participants.slice(1,3))await until(w,'els.messages.textContent.includes('+JSON.stringify(message)+')','message after eight fake hours');
  }
  assert.ok(!await js(offline,'els.messages.textContent.includes('+JSON.stringify(postSoak)+')'),'offline client has not polled messages');
  assert.equal(countEvents().n,durableBefore.n+2);assert.equal(countEvents().seq,durableBefore.seq+2);
  await js(offline,'startPolling();true');
  await until(offline,'els.messages.textContent.includes('+JSON.stringify(second)+') && state.eventCursor>='+countEvents().seq,'offline client resumed and advanced durable cursor');
  assert.ok(await js(offline,'els.messages.textContent.indexOf('+JSON.stringify(postSoak)+')>=0 && els.messages.textContent.indexOf('+JSON.stringify(postSoak)+')<els.messages.textContent.indexOf('+JSON.stringify(second)+')'),'offline messages delivered in order');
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
  const liveHistory=countEvents();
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
  assert.deepEqual(countEvents(),liveHistory,'real connected four-client heartbeat loop must leave permanent history unchanged');
  console.log('V6_LIVE_PRESENCE_HISTORY '+JSON.stringify({before:liveHistory,after:countEvents()}));
  // The real owner removal path must still be able to append and finalize a commit.
  const removedId=ids[3];await js(alice,'window.confirm=()=>true;true');
  await js(alice,'removeMember(state.roomStatus.members.find(m=>m.deviceId==='+JSON.stringify(removedId)+'))');
  await Promise.all(participants.slice(0,3).map(w=>until(w,'membershipActive() && state.verifiedCryptoEpoch===4','membership change after eight fake hours',75000)));
  const afterRemoval='after-removal-'+crypto.randomBytes(8).toString('hex');await js(alice,'els.chatInput.value='+JSON.stringify(afterRemoval)+';sendChat({preventDefault(){}})');
  for(const w of participants.slice(1,3))await until(w,'els.messages.textContent.includes('+JSON.stringify(afterRemoval)+')','post-removal chat delivered');
  assert.throws(()=>fastPresence.authorized(service.repository,{roomId,deviceId:removedId,epoch:binding.epoch,hash:binding.hash,sessionId:sessionIds[3],op:'hello'}));
  console.log('V6_MESH4_RESULT '+JSON.stringify({pass:true,checks,soakMs,mainRssBefore:before,mainRssAfter:process.memoryUsage().rss,scope:'four local Electron renderers, synthetic microphone; no real hardware or WAN'}));return;
 }
 // Exercise the shipped narrow layout before collecting delivery observations.
 const previousSize=bob.getContentSize();
 bob.setContentSize(390,844);
 await until(bob,"matchMedia('(max-width:680px)').matches && document.querySelector('.room-switch').getBoundingClientRect().width>0",'mobile room navigation');
 await js(bob,"document.querySelector('[data-show-pane=chat]').click();true");
 assert.ok(await js(bob,"els.chatForm.getBoundingClientRect().width>0 && els.mediaGrid.getBoundingClientRect().height===0 && document.documentElement.scrollWidth<=innerWidth"));
 await js(bob,"document.querySelector('[data-show-pane=call]').click();true");
 assert.ok(await js(bob,"els.chatForm.getBoundingClientRect().width===0 && document.querySelector('.controls').getBoundingClientRect().height>0"));
 await js(bob,"document.querySelector('[data-show-pane=chat]').click();true");
 bob.setContentSize(...previousSize);
 assert.ok(await js(bob,"!performance.getEntriesByType('resource').some(r=>r.name.includes('livekit-client'))"));
 const deliveryStarted=performance.now();
 const message='v6-browser-'+crypto.randomBytes(8).toString('hex');
 await js(alice,'els.chatInput.value='+JSON.stringify(message)+';sendChat({preventDefault(){}})');
 await until(bob,'els.messages.textContent.includes('+JSON.stringify(message)+')','encrypted chat decrypted');
 console.log('NODEX_CHAT_OBSERVED '+JSON.stringify({publicHttps:!!publicTunnel,elapsedMs:Math.round(performance.now()-deliveryStarted),pollIntervalMs:250}));
 const reply='v6-reply-'+crypto.randomBytes(8).toString('hex');
 await js(bob,'els.chatInput.value='+JSON.stringify(reply)+';sendChat({preventDefault(){}})');
 await until(alice,'els.messages.textContent.includes('+JSON.stringify(reply)+')','guest encrypted reply decrypted');
 if(publicTunnel){publicStage='quick-reuse';await rejectedInvite(publicTunnel.origin,'quick-reuse',inviteFragment,true);assert.equal(await js(bob,'window.isSecureContext'),true);console.log('V6_PUBLIC_BROWSER_RESULT '+JSON.stringify({pass:true,checks,scope:'real HTTPS guest through Quick Tunnel; MLS chat both directions; no cross-network media'}));return;}
 // Both explicitly consent to a direct connection. No real STUN/TURN provider.
 if(!relayMode&&!process.env.KOZZY_VIDEO_MATRIX){await js(alice,'(()=>{const now=Date.now.bind(Date);Date.now=()=>now()+60000;return true})()');await js(bob,'(()=>{const now=Date.now.bind(Date);Date.now=()=>now()-60000;return true})()');}
 if(!relayMode&&!process.env.KOZZY_VIDEO_MATRIX)for(const w of [alice,bob])await js(w,`(()=>{const send=selfSignal;window.testSignals=[];selfSignal=async m=>{if(m.kind==='offer'||m.kind==='answer')window.testSignals.push(structuredClone(m));return send(m);};return true;})()`);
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
 if(!relayMode){
  // Capture the raw track for a deterministic hardware-loss event; real RTP/RNNoise remains active.
  await js(alice,'selfHostCall.togglePtt()');
  await js(alice,`(()=>{const gum=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=async opts=>{const stream=await gum(opts);window.testRawMic=stream.getAudioTracks()[0];return stream;};return true;})()`);
  await js(alice,'selfHostCall.togglePtt()');
  await until(alice,'selfHostCall.state().ptt && window.testRawMic?.readyState==="live"','microphone reacquired for loss fixture');
  await js(alice,'selfHostGlobalPtt=true;selfHostPttArmed=true;selfHostNativePtt(true);true');
  await until(alice,'selfHostCall.state().micOn','F8 test hook unmutes');
  await js(alice,'window.testRawMic.stop();window.testRawMic.dispatchEvent(new Event("ended"));true');
  await until(alice,'selfHostCall.state().micLost && !selfHostCall.state().micOn && !selfHostCall.state().ptt && !selfHostGlobalPtt && !els.mic.disabled && els.mediaStatus.textContent.includes("Mikrofon bağlantısı kesildi")','raw microphone loss resets PTT and UI');
  await until(alice,'window.testPeers.filter(p=>p.connectionState==="connected").every(p=>!p.getTransceivers()[0].sender.track)','lost microphone detached from RTP sender');
  await js(alice,'selfHostNativePtt(false);window.dispatchEvent(new KeyboardEvent("keyup",{code:"KeyV"}));true');
  await until(alice,'!selfHostCall.state().micOn','F8/V release cannot revive lost microphone');
  await js(alice,'selfHostOpenSettings()');await until(alice,'!!els.modal.querySelector("[name=mic]")','real microphone settings');
  await js(alice,'els.modal.querySelector("[name=mic]").selectedIndex=Math.min(1,els.modal.querySelector("[name=mic]").options.length-1);els.modalSubmit.click();true');
  await until(alice,'!els.modal.open && !selfHostCall.state().micOn','selecting replacement leaves microphone muted');
  await js(alice,'els.ptt.click();true');
  await until(alice,'selfHostCall.state().ptt && !selfHostCall.state().micLost && !selfHostCall.state().micOn','explicit PTT rearm in same call');
  await js(alice,'window.dispatchEvent(new KeyboardEvent("keydown",{code:"KeyV"}));true');
  await until(alice,'selfHostCall.state().micOn','window V press restores microphone');
  await js(alice,'window.dispatchEvent(new KeyboardEvent("keyup",{code:"KeyV"}));true');
  await until(alice,'!selfHostCall.state().micOn','window V release mutes replacement');
 }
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
  const old=await js(alice,'window.testSignals.at(-1)'),senderId=await js(alice,'state.identity.deviceId');
  assert.ok(old&&old.sessionId,'previous authenticated signal captured');
  await js(alice,'stopSelfHost();true');
  await until(alice,'!selfHostCall && !selfHostGlobalPtt && window.testRawMic?.readyState==="ended"','closing call stops replacement microphone and PTT');
  await until(bob,'selfHostCall?.state().connected===0','old session withdrawal');
  await js(alice,'connectSelfHost()');
  await until(alice,'els.modal.open && els.modalTitle.textContent==="Sesli görüşme"','rejoin consent');
  await js(alice,'els.modalSubmit.click();true');
  for(const w of [alice,bob])await until(w,'selfHostCall?.state().connected===1','new session connected with clock skew',60000);
  const fresh=await js(alice,'window.testSignals.at(-1)');assert.ok(fresh&&fresh.sessionId!==old.sessionId,'fresh sender session');
  const beforePeers=await js(bob,'window.testPeers.length');
  await js(bob,'selfHostCall.receive('+JSON.stringify(old)+','+JSON.stringify(senderId)+')');
  assert.equal(await js(bob,'window.testPeers.length'),beforePeers,'previous session cannot create a peer');
  await until(bob,'selfHostCall?.state().connected===1','previous session signal rejected');
  const staleEpoch={...fresh,epoch:fresh.epoch-1,attempt:crypto.randomUUID()};
  await js(bob,'selfHostCall.receive('+JSON.stringify(staleEpoch)+','+JSON.stringify(senderId)+')');
  assert.equal(await js(bob,'window.testPeers.length'),beforePeers,'previous epoch cannot create a peer');
  await until(bob,'selfHostCall?.state().connected===1','previous epoch signal rejected');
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
const watchdog=setTimeout(()=>{console.error('V6 browser timeout',JSON.stringify(checks));end(1);},Math.max(publicBinary?465000:360000,soakMs+360000));
app.whenReady().then(run).then(()=>{clearTimeout(watchdog);end(0);}).catch(e=>{clearTimeout(watchdog);console.error('V6 browser integration failed:',String(e.message).replace(/https?:\/\/[^\s"'<>]+/gi,'[address redacted]').replace(/#(?:host|quick|enroll|invite)=[^\s"'<>]+/gi,'#[redacted]')+(publicBinary?' [stage='+publicStage+']':''),JSON.stringify(checks));end(1);});
