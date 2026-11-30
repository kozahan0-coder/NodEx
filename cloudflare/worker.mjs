import { DurableObject } from 'cloudflare:workers';
import { makeCommands, Repository } from './generated/commands.cjs';
import {timingSafeEqual,createHmac} from 'node:crypto';
import {createMediaController} from './media-controller.mjs';
import {fixtureProvider} from './fixture-provider.mjs';
import {createBudget} from './budget.mjs';
import {createMediaJournal} from './media-journal.mjs';
import {createRealtime} from './realtime.mjs';
import {reconcileKnownResources} from './media-recovery.mjs';
import {probeRealtime} from './realtime-probe.mjs';

const headers={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers});
const reject=(status=404)=>json({ok:false,error:'Not available'},status);
// No live media by default. Separate explicit operator activation and billing acknowledgment.
const liveMediaEnabled=env=>env.STAGING_ENABLED==='1'&&env.REALTIME_MEDIA_ENABLED==='1'&&env.REALTIME_COST_ACCEPTED==='1';
function equal(a,b){
 if(typeof a!=='string'||typeof b!=='string'||b.length<32||a.length!==b.length)return false;
 const aa=Buffer.from(a),bb=Buffer.from(b);
 return aa.length===bb.length&&timingSafeEqual(aa,bb);
}
function allowed(req,env){return env.STAGING_ENABLED==='1'&&equal(req.headers.get('authorization'),'Bearer '+(env.STAGING_TOKEN||''))&&typeof env.STAGING_TOKEN==='string'&&env.STAGING_TOKEN.length>=32&&typeof env.INSTANCE_ACCESS_CODE==='string'&&env.INSTANCE_ACCESS_CODE.length>=32;}
async function readBounded(req,limit=1024*1024){
 if(!req.body)throw Error('Missing body');
 const declared=req.headers.get('content-length');
 if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>limit))throw Error('Body too large');
 const reader=req.body.getReader();let size=0;const chunks=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw Error('Body too large');}chunks.push(value);}}
 finally{reader.releaseLock();}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
}
export class KozzyState extends DurableObject {
 constructor(ctx,env){
  super(ctx,env);this.ctx=ctx;this.env=env;this.commands=null;
  this.buckets=new Map();this.minute=-1;
 }
 init(localFixture){
  if(this.commands)return;
  // SQLite protocol marker, deliberately different from node:sqlite PRAGMA user_version.
  this.ctx.storage.transactionSync(()=>{
   const sql=this.ctx.storage.sql;
   sql.exec('CREATE TABLE IF NOT EXISTS kozzy_protocol(version INTEGER PRIMARY KEY CHECK(version=1)) STRICT');
   sql.exec('INSERT OR IGNORE INTO kozzy_protocol VALUES (1)');
  });
  this.repository=new Repository({storage:this.ctx.storage,auditRetentionHours:24});
  this.budget=createBudget(this.ctx.storage);
  const schedule=async at=>{const current=await this.ctx.storage.getAlarm();if(current===null||at<current)await this.ctx.storage.setAlarm(at);};
  const localRealtime=localFixture&&this.env.LOCAL_REALTIME_FIXTURE==='1';
  const live= !localFixture&&liveMediaEnabled(this.env);
  let fixtureMedia=null,realtimeMedia=null;
  if(localFixture||live){
   try{
    const provider=localFixture?fixtureProvider():createRealtime(this.env);
    const journal=createMediaJournal(this.ctx.storage);
    this.mediaJournal=journal;this.mediaProvider=provider;this.liveMedia=live;
    const opts={budget:this.budget,journal,schedule};
    if(live||localRealtime)realtimeMedia=createMediaController(this.repository,provider,{...opts,actionPrefix:'media.realtime.',requireDescriptors:true});
    else fixtureMedia=createMediaController(this.repository,provider,opts);
    if(live&&journal.blocked())this.recoveryPending=true;
   }catch{ /* keep chat available, media fails closed */ }
  }
  this.fixtureMedia=fixtureMedia;this.realtimeMedia=realtimeMedia;
  this.commands=makeCommands(this.repository,{fixtureMedia,realtimeMedia,localFixtureDiagnostics:this.env.LOCAL_FIXTURE_DIAGNOSTICS==='1',instanceAccessCode:this.env.INSTANCE_ACCESS_CODE,maxDevices:32,maxGroups:8,maxGroupMembers:8,maxRoomsPerGroup:8,maxRoomEvents:5000,maxEventBytes:524288});
 }
 async alarm(){
  const local=this.env.LOCAL_FIXTURE_DIAGNOSTICS==='1'&&this.env.LOCAL_MEDIA_FIXTURE==='1';
  // If deployment or kill switch disabled live media, still attempt known cleanup.
  if(!local&&!liveMediaEnabled(this.env)){
   const exists=this.ctx.storage.sql.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='media_session_journal'").toArray().length;
   if(!exists)return;
   const journal=createMediaJournal(this.ctx.storage);
   if(journal.records().length)try{await reconcileKnownResources(journal,createRealtime(this.env));}catch{}
   return;
  }
  this.init(local);
  if(this.recoveryPending){this.recoveryPending=false;try{await reconcileKnownResources(this.mediaJournal,this.mediaProvider);}catch{}}
  const controller=this.realtimeMedia??this.fixtureMedia;
  try{await controller?.sweep();}finally{
   const at=controller?.nextDeadline();
   if(at!=null)await this.ctx.storage.setAlarm(Math.max(Date.now()+1,at));
  }
 }
 async fetch(req){
  if(!allowed(req,this.env))return reject();
  const p=new URL(req.url);
  if(p.search||p.hash)return reject();
  if(req.method==='GET'&&p.pathname==='/healthz')return json({ok:true,mode:'private-staging',mediaActive:false});
  if(req.method==='GET'&&p.pathname==='/api/v4/capabilities'){
   let mediaActive=false;
   if(liveMediaEnabled(this.env))try{this.init(false);mediaActive=!!this.realtimeMedia&&!this.realtimeMedia.stats().blocked;}catch{}
   return json({ok:true,mode:'private-staging',backend:'cloudflare-durable-object',protocolVersion:4,groupInfoConsensusVersion:1,metadataPolicyVersion:1,mlsActive:true,failClosed:true,registrationGate:true,mediaActive,...(mediaActive?{realtimeProtocol:1,mediaPilot:true}:{}),pollingMode:'bounded-short-poll'});
  }
  // Separately enabled, owner-only, one diagnostic attempt per UTC day. No
  // SDP, media packets, secret disclosure, or persistent activation of media.
  if(req.method==='POST'&&p.pathname==='/api/v4/operator/realtime-probe'){
   if(this.env.REALTIME_PROBE_ENABLED!=='1'||!equal(req.headers.get('x-kozzy-operator-code'),this.env.INSTANCE_ACCESS_CODE))return reject();
   try{
    // One bounded attempt after transport compatibility repair. No automatic retry.
    const period=new Date().toISOString().slice(0,10)+':transport-compat-v3';
    const admitted=this.ctx.storage.transactionSync(()=>{
     const sql=this.ctx.storage.sql;
     sql.exec('CREATE TABLE IF NOT EXISTS realtime_probe_attempt (period TEXT PRIMARY KEY) STRICT');
     if(sql.exec('SELECT period FROM realtime_probe_attempt WHERE period=?',period).toArray().length)return false;
     sql.exec('INSERT INTO realtime_probe_attempt VALUES (?)',period);return true;
    });
    if(!admitted)return reject(429);
    return json({ok:true,...await probeRealtime(this.env)});
   }catch(e){return json({ok:false,error:'Realtime provider check failed; inspect before retrying',...(e?.diagnostic?{diagnostic:e.diagnostic}:{})},502);}
  }
  if(req.method!=='POST'||p.pathname!=='/api/v4/commands')return reject();
  if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))return reject(415);
  // Bounded stage-only rate limit. In-memory counters may reset on eviction,
  // so never advertise this as public abuse protection.
  const now=Date.now(),minute=Math.floor(now/60000);
  if(minute!==this.minute){this.minute=minute;this.buckets.clear();}
  const ip=req.headers.get('cf-connecting-ip')||'stage';
  const key=createHmac('sha256',this.env.STAGING_TOKEN).update(minute+':'+ip).digest('hex');
  if(!this.buckets.has(key)&&this.buckets.size>=256)return reject(429);
  const n=(this.buckets.get(key)||0)+1;this.buckets.set(key,n);if(n>180)return reject(429);
  try{
   const command=await readBounded(req);
   const localFixture=this.env.LOCAL_FIXTURE_DIAGNOSTICS==='1'&&this.env.LOCAL_MEDIA_FIXTURE==='1'&&p.hostname==='127.0.0.1';
   if(command.action?.startsWith('media.fixture.')&&(!localFixture||this.env.LOCAL_REALTIME_FIXTURE==='1'))return reject(403);
   if(command.action?.startsWith('media.realtime.')&&!(localFixture&&this.env.LOCAL_REALTIME_FIXTURE==='1')&&!liveMediaEnabled(this.env))return reject(403);
   try{this.init(localFixture);}catch(e){if(this.env.LOCAL_FIXTURE_DIAGNOSTICS==='1')console.error('fixture-init',e.name,String(e.message).slice(0,240));return reject(503);}
   if(this.recoveryPending){this.recoveryPending=false;try{await reconcileKnownResources(this.mediaJournal,this.mediaProvider);}catch{}}
   try{this.budget.consumeCommand();}catch(e){return reject(e.code==='MEDIA_BUDGET'?429:503);}
   const result=await this.commands(command,Date.now());
   return json(result.body,result.status);
  }catch{return reject(400);}
 }
}
export default {
 async fetch(req,env){
  if(!allowed(req,env))return reject();
  // Single instance for transactionally consistent membership/replay state.
  // No caller-supplied Durable Object ID or SQL.
  return env.STATE.get(env.STATE.idFromName('kozzy-private-stage-v1')).fetch(req);
 }
};
