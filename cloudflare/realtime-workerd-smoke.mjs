import assert from 'node:assert/strict';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {readFileSync} from 'node:fs';
const config=JSON.parse(readFileSync(new URL('./wrangler.jsonc',import.meta.url),'utf8'));
const bindings={REALTIME_SFU_APP_ID:'fake_app',REALTIME_SFU_APP_SECRET:'fake-app-secret-0000000000',REALTIME_TURN_KEY_ID:'fake_turn',REALTIME_TURN_API_TOKEN:'fake-turn-secret-000000000'};
const calls=[];
const reply=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
let redirect=false;
const mf=new Miniflare(convertV4MiniflareOptions({
 compatibilityDate:config.compatibility_date,compatibilityFlags:config.compatibility_flags,
 modules:[
  {type:'ESModule',path:'transport-smoke-entry.mjs',contents:"import {probeRealtime} from './realtime-probe.mjs';export default {async fetch(req,env){try{return Response.json(await probeRealtime(env));}catch(e){return Response.json(e.diagnostic,{status:502});}}};"},
  ...['realtime-probe.mjs','realtime.mjs'].map(path=>({type:'ESModule',path,contents:readFileSync(new URL(path,import.meta.url),'utf8')}))
 ],
 bindings,
 outboundService:async req=>{
  const u=new URL(req.url);calls.push(u.pathname);
  assert.equal(u.origin,'https://rtc.live.cloudflare.com');
  if(redirect)return new Response(null,{status:302,headers:{location:'https://attacker.invalid/'}});
  if(u.pathname.endsWith('/sessions/new')){assert.equal(req.method,'POST');assert.equal(req.headers.get('authorization'),'Bearer '+bindings.REALTIME_SFU_APP_SECRET);return reply({sessionId:'fake_session'});}
  if(u.pathname.endsWith('/sessions/fake_session'))return reply({tracks:[],dataChannels:[]});
  if(u.pathname.endsWith('/generate-ice-servers')){assert.equal(req.headers.get('authorization'),'Bearer '+bindings.REALTIME_TURN_API_TOKEN);assert.deepEqual(await req.json(),{ttl:300});return reply({iceServers:[{urls:['turns:turn.cloudflare.com:443?transport=tcp'],username:'u'.repeat(64),credential:'c'.repeat(64)}]});}
  if(u.pathname.endsWith('/revoke'))return new Response(null,{status:204});
  assert.fail('Unexpected outbound request');
 }
}));
try{
 const r=await mf.dispatchFetch('http://localhost/');const result=await r.json();
 assert.equal(r.status,200,JSON.stringify(result));
 assert.deepEqual(result,{sfuSessionCreated:true,sfuSessionInspected:true,turnIssued:true,turnRevoked:true,mediaConnected:false});
 assert.equal(calls.length,4);
 redirect=true;
 const bad=await mf.dispatchFetch('http://localhost/');assert.equal(bad.status,502);const diagnostic=await bad.json();assert.equal(diagnostic.stage,'sfu-create');assert.equal(diagnostic.providerStatus,302);assert.equal(calls.length,5);
 console.log('Actual workerd transport regression passed: default fetch, four mocked provider operations, no redirect followed. No real provider resources.');
}finally{await mf.dispose();}
