// Deterministic test-only provider: no fetch, no real credentials, no actual media.
export function fixtureProvider(now=Date.now){
 let next=0;const events=[];
 const sdp=type=>({type,sdp:'v=0\r\na=candidate:1 1 udp 1 192.0.2.1 1234 typ relay\r\n'});
 const provider={
  events,
  async newSession(){const sessionId='fixture'+(++next);events.push(['new',sessionId]);return {sessionId};},
  async turnCredentials(){return {provider:'cloudflare',expiresAt:Math.floor(now()/1000)+300,iceTransportPolicy:'relay',iceServers:[],fixtureRevocationId:'fixture_turn_'+String(++next).padStart(16,'0')};},
  async publish(session,offer,tracks){events.push(['publish',session]);return {sessionDescription:sdp('answer'),tracks};},
  async subscribe(session,tracks){events.push(['subscribe',session]);return {requiresImmediateRenegotiation:true,sessionDescription:sdp('offer'),tracks:tracks.map(t=>({...t,mid:'r'+(++next)}))};},
  async answer(session){events.push(['answer',session]);},
  async revokeTurn(username){events.push(['revoke-turn',username]);return {revoked:true};},
  async forceClose(session,mids){events.push(['close',session,[...mids]]);return mids.map(mid=>({mid}));}
 };return provider;
}
