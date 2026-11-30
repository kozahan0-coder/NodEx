'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {check}=require('../deploy/check-pilot.cjs'),d=require('../desktop/server-directory.cjs');
test('external readiness requires an independent pin and a matching new-protocol HTTPS endpoint',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kozzy-launch-'));
 try{
  const descriptor=d.createDescriptor({name:'Test only',origin:'https://fixture.example'},crypto.generateKeyPairSync('ed25519').privateKey);
  const pin=d.parseDescriptor(descriptor).fingerprint,file=path.join(dir,'descriptor.json');fs.writeFileSync(file,JSON.stringify(descriptor));
  const caps={ok:true,mlsActive:true,failClosed:true,metadataPolicyVersion:1,networkPolicyVersion:1,mediaSessionVersion:1,groupInfoConsensusVersion:1,protocolVersion:4,mediaActive:true,registrationGate:true,mediaTransportPolicy:'relay-only',turnUrls:['turns:relay.example:5349'],publicLivekitUrl:descriptor.mediaUrl};
  const ready={ok:true,checks:{database:true,livekit:true,accessGate:true}};
  const calls=[];
  function fake(c=caps,r=ready){return async(url,init)=>{
   calls.push(url);assert.equal(init.redirect,'error');assert.equal(init.credentials,'omit');assert.equal(init.method,'GET');assert.deepEqual(init.headers,{accept:'application/json'});
   return new Response(JSON.stringify(url.endsWith('/readyz')?r:c),{headers:{'content-type':'application/json'}});
  }}
  await assert.rejects(check(file,'0'.repeat(64),{fetcher:fake()}));assert.equal(calls.length,0);
  assert.equal((await check(file,pin,{fetcher:fake()})).ok,true);assert.deepEqual(calls,[descriptor.origin+'/api/v4/capabilities',descriptor.origin+'/readyz']);
  await assert.rejects(check(file,pin,{fetcher:fake({...caps,groupInfoConsensusVersion:0})}));
  await assert.rejects(check(file,pin,{fetcher:fake(caps,{...ready,checks:{...ready.checks,livekit:false}})}));
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
