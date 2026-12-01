'use strict';
const {spawn}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
function parseOrigin(line){
 const m=String(line).match(/https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.trycloudflare\.com(?=\s|\||$)/i);
 return m?new URL(m[0]).origin:null;
}
async function startTunnel({binary,port,instance,spawnChild=spawn,fetcher=globalThis.fetch,onExit=()=>{},timeout=65000}){
 if(!Number.isInteger(port)||port<1||port>65535||! /^[a-f0-9]{32}$/.test(instance))throw Error('Invalid host parameters');
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'kozzy-tunnel-'));
 const env={...process.env,HOME:home,USERPROFILE:home};for(const k of Object.keys(env))if(k.startsWith('TUNNEL_'))delete env[k];
 const child=spawnChild(binary,['tunnel','--no-autoupdate','--url','http://127.0.0.1:'+port],{cwd:home,env,stdio:['ignore','pipe','pipe'],windowsHide:true,shell:false});
 let stopped=false,exited=false,ready=false,buf='',origin=null,resolveUrl,rejectUrl;
 const urlPromise=new Promise((r,j)=>{resolveUrl=r;rejectUrl=j;});
 const timer=setTimeout(()=>rejectUrl(Error('Quick Tunnel bağlantısı oluşturulamadı.')),timeout);
 const stop=()=>{if(stopped)return;stopped=true;clearTimeout(timer);try{child.kill();}catch{}};
 const cleanup=()=>{try{fs.rmSync(home,{recursive:true,force:true});}catch{}};
 child.once('error',()=>{rejectUrl(Error('Cloudflared başlatılamadı.'));cleanup();});
 child.once('exit',()=>{exited=true;clearTimeout(timer);cleanup();rejectUrl(Error('Tünel kapandı.'));if(ready&&!stopped)onExit();});
 const consume=b=>{if(origin)return;buf=(buf+String(b)).slice(-8192);origin=parseOrigin(buf);if(origin)resolveUrl(origin);};
 child.stdout.on('data',consume);child.stderr.on('data',consume);
 try{
  const url=await urlPromise;clearTimeout(timer);
  const until=Date.now()+30000;
  while(!stopped&&!exited&&Date.now()<until){
   try{
    const r=await fetcher(url+'/healthz',{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(4000)});
    const d=await r.json();
    if(!stopped&&!exited&&r.ok&&d.selfHostInstance===instance){ready=true;return {origin:url,stop};}
   }catch{}
   await new Promise(r=>setTimeout(r,1000));
  }
  throw Error('Davet adresi yerel sunucuya bağlanamadı.');
 }catch(e){stop();throw e;}
}
async function startTunnelWithRetry(options,{attempts=3,onRetry=()=>{},maxTotalMs=220000}={}){
 const deadline=Date.now()+maxTotalMs;let last;
 for(let i=0;i<attempts&&Date.now()<deadline;i++){
  try{return await startTunnel({...options,timeout:Math.min(options.timeout||65000,Math.max(1000,deadline-Date.now()-30000))});}
  catch(e){last=e;if(i+1<attempts&&Date.now()+3000<deadline){onRetry(i+1,String(e.message));await new Promise(r=>setTimeout(r,3000*(i+1)));}}
 }
 throw last||Error('Davet tüneli oluşturulamadı.');
}
module.exports={parseOrigin,startTunnel,startTunnelWithRetry};
