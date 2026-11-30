import {createRealtime} from './realtime.mjs';
// Owner-only diagnostic. Never expose exception messages, IDs, SDP or secrets.
export async function probeRealtime(env,{fetcher=(...args)=>globalThis.fetch(...args),now=Date.now}={}){
 let stage='configuration';
 const checks={sfuSessionCreated:false,sfuSessionInspected:false,turnIssued:false,turnRevoked:false,mediaConnected:false};
 try{
  const provider=createRealtime(env,{fetcher,now});
  stage='sfu-create';
  const {sessionId}=await provider.newSession();checks.sfuSessionCreated=true;
  stage='sfu-inspect';
  const state=await provider.inspectSession(sessionId);
  if(state.tracks.length||state.dataChannelCount)throw Error('Unexpected resources');
  checks.sfuSessionInspected=true;
  stage='turn-issue';
  const turn=await provider.turnCredentials();checks.turnIssued=true;
  stage='turn-revoke';
  await provider.revokeTurn(turn.iceServers[0].username);checks.turnRevoked=true;
  return checks;
 }catch(cause){
  const e=Error('Realtime diagnostic failed');
  e.diagnostic={stage,providerStatus:Number.isInteger(cause?.providerStatus)&&cause.providerStatus>=100&&cause.providerStatus<=599?cause.providerStatus:null,...checks};
  throw e;
 }
}
