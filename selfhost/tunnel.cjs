'use strict';
const {spawn}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {performance}=require('node:perf_hooks');
function parseOrigin(line){
 const m=String(line).match(/https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.trycloudflare\.com(?=\s|\||$)/i);
 return m?new URL(m[0]).origin:null;
}
// Return only fixed categories, never raw cloudflared lines, IPs, URLs or tokens.
function classify(line){
 const s=String(line);
 if(/429|too many requests|rate.?limit/i.test(s))return 'rate-limited';
 if(/failed to request quick tunnel|quick tunnel.*(failed|error)|failed to unmarshal/i.test(s))return 'quick-tunnel-service';
 if(/failed to (dial|connect).*quic|quic.*(timeout|handshake failed|no recent network activity)|udp.*(timeout|blocked)/i.test(s))return 'quic-connectivity';
 if(/lookup.*(no such host|timeout|server misbehaving)|dns.*(failed|error)/i.test(s))return 'dns';
 if(/unable to reach the origin|connection refused|connect:.*refused/i.test(s))return 'origin-connectivity';
 if(/registered tunnel connection/i.test(s))return 'edge-registered';
 if(/failed to (dial|connect)|network is unreachable|connection reset|i\/o timeout|TLS handshake timeout|context deadline exceeded/i.test(s))return 'edge-connectivity';
 if(/certificate.*(invalid|failed)|x509:/i.test(s))return 'certificate';
 if(/unknown flag|invalid configuration|failed to (read|load).*config|permission denied.*(config|credential)/i.test(s))return 'configuration';
 if(/\bERR\b|\blevel=error\b/i.test(s))return 'other-error';
 return null;
}
function failure(message,code,retryable=true){const err=Error(message);err.code=code;err.retryable=retryable;return err;}
function safeNotify(fn,event){try{fn(Object.freeze(event));}catch{}}
async function startTunnel({binary,port,instance,spawnChild=spawn,signal,fetcher=globalThis.fetch,onExit=()=>{},onDiagnostic=()=>{},timeout=65000,readyTimeout=35000,protocol='auto'}){
 if(!Number.isInteger(port)||port<1||port>65535||! /^[a-f0-9]{32}$/.test(instance)||!['auto','http2'].includes(protocol))throw failure('Invalid host parameters','PARAMETERS',false);
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'kozzy-tunnel-'));
 const env={...process.env,HOME:home,USERPROFILE:home,XDG_CONFIG_HOME:home};for(const k of Object.keys(env))if(k.startsWith('TUNNEL_'))delete env[k];
 const started=performance.now();let phase='launch',stopped=false,exited=false,ready=false,buf='',origin=null,resolveUrl,rejectUrl,lastCategory=null,lastProbe=null,child,exitError;
 const categories=new Set();
 const report=(event,fields={})=>safeNotify(onDiagnostic,{event,phase,protocol,elapsedMs:Math.round(performance.now()-started),...fields});
 const cleanup=()=>{try{fs.rmSync(home,{recursive:true,force:true});}catch{}};
 try{child=spawnChild(binary,['tunnel','--no-autoupdate',...(protocol==='http2'?['--protocol','http2']:[]),'--url','http://127.0.0.1:'+port],{signal,cwd:home,env,stdio:['ignore','pipe','pipe'],windowsHide:true,shell:false});}
 catch{cleanup();report('spawn-failed');throw failure('Cloudflared başlatılamadı.','SPAWN',false);}
 const urlPromise=new Promise((r,j)=>{resolveUrl=r;rejectUrl=j;});
 phase='waiting-origin';report('spawned');
 const timer=setTimeout(()=>rejectUrl(failure('Quick Tunnel bağlantısı oluşturulamadı.','ORIGIN_TIMEOUT')),timeout);
 const stop=()=>{if(stopped)return;stopped=true;clearTimeout(timer);try{child.kill();}catch{}};
 child.once('error',e=>{exited=true;clearTimeout(timer);const code=['ENOENT','EACCES','EPERM'].includes(e?.code)?e.code:'OTHER';report('spawn-error',{code});exitError=failure('Cloudflared başlatılamadı.','SPAWN',false);rejectUrl(exitError);cleanup();});
 child.once('exit',(code,signal)=>{
  exited=true;clearTimeout(timer);cleanup();
  if(!stopped){report('unexpected-exit',{exitCode:Number.isInteger(code)?code:null,signal:['SIGTERM','SIGKILL','SIGINT','SIGHUP'].includes(signal)?signal:null,categories:[...categories],lastProbe});
   const rateLimited=categories.has('rate-limited');
   exitError=failure(rateLimited?'Davet hizmeti geçici olarak çok fazla istek aldı. Biraz sonra tekrar dene.':'Tünel kapandı.','CLOUDFLARED_EXIT',!categories.has('configuration')&&!categories.has('certificate'));
   exitError.rateLimited=rateLimited;
   exitError.quic=categories.has('quic-connectivity');rejectUrl(exitError);if(ready)onExit();}
 });
 const consume=b=>{
  buf=(buf+String(b)).slice(-8192);
  // Keep inspecting output after URL discovery; classify complete/partial chunks
  // without ever emitting their contents.
  for(const line of buf.split(/[\r\n]+/)){const category=classify(line);if(category&&!categories.has(category)){categories.add(category);lastCategory=category;report('cloudflared-category',{category});}}
  if(!origin){origin=parseOrigin(buf);if(origin){phase='health-probe';report('origin-assigned');resolveUrl(origin);}}
 };
 child.stdout.on('data',consume);child.stderr.on('data',consume);
 try{
  const url=await urlPromise;clearTimeout(timer);
  const until=performance.now()+readyTimeout;
  let n=0;
  while(!stopped&&!exited&&performance.now()<until){
   let result;
   try{
    const r=await fetcher(url+'/healthz',{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(4000)});
    result={status:r.status,identity:'unreadable'};
    let d;try{d=await r.json();result.identity=d?.selfHostInstance===instance?'match':'mismatch';}catch{}
    if(!stopped&&!exited&&r.ok&&result.identity==='match'){ready=true;phase='ready';report('ready',{status:r.status,probes:n+1});return {origin:url,stop};}
   }catch(e){const c=e?.cause?.code||e?.code;result={status:null,network:['ENOTFOUND','EAI_AGAIN','ECONNRESET','ECONNREFUSED','ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET'].includes(c)?c:e?.name==='TimeoutError'?'timeout':'other'};}
   if(JSON.stringify(lastProbe)!==JSON.stringify(result)||n%5===0)report('health-result',{probe:n+1,...result});
   lastProbe=result;n++;
   await new Promise(r=>setTimeout(r,1000));
  }
  if(exitError)throw exitError;
  const err=failure('Davet adresi yerel sunucuya bağlanamadı.','HEALTH_TIMEOUT');err.quic=categories.has('quic-connectivity');throw err;
 }catch(e){report('failed',{code:e.code||'OTHER',categories:[...categories],lastCategory,lastProbe});stop();throw e;}
}
async function startTunnelWithRetry(options,{attempts=3,onRetry=()=>{},maxTotalMs=220000}={}){
 const deadline=performance.now()+maxTotalMs;let last,protocol=options.protocol||'auto';
 for(let i=0;i<attempts&&performance.now()<deadline;i++){
  options.signal?.throwIfAborted();
  const remaining=deadline-performance.now();
  if(remaining<2000)break;
  const readyTimeout=Math.min(options.readyTimeout||35000,Math.max(1000,Math.floor(remaining/2)));
  try{return await startTunnel({...options,protocol,readyTimeout,timeout:Math.min(options.timeout||65000,Math.max(1000,remaining-readyTimeout))});}
  catch(e){
   options.signal?.throwIfAborted();
   last=e;
   if(e.retryable===false||i+1===attempts)break;
   if(e.quic)protocol='http2';
   const waitMs=e.rateLimited?30000*(i+1):3000*(i+1);
   if(performance.now()+waitMs+2000>=deadline)break;
   onRetry(i+1,String(e.message),waitMs);
   await delay(waitMs,undefined,{signal:options.signal});
  }
 }
 throw last||Error('Davet tüneli oluşturulamadı.');
}
module.exports={parseOrigin,classify,startTunnel,startTunnelWithRetry};
