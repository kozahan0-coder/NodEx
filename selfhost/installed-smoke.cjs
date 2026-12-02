'use strict';
// Runs the installed executable normally (not --verify-install). Only the
// disposable CI processes receive a loopback CDP port for UI automation.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net'),crypto=require('node:crypto');
const {spawn,execFile}=require('node:child_process'),{promisify}=require('node:util');
const exec=promisify(execFile),win=process.platform==='win32',delay=ms=>new Promise(r=>setTimeout(r,ms)),children=[],sockets=[],checks=[];
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'nodex-installed-guest-'));
let stage='start';const hostMarks=new Set();let hostPid=null,winSnapshot=null,driverFailure=null,diagFile=null,hostDiagnostics=[],diagFiles=[];
async function wait(label,fn,ms=60000){stage=label;const end=Date.now()+ms;while(Date.now()<end){try{const r=await fn();if(r){checks.push(label);return r;}}catch(e){if(e?.code==='HOST_STARTUP_FAILED')throw e;}await delay(300);}throw Error(label+' timed out');}
async function port(){return await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const n=s.address().port;s.close(()=>resolve(n));});});}
function launch(exe,args,host=false){const p=spawn(exe,args,{stdio:host?['ignore','pipe','pipe']:'ignore',detached:!win,windowsHide:false});p.on('error',()=>{});if(host)for(const stream of [p.stdout,p.stderr])stream?.on('data',chunk=>{for(const m of String(chunk).matchAll(/NODEX_CI_HOST_(CONSENT|SERVER|TUNNEL|WINDOW|LOADED|FAILED)/g))hostMarks.add(m[1]);});children.push(p);return p;}
async function cdp(p,kind){
 const target=await wait(kind+' CDP target',async()=>{const list=await (await fetch('http://127.0.0.1:'+p+'/json/list',{signal:AbortSignal.timeout(2000)})).json();return list.find(t=>t.type==='page'&&t.webSocketDebuggerUrl&&(kind!=='host'||/^http:\/\/127\.0\.0\.1:/.test(t.url)));},120000);
 const endpoint=new URL(target.webSocketDebuggerUrl);assert.ok(['127.0.0.1','localhost'].includes(endpoint.hostname),'CDP must remain loopback');
 const ws=new WebSocket(endpoint);sockets.push(ws);await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('CDP connection timeout')),10000);ws.addEventListener('open',()=>{clearTimeout(t);resolve();},{once:true});ws.addEventListener('error',()=>{clearTimeout(t);reject(Error('CDP connection failed'));},{once:true});});
 let next=0;const pending=new Map();
 ws.addEventListener('message',event=>{let m;try{m=JSON.parse(event.data);}catch{return;}if(!pending.has(m.id))return;const {resolve,reject,t}=pending.get(m.id);pending.delete(m.id);clearTimeout(t);if(m.error)reject(Error('CDP command failed'));else resolve(m.result);});
 function send(method,params={}){return new Promise((resolve,reject)=>{const id=++next;const t=setTimeout(()=>{pending.delete(id);reject(Error('CDP command timeout'));},15000);pending.set(id,{resolve,reject,t});ws.send(JSON.stringify({id,method,params}));});}
 return {send,eval:async expression=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)throw Error('UI evaluation failed');return r.result?.value;}};
}
async function consent(pid){
 if(win){
  const script=`Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$root=[System.Windows.Automation.AutomationElement]::RootElement
$deadline=(Get-Date).AddSeconds(60)
while((Get-Date) -lt $deadline){
  $windows=$root.FindAll([System.Windows.Automation.TreeScope]::Children,[System.Windows.Automation.Condition]::TrueCondition)
  foreach($w in $windows){
    if($w.Current.ProcessId -ne ${pid}){continue}
    $condition=[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::NameProperty,'Sunucu oluştur')
    foreach($button in $w.FindAll([System.Windows.Automation.TreeScope]::Descendants,$condition)){
      try {
        if(!$button.Current.IsEnabled -or $button.Current.IsOffscreen){continue}
        $pattern=$null
        if($button.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern,[ref]$pattern)){$pattern.Invoke();exit 0}
      } catch {}
    }
  }
  Start-Sleep -Milliseconds 300
}
exit 1`;
  await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{timeout:70000});checks.push('native host consent');
 }else await wait('native host consent',async()=>{const {stdout}=await exec('xdotool',['search','--onlyvisible','--name','NodEx']);const id=stdout.trim().split(/\s+/)[0];if(!id)return false;await exec('xdotool',['windowfocus','--sync',id]);await exec('xdotool',['key','Return']);return true;},60000);
}
function chrome(){
 const candidates=win?[path.join(process.env.ProgramFiles||'C:\\Program Files','Google','Chrome','Application','chrome.exe'),path.join(process.env['ProgramFiles(x86)']||'C:\\Program Files (x86)','Microsoft','Edge','Application','msedge.exe')]:['/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium'];
 const binary=candidates.find(x=>fs.existsSync(x));if(!binary)throw Error('No separate installed browser');return binary;
}
async function windowsUI(action,name='',value='',seconds=75){
 const args=['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'windows-ui.ps1'),'-HostPid',String(hostPid),'-Action',action,'-TimeoutSeconds',String(seconds),...(name?['-Name',name]:[]),...(value?['-Text',value]:[])];
 try{return (await exec('pwsh.exe',args,{timeout:(seconds+10)*1000,maxBuffer:32768})).stdout.trim();}
 catch(e){driverFailure={driver:'renderer-ui',action,exitCode:Number.isInteger(e?.code)?e.code:null,timedOut:e?.killed===true};await captureWindowsSnapshot();throw Error('Windows UI automation step failed');}
}
async function captureWindowsSnapshot(){try{const r=await exec('pwsh.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'windows-ui.ps1'),'-HostPid',String(hostPid),'-Action','snapshot'],{timeout:10000,maxBuffer:32768});winSnapshot=JSON.parse(r.stdout);}catch{}}
async function wStep(label,action,name,value='',seconds=75){stage=label;const r=await windowsUI(action,name,value,seconds);checks.push(label);return r;}
function readHostDiagnostics(){
 try{hostDiagnostics=fs.readFileSync(diagFile,'utf8').split('\n').filter(Boolean).flatMap(line=>{try{return [JSON.parse(line)];}catch{return []}}).slice(-100);}catch{}
 for(const d of hostDiagnostics)if(d.stage)hostMarks.add(d.stage);
 return hostDiagnostics;
}
async function stopChild(p){
 try{if(win)await exec('taskkill.exe',['/PID',String(p.pid),'/T','/F'],{timeout:8000});else process.kill(-p.pid,'SIGTERM');}catch{}
 p.stdout?.destroy();p.stderr?.destroy();p.unref();
}
function externalStartupFailure(){
 const d=readHostDiagnostics(),code=d.findLast(x=>x.failureCode)?.failureCode;
 const errors=d.flatMap(x=>x.tunnel?[x.tunnel]:[]);
 const last=errors.findLast(x=>x.event==='failed')||{};
 if(!['CLOUDFLARED_EXIT','HEALTH_TIMEOUT','ORIGIN_TIMEOUT'].includes(code)||!hostMarks.has('LOCAL_HEALTH'))return false;
 const cats=last.categories||[];
 if(cats.some(c=>['configuration','certificate','origin-connectivity'].includes(c)))return false;
 return cats.some(c=>['rate-limited','quick-tunnel-service','quic-connectivity','dns','edge-connectivity'].includes(c))||['ENOTFOUND','EAI_AGAIN','ECONNRESET','ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET','timeout'].includes(last.lastProbe?.network)||[429,502,503,504,530].includes(last.lastProbe?.status);
}
async function startInstalledHost(exe,hp){
 for(let attempt=1;attempt<=2;attempt++){
  hostMarks.clear();hostDiagnostics=[];const id=crypto.randomBytes(16).toString('hex');
  diagFile=path.join(os.tmpdir(),'nodex-ci-'+id+'.jsonl');diagFiles.push(diagFile);
  const args=[...(win?['--force-renderer-accessibility']:['--nodex-ci-acceptance='+hp]),'--nodex-ci-diagnostics='+id];
  const host=launch(exe,args,true);hostPid=host.pid;
  try{
   stage='native host consent';
   // Native Win32 consent uses the system UIAutomation client, not the
   // Chromium renderer driver's strict control-type filter. Exact process,
   // label, visible/enabled state and InvokePattern are still required.
   try{await consent(host.pid);}catch(e){if(win){driverFailure={driver:'native-consent',exitCode:Number.isInteger(e?.code)?e.code:null,timedOut:e?.killed===true};await captureWindowsSnapshot();}throw e;}
   if(win)await wStep('native consent dialog closed','gone','Sunucu oluştur');
   await wait('installed local server and validated public tunnel ready',()=>{
    readHostDiagnostics();
    if(hostMarks.has('FAILED'))throw Object.assign(Error('installed host startup failed'),{code:'HOST_STARTUP_FAILED'});
    return hostMarks.has('CONSENT')&&hostMarks.has('LOCAL_HEALTH')&&hostMarks.has('TUNNEL')&&hostMarks.has('LOADED');
   },245000);
   return host;
  }catch(error){
   const external=externalStartupFailure();
   console.log('NODEX_INSTALLED_STARTUP_DIAGNOSTIC '+JSON.stringify({attempt,external,marks:[...hostMarks],diagnostics:hostDiagnostics}));
   if(attempt===2||!external)throw error;
   // A bounded restart is permitted only with concrete transient tunnel
   // evidence, before issuing any invitation. Never retry UI failures.
   await stopChild(host);await delay(15000);
  }
 }
 throw Error('installed startup not validated');
}
async function run(){
 const exe=process.argv[2];assert.ok(exe&&fs.existsSync(exe),'installed executable missing');
 const hp=await port(),gp=await port();
 // Windows uses the real accessible OS window, not a remote-debugging host.
 // The production renderer sandbox and DevTools setting remain unchanged.
 const host=await startInstalledHost(exe,hp);
 let h,expected;
 if(win){
  await wStep('normal host startup, visible room invitation','wait','Davet bağlantısı oluştur','',120);
  await wStep('host room epoch zero','wait','Epoch 0');
  await wStep('real installed invite form','invoke','Davet bağlantısı oluştur');
  await wStep('real installed invite generated','invoke','Tek tık bağlantı oluştur');
  expected=await wStep('read visible invitation field','read','Paylaşılacak bağlantı');
  await wStep('real installed copy button','invoke','Bağlantıyı kopyala');
 }else{
  h=await cdp(hp,'host');
  await wait('normal host startup, verified room',()=>h.eval('!!document.querySelector("#selfhost-invite")?.getClientRects().length && membershipActive() && state.verifiedCryptoEpoch===0 && state.identity.isInstanceAdmin'),150000);
  await h.eval('document.querySelector("#selfhost-invite").click();true');
  await wait('real installed invite form',()=>h.eval('!!els.modal.querySelector("[name=hours]")'));
  await h.eval('els.modalSubmit.click();true');
  await wait('real installed invite generated',()=>h.eval('!!els.modal.querySelector("[name=shareLink]")'));
  expected=await h.eval('els.modal.querySelector("[name=shareLink]").value');
  await h.eval('els.modalSubmit.click();true');
 }
 const link=await wait('actual installed clipboard invite',async()=>{const result=win?await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command','Get-Clipboard -Raw'],{timeout:4000}):await exec('xclip',['-selection','clipboard','-o'],{timeout:4000});const value=result.stdout.trim();return value===expected?value:false;},20000),u=new URL(link);
 assert.ok(u.protocol==='https:'&&/^[a-z0-9-]+\.trycloudflare\.com$/.test(u.hostname)&&u.hash.startsWith('#quick='),'installed host invite must use validated public HTTPS');
 launch(chrome(),['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-address=127.0.0.1','--remote-debugging-port='+gp,'--user-data-dir='+profile,'about:blank']);
 const g=await cdp(gp,'guest');await g.send('Page.navigate',{url:link});
 await wait('separate browser nickname form',()=>g.eval('!!document.querySelector("input[name=nickname]")'),90000);
 await g.eval('document.querySelector("input[name=nickname]").value="Installed acceptance";document.querySelector("#modal-submit").click();true');
 await wait('separate browser joins verified MLS room',()=>g.eval('window.isSecureContext && membershipActive() && state.verifiedCryptoEpoch===1'),90000);
 const msg='installed-'+crypto.randomBytes(8).toString('hex');
 if(win){
  await wStep('host sees new membership epoch','wait','Epoch 1','',90);
  await wStep('enter message using actual accessibility input','set','Mesaj yaz',msg);
  await wStep('send using real UI button','invoke','Gönder');
 }else{
  await wait('host sees verified new membership',()=>h.eval('membershipActive() && state.verifiedCryptoEpoch===1'),90000);
  await h.eval('els.chatInput.value='+JSON.stringify(msg)+';sendChat({preventDefault(){}})');
 }
 await wait('separate browser decrypts host message',()=>g.eval('els.messages.textContent.includes('+JSON.stringify(msg)+')'),60000);
 console.log('NODEX_INSTALLED_ACCEPTANCE '+JSON.stringify({pass:true,platform:process.platform,checks,scope:'installed host normal native consent, real temporary HTTPS, separate Chrome/Edge browser, same CI runner; no physical hardware or separate WAN'}));
}
async function cleanup(){for(const s of sockets)try{s.close();}catch{}for(const p of children.reverse()){try{if(win)await exec('taskkill.exe',['/PID',String(p.pid),'/T','/F'],{timeout:8000});else process.kill(-p.pid,'SIGTERM');}catch{}}for(const p of children){p.stdout?.destroy();p.stderr?.destroy();p.unref();}await delay(500);for(const file of diagFiles)try{fs.rmSync(file,{force:true});}catch{}try{fs.rmSync(profile,{recursive:true,force:true});}catch{}}
run().catch(()=>{console.error('NODEX_INSTALLED_ACCEPTANCE_FAILED '+JSON.stringify({stage,checks,hostMarks:[...hostMarks],hostExit:children.at(-1)?.exitCode??null,winSnapshot,driverFailure,hostDiagnostics:readHostDiagnostics()}));process.exitCode=1;}).finally(cleanup);
