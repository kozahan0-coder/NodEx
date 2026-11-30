// Admission reservations, NOT provider metering or a hard billing limit.
// Decimal GB and UTC calendar months; never refund ambiguous operations.
// Use only with fixture media until provider-side enforcement is verified.
const GB=1_000_000_000;
const PILOT_DAILY_ADMISSIONS=4;
export const POLICY=Object.freeze({warning:700*GB,voiceOnly:800*GB,stop:900*GB,dailyCommands:20000,horizonMs:360000,transportBytes:12_000_000,audioBytes:9_000_000,videoBytes:360_000_000});
const month=t=>new Date(t).toISOString().slice(0,7);
const day=t=>new Date(t).toISOString().slice(0,10);
function unavailable(){const e=Error('Application media reservation limit reached');e.code='MEDIA_BUDGET';throw e;}
function number(n){if(!Number.isSafeInteger(n)||n<0)throw Error('Invalid budget counter');return n;}
export function createBudget(storage,{now=Date.now,policy=POLICY}={}){
 const p={...policy};
 for(const key of Object.keys(POLICY))number(p[key]);
 if(!(0<p.warning&&p.warning<p.voiceOnly&&p.voiceOnly<p.stop&&p.stop<=POLICY.stop&&p.dailyCommands>0&&p.dailyCommands<=POLICY.dailyCommands&&p.horizonMs===POLICY.horizonMs&&p.transportBytes>=POLICY.transportBytes&&p.audioBytes>=POLICY.audioBytes&&p.videoBytes>=POLICY.videoBytes))throw Error('Invalid reservation policy');
 const sql=storage.sql;
 const query=(s,...args)=>sql.exec(s,...args).toArray();
 storage.transactionSync(()=>{
  query('CREATE TABLE IF NOT EXISTS media_budget_month (period TEXT PRIMARY KEY, transport INTEGER NOT NULL CHECK(transport>=0), audio INTEGER NOT NULL CHECK(audio>=0), video INTEGER NOT NULL CHECK(video>=0)) STRICT');
  query('CREATE TABLE IF NOT EXISTS media_budget_day (period TEXT PRIMARY KEY, commands INTEGER NOT NULL CHECK(commands>=0)) STRICT');
  query('CREATE TABLE IF NOT EXISTS media_pilot_day (period TEXT PRIMARY KEY, admissions INTEGER NOT NULL CHECK(admissions>=0)) STRICT');
  query('CREATE TABLE IF NOT EXISTS media_budget_clock (id INTEGER PRIMARY KEY CHECK(id=1), last_ms INTEGER NOT NULL) STRICT');
 });
 function clock(){
  const t=number(now()),last=query('SELECT last_ms FROM media_budget_clock WHERE id=1')[0]?.last_ms??0;
  if(t<last)throw Error('Budget clock moved backwards');
  query('INSERT INTO media_budget_clock VALUES (1,?) ON CONFLICT(id) DO UPDATE SET last_ms=excluded.last_ms',t);
  return t;
 }
 function row(period){
  const r=query('SELECT transport,audio,video FROM media_budget_month WHERE period=?',period)[0]||{transport:0,audio:0,video:0};
  const reserved=number(number(r.transport)+number(r.audio)+number(r.video));
  const level=reserved>=p.stop?'stop':reserved>=p.voiceOnly?'voice-only':reserved>=p.warning?'warning':'normal';
  return {period,reservedBytes:reserved,transportBytes:r.transport,audioBytes:r.audio,videoBytes:r.video,level,remainingBytes:Math.max(0,p.stop-reserved),limitBytes:p.stop,source:'application-reservations-not-provider-usage'};
 }
 function status(){return row(month(number(now())));}
 function reserve({transport=0,kinds=[],pilot=false}={}){
  if((transport!==0&&transport!==1)||!Array.isArray(kinds)||kinds.length>21||(!transport&&!kinds.length)||kinds.some(k=>!['mic','system-audio','screen'].includes(k)))throw Error('Invalid media reservation');
  if(typeof pilot!=='boolean'||(pilot&&transport!==1))throw Error('Invalid pilot reservation');
  const nVideo=kinds.filter(k=>k==='screen').length;
  const v=number(nVideo*p.videoBytes),a=number((kinds.length-nVideo)*p.audioBytes),t=number(transport*p.transportBytes);
  return storage.transactionSync(()=>{
   const at=clock();
   if(pilot){const period=day(at),n=number(query('SELECT admissions FROM media_pilot_day WHERE period=?',period)[0]?.admissions??0);if(n>=PILOT_DAILY_ADMISSIONS)unavailable();query('INSERT INTO media_pilot_day VALUES (?,1) ON CONFLICT(period) DO UPDATE SET admissions=admissions+1',period);}
   // Conservatively charge the entire reservation in BOTH months when the
   // credential/negotiation horizon crosses a boundary. No free rollover.
   const periods=[...new Set([month(at),month(at+p.horizonMs)])];
   for(const period of periods){
    const r=row(period);
    if(r.level==='stop'||(v>0&&r.reservedBytes+v+a+t>p.voiceOnly)||r.reservedBytes+v+a+t>p.stop)unavailable();
   }
   for(const period of periods)query('INSERT INTO media_budget_month VALUES (?,?,?,?) ON CONFLICT(period) DO UPDATE SET transport=transport+excluded.transport,audio=audio+excluded.audio,video=video+excluded.video',period,t,a,v);
   return row(periods[0]);
  });
 }
 function consumeCommand(){
  return storage.transactionSync(()=>{
   const period=day(clock()),n=number(query('SELECT commands FROM media_budget_day WHERE period=?',period)[0]?.commands??0);
   if(n>=p.dailyCommands)unavailable();
   query('INSERT INTO media_budget_day VALUES (?,1) ON CONFLICT(period) DO UPDATE SET commands=commands+1',period);
   return {period,commands:n+1,limit:p.dailyCommands};
  });
 }
 return Object.freeze({status,reserve,consumeCommand});
}
