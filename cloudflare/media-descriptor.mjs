// Domain-separated MLS exporter envelope, signed by the existing device identity.
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const b64=b=>{let s='';for(const v of b)s+=String.fromCharCode(v);return btoa(s).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');};
function unb64(s,n){if(typeof s!=='string'||! /^[A-Za-z0-9_-]+$/.test(s)||s.length>22000)throw Error('Invalid encoding');const a=Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));if(b64(a)!==s||(n!==undefined&&a.length!==n))throw Error('Invalid size');return a;}
const opaque=(v,p)=>typeof v==='string'&&new RegExp('^'+p+'_[A-Za-z0-9_-]{16,64}$').test(v);
function canonicalKey(j){if(j?.crv!=='P-256'||j.kty!=='EC')throw Error('Invalid device key');unb64(j.x,32);unb64(j.y,32);return {crv:'P-256',kty:'EC',x:j.x,y:j.y};}
export async function deviceIdFor(j){return 'dev_'+b64(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(JSON.stringify(canonicalKey(j)))))).slice(0,27);}
function cleanBinding(b){if(!opaque(b?.roomId,'room')||!Number.isSafeInteger(b.epoch)||b.epoch<0||! /^[A-Za-z0-9_-]{43}$/.test(b.groupInfoHash))throw Error('Invalid binding');return {roomId:b.roomId,epoch:b.epoch,groupInfoHash:b.groupInfoHash};}
function cleanContext(c,b,id){if(c?.roomId!==b.roomId||c.epoch!==b.epoch||c.deviceId!==id||!opaque(id,'dev')||! /^[a-f0-9]{32}$/.test(c.streamId)||!['mic','screen','system-audio'].includes(c.kind)||c.codec!==(c.kind==='screen'?'VP8':'opus'))throw Error('Invalid context');return {roomId:c.roomId,epoch:c.epoch,deviceId:id,kind:c.kind,codec:c.codec,streamId:c.streamId};}
const aad=b=>enc.encode(JSON.stringify(['kozzychat/media-descriptor/v1',b.roomId,b.epoch,b.groupInfoHash]));
async function key(frameKey,b){const raw=new Uint8Array(frameKey);if(raw.length!==32)throw Error('Invalid exporter');try{const k=await crypto.subtle.importKey('raw',raw,'HKDF',false,['deriveKey']);return await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:enc.encode('kozzychat/descriptor/v1'),info:aad(b)},k,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);}finally{raw.fill(0);}}
export async function sealMediaDescriptor({frameKey,binding,context,publicKey,identity,sign}){
 const b=cleanBinding(binding),jwk=canonicalKey(identity.publicJwk),id=await deviceIdFor(jwk);
 if(id!==identity.deviceId||typeof sign!=='function')throw Error('Identity mismatch');
 const c=cleanContext(context,b,id),pk=publicKey instanceof Uint8Array?publicKey:unb64(publicKey,32);if(pk.length!==32)throw Error('Invalid stream key');
 const payload=JSON.stringify({version:1,context:c,groupInfoHash:b.groupInfoHash,publicKey:b64(pk),deviceKey:jwk});
 const signature=new Uint8Array(await sign(enc.encode(payload)));if(signature.length!==64)throw Error('Invalid signature');
 const iv=crypto.getRandomValues(new Uint8Array(12)),encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(b)},await key(frameKey,b),enc.encode(JSON.stringify({payload,signature:b64(signature)})));
 return b64(enc.encode(JSON.stringify({v:1,iv:b64(iv),ciphertext:b64(new Uint8Array(encrypted))})));
}
export async function openMediaDescriptor({frameKey,binding,descriptor,expectedDeviceId,activeDeviceIds}){
 const b=cleanBinding(binding);
 if(!Array.isArray(activeDeviceIds)||!activeDeviceIds.includes(expectedDeviceId)||!opaque(expectedDeviceId,'dev')||typeof descriptor!=='string'||descriptor.length>16384)throw Error('Unapproved sender');
 const box=JSON.parse(dec.decode(unb64(descriptor)));if(box.v!==1)throw Error('Unknown version');
 const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(box.iv,12),additionalData:aad(b)},await key(frameKey,b),unb64(box.ciphertext));
 const {payload,signature}=JSON.parse(dec.decode(clear)),p=JSON.parse(payload);
 if(p.version!==1||p.groupInfoHash!==b.groupInfoHash||await deviceIdFor(p.deviceKey)!==expectedDeviceId)throw Error('Identity mismatch');
 const context=cleanContext(p.context,b,expectedDeviceId),verify=await crypto.subtle.importKey('jwk',canonicalKey(p.deviceKey),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
 if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},verify,unb64(signature,64),enc.encode(payload)))throw Error('Invalid device signature');
 return {context,groupInfoHash:b.groupInfoHash,publicKey:unb64(p.publicKey,32)};
}
