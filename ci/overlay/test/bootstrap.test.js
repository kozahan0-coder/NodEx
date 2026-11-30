'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const b=require('../desktop/bootstrap.cjs'),d=require('../desktop/server-directory.cjs');
const now=Date.now(), keys=crypto.generateKeyPairSync('ed25519');
const descriptor=d.createDescriptor({name:'CI fixture',origin:'https://node.example',mediaUrl:'wss://node.example/livekit',issuedAt:now},keys.privateKey);
const pin=d.parseDescriptor(descriptor,now).fingerprint;
const anchors={version:1,operators:[{origin:descriptor.origin,fingerprint:pin}]};
const catalog={version:1,entries:[descriptor]};
const token='A'.repeat(43);
test('empty packaged catalog does not invent or trust a public server',()=>assert.deepEqual(b.catalog({version:1,entries:[]},{version:1,operators:[]},now),[]));
test('catalog verifies independently pinned operator descriptor',()=>assert.equal(b.catalog(catalog,anchors,now)[0].expected,pin));
test('self-signed unknown, tampered, duplicate and expired operators rejected',()=>{
 for(const [c,a,t] of [[catalog,{version:1,operators:[]},now],[{version:1,entries:[{...descriptor,mediaUrl:'wss://evil.example/'}]},anchors,now],[{version:1,entries:[descriptor,descriptor]},anchors,now],[catalog,anchors,descriptor.expiresAt]])assert.throws(()=>b.catalog(c,a,t));
});
test('quick and enrollment invite stay bound to trusted origin',()=>{
 for(const kind of ['quick','enroll']){
  const inv=b.parseInvite(descriptor.origin+'/#'+kind+'='+token,now);
  assert.equal(b.prepare(d.empty(),b.catalog(catalog,anchors,now),inv,now).config.origin,descriptor.origin);
  assert.throws(()=>b.prepare(d.empty(),[],inv,now));
  assert.throws(()=>b.prepare(d.empty(),b.catalog(catalog,anchors,now),{...inv,origin:'https://evil.example'},now));
 }
});
test('group invitation validates payload and expiry without sending data',()=>{
 const payload={version:4,groupId:'grp_'+'A'.repeat(24),inviteId:'inv_'+'B'.repeat(24),inviteToken:token,expiresAt:now+10000};
 const url=descriptor.origin+'/#invite='+Buffer.from(JSON.stringify(payload)).toString('base64url');
 assert.equal(b.parseInvite(url,now).kind,'group');
 assert.throws(()=>b.parseInvite(url,now+10000));
 for(const v of ['http://node.example/#quick='+token,'https://u@node.example/#quick='+token,descriptor.origin+'/?x=1#quick='+token,descriptor.origin+'/#quick=short'])assert.throws(()=>b.parseInvite(v,now));
});
test('catalog import preserves existing selected profile and refuses pinned key replacement',()=>{
 const prior=d.addManual(d.empty(),'https://other.example');const next=b.prepare(prior,b.catalog(catalog,anchors,now),null,now);
 assert.equal(next.active,prior.active);assert.equal(next.profiles.length,2);
 const other=d.createDescriptor({name:'wrong',origin:descriptor.origin,issuedAt:now},crypto.generateKeyPairSync('ed25519').privateKey);
 const wrong={version:1,operators:[{origin:descriptor.origin,fingerprint:d.parseDescriptor(other,now).fingerprint}]};
 assert.throws(()=>b.prepare(next,b.catalog({version:1,entries:[other]},wrong,now),null,now));
});

test('invitation confirmation precedes any network request, and only target is probed',async()=>{
 const entries=b.catalog(catalog,anchors,now);
 const original=d.addManual(d.empty(),'https://other.example');
 const calls=[];
 const selected=await b.resolveInvite(original,entries,descriptor.origin+'/#quick='+token,{
  now:()=>now,confirm:async target=>{calls.push('confirm');assert.equal(target.origin,descriptor.origin);assert.equal(target.kind,'quick');assert.ok(!JSON.stringify(target).includes(token));return true;},
  probe:async c=>{calls.push('probe');assert.equal(c.origin,descriptor.origin);assert.ok(!JSON.stringify(c).includes(token));return true;}
 });
 assert.deepEqual(calls,['confirm','probe']);
 assert.equal(selected.launchHash,'#quick='+token);
 assert.equal(original.profiles.length,1);assert.notEqual(selected.state.active,original.active);
 assert.ok(!JSON.stringify(selected.state).includes(token));
});
test('cancel, unknown operator and unsigned profile never trigger network',async()=>{
 let probes=0, prompts=0;
 const opts={now:()=>now,confirm:async()=>{prompts++;return false;},probe:async()=>{probes++;return true;}};
 assert.equal(await b.resolveInvite(d.empty(),b.catalog(catalog,anchors,now),descriptor.origin+'/#quick='+token,opts),null);
 for(const state of [d.empty(),d.addManual(d.empty(),descriptor.origin)]){
  await assert.rejects(b.resolveInvite(state,[],descriptor.origin+'/#quick='+token,opts),/not trusted/);
 }
 assert.equal(prompts,1);assert.equal(probes,0);
});
test('unreachable invitation host cannot cause fallback or change stored active profile',async()=>{
 const other=d.createDescriptor({name:'Independent backup',origin:'https://backup.example',issuedAt:now},keys.privateKey);
 const otherPin=d.parseDescriptor(other,now).fingerprint;
 const original=d.importDescriptor(d.empty(),other,otherPin,now);
 const active=original.active;
 let probes=[];
 await assert.rejects(b.resolveInvite(original,b.catalog(catalog,anchors,now),descriptor.origin+'/#enroll='+token,{
  now:()=>now,confirm:async()=>true,probe:async c=>{probes.push(c.origin);throw Error('offline');}
 }),/offline/);
 assert.deepEqual(probes,[descriptor.origin]);assert.equal(original.active,active);
});
test('existing independently verified operator can accept a new invitation without bundled catalog',async()=>{
 const prior=d.importDescriptor(d.empty(),descriptor,pin,now);
 const selected=await b.resolveInvite(prior,[],descriptor.origin+'/#quick='+token,{now:()=>now,confirm:async()=>true,probe:async()=>true});
 assert.equal(selected.config.origin,descriptor.origin);
 assert.equal(selected.state.active,prior.active);
});
test('newer stored descriptor cannot be downgraded; key conflicts fail before probing',async()=>{
 const newer=d.createDescriptor({name:'Newer',origin:descriptor.origin,issuedAt:now+1},keys.privateKey);
 const prior=d.importDescriptor(d.empty(),newer,pin,now+1);
 const opts={now:()=>now+1,confirm:async()=>true,probe:async()=>true};
 const selected=await b.resolveInvite(prior,b.catalog(catalog,anchors,now+1),descriptor.origin+'/#quick='+token,opts);
 assert.equal(selected.profile.descriptor.issuedAt,newer.issuedAt);
 const other=d.createDescriptor({name:'Wrong',origin:descriptor.origin,issuedAt:now+2},crypto.generateKeyPairSync('ed25519').privateKey);
 const otherPin=d.parseDescriptor(other,now+2).fingerprint;
 await assert.rejects(b.resolveInvite(prior,b.catalog({version:1,entries:[other]},{version:1,operators:[{origin:other.origin,fingerprint:otherPin}]},now+2),descriptor.origin+'/#quick='+token,{...opts,probe:async()=>assert.fail('Must not probe')}),/key conflict/);
});
test('expired descriptor or invitation during confirmation aborts before network',async()=>{
 const near=d.createDescriptor({name:'Soon expired',origin:descriptor.origin,issuedAt:now,expiresAt:now+1},keys.privateKey);
 const entries=b.catalog({version:1,entries:[near]},anchors,now);
 let clock=now;
 await assert.rejects(b.resolveInvite(d.empty(),entries,descriptor.origin+'/#quick='+token,{
  now:()=>clock,confirm:async()=>{clock=now+2;return true;},probe:async()=>assert.fail('Must not probe')
 }));
});
