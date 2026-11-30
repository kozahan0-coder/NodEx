'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createStageTransport}=require('./stage-transport.cjs');
const origin='https://stage.example',upstream='https://worker.example',token='s'.repeat(48);
const caps={ok:true,mode:'private-staging',backend:'cloudflare-durable-object',protocolVersion:4,groupInfoConsensusVersion:1,metadataPolicyVersion:1,mlsActive:true,failClosed:true,registrationGate:true,mediaActive:false,pollingMode:'bounded-short-poll'};
const bounded=async(body,max)=>{const b=Buffer.from(await new Response(body).arrayBuffer());if(b.length>max)throw Error('limit');return b;};
const json=v=>new Response(JSON.stringify(v),{headers:{'content-type':'application/json'}});
test('stage token sent only to exact upstream, verified capabilities required, media blocked',async()=>{
 let calls=[];
 const t=createStageTransport({origin,upstream,token,assets:{},uiDir:'.',bounded,fetcher:async(url,init)=>{
  calls.push([url,init]);assert.equal(init.headers.authorization,'Bearer '+token);assert.equal(init.redirect,'error');return json(url.endsWith('capabilities')?{...caps,unknown:'drop'}:{ok:true,result:[]});
 }});
 const post=action=>new Request(origin+'/api/v4/commands',{method:'POST',headers:{'content-type':'application/json',authorization:'attacker'},body:JSON.stringify({action})});
 assert.equal((await t.handler(post('group.list'))).status,403);assert.equal(calls.length,0);
 const c=await (await t.handler(new Request(origin+'/api/v4/capabilities'))).json();assert.equal(c.unknown,undefined);assert.equal(c.mediaActive,false);
 for(const action of ['media.fixture.open','room.livekitToken'])assert.equal((await t.handler(post(action))).status,403);
 assert.equal((await t.handler(new Request('https://evil.example/api/v4/capabilities'))).status,403);
 assert.equal((await t.handler(new Request(origin+'/api/v4/capabilities?token=1'))).status,403);
 assert.equal((await t.handler(post('group.list'))).status,200);
 assert.deepEqual(calls.map(c=>c[0]),[upstream+'/api/v4/capabilities',upstream+'/api/v4/commands']);
});
test('no downgrade, invalid upstream and redirects are fail-closed',async()=>{
 for(const bad of ['http://worker.example','https://user@worker.example','https://worker.example/path'])assert.throws(()=>createStageTransport({origin,upstream:bad,token,assets:{},uiDir:'.',bounded}));
 for(const response of [{...caps,mediaActive:true},{...caps,groupInfoConsensusVersion:0},{...caps,backend:'livekit'}]){
  const t=createStageTransport({origin,upstream,token,assets:{},uiDir:'.',bounded,fetcher:async()=>json(response)});
  assert.equal((await t.handler(new Request(origin+'/api/v4/capabilities'))).status,502);
 }
});

test('only exact root invitation navigation may carry a fragment; API and foreign origins stay blocked',()=>{
 const t=createStageTransport({origin,upstream,token,assets:{'/':'index.html'},uiDir:'.',bounded});
 const h='#quick='+'A'.repeat(43);
 assert.equal(t.navigation(origin+'/'+h),true);
 assert.equal(t.classify(origin+'/'+h,'GET'),null);
 for(const u of [origin+'/api/v4/commands'+h,origin+'/?x=1'+h,'https://evil.example/'+h,origin+'/#quick=bad',origin+'/#unknown=abc'])assert.equal(t.navigation(u),false);
});

test('explicit compatible pilot enables only enumerated real commands, revocation fails closed',async()=>{
 let active=true,calls=[];
 const t=createStageTransport({origin,upstream,token,assets:{},uiDir:'.',bounded,fetcher:async(url,init)=>{calls.push(url);return json(url.endsWith('capabilities')?{...caps,mediaActive:active,...(active?{realtimeProtocol:1,mediaPilot:true}:{})}:{ok:true});}});
 const get=()=>t.handler(new Request(origin+'/api/v4/capabilities'));
 const post=action=>t.handler(new Request(origin+'/api/v4/commands',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action})}));
 assert.equal(t.mediaAllowed(),false);await get();assert.equal(t.mediaAllowed(),true);
 assert.equal((await post('media.realtime.open')).status,200);
 for(const a of ['media.fixture.open','media.realtime.unknown','room.livekitToken'])assert.equal((await post(a)).status,403);
 active=false;await get();assert.equal(t.mediaAllowed(),false);assert.equal((await post('media.realtime.open')).status,403);assert.equal((await post('group.list')).status,200);
});
