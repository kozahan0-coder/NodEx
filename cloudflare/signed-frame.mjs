// Experimental authenticated media frame extension. Ed25519 signing key is
// per stream. Its public key MUST be authenticated in MLS signaling; a room
// exporter alone does not authenticate individual senders.
import {createFrameCipher} from './frame-crypto.mjs';
const enc=new TextEncoder(),SIGNATURE=64;
const bytes=v=>v instanceof Uint8Array?v:new Uint8Array(v);
const concat=(a,b)=>{const r=new Uint8Array(a.length+b.length);r.set(a);r.set(b,a.length);return r;};
function contextBytes(c){return enc.encode(JSON.stringify(['kozzychat/signed-frame/v1',c.roomId,c.epoch,c.deviceId,c.kind,c.codec,c.streamId]));}
export async function createSignedSender({frameKey,context,signingKey=null}){
 const pair=signingKey?null:await crypto.subtle.generateKey('Ed25519',false,['sign','verify']);
 if(signingKey&&(signingKey.type!=='private'||signingKey.algorithm.name!=='Ed25519'||signingKey.extractable))throw Error('Invalid signing key');
 const privateKey=signingKey??pair.privateKey,publicKey=pair?new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey)):null;
 const cipher=await createFrameCipher({frameKey,context,mode:'send'}),prefix=contextBytes(cipher.context);
 let closed=false;
 return Object.freeze({publicKey,close(){closed=true;cipher.close();},async transform(frame,type){
  if(closed)throw Error('Closed sender');
  const encrypted=await cipher.transform(frame,type);
  const signature=new Uint8Array(await crypto.subtle.sign('Ed25519',privateKey,concat(prefix,encrypted)));
  if(closed||signature.length!==SIGNATURE)throw Error('Invalid signature');
  return concat(encrypted,signature);
 }});
}
export async function createSignedReceiver({frameKey,context,publicKey}){
 const raw=bytes(publicKey);if(raw.length!==32)throw Error('Invalid sender verification key');
 const key=await crypto.subtle.importKey('raw',raw,'Ed25519',false,['verify']);
 const cipher=await createFrameCipher({frameKey,context,mode:'receive'}),prefix=contextBytes(cipher.context);
 let closed=false;
 return Object.freeze({close(){closed=true;cipher.close();},async transform(frame,type){
  if(closed)throw Error('Closed receiver');
  const signed=bytes(frame);if(signed.length<=SIGNATURE||signed.length>4*1024*1024+92)throw Error('Invalid signed frame');
  const encrypted=signed.subarray(0,-SIGNATURE),sig=signed.subarray(-SIGNATURE);
  if(!await crypto.subtle.verify('Ed25519',key,sig,concat(prefix,encrypted))||closed)throw Error('Invalid sender signature');
  const clear=await cipher.transform(encrypted,type);if(closed)throw Error('Closed receiver');return clear;
 }});
}
