'use strict';
// Real OpenMLS GroupInfo fixtures for HTTP state-machine tests.
// The HTTP tests intentionally use mock signed command identities and commit payloads;
// cryptographic member/commit authenticity is separately exercised by the WASM and Electron tests.
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const {consensusBytes}=require('../public/group-info-state.js');
async function fixture(roomId,epoch){
 const mod=await import('../public/vendor/hush_crypto.js');
 const active=new Map(),key=(ns,k)=>ns+':'+Buffer.from(k).toString('base64url');
 globalThis.mlsStorageBridge={writeBytes(ns,k,v){active.set(key(ns,k),Uint8Array.from(v))},readBytes(ns,k){const v=active.get(key(ns,k));return v&&Uint8Array.from(v)},deleteBytes(ns,k){active.delete(key(ns,k))},appendToList(ns,k,v){const id=key(ns,k),l=active.get(id)||[];l.push(Uint8Array.from(v));active.set(id,l)},readList(ns,k){return(active.get(key(ns,k))||[]).map(x=>Uint8Array.from(x))}};
 await mod.default({module_or_path:fs.readFileSync(path.join(__dirname,'../public/vendor/hush_crypto_bg.wasm'))});mod.init();
 const c=mod.generateCredential('dev_AAAAAAAAAAAAAAAAAAAAAAAAAAA'),args=[c.signingPrivateKey,c.signingPublicKey,c.credentialBytes];
 const id=crypto.createHash('sha256').update('kozzychat-v4-room:'+roomId).digest().subarray(0,16);
 let result=mod.createGroup(id,...args);
 for(let i=0;i<epoch;i++){mod.selfUpdate(id,...args);result=mod.mergePendingCommit(id,...args)}
 const raw=Buffer.from(result.groupInfoBytes);
 return {value:raw.toString('base64url'),hash:crypto.createHash('sha256').update(consensusBytes(raw,{groupId:id,epoch})).digest('base64url')};
}
module.exports={fixture};
