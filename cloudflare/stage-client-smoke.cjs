'use strict';
const {app,BrowserWindow,session}=require('electron');
const path=require('node:path'),assert=require('node:assert/strict'),{randomBytes}=require('node:crypto');
const {createStageTransport}=require('./stage-transport.cjs');
const root=path.resolve('source/kozzychat-v5.0.0-beta.8');
const {ASSETS}=require(path.join(root,'desktop/policy.cjs'));
const {bounded}=require(path.join(root,'desktop/transport.cjs'));
const origin='https://private-stage.example',upstream='https://worker-fixture.example';
const local='http://127.0.0.1:18787';
const token=process.env.KOZZY_STAGE_TOKEN,code=process.env.KOZZY_STAGE_CODE;
const checks=[],windows=[],commands=[];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const js=(w,s)=>w.webContents.executeJavaScript(s,true);
async function until(w,expr,label,ms=35000){
 const end=Date.now()+ms;
 while(Date.now()<end){if(await js(w,expr).catch(()=>false)){checks.push(label);return;}await sleep(250);}
 const status=await js(w,'({connection:document.querySelector("#connection-status")?.textContent,toast:document.querySelector("#toast")?.textContent,media:document.querySelector("#media-status")?.textContent})').catch(()=>({}));
 throw Error(label+' timed out '+JSON.stringify(status));
}
async function open(name,hash=''){
 const ses=session.fromPartition('cloudflare-stage-'+name);
 const stage=createStageTransport({origin,upstream,token,assets:ASSETS,uiDir:path.join(root,'public'),bounded,fetcher:async(url,init)=>{
  assert.ok([upstream+'/api/v4/capabilities',upstream+'/api/v4/commands'].includes(url));assert.equal(init.headers.authorization,'Bearer '+token);assert.equal(init.redirect,'error');
  if(init.body){const v=JSON.parse(init.body);assert.ok(!JSON.stringify(v).includes(token));commands.push(v.action);}
  const r=await fetch(local+new URL(url).pathname,init);
  assert.ok(![301,302,307,308].includes(r.status));return r;
 }});
 ses.protocol.handle('https',req=>req.url===origin+'/ci-seed'?new Response('<!doctype html><title>Local fixture</title>',{headers:{'content-type':'text/html'}}):stage.handler(req));
 ses.webRequest.onBeforeRequest((d,done)=>{
  const rule=stage.classify(d.url,d.method);
  done({cancel:!(d.url===origin+'/ci-seed'||d.resourceType==='mainFrame'&&d.method==='GET'&&stage.navigation(d.url)||rule&&(rule.type==='asset'||rule.type==='api'&&d.resourceType==='xhr'))});
 });
 ses.setPermissionRequestHandler((_wc,_p,done)=>done(false));ses.setPermissionCheckHandler(()=>false);
 const w=new BrowserWindow({show:true,width:1024,height:768,webPreferences:{session:ses,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,backgroundThrottling:false}});
 windows.push(w);w.webContents.setWindowOpenHandler(()=>({action:'deny'}));w.webContents.on('will-navigate',(e,url)=>{if(!stage.navigation(url)&&url!==origin+'/ci-seed')e.preventDefault();});
 await w.loadURL(origin+'/ci-seed');
 const id='pf_'+randomBytes(16).toString('hex');
 await js(w,'localStorage.setItem('+JSON.stringify('kozzychat-v5:profile:'+id)+',"1");sessionStorage.setItem("kozzychat-v5:selected-profile",'+JSON.stringify(id)+');true');
 await w.loadURL(origin+'/'+hash);
 return w;
}
async function submit(w,selector,value){
 await until(w,'!!document.querySelector('+JSON.stringify(selector)+')','form '+selector);
 await js(w,'document.querySelector('+JSON.stringify(selector)+').value='+JSON.stringify(value)+';document.querySelector("#modal-submit").click();true');
}
app.whenReady().then(async()=>{
 const alice=await open('alice');
 await submit(alice,'input[name=accessCode]',code);
 await until(alice,'els.connection.textContent.startsWith("Hazır")','real renderer registered');
 await js(alice,'document.querySelector("#new-group-button").click();true');await submit(alice,'input[name=name]','CI group');
 await until(alice,'!!state.selectedGroup','group created');
 await js(alice,'document.querySelector("#new-room-button").click();true');await submit(alice,'input[name=name]','CI room');
 await until(alice,'membershipActive() && state.verifiedCryptoEpoch===0','MLS room created');
 const invite=await js(alice,`(async()=>{const secret=await rpc('invite.secret');await api(ACTION.INSTANCE_QUICK_INVITE_CREATE,{inviteId:await rpc('id.random',{prefix:'qinv'}),tokenHash:secret.tokenHash,groupId:state.selectedGroup.id,roomId:state.selectedRoom.id,role:'member',expiresAt:Date.now()+600000});return secret.token})()`);
 const bob=await open('bob','#quick='+invite);
 await until(bob,'membershipActive() && state.verifiedCryptoEpoch===1','second renderer accepted MLS quick invite',75000);
 await until(alice,'membershipActive() && state.verifiedCryptoEpoch===1','first renderer confirmed MLS epoch',40000);
 const message='cf-chat-'+randomBytes(12).toString('hex');
 await js(alice,'els.chatInput.value='+JSON.stringify(message)+';sendChat({preventDefault(){}})');
 await until(bob,'els.messages.textContent.includes('+JSON.stringify(message)+')','first encrypted message decrypted',25000);
 const reply='cf-reply-'+randomBytes(12).toString('hex');
 await js(bob,'els.chatInput.value='+JSON.stringify(reply)+';sendChat({preventDefault(){}})');
 await until(alice,'els.messages.textContent.includes('+JSON.stringify(reply)+')','reply decrypted',25000);
 // Exercise the actual renderer crypto-worker RPC and locally loaded media modules.
 const desc=await js(alice,`(async()=>{const {freshStreamContext}=await import('/frame-crypto.mjs');const r=state.roomStatus.room,binding={roomId:r.id,epoch:Number(r.currentEpoch),groupInfoHash:r.groupInfoHash};const context=freshStreamContext({...binding,deviceId:state.identity.deviceId,kind:'mic',codec:'opus'});const k=await crypto.subtle.generateKey('Ed25519',false,['sign','verify']);const publicKey=new Uint8Array(await crypto.subtle.exportKey('raw',k.publicKey));return {descriptor:await rpc('media.sealDescriptor',{binding,context,publicKey}),binding,deviceId:state.identity.deviceId};})()`);
 const opened=await js(bob,`rpc('media.openDescriptor',{binding:${JSON.stringify(desc.binding)},descriptor:${JSON.stringify(desc.descriptor)},expectedDeviceId:${JSON.stringify(desc.deviceId)},activeDeviceIds:state.roomStatus.members.filter(m=>m.state==='ACTIVE').map(m=>m.deviceId)}).then(r=>({deviceId:r.context.deviceId,kind:r.context.kind,publicKeyLength:r.publicKey.length}))`);
 assert.deepEqual(opened,{deviceId:desc.deviceId,kind:'mic',publicKeyLength:32});checks.push('actual two renderer crypto workers authenticated media descriptor');
 const rejected=await js(bob,`rpc('media.openDescriptor',{binding:${JSON.stringify({...desc.binding,groupInfoHash:(desc.binding.groupInfoHash[0]==='A'?'B':'A')+desc.binding.groupInfoHash.slice(1)})},descriptor:${JSON.stringify(desc.descriptor)},expectedDeviceId:${JSON.stringify(desc.deviceId)},activeDeviceIds:state.roomStatus.members.filter(m=>m.state==='ACTIVE').map(m=>m.deviceId)}).then(()=>false,e=>String(e.message).includes('MLS binding mismatch'))`);
 assert.equal(rejected,true);checks.push('actual crypto worker rejects altered consensus hash');
 const nonmember=await js(bob,`rpc('media.openDescriptor',{binding:${JSON.stringify(desc.binding)},descriptor:${JSON.stringify(desc.descriptor)},expectedDeviceId:${JSON.stringify(desc.deviceId)},activeDeviceIds:[state.identity.deviceId]}).then(()=>false,e=>String(e.message).includes('Unapproved sender'))`);
 assert.equal(nonmember,true);checks.push('actual crypto worker rejects sender absent from supplied active membership');

 assert.equal(await js(alice,"import('/realtime-ui.mjs').then(m=>typeof m.createMediaUi)"),'function');checks.push('native renderer loads realtime UI module');
 for(const w of [alice,bob]){
  assert.ok(await js(w,'state.capabilities.mediaActive===false && els.mic.disabled && els.screen.disabled && els.joinRoom.disabled'));
  const r=await js(w,'fetch("/api/v4/commands",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"room.livekitToken"})}).then(r=>r.status)');
  assert.equal(r,403);await js(w,'connectMedia()');assert.equal(await js(w,'!!state.room'),false);
  assert.equal(await js(w,'JSON.stringify(state.capabilities).includes("Bearer ")'),false);
 }
 assert.ok(!commands.some(a=>a.startsWith('media.')||a==='room.livekitToken'));
 console.log('CLOUDFLARE_CLIENT_RESULT '+JSON.stringify({pass:true,checks,commandCount:commands.length,limitations:['local Worker and actual renderer, no live Cloudflare','test session uses ephemeral storage rather than OS vault','media deliberately disabled']}));
 clearTimeout(watchdog);for(const w of windows)w.destroy();app.exit(0);
}).catch(e=>{console.error('Cloudflare client fixture failed:',String(e.message).replace(/#(?:quick|enroll|invite)=[A-Za-z0-9_-]+/g,'#[redacted]'),JSON.stringify(checks));clearTimeout(watchdog);app.exit(1);});
const watchdog=setTimeout(()=>{console.error('Cloudflare client timeout',JSON.stringify(checks));app.exit(1);},160000);
