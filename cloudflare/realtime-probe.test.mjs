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

test('diagnostic identifies provider stage and numeric status without exposing response or credentials',async()=>{
 const secret='secret-body-should-never-appear';
 await assert.rejects(probeRealtime(env,{fetcher:async()=>new Response(secret,{status:401})}),e=>{
  assert.deepEqual(e.diagnostic,{stage:'sfu-create',providerStatus:401,sfuSessionCreated:false,sfuSessionInspected:false,turnIssued:false,turnRevoked:false,mediaConnected:false});
  assert.ok(!JSON.stringify(e).includes(secret));return true;
 });
 await assert.rejects(probeRealtime({...env,REALTIME_TURN_KEY_ID:''},{fetcher:async()=>assert.fail('invalid config must not reach network')}),e=>e.diagnostic.stage==='configuration');
});
test('malformed successful SFU inspection is distinguished from credential failure',async()=>{
 const json=v=>new Response(JSON.stringify(v),{headers:{'content-type':'application/json'}});
 await assert.rejects(probeRealtime(env,{fetcher:async url=>url.endsWith('/sessions/new')?json({sessionId:'fake_session'}):json({unexpected:'format'})}),e=>e.diagnostic.stage==='sfu-inspect'&&e.diagnostic.sfuSessionCreated===true&&e.diagnostic.turnIssued===false);
});
