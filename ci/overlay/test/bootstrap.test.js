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
