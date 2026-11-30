// Experimental frame format v1; NOT SFrame or independently audited.
// Stream descriptors must arrive through authenticated MLS signaling.
// A sender MUST use a fresh random stream id whenever a transform is constructed.
const enc=new TextEncoder(),MAX_FRAME=4*1024*1024,MAX_FRAMES=2**20,MAX_BYTES=2**32,WINDOW=128n,MASK=(1n<<WINDOW)-1n;
const MAGIC=Uint8Array.of(0x4b,0x5a,0x46,1),HEADER=12;
const opaque=(v,p)=>typeof v==='string'&&new RegExp('^'+p+'_[A-Za-z0-9_-]{16,64}$').test(v);
const concat=(...a)=>{const out=new Uint8Array(a.reduce((n,b)=>n+b.length,0));let i=0;for(const b of a){out.set(b,i);i+=b.length;}return out;};
function bytes(v){if(v instanceof ArrayBuffer)return new Uint8Array(v);if(v instanceof Uint8Array)return v;throw Error('Expected binary frame');}
function context(c){
 if(!c||!opaque(c.roomId,'room')||!opaque(c.deviceId,'dev')||!Number.isSafeInteger(c.epoch)||c.epoch<0||! /^[a-f0-9]{32}$/.test(c.streamId)||!['mic','screen','system-audio'].includes(c.kind)||c.codec!==(c.kind==='screen'?'VP8':'opus'))throw Error('Invalid frame context');
 return Object.freeze({roomId:c.roomId,epoch:c.epoch,deviceId:c.deviceId,kind:c.kind,codec:c.codec,streamId:c.streamId});
}
export function freshStreamContext(c){return context({...c,streamId:[...crypto.getRandomValues(new Uint8Array(16))].map(x=>x.toString(16).padStart(2,'0')).join('')});}
function prefix(c,type){
 if(c.codec==='opus')return 1; // Opus TOC; authenticated, not encrypted.
 if(type==='key')return 10; // VP8 uncompressed frame header needed by RTP packetizer.
 if(type==='delta')return 3;
 throw Error('Unsupported encoded video frame type');
}
function nonce(counter){const n=new Uint8Array(12);new DataView(n.buffer).setBigUint64(4,counter);return n;}
function header(counter){const h=new Uint8Array(HEADER);h.set(MAGIC);new DataView(h.buffer).setBigUint64(4,counter);return h;}
export async function createFrameCipher({frameKey,context:raw,mode}){
 const c=context(raw);
 if(mode!=='send'&&mode!=='receive')throw Error('Invalid transform mode');
 const input=bytes(frameKey);if(input.length!==32)throw Error('MLS exporter must be 32 bytes');
 const copy=input.slice();
 let key;
 try{
  const material=await crypto.subtle.importKey('raw',copy,'HKDF',false,['deriveKey']);
  key=await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:enc.encode('kozzychat/cloudflare/frame/v1'),info:enc.encode(JSON.stringify([c.roomId,c.epoch,c.deviceId,c.kind,c.codec,c.streamId]))},material,{name:'AES-GCM',length:256},false,[mode==='send'?'encrypt':'decrypt']);
 }finally{copy.fill(0);}
 let counter=0n,highest=-1n,seen=0n,total=0,closed=false,busy=false;
 function close(){closed=true;key=null;seen=0n;}
 function ensure(){if(closed||!key)throw Error('Frame key unavailable');}
 function replay(n){
  if(n>=BigInt(MAX_FRAMES))throw Error('Frame counter exhausted');
  if(highest>=0n&&n<=highest){const d=highest-n;if(d>=WINDOW||((seen>>d)&1n))throw Error('Replay or stale frame');}
 }
 function accept(n){
  if(n>highest){const d=n-highest;seen=d>=WINDOW?1n:((seen<<d)|1n)&MASK;highest=n;}
  else seen|=1n<<(highest-n);
 }
 async function transform(rawFrame,type){
  ensure();
  if(busy)throw Error('Concurrent transform rejected');
  busy=true;
  try{
   const b=bytes(rawFrame),p=prefix(c,type);
   if(b.length<p||b.length>MAX_FRAME+(mode==='receive'?HEADER+16:0))throw Error('Invalid encoded frame size');
   const clear=b.subarray(0,p);
   if(mode==='send'){
    if(counter>=BigInt(MAX_FRAMES)||total+b.length>MAX_BYTES){close();throw Error('Stream key limit reached');}
    const n=counter++,h=header(n),aad=concat(clear,h);
    total+=b.length; // Never reuse a nonce, even if encryption throws.
    const result=await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce(n),additionalData:aad,tagLength:128},key,b.subarray(p));
    ensure();return concat(clear,h,new Uint8Array(result));
   }
   if(b.length<p+HEADER+16)throw Error('Missing authenticated frame');
   const h=b.subarray(p,p+HEADER);
   if(!MAGIC.every((v,i)=>h[i]===v))throw Error('Unknown frame format');
   const n=new DataView(h.buffer,h.byteOffset,HEADER).getBigUint64(4);
   replay(n);
   const result=await crypto.subtle.decrypt({name:'AES-GCM',iv:nonce(n),additionalData:concat(clear,h),tagLength:128},key,b.subarray(p+HEADER));
   ensure();accept(n);return concat(clear,new Uint8Array(result));
  }finally{busy=false;}
 }
 return Object.freeze({context:c,transform,close});
}
