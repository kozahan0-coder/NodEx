'use strict';
// Separate private-stage transport; not an automatic fallback from a live profile.
// Operator secret lives in main process, never renderer, storage or command body.
const {readFile}=require('node:fs/promises');
const path=require('node:path');
function createStageTransport({origin,upstream,token,assets,uiDir,bounded,fetcher=globalThis.fetch}){
 const endpoint=x=>{const u=new URL(x);if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash||u.origin!==x)throw Error('Canonical HTTPS origin required');return u.origin;};
 endpoint(origin);endpoint(upstream);
 if(typeof token!=='string'||! /^[a-zA-Z0-9_-]{32,128}$/.test(token))throw Error('Invalid stage credential');
 let verified=false,media=false;
 const mediaAllowed=()=>verified&&media;
 const mediaActions=new Set(['open','renew','publish','ready','list','subscribe','answer','close'].map(x=>'media.realtime.'+x));
 const csp=()=>"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; media-src "+(mediaAllowed()?"'self' blob:":"'none'")+"; connect-src 'self'; worker-src 'self'; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
 const headers=type=>({'content-type':type,'content-security-policy':csp(),'x-content-type-options':'nosniff','cache-control':'no-store','referrer-policy':'no-referrer','permissions-policy':mediaAllowed()?'camera=(), microphone=(self), display-capture=(self), geolocation=()':'camera=(), microphone=(), display-capture=(), geolocation=()','cross-origin-resource-policy':'same-origin'});
 const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:headers('application/json; charset=utf-8')});
 const mime={html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',svg:'image/svg+xml',wasm:'application/wasm'};
 function classify(url,method){
  try{
   const u=new URL(url);
   if(u.origin!==origin||u.username||u.password||u.search||u.hash)return null;
   if(method==='GET'&&Object.hasOwn(assets,u.pathname))return {type:'asset',file:assets[u.pathname]};
   if((method==='GET'&&u.pathname==='/api/v4/capabilities')||(method==='POST'&&u.pathname==='/api/v4/commands'))return {type:'api',path:u.pathname};
  }catch{}
  return null;
 }
 function navigation(url){
  try{
   const u=new URL(url);
   if(u.origin!==origin||u.username||u.password||u.search||u.pathname!=='/')return false;
   return !u.hash||/^#(?:quick|enroll)=[A-Za-z0-9_-]{43}$/.test(u.hash)||/^#invite=[A-Za-z0-9_-]{1,3500}$/.test(u.hash);
  }catch{return false;}
 }
 function capability(v){
  if(!v||v.ok!==true||v.mode!=='private-staging'||v.backend!=='cloudflare-durable-object'||v.protocolVersion!==4||v.groupInfoConsensusVersion!==1||v.metadataPolicyVersion!==1||v.mlsActive!==true||v.failClosed!==true||v.registrationGate!==true||!(v.mediaActive===false||(v.mediaActive===true&&v.realtimeProtocol===1&&v.mediaPilot===true))||v.pollingMode!=='bounded-short-poll')throw Error('Incompatible staging capabilities');
  // Whitelist, do not expose arbitrary server fields.
  return {ok:true,mode:v.mode,backend:v.backend,protocolVersion:4,groupInfoConsensusVersion:1,metadataPolicyVersion:1,mlsActive:true,failClosed:true,registrationGate:true,mediaActive:v.mediaActive,...(v.mediaActive?{realtimeProtocol:1,mediaPilot:true}:{}),pollingMode:v.pollingMode,appVersion:'Cloudflare özel deneme'};
 }
 async function handler(req){
  // Fragments are local navigation data, not part of an upstream request.
  const rule=req.method==='GET'&&navigation(req.url)?classify(origin+'/',req.method):classify(req.url,req.method);
  if(!rule)return json({ok:false,error:'Bağlantı reddedildi.'},403);
  if(rule.type==='asset'){
   try{return new Response(await readFile(path.join(uiDir,rule.file)),{headers:headers(mime[rule.file.split('.').pop()])});}catch{return json({ok:false,error:'Yerel dosya eksik.'},500);}
  }
  try{
   const init={method:req.method,redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.any([req.signal,AbortSignal.timeout(15000)]),headers:{accept:'application/json',authorization:'Bearer '+token}};
   if(req.method==='POST'){
    if(!verified)return json({ok:false,error:'Önce güvenli sunucu doğrulaması gerekli.'},403);
    if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''))return json({ok:false,error:'JSON gerekli.'},415);
    const body=await bounded(req.body,1024*1024);
    const command=JSON.parse(body.toString('utf8'));
    // No media access, fixture commands, proxying or arbitrary provider actions.
    if(typeof command?.action!=='string'||(command.action.startsWith('media.')&&!(mediaAllowed()&&mediaActions.has(command.action)))||command.action==='room.livekitToken')return json({ok:false,error:'Medya bu denemede kapalı.'},403);
    init.body=body;init.headers['content-type']='application/json';
   }else {verified=false;media=false;}
   const res=await fetcher(upstream+rule.path,init);
   if(!/^application\/json(?:\s*;|$)/i.test(res.headers.get('content-type')||''))throw Error('Non-JSON');
   const data=JSON.parse((await bounded(res.body,4*1024*1024)).toString('utf8'));
   if(req.method==='GET'){
    if(!res.ok)throw Error('Stage unavailable');
    const cap=capability(data);media=cap.mediaActive===true;verified=true;return json(cap);
   }
   return json(data,res.status);
  }catch{verified=false;media=false;return json({ok:false,error:'Özel deneme sunucusu doğrulanamadı.'},502);}
 }
 return Object.freeze({classify,handler,navigation,mediaAllowed});
}
module.exports={createStageTransport};
