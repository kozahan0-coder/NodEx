// Media authorization and negotiation state machine. Not enabled for real media.
// Server knows room/epoch/hash and resource identifiers, never the MLS frame key.
// Use a mock provider until durable cleanup, E2EE and cost gates are implemented.
const LEASE=12000, MAX_SESSIONS=32, MAX_ROOM=8;
const opaque=(v,p)=>typeof v==='string'&&new RegExp('^'+p+'_[A-Za-z0-9_-]{16,64}$').test(v);
const eq=(a,b)=>a.roomId===b.roomId&&a.epoch===b.epoch&&a.hash===b.hash&&a.role===b.role&&a.members===b.members;
function denied(){const e=Error('Media authorization denied');e.code='MEDIA_DENIED';throw e;}
function conflict(){const e=Error('Media negotiation or lease invalid');e.code='MEDIA_CONFLICT';throw e;}
const exact=(b,keys)=>{if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).some(k=>!keys.includes(k)))denied();};
function snapshot(repository,deviceId,roomId){
 if(!opaque(deviceId,'dev')||!opaque(roomId,'room'))denied();
 const {room,member,device}=repository.roomForLiveKit(roomId,deviceId);
 const status=repository.roomStatus(roomId,deviceId);
 const members=status.members.filter(m=>m.state==='ACTIVE');
 if(device.revokedAt||status.pendingCommit||room.cryptoState!=='ACTIVE'||!Number.isSafeInteger(room.currentEpoch)||room.currentEpoch<0||! /^[A-Za-z0-9_-]{43}$/.test(room.groupInfoHash)||!members.some(m=>m.deviceId===deviceId)||members.some(m=>m.revoked)||!['owner','admin','moderator','member','guest'].includes(member.role))denied();
 const ids=members.map(m=>m.deviceId).sort();
 if(new Set(ids).size!==ids.length||ids.length>MAX_ROOM)denied();
 return {roomId,epoch:room.currentEpoch,hash:room.groupInfoHash,role:member.role,members:JSON.stringify(ids)};
}
export function createMediaController(repository,provider,{now=Date.now,random=()=>crypto.randomUUID().replaceAll('-',''),budget=null,journal=null,schedule=null,requireDescriptors=false,actionPrefix='media.fixture.'}={}){
 if(!['media.fixture.','media.realtime.'].includes(actionPrefix))throw Error('Invalid action namespace');
 if(actionPrefix==='media.realtime.'&&(!requireDescriptors||!budget||!journal||!schedule))throw Error('Real media security dependencies required');
 const leaseMs=actionPrefix==='media.realtime.'?25000:LEASE;
 const sessions=new Map(); let queue=Promise.resolve(),blocked=journal?.blocked()??false;
 const serial=fn=>{const p=queue.then(fn);queue=p.catch(()=>{});return p;};
 function authorized(s){
  if(now()>=s.deadline||!eq(s.binding,snapshot(repository,s.deviceId,s.binding.roomId)))conflict();
 }
 function find(deviceId,body){
  const s=sessions.get(body.mediaId);
  if(!s||s.deviceId!==deviceId||body.roomId!==s.binding.roomId)denied();
  authorized(s);return s;
 }
 function binding(deviceId,b){
  const v=snapshot(repository,deviceId,b.roomId);
  if(b.epoch!==v.epoch||b.groupInfoHash!==v.hash)denied();
  return v;
 }
 function visible(s){
  return [...sessions.values()].filter(p=>p!==s&&p.phase==='READY'&&p.binding.roomId===s.binding.roomId&&p.binding.epoch===s.binding.epoch&&p.binding.hash===s.binding.hash&&p.binding.members===s.binding.members).filter(p=>{try{authorized(p);return true;}catch{return false;}});
 }
 async function retire(s,uncertain=false){
  if(!sessions.has(s.id))return;
  sessions.delete(s.id);s.phase='RETIRED';
  // Retire subscribers too: a removed publisher must not leave orphaned pulls.
  const dependents=[...sessions.values()].filter(p=>p.pending?.some(t=>t.source===s)||s.tracks.some(t=>p.pulled.has(t.publicationId)));
  let failed=false;
  try{
   if(uncertain)journal?.uncertain(s);else journal?.begin(s);
   // Close known SFU tracks and revoke TURN independently, even if one fails.
   const results=await Promise.allSettled([
    ...(s.providerId&&s.mids.size?[Promise.resolve().then(()=>provider.forceClose(s.providerId,[...s.mids]))]:[]),
    ...(s.turnUsername?[Promise.resolve().then(()=>provider.revokeTurn(s.turnUsername)).then(r=>{if(r?.revoked!==true)throw Error('TURN revoke not confirmed');})]:[])
   ]);
   if(results.some(r=>r.status!=='fulfilled'))throw Error('Provider cleanup unconfirmed');
   if(!uncertain)journal?.closed(s);
  }catch{failed=true;blocked=true;journal?.uncertain(s);}
  for(const p of dependents){try{await retire(p);}catch{failed=true;}}
  if(failed)throw Error('Media cleanup unconfirmed');
 }
 async function sweep(){
  let failed=false;
  for(const s of [...sessions.values()]){
   if(!sessions.has(s.id))continue;
   try{authorized(s);}catch{try{await retire(s);}catch{failed=true;}}
  }
  if(failed)throw Error('Media cleanup unconfirmed');
 }
 async function mutation(s,fn){
  try{
   authorized(s);
   journal?.begin(s);
   await schedule?.(s.deadline);
   const r=await fn();
   authorized(s);
   journal?.complete(s);
   return r;
  }catch(e){
   // Unknown remote mutations are never repeated automatically.
   // Known tracks are closed; block new sessions if cleanup may be incomplete.
   blocked=true;
   try{await retire(s,true);}catch{}
   throw e;
  }
 }
 function view(s){return {mediaId:s.id,roomId:s.binding.roomId,epoch:s.binding.epoch,groupInfoHash:s.binding.hash,leaseExpiresAt:s.deadline,phase:s.phase};}
 function lease(s){s.deadline=Math.min(now()+leaseMs,s.turnDeadline,s.hardDeadline??Infinity);}
 async function dispatch(deviceId,action,b){
  await sweep();
  if(typeof action!=='string'||!action.startsWith(actionPrefix))denied();
  action='media.fixture.'+action.slice(actionPrefix.length);
  if(action==='media.fixture.open'){
   exact(b,['roomId','epoch','groupInfoHash']);
   if(blocked)conflict();
   const v=binding(deviceId,b);
   if([...sessions.values()].some(s=>s.deviceId===deviceId)||sessions.size>=MAX_SESSIONS||[...sessions.values()].filter(s=>s.binding.roomId===v.roomId).length>=MAX_ROOM)conflict();
   const s={id:'med_'+random(),deviceId,binding:v,phase:'NEW',deadline:now()+leaseMs,turnDeadline:Infinity,hardDeadline:actionPrefix==='media.realtime.'?now()+120000:Infinity,mids:new Set(),tracks:[],pulled:new Set()};
   if(sessions.has(s.id))conflict();
   // Reserve before any provider operation. No refund, including uncertain failures.
   const reservation=budget?.reserve({transport:1,...(actionPrefix==='media.realtime.'?{pilot:true}:{})});
   sessions.set(s.id,s);
   return mutation(s,async()=>{
    const created=await provider.newSession();s.providerId=created.sessionId;journal?.begin(s);
    authorized(s);
    const turn=await provider.turnCredentials();
    s.turnUsername=turn.iceServers?.[0]?.username??turn.fixtureRevocationId;
    if(typeof s.turnUsername!=='string'||! /^[A-Za-z0-9_-]{16,256}$/.test(s.turnUsername))throw Error('Missing revocable TURN credential');
    journal?.begin(s);
    if(turn.iceTransportPolicy!=='relay'||turn.provider!=='cloudflare'||!Number.isSafeInteger(turn.expiresAt))denied();
    s.turnDeadline=turn.expiresAt*1000-30000;lease(s);authorized(s);
    const {fixtureRevocationId,...relay}=turn;
    return {...view(s),relay,...(reservation?{budget:reservation}:{})};
   });
  }
  if(action==='media.fixture.close'){
   exact(b,['roomId','mediaId']);
   const s=sessions.get(b.mediaId);
   if(!s||s.deviceId!==deviceId||s.binding.roomId!==b.roomId)denied();
   await retire(s);return {closed:true};
  }
  if(blocked)conflict();
  const s=find(deviceId,b);
  if(action==='media.fixture.renew'){
   exact(b,['roomId','mediaId','epoch','groupInfoHash']);binding(deviceId,b);lease(s);authorized(s);await schedule?.(s.deadline);return view(s);
  }
  if(action==='media.fixture.publish'){
   exact(b,['roomId','mediaId','offer','tracks']);
   if(s.phase!=='NEW'||s.binding.role==='guest'||!Array.isArray(b.tracks)||!b.tracks.length||b.tracks.length>3)denied();
   const kinds=new Set(),mids=new Set();
   const local=b.tracks.map(t=>{
    exact(t,['kind','mid','descriptor']);
    if((requireDescriptors||t.descriptor!==undefined)&&(typeof t.descriptor!=='string'||t.descriptor.length<1||t.descriptor.length>16384))denied();
    if(!['mic','screen','system-audio'].includes(t.kind)||kinds.has(t.kind)||typeof t.mid!=='string'||! /^[A-Za-z0-9_-]{1,32}$/.test(t.mid)||mids.has(t.mid))denied();
    if(t.kind==='screen'&&['voice-only','stop'].includes(budget?.status().level))denied();
    kinds.add(t.kind);mids.add(t.mid);
    return {kind:t.kind,mid:t.mid,trackName:'trk_'+random(),...(t.descriptor===undefined?{}:{descriptor:t.descriptor})};
   });
   if(actionPrefix==='media.realtime.')budget.reserve({kinds:local.map(t=>t.kind)});
   return mutation(s,async()=>{
    for(const t of local)s.mids.add(t.mid);
    journal?.begin(s);
    const r=await provider.publish(s.providerId,b.offer,local);
    s.tracks=local.map(t=>({...t,publicationId:'pub_'+random()}));
    s.phase='APPLY_ANSWER';
    return {...view(s),sessionDescription:r.sessionDescription};
   });
  }
  if(action==='media.fixture.ready'){
   exact(b,['roomId','mediaId']);
   if(s.phase!=='APPLY_ANSWER'&&s.phase!=='APPLY_REMOTE_ANSWER')conflict();
   s.phase='READY';return view(s);
  }
  if(action==='media.fixture.list'){
   exact(b,['roomId','mediaId']);
   return visible(s).flatMap(p=>p.tracks.map(t=>({publicationId:t.publicationId,kind:t.kind,deviceId:p.deviceId,...(t.descriptor===undefined?{}:{descriptor:t.descriptor})})));
  }
  if(action==='media.fixture.subscribe'){
   exact(b,['roomId','mediaId','publications']);
   if(!['NEW','READY'].includes(s.phase)||!Array.isArray(b.publications)||!b.publications.length||b.publications.length>21||new Set(b.publications).size!==b.publications.length||b.publications.some(x=>s.pulled.has(x)))conflict();
   const available=new Map(visible(s).flatMap(p=>p.tracks.map(t=>[t.publicationId,{sessionId:p.providerId,trackName:t.trackName,source:p,publicationId:t.publicationId,kind:t.kind}])));
   const list=b.publications.map(x=>{if(!available.has(x))denied();return available.get(x);});
   const reservation=budget?.reserve({kinds:list.map(t=>t.kind)});
   return mutation(s,async()=>{
    for(const t of list)authorized(t.source);
    const r=await provider.subscribe(s.providerId,list.map(t=>({sessionId:t.sessionId,trackName:t.trackName})));
    for(const t of r.tracks)s.mids.add(t.mid);
    journal?.begin(s);
    for(const t of list)authorized(t.source);
    s.phase='ANSWER_REQUIRED';s.pending=list;
    return {...view(s),...(reservation?{budget:reservation}:{}),sessionDescription:r.sessionDescription,tracks:r.tracks.map(t=>({mid:t.mid,publicationId:list.find(p=>p.sessionId===t.sessionId&&p.trackName===t.trackName)?.publicationId}))};
   });
  }
  if(action==='media.fixture.answer'){
   exact(b,['roomId','mediaId','answer']);
   if(s.phase!=='ANSWER_REQUIRED')conflict();
   return mutation(s,async()=>{
    for(const t of s.pending)authorized(t.source);
    await provider.answer(s.providerId,b.answer);
    for(const t of s.pending){authorized(t.source);s.pulled.add(t.publicationId);}
    s.pending=[];s.phase='APPLY_REMOTE_ANSWER';return view(s);
   });
  }
  denied();
 }
 return Object.freeze({dispatch:(deviceId,action,body)=>serial(()=>dispatch(deviceId,action,body)),sweep:()=>serial(sweep),nextDeadline:()=>sessions.size?Math.min(...[...sessions.values()].map(s=>s.deadline)):null,stats:()=>({sessions:sessions.size,blocked})});
}
export const MEDIA_FIXTURE_ACTIONS=Object.freeze(['open','renew','publish','ready','list','subscribe','answer','close'].map(x=>'media.fixture.'+x));
