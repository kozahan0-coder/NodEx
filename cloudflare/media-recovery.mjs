// Restart recovery closes only known resources. A lost mutation response may
// have allocated an unknown resource; never clear the persistent admission gate.
export async function reconcileKnownResources(journal,provider){
 const records=journal.records();
 let confirmed=0,unconfirmed=0;
 for(const r of records){
  let ok=true;
  const tasks=[];
  if(r.provider_id)tasks.push((async()=>{
   const info=await provider.inspectSession(r.provider_id);
   // Active and inactive tracks can be provider resources; close all visible MIDs.
   const mids=[...new Set(info.tracks.map(t=>t.mid))];
   if(mids.length>24||info.dataChannelCount!==0)throw Error('Unexpected provider resources');
   if(mids.length)await provider.forceClose(r.provider_id,mids);
   const after=await provider.inspectSession(r.provider_id);
   if(after.tracks.some(t=>t.status!=='inactive')||after.dataChannelCount)throw Error('Remote resources remain');
  })());
  if(r.turn_username)tasks.push((async()=>{if((await provider.revokeTurn(r.turn_username))?.revoked!==true)throw Error('TURN cleanup not confirmed');})());
  if(!r.provider_id||!r.turn_username||r.state!=='active')ok=false;
  const results=await Promise.allSettled(tasks);
  if(results.some(x=>x.status!=='fulfilled'))ok=false;
  // Retain all records, including successful known cleanup. An independent
  // operator reconciliation is needed before accepting further media.
  if(ok)confirmed++;else unconfirmed++;
 }
 return {records:records.length,knownCleanupConfirmed:confirmed,unconfirmed,admissionBlocked:journal.blocked()};
}
