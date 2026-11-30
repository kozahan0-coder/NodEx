'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve('source/kozzychat-v5.0.0-beta.8');
const {canonicalize}=require(path.join(root,'lib/canonical-json.js'));
const {deviceIdFromJwk,hashInviteToken}=require(path.join(root,'lib/security.js'));
const {consensusBytes}=require(path.join(root,'public/group-info-state.js'));
const {ACTIONS:A}=require(path.join(root,'lib/protocol.js'));
const origin='http://127.0.0.1:18787';
const token=process.env.KOZZY_STAGE_TOKEN,code=process.env.KOZZY_STAGE_CODE;
const stateFile=process.env.KOZZY_TEST_CLIENT_STATE;
const opaque=(p)=>p+'_'+crypto.randomBytes(18).toString('base64url');
const hash=b=>crypto.createHash('sha256').update(b).digest('base64url');
const key=(ns,k)=>ns+':'+Buffer.from(k).toString('base64url');
async function call(command,auth=true){
 const r=await fetch(origin+'/api/v4/commands',{method:'POST',headers:{'content-type':'application/json',...(auth?{authorization:'Bearer '+token}:{})},body:JSON.stringify(command),signal:AbortSignal.timeout(10000)});
 return {status:r.status,data:await r.json()};
}
function signed(client,action,body){
 const cmd={protocolVersion:4,action,requestId:opaque('req'),issuedAt:Date.now(),deviceId:client.id,body};
 cmd.signature=crypto.sign('sha256',Buffer.from(canonicalize(cmd)),{key:crypto.createPrivateKey(client.privateKey),dsaEncoding:'ieee-p1363'}).toString('base64url');return cmd;
}
async function send(client,action,body,expected=200){
 const r=await call(signed(client,action,body));assert.equal(r.status,expected,action+': '+JSON.stringify(r.data));return r.data.result;
}
function makeClient(mod){
 const keys=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=keys.publicKey.export({format:'jwk'}),id=deviceIdFromJwk(jwk),c=mod.generateCredential(id);
 return {id,jwk,privateKey:keys.privateKey.export({format:'pem',type:'pkcs8'}),credential:c};
}
function reg(c,extra={}){return {publicKeyJwk:c.jwk,mlsIdentity:c.id,mlsSigningPublicKey:Buffer.from(c.credential.signingPublicKey).toString('base64url'),...extra};}
async function main(){
 if(process.argv[2]==='restart'){
  const stored=JSON.parse(fs.readFileSync(stateFile,'utf8'));
  const groups=await send(stored.alice,A.GROUP_LIST,{});
  assert.ok(groups.some(g=>g.id===stored.groupId));
  const r=await call(stored.replayed);assert.equal(r.status,409);
  const events=await send(stored.alice,A.ROOM_EVENT_READ,{roomId:stored.roomId,afterSequence:0,limit:20});
  assert.ok(events.some(e=>e.payload===stored.payload));
  const newSession=await send(stored.alice,'media.realtime.open',stored.binding);
  assert.equal(newSession.budget.reservedBytes,stored.reserved+12000000);
  await send(stored.alice,'media.realtime.close',{roomId:stored.roomId,mediaId:newSession.mediaId});
  console.log('SQLite Durable Object restart: records, replay protection and quota reservations persisted');return;
 }
 const mod=await import(path.join(root,'public/vendor/hush_crypto.js'));const active=new Map();
 globalThis.mlsStorageBridge={writeBytes(ns,k,v){active.set(key(ns,k),Uint8Array.from(v))},readBytes(ns,k){const v=active.get(key(ns,k));return v&&Uint8Array.from(v)},deleteBytes(ns,k){active.delete(key(ns,k))},appendToList(ns,k,v){const id=key(ns,k),l=active.get(id)||[];l.push(Uint8Array.from(v));active.set(id,l)},readList(ns,k){return(active.get(key(ns,k))||[]).map(x=>Uint8Array.from(x))}};
 await mod.default({module_or_path:fs.readFileSync(path.join(root,'public/vendor/hush_crypto_bg.wasm'))});mod.init();
 const alice=makeClient(mod),bob=makeClient(mod),groupId=opaque('grp'),roomId=opaque('room');
 const regCmd=signed(alice,A.DEVICE_REGISTER,reg(alice,{instanceAccessCode:code}));
 assert.equal((await call(regCmd,false)).status,404);
 const bad={...regCmd,body:{...regCmd.body,instanceAccessCode:'tampered'}};
 const badResult=await call(bad);assert.equal(badResult.status,403,'bad signature: '+JSON.stringify(badResult.data));
 const goodResult=await call(regCmd);assert.equal(goodResult.status,200,'registration: '+JSON.stringify(goodResult.data));
 assert.equal((await call(regCmd)).status,409);
 await send(alice,A.GROUP_CREATE,{groupId});
 const mlsId=crypto.createHash('sha256').update('kozzychat-v4-room:'+roomId).digest().subarray(0,16);
 const c=alice.credential,args=[c.signingPrivateKey,c.signingPublicKey,c.credentialBytes];
 const created=mod.createGroup(mlsId,...args),raw=Buffer.from(created.groupInfoBytes);
 await send(alice,A.ROOM_CREATE,{roomId,groupId,kind:'voice',visibility:'open',epoch:0,groupInfo:raw.toString('base64url'),groupInfoHash:hash(consensusBytes(raw,{groupId:mlsId,epoch:0}))});
 const plaintext='private-cloudflare-fixture';
 const encrypted=mod.createMessage(mlsId,...args,new TextEncoder().encode(plaintext));
 const bytes=Buffer.from(encrypted.messageBytes),payload=bytes.toString('base64url');
 await send(alice,A.ROOM_EVENT_APPEND,{roomId,eventId:opaque('evt'),kind:'mls.application',epoch:0,payload,payloadHash:hash(bytes),metadata:{text:'should not be persisted'}});
 const events=await send(alice,A.ROOM_EVENT_READ,{roomId,afterSequence:0,limit:20});
 assert.ok(events.some(e=>e.payload===payload));assert.ok(!JSON.stringify(events).includes(plaintext));assert.ok(!JSON.stringify(events).includes('should not be persisted'));
 // Invite-only registration and group isolation.
 await send(bob,A.DEVICE_REGISTER,reg(bob),403);
 const secret=crypto.randomBytes(32).toString('base64url');
 await send(alice,A.INSTANCE_ENROLLMENT_CREATE,{enrollmentId:opaque('enroll'),tokenHash:hashInviteToken(secret),maxUses:1,expiresAt:Date.now()+600000});
 await send(bob,A.DEVICE_REGISTER,reg(bob,{instanceEnrollmentToken:secret}));
 await send(bob,A.ROOM_EVENT_READ,{roomId,afterSequence:0,limit:20},403);
 // Only a mocked provider is enabled in local workerd. Real media remains disabled.
 const binding={roomId,epoch:0,groupInfoHash:hash(consensusBytes(raw,{groupId:mlsId,epoch:0}))};
 const open=await send(alice,'media.realtime.open',binding);
 assert.equal(open.phase,'NEW');assert.deepEqual(open.relay.iceServers,[]);
 assert.equal(open.budget.reservedBytes,12000000);assert.equal(open.budget.source,'application-reservations-not-provider-usage');
 const mb={roomId,mediaId:open.mediaId};
 await send(bob,'media.realtime.open',binding,403);
 const stolen=await call(signed(bob,'media.realtime.list',mb));assert.ok(stolen.status>=400);
 const noDescriptor=await call(signed(alice,'media.realtime.publish',{...mb,offer:{type:'offer',sdp:'fixture only'},tracks:[{kind:'mic',mid:'0'}]}));assert.ok(noDescriptor.status>=400);
 const pub=await send(alice,'media.realtime.publish',{...mb,offer:{type:'offer',sdp:'fixture only'},tracks:[{kind:'mic',mid:'0',descriptor:'test-encrypted-envelope'}]});
 assert.equal(pub.phase,'APPLY_ANSWER');
 assert.equal((await send(alice,'media.realtime.ready',mb)).phase,'READY');
 assert.deepEqual(await send(alice,'media.realtime.list',mb),[]);
 const renew=await send(alice,'media.realtime.renew',{...mb,epoch:0,groupInfoHash:binding.groupInfoHash});
 assert.equal(renew.phase,'READY');
 assert.equal((await send(alice,'media.realtime.close',mb)).closed,true);
 assert.ok((await call(signed(alice,'media.realtime.renew',{...mb,epoch:0,groupInfoHash:binding.groupInfoHash}))).status>=400);
 console.log('Signed mock media: ownership, room/epoch authorization, negotiation, renewal and close passed');
 // Fixture namespace is isolated; public capabilities still disable real media.
 await send(alice,'media.fixture.open',binding,403);
 await send(alice,A.ROOM_LIVEKIT_TOKEN,{roomId},422);
 const replayed=signed(alice,A.GROUP_LIST,{});assert.equal((await call(replayed)).status,200);
 fs.writeFileSync(stateFile,JSON.stringify({alice:{id:alice.id,privateKey:alice.privateKey},groupId,roomId,payload,replayed,binding,reserved:open.budget.reservedBytes+9000000}),{mode:0o600,flag:'wx'});
 console.log('Cloudflare local workerd: signed registration, replay, real MLS group and ciphertext, enrollment, room isolation, media deny passed');
}
main().catch(e=>{console.error('Local Worker integration failed:',e.message);process.exitCode=1;});
