import {createRealtime} from './realtime.mjs';
// Explicit owner-only diagnostic, does not establish any WebRTC connection.
// Do not call on startup, from public requests, or from ordinary clients.
export async function probeRealtime(env,{fetcher=fetch,now=Date.now}={}){
 const provider=createRealtime(env,{fetcher,now});
 const {sessionId}=await provider.newSession();
 const state=await provider.inspectSession(sessionId);
 if(state.tracks.length||state.dataChannelCount)throw Error('Fresh SFU session unexpectedly contains resources');
 const turn=await provider.turnCredentials();
 const username=turn.iceServers[0].username;
 await provider.revokeTurn(username);
 return {sfuSessionCreated:true,sfuSessionInspected:true,turnIssued:true,turnRevoked:true,mediaConnected:false};
}
