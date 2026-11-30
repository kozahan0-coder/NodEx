import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createFrameCipher,freshStreamContext} from './frame-crypto.mjs';
export async function mlsFixture(){
 const root=resolve('source/kozzychat-v5.0.0-beta.8/public/vendor');
 const mod=await import(pathToFileURL(resolve(root,'hush_crypto.js')));
 let active=new Map();
 const key=(ns,k)=>ns+':'+Buffer.from(k).toString('base64url');
 const clone=()=>new Map([...active].map(([k,v])=>[k,Array.isArray(v)?v.map(x=>Uint8Array.from(x)):Uint8Array.from(v)]));
 globalThis.mlsStorageBridge={writeBytes(ns,k,v){active.set(key(ns,k),Uint8Array.from(v));},readBytes(ns,k){const v=active.get(key(ns,k));return v&&Uint8Array.from(v);},deleteBytes(ns,k){active.delete(key(ns,k));},appendToList(ns,k,v){const id=key(ns,k),a=active.get(id)||[];a.push(Uint8Array.from(v));active.set(id,a);},readList(ns,k){return(active.get(key(ns,k))||[]).map(x=>Uint8Array.from(x));}};
 await mod.default({module_or_path:readFileSync(resolve(root,'hush_crypto_bg.wasm'))});mod.init();
 const aliceId='dev_AAAAAAAAAAAAAAAAAAAAAAAAAAA',bobId='dev_BBBBBBBBBBBBBBBBBBBBBBBBBBB';
 const args=id=>{const c=mod.generateCredential(id);return [c.signingPrivateKey,c.signingPublicKey,c.credentialBytes];};
 const a=args(aliceId),b=args(bobId),group=crypto.getRandomValues(new Uint8Array(16));
 const initial=mod.createGroup(group,...a),alice0=clone();
 active=new Map();const joined=mod.joinGroupExternal(initial.groupInfoBytes,...b);mod.mergePendingCommit(group,...b);
 const bob=clone(),bobKey=mod.exportVoiceFrameKey(group,...b);
 active=alice0;mod.processMessage(group,...a,joined.commitBytes);
 const aliceKey=mod.exportVoiceFrameKey(group,...a);
 assert.equal(aliceKey.epoch,1);assert.deepEqual(Uint8Array.from(aliceKey.frameKeyBytes),Uint8Array.from(bobKey.frameKeyBytes));
 const removed=mod.removeMembers(group,...a,JSON.stringify([Buffer.from(bobId).toString('base64')]));mod.mergePendingCommit(group,...a);
 const rotated=mod.exportVoiceFrameKey(group,...a);assert.equal(rotated.epoch,2);
 active=bob;mod.processMessage(group,...b,removed.commitBytes);
 let rejected=false;try{const key=mod.exportVoiceFrameKey(group,...b);rejected=key.epoch!==2||!Buffer.from(key.frameKeyBytes).equals(Buffer.from(rotated.frameKeyBytes));}catch{rejected=true;}
 assert.equal(rejected,true);
 return {aliceId,bobId,alice:Uint8Array.from(aliceKey.frameKeyBytes),bob:Uint8Array.from(bobKey.frameKeyBytes),rotated:Uint8Array.from(rotated.frameKeyBytes)};
}
if(process.env.KOZZY_MLS_FIXTURE_ONLY!=='1')test('real OpenMLS exporter protects encoded frames; removed member cannot decrypt after rotation',async()=>{
 const f=await mlsFixture(),base={roomId:'room_'+'R'.repeat(24),deviceId:f.aliceId,kind:'mic',codec:'opus',epoch:1};
 const c=freshStreamContext(base),s=await createFrameCipher({mode:'send',context:c,frameKey:f.alice}),r=await createFrameCipher({mode:'receive',context:c,frameKey:f.bob});
 const plain=new Uint8Array(128).fill(99),cipher=await s.transform(plain);assert.deepEqual(await r.transform(cipher),plain);
 s.close();r.close();
 const next=freshStreamContext({...base,epoch:2}),sender=await createFrameCipher({mode:'send',context:next,frameKey:f.rotated}),stale=await createFrameCipher({mode:'receive',context:next,frameKey:f.bob});
 const nextCipher=await sender.transform(plain);await assert.rejects(stale.transform(nextCipher));
 const correct=await createFrameCipher({mode:'receive',context:next,frameKey:f.rotated});assert.deepEqual(await correct.transform(nextCipher),plain);
});
