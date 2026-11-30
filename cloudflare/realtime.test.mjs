import test from 'node:test';
import assert from 'node:assert/strict';
import {createRealtime} from './realtime.mjs';
const env={REALTIME_SFU_APP_ID:'fixture_app',REALTIME_SFU_APP_SECRET:'fixture-secret-not-real-1',REALTIME_TURN_KEY_ID:'fixture_turn',REALTIME_TURN_API_TOKEN:'fixture-secret-not-real-2'};
const sdp={type:'offer',sdp:'v=0\r\na=candidate:1 1 udp 1 192.0.2.1 1234 typ relay\r\n'};
const answer={...sdp,type:'answer'};
const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}});
test('provider uses fixed origin, explicit methods, short lived TURN, and strips STUN',async()=>{
 const calls=[];
 const p=createRealtime(env,{now:()=>1000000,fetcher:async(url,options)=>{
  const body=options.body?JSON.parse(options.body):null;
  calls.push({url,method:options.method,body,auth:options.headers.Authorization});
  assert.equal(new URL(url).origin,'https://rtc.live.cloudflare.com');assert.equal(options.redirect,'manual');
  if(url.endsWith('/sessions/new'))return json({sessionId:'s1'});
  if(url.endsWith('/credentials/generate-ice-servers'))return json({iceServers:[{urls:['stun:stun.cloudflare.com:3478']},{urls:['turns:turn.cloudflare.com:443?transport=tcp'],username:'u'.repeat(64),credential:'c'.repeat(64)}]});
  if(url.endsWith('/tracks/new')&&body.tracks[0].location==='local')return json({sessionDescription:answer,tracks:[{mid:'0',trackName:'mic'}]});
  if(url.endsWith('/tracks/new'))return json({requiresImmediateRenegotiation:true,sessionDescription:sdp,tracks:[{mid:'1',trackName:'mic',sessionId:'s2'}]});
  if(url.endsWith('/renegotiate'))return json({});
  if(url.endsWith('/tracks/close'))return json({tracks:[{mid:'0'}]});
  assert.fail('Unexpected path');
 }});
 const {sessionId}=await p.newSession();assert.equal(sessionId,'s1');
 assert.equal((await p.publish(sessionId,sdp,[{mid:'0',trackName:'mic'}])).sessionDescription.type,'answer');
 assert.equal((await p.subscribe(sessionId,[{sessionId:'s2',trackName:'mic'}])).requiresImmediateRenegotiation,true);
 await p.answer(sessionId,answer);await p.forceClose(sessionId,['0']);
 const relay=await p.turnCredentials();assert.equal(relay.iceTransportPolicy,'relay');assert.equal(relay.expiresAt,1300);assert.equal(relay.iceServers.length,1);assert.equal(calls.at(-1).body.ttl,300);
 assert.equal(calls.at(-1).auth,'Bearer '+env.REALTIME_TURN_API_TOKEN);
 assert.equal(calls[0].auth,'Bearer '+env.REALTIME_SFU_APP_SECRET);
 assert.ok(!JSON.stringify(relay).includes(env.REALTIME_TURN_API_TOKEN));
});
test('rejects malformed paths and local non-relay candidates before contacting SFU',async()=>{
 const p=createRealtime(env,{fetcher:async()=>assert.fail('Unexpected outbound request')});
 await assert.rejects(p.publish('../other',sdp,[{mid:'0',trackName:'mic'}]));
 await assert.rejects(p.publish('s1',{...sdp,sdp:sdp.sdp.replace('typ relay','typ host')},[{mid:'0',trackName:'mic'}]),/Non-relay/);
 await assert.rejects(p.subscribe('s1',[{sessionId:'s1',trackName:'mic'}]));
 await assert.rejects(p.forceClose('s1',['0','0']));
});
test('rejects partial errors, unexpected remote resources, wrong TURN hostname and oversized replies',async()=>{
 const withReply=(v,status)=>createRealtime(env,{fetcher:async()=>json(v,status)});
 await assert.rejects(withReply({tracks:[{mid:'0',trackName:'mic',errorCode:'ERR'}],sessionDescription:answer}).publish('s1',sdp,[{mid:'0',trackName:'mic'}]));
 await assert.rejects(withReply({tracks:[{mid:'1',trackName:'mic',sessionId:'other'}],sessionDescription:sdp,requiresImmediateRenegotiation:true}).subscribe('s1',[{sessionId:'s2',trackName:'mic'}]));
 await assert.rejects(withReply({iceServers:[{urls:['turn:attacker.example:3478'],username:'u'.repeat(64),credential:'c'.repeat(64)}]}).turnCredentials());
 await assert.rejects(withReply({sessionId:'s1',extra:'x'.repeat(600000)}).newSession());
 await assert.rejects(withReply({errorDescription:env.REALTIME_SFU_APP_SECRET},500).newSession(),e=>!e.message.includes(env.REALTIME_SFU_APP_SECRET));
});

test('inspect exact session and revoke TURN credentials with confirmed 204; no retry or arbitrary URL',async()=>{
 const calls=[];
 const p=createRealtime(env,{fetcher:async(url,options)=>{calls.push({url,method:options.method,auth:options.headers.Authorization});
  if(url.endsWith('/revoke'))return new Response(null,{status:204});
  return json({tracks:[{mid:'0',location:'local',status:'inactive',trackName:'mic'}],dataChannels:[]});
 }});
 assert.deepEqual(await p.inspectSession('s1'),{tracks:[{mid:'0',status:'inactive',location:'local',trackName:'mic'}],dataChannelCount:0});
 assert.deepEqual(await p.revokeTurn('u'.repeat(64)),{revoked:true});
 assert.equal(calls[0].method,'GET');assert.equal(calls[1].method,'POST');assert.equal(calls[1].auth,'Bearer '+env.REALTIME_TURN_API_TOKEN);
 await assert.rejects(p.revokeTurn('../bad'));assert.equal(calls.length,2);
 const failure=createRealtime(env,{fetcher:async()=>json({ok:true})});await assert.rejects(failure.revokeTurn('u'.repeat(64)));
});

test('manual redirect is rejected without following or forwarding bearer credentials',async()=>{
 let calls=0;
 const p=createRealtime(env,{fetcher:async(url,init)=>{
  calls++;assert.equal(init.redirect,'manual');
  return new Response(null,{status:302,headers:{location:'https://attacker.invalid/'}});
 }});
 await assert.rejects(p.newSession(),e=>e.providerStatus===302);assert.equal(calls,1);
});
