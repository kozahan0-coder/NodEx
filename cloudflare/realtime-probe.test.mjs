import test from 'node:test';
import assert from 'node:assert/strict';
import {probeRealtime} from './realtime-probe.mjs';
const env={REALTIME_SFU_APP_ID:'fake_app',REALTIME_SFU_APP_SECRET:'fake-app-secret-0000000000',REALTIME_TURN_KEY_ID:'fake_turn',REALTIME_TURN_API_TOKEN:'fake-turn-secret-000000000'};
test('operator probe creates no media or SDP, revokes TURN and exposes no provider identifiers',async()=>{
 const calls=[];const json=v=>new Response(JSON.stringify(v),{headers:{'content-type':'application/json'}});
 const result=await probeRealtime(env,{fetcher:async(url,init)=>{
  calls.push([url,init.method]);
  if(url.endsWith('/sessions/new'))return json({sessionId:'fake_session'});
  if(url.endsWith('/sessions/fake_session'))return json({tracks:[],dataChannels:[]});
  if(url.endsWith('/generate-ice-servers'))return json({iceServers:[{urls:['turns:turn.cloudflare.com:443?transport=tcp'],username:'u'.repeat(64),credential:'c'.repeat(64)}]});
  if(url.endsWith('/revoke'))return new Response(null,{status:204});
  assert.fail('unexpected provider mutation');
 }});
 assert.deepEqual(result,{sfuSessionCreated:true,sfuSessionInspected:true,turnIssued:true,turnRevoked:true,mediaConnected:false});
 assert.equal(calls.length,4);assert.ok(!JSON.stringify(result).includes('fake_session'));
});
