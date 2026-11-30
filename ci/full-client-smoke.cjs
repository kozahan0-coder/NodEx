'use strict';
// Isolated CI: production renderer, crypto worker, signed API and LiveKit E2EE.
// Test-only profile seeding and synthetic screen source; no production permission bypass.
const {app,BrowserWindow,session}=require('electron');
const path=require('node:path');
const {randomBytes}=require('node:crypto');
const assert=require('node:assert/strict');
const root=process.env.KOZZY_TEST_SOURCE;
const origin='https://127.0.0.1:8443';
const {parseConfig,classify}=require(path.join(root,'desktop/policy.cjs'));
const {handler}=require(path.join(root,'desktop/transport.cjs'));
const config=parseConfig(origin,origin.replace('https:','wss:')+'/livekit');
const report={checks:[],limitations:['CI synthetic media; not physical screen/system-audio capture','test session uses real renderer/worker and transport but not desktop vault or native permission UI']};
const windows=[];
const timeout=setTimeout(()=>{console.error('Full client integration timeout',JSON.stringify(report));app.exit(1)},160000);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function js(w,code){return w.webContents.executeJavaScript(code,true)}
async function until(w,expr,label,ms=25000){
 const end=Date.now()+ms;
 while(Date.now()<end){if(await js(w,expr).catch(()=>false)){report.checks.push(label);return;}await sleep(250)}
 const status=await js(w,'({connection:document.querySelector("#connection-status")?.textContent,toast:document.querySelector("#toast")?.textContent,media:document.querySelector("#media-status")?.textContent})').catch(()=>({}));
 throw Error(label+' timed out '+JSON.stringify(status));
}
async function open(name,hash=''){
 const ses=session.fromPartition('integration-'+name);
 const serve=handler(config,path.join(root,'public'));
 // Only the synthetic initial page is CI-specific; all product requests use the actual desktop policy.
 ses.protocol.handle('https',req=>req.url===origin+'/ci-seed'?new Response('<!doctype html><title>Local test fixture</title>',{headers:{'content-type':'text/html'}}):serve(req));
 ses.webRequest.onBeforeRequest((details,done)=>{
  const rule=classify(config,details.url,details.method);
  const ok=details.url===origin+'/ci-seed'||/^(blob:|data:)/.test(details.url)||rule&&(rule.type==='asset'||rule.type==='api'&&details.resourceType==='xhr'||rule.type==='signal'&&details.resourceType==='webSocket');
  done({cancel:!ok});
 });
 ses.setPermissionRequestHandler((wc,p,done)=>done(p==='media'&&wc===w.webContents));
 ses.setPermissionCheckHandler((wc,p)=>p==='media'&&wc===w.webContents);
 const w=new BrowserWindow({show:true,width:1024,height:768,webPreferences:{session:ses,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,backgroundThrottling:false}});
 windows.push(w);
 await w.loadURL(origin+'/ci-seed');
 const id='pf_'+randomBytes(16).toString('hex');
 await js(w,'localStorage.setItem('+JSON.stringify('kozzychat-v5:profile:'+id)+',"1");sessionStorage.setItem("kozzychat-v5:selected-profile",'+JSON.stringify(id)+');true');
 await w.loadURL(origin+'/'+hash);
 return w;
}
async function submit(w,selector,value){
 await until(w,'!!document.querySelector('+JSON.stringify(selector)+')','form available: '+selector);
 await js(w,'document.querySelector('+JSON.stringify(selector)+').value='+JSON.stringify(value)+';document.querySelector("#modal-submit").click();true');
}
async function publish(w){
 await js(w,`(async()=>{
  await setMicrophoneEnabled(true);
  const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=720;
  const ctx=canvas.getContext('2d');let n=0;
  globalThis.ciCanvasTimer=setInterval(()=>{ctx.fillStyle=n++%2?'#245':'#a63';ctx.fillRect(0,0,1280,720);ctx.fillStyle='white';ctx.font='48px sans-serif';ctx.fillText(String(n),24,80)},33);
  const track=canvas.captureStream(30).getVideoTracks()[0];
  await requireMediaLive().localParticipant.publishTrack(track,{source:LK.Track.Source.ScreenShare,videoEncoding:{maxBitrate:2500000,maxFramerate:30},simulcast:false});
  return true;
 })()`);
}
async function stats(w){
 return js(w,`(async()=>{
  const room=state.room;
  if(!room||!state.mediaSession)return {connected:false};
  const manager=room.engine?.pcManager;
  let routes=0,audio=0,frames=0,width=0,height=0;
  for(const p of [manager?.publisher?._pc,manager?.subscriber?._pc].filter(Boolean)){
   if(p.connectionState==='closed')continue;
   NetworkPolicy.inspectConfiguration(p.getConfiguration(),state.capabilities.turnUrls);
   const data=await p.getStats();routes+=NetworkPolicy.inspectStats(data);
   for(const v of data.values())if(v.type==='inbound-rtp'){
    if(v.kind==='audio')audio+=v.packetsReceived||0;
    if(v.kind==='video'){frames+=v.framesDecoded||0;width=v.frameWidth||0;height=v.frameHeight||0}
   }
  }
  const pubs=[...room.remoteParticipants.values()].flatMap(p=>[...p.trackPublications.values()]);
  return {connected:true,routes,audio,frames,width,height,encrypted:pubs.length>=2&&pubs.every(p=>p.isEncrypted===true),epoch:state.mediaEpoch};
 })()`);
}
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');
app.whenReady().then(async()=>{
 const alice=await open('alice');
 await submit(alice,'input[name=accessCode]',process.env.INSTANCE_ACCESS_CODE);
 await until(alice,'els.connection.textContent.startsWith("Hazır")','first device registered');
 await js(alice,'document.querySelector("#new-group-button").click();true');
 await submit(alice,'input[name=name]','CI group');
 await until(alice,'!!state.selectedGroup','group created');
 await js(alice,'document.querySelector("#new-room-button").click();true');
 await submit(alice,'input[name=name]','CI voice');
 await until(alice,'membershipActive() && state.verifiedCryptoEpoch===0','real MLS room created');
 const invite=await js(alice,`(async()=>{const secret=await rpc('invite.secret');await api(ACTION.INSTANCE_QUICK_INVITE_CREATE,{inviteId:await rpc('id.random',{prefix:'qinv'}),tokenHash:secret.tokenHash,groupId:state.selectedGroup.id,roomId:state.selectedRoom.id,role:'member',expiresAt:Date.now()+600000});return secret.token})()`);
 const bob=await open('bob','#quick='+invite);
 await until(bob,'membershipActive() && state.verifiedCryptoEpoch===1','second device joined via real quick invite / MLS',60000);
 await until(alice,'membershipActive() && state.verifiedCryptoEpoch===1','existing device accepted MLS epoch',30000);
 const marker='ci-mls-'+randomBytes(12).toString('hex');
 await js(alice,'els.chatInput.value='+JSON.stringify(marker)+';sendChat({preventDefault(){}})');
 await until(bob,'els.messages.textContent.includes('+JSON.stringify(marker)+')','MLS chat decrypted by second client');
 await js(alice,'connectMedia()');
 await until(alice,'!!state.mediaSession','first encrypted LiveKit session');
 // Quick invite may already have started Bob's media; never open a duplicate session.
 await until(bob,'!mediaConnecting','second media setup settled',25000);
 await js(bob,'state.room?true:connectMedia()');
 await until(bob,'!!state.mediaSession','second encrypted LiveKit session');
 await Promise.all([publish(alice),publish(bob)]);
 const end=Date.now()+35000;
 let results;const good=v=>v.connected&&v.routes>0&&v.audio>=20&&v.frames>=10&&v.encrypted&&v.epoch===1;
 do{results=await Promise.all([stats(alice),stats(bob)]);if(results.every(good))break;await sleep(400)}while(Date.now()<end);
 report.media=results;assert.ok(results.every(good),'Encrypted bidirectional media did not meet packet/frame/relay thresholds');
 report.checks.push('MLS-derived LiveKit E2EE synthetic microphone and screen in both directions');
 await Promise.all([js(alice,'disconnectMedia()'),js(bob,'disconnectMedia()')]);
 report.pass=true;console.log(JSON.stringify(report));clearTimeout(timeout);app.exit(0);
}).catch(e=>{report.pass=false;console.error('Full client integration failed:',e.message,JSON.stringify(report));clearTimeout(timeout);app.exit(1)});
