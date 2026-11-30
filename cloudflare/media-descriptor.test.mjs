import test from 'node:test';import assert from 'node:assert/strict';
import {sealMediaDescriptor,openMediaDescriptor,deviceIdFor} from './media-descriptor.mjs';
import {createSignedSender,createSignedReceiver} from './signed-frame.mjs';
import {freshStreamContext} from './frame-crypto.mjs';
import {mlsFixture} from './frame-mls.test.mjs';
async function identity(){const k=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);const publicJwk=await crypto.subtle.exportKey('jwk',k.publicKey);return {publicJwk,deviceId:await deviceIdFor(publicJwk),sign:b=>crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},k.privateKey,b)};}
test('OpenMLS exporter binds signed stream descriptor to a device and epoch; wrong member, forged signature and rotated key rejected',async()=>{
 const f=await mlsFixture(),a=await identity(),b=await identity();
 const binding={roomId:'room_'+'R'.repeat(24),epoch:1,groupInfoHash:'H'.repeat(43)};
 const context=freshStreamContext({...binding,deviceId:a.deviceId,kind:'mic',codec:'opus'}),sender=await createSignedSender({frameKey:f.alice,context});
 const desc=await sealMediaDescriptor({frameKey:f.alice,binding,context,publicKey:sender.publicKey,identity:a,sign:a.sign});
 const opts={frameKey:f.bob,binding,descriptor:desc,expectedDeviceId:a.deviceId,activeDeviceIds:[a.deviceId,b.deviceId]};
 const opened=await openMediaDescriptor(opts);assert.deepEqual(opened.context,context);
 const r=await createSignedReceiver({frameKey:f.bob,...opened}),plain=new Uint8Array(128).fill(7);
 assert.deepEqual(await r.transform(await sender.transform(plain)),plain);
 await assert.rejects(openMediaDescriptor({...opts,expectedDeviceId:b.deviceId}));
 await assert.rejects(openMediaDescriptor({...opts,activeDeviceIds:[b.deviceId]}));
 await assert.rejects(openMediaDescriptor({...opts,frameKey:f.rotated,binding:{...binding,epoch:2}}));
 const forged=await sealMediaDescriptor({frameKey:f.bob,binding,context,publicKey:sender.publicKey,identity:a,sign:b.sign});
 await assert.rejects(openMediaDescriptor({...opts,descriptor:forged}));
 sender.close();r.close();
});
