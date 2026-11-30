// Internal Realtime API adapter, NOT an HTTP proxy.
// Calls must be made only by a future authenticated, epoch-bound session controller.
const BASE='https://rtc.live.cloudflare.com/v1';
const TURN_URLS=new Set([
 'turn:turn.cloudflare.com:3478?transport=udp','turn:turn.cloudflare.com:443?transport=udp',
 'turn:turn.cloudflare.com:3478?transport=tcp','turn:turn.cloudflare.com:80?transport=tcp',
 'turns:turn.cloudflare.com:5349?transport=tcp','turns:turn.cloudflare.com:443?transport=tcp'
]);
const id=v=>{if(typeof v!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(v))throw Error('Invalid provider identifier');return v;};
const token=v=>{if(typeof v!=='string'||v.length<16||v.length>1024||!/^[!-~]+$/.test(v))throw Error('Missing provider secret');return v;};
const mid=v=>{if(typeof v!=='string'||!/^[A-Za-z0-9_-]{1,32}$/.test(v))throw Error('Invalid media mid');return v;};
function description(v,type){
 if(!v||v.type!==type||typeof v.sdp!=='string'||v.sdp.length>128*1024||!v.sdp.startsWith('v=0'))throw Error('Invalid SDP');
 return {type,sdp:v.sdp};
}
// Reject candidate disclosure before transmitting local SDP. ICE configuration and
// selected-pair checks must ALSO be enforced by the future desktop client.
function localDescription(v,type){
 const d=description(v,type);
 const candidates=d.sdp.split(/\r?\n/).filter(x=>x.startsWith('a=candidate:'));
 if(!candidates.length||candidates.some(x=>!/\btyp relay(?:\s|$)/.test(x)))throw Error('Non-relay or missing ICE candidates');
 return d;
}
async function boundedJson(res){
 if(!res.ok||!/^application\/json(?:;|$)/i.test(res.headers.get('content-type')||''))throw Error('Realtime request failed');
 if(!res.body)throw Error('Missing Realtime response');
 const reader=res.body.getReader(),chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>512*1024){await reader.cancel();throw Error('Realtime response too large');}chunks.push(value);}}
 finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let pos=0;for(const b of chunks){bytes.set(b,pos);pos+=b.length;}
 const data=JSON.parse(new TextDecoder().decode(bytes));
 if(!data||typeof data!=='object'||Array.isArray(data)||data.errorCode||data.errorDescription||data.success===false)throw Error('Realtime rejected request');
 return data;
}
export function createRealtime(env,{fetcher=(...args)=>globalThis.fetch(...args),now=Date.now}={}){
 const app=id(env.REALTIME_SFU_APP_ID),appSecret=token(env.REALTIME_SFU_APP_SECRET);
 const turn=id(env.REALTIME_TURN_KEY_ID),turnSecret=token(env.REALTIME_TURN_API_TOKEN);
 async function request(route,method,secret,body,{noContent=false}={}){
  // No caller-controlled hostname, redirects, or raw provider error logging.
  let status=null;
  try{
   const res=await fetcher(BASE+route,{method,redirect:'manual',cache:'no-store',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},signal:AbortSignal.timeout(10000),...(body===undefined?{}:{body:JSON.stringify(body)})});
   status=res.status;
   // Workers compatibility dates before 2026-12-22 do not support redirect:error by default. Never follow a redirect or forward bearer credentials.
   if(status>=300&&status<400){await res.body?.cancel();throw Error('Unexpected provider redirect');}
   if(noContent){if(res.status!==204)throw Error('Revocation not confirmed');return {revoked:true};}
   return await boundedJson(res);
  }catch{const e=Error('Realtime operation failed; do not automatically retry uncertain mutations');e.providerStatus=Number.isInteger(status)&&status>=100&&status<=599?status:null;throw e;}
 }
 const sessionPath=s=>'/apps/'+app+'/sessions/'+id(s);
 const sfu=(route,method,body)=>request('/apps/'+app+route,method,appSecret,body);
 function trackResults(r,expected){
  if(!Array.isArray(r.tracks)||r.tracks.length!==expected||r.tracks.some(t=>!t||t.errorCode||t.errorDescription))throw Error('Incomplete Realtime track operation; discard/inspect session before retry');
  return r.tracks.map(t=>({mid:mid(t.mid),...(t.trackName===undefined?{}:{trackName:id(t.trackName)}),...(t.sessionId===undefined?{}:{sessionId:id(t.sessionId)})}));
 }
 function batch(a,limit){if(!Array.isArray(a)||!a.length||a.length>limit)throw Error('Invalid track batch');return a;}
 return Object.freeze({
  async inspectSession(s){
   const r=await request(sessionPath(s),'GET',appSecret);
   if(!Array.isArray(r.tracks)||r.tracks.length>64||!Array.isArray(r.dataChannels)||r.dataChannels.length>64)throw Error('Invalid inspection response');
   const tracks=r.tracks.map(t=>{
    if(!t||!['local','remote'].includes(t.location)||!['active','inactive'].includes(t.status))throw Error('Unknown track state');
    return {mid:mid(t.mid),status:t.status,location:t.location,trackName:id(t.trackName),...(t.location==='remote'?{sessionId:id(t.sessionId)}:{})};
   });
   if(new Set(tracks.map(t=>t.mid)).size!==tracks.length)throw Error('Duplicate inspected track');
   return {tracks,dataChannelCount:r.dataChannels.length};
  },
  async revokeTurn(username){
   if(typeof username!=='string'||!/^[A-Za-z0-9_-]{16,256}$/.test(username))throw Error('Invalid TURN username');
   return request('/turn/keys/'+turn+'/credentials/'+encodeURIComponent(username)+'/revoke','POST',turnSecret,undefined,{noContent:true});
  },
  async newSession(){const r=await sfu('/sessions/new','POST');return {sessionId:id(r.sessionId)};},
  async publish(s,offer,tracks){
   const tr=batch(tracks,3).map(t=>({location:'local',mid:mid(t.mid),trackName:id(t.trackName)}));
   if(new Set(tr.map(t=>t.mid)).size!==tr.length||new Set(tr.map(t=>t.trackName)).size!==tr.length)throw Error('Duplicate local track');
   const r=await request(sessionPath(s)+'/tracks/new','POST',appSecret,{sessionDescription:localDescription(offer,'offer'),tracks:tr});
   const result=trackResults(r,tr.length);
   if(!tr.every(t=>result.some(x=>x.mid===t.mid&&x.trackName===t.trackName)))throw Error('Unexpected publication response');
   return {sessionDescription:description(r.sessionDescription,'answer'),tracks:result};
  },
  async subscribe(s,tracks){
   const tr=batch(tracks,24).map(t=>({location:'remote',sessionId:id(t.sessionId),trackName:id(t.trackName)}));
   if(tr.some(t=>t.sessionId===s)||new Set(tr.map(t=>t.sessionId+':'+t.trackName)).size!==tr.length)throw Error('Duplicate or self subscription');
   const r=await request(sessionPath(s)+'/tracks/new','POST',appSecret,{tracks:tr});
   const result=trackResults(r,tr.length);
   if(r.requiresImmediateRenegotiation!==true||!tr.every(t=>result.some(x=>x.sessionId===t.sessionId&&x.trackName===t.trackName)))throw Error('Unexpected subscription response');
   return {requiresImmediateRenegotiation:true,sessionDescription:description(r.sessionDescription,'offer'),tracks:result};
  },
  async answer(s,answer){await request(sessionPath(s)+'/renegotiate','PUT',appSecret,{sessionDescription:localDescription(answer,'answer')});},
  async forceClose(s,mids){
   const tracks=batch(mids,24).map(m=>({mid:mid(m)}));
   if(new Set(tracks.map(t=>t.mid)).size!==tracks.length)throw Error('Duplicate close mid');
   const r=await request(sessionPath(s)+'/tracks/close','PUT',appSecret,{force:true,tracks});
   const result=trackResults(r,tracks.length);
   if(!tracks.every(t=>result.some(x=>x.mid===t.mid)))throw Error('Unexpected close response');
   return result;
  },
  async turnCredentials(){
   const ttl=300,issuedAt=Math.floor(now()/1000);
   const r=await request('/turn/keys/'+turn+'/credentials/generate-ice-servers','POST',turnSecret,{ttl});
   if(!Array.isArray(r.iceServers))throw Error('Invalid TURN response');
   const entries=r.iceServers.filter(x=>x&&typeof x.username==='string'&&typeof x.credential==='string');
   if(entries.length!==1)throw Error('Invalid TURN credentials');
   const e=entries[0];
   if(!Array.isArray(e.urls)||!e.urls.length||!e.urls.every(x=>TURN_URLS.has(x))||! /^[A-Za-z0-9_-]{16,256}$/.test(e.username)||e.credential.length<16||e.credential.length>256)throw Error('Unexpected TURN endpoint or credential');
   // Discard STUN-only entries. Never return the long-lived key or secret.
   return {provider:'cloudflare',expiresAt:issuedAt+ttl,iceTransportPolicy:'relay',iceServers:[{urls:[...new Set(e.urls)],username:e.username,credential:e.credential}]};
  }
 });
}
