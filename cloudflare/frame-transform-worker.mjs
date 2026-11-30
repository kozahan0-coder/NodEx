import {createFrameCipher} from './frame-crypto.mjs';
import {createSignedSender,createSignedReceiver} from './signed-frame.mjs';
// No key fallback, plaintext pass-through or network access. Each worker owns
// its non-extractable CryptoKeys; revocation destroys every active transform.
const used=new Set(),active=new Set();
let revoked=false;
self.onmessage=e=>{
 if(e.data?.type==='revoke'){revoked=true;for(const c of active)c.close();active.clear();}
};
self.onrtctransform=event=>{
 const t=event.transformer,o=t.options||{};
 const id=o.context?.streamId,mode=o.mode;
 let cipher=null,count=0,dropped=0,bytes=0,totalMs=0,maxMs=0;
 const histogram=new Uint32Array(101);
 const report=()=>{
  let accumulated=0,p95Ms=0;
  for(let i=0;i<histogram.length;i++){accumulated+=histogram[i];if(accumulated>=Math.ceil(count*.95)){p95Ms=i;break;}}
  self.postMessage({type:'stats',id,mode,count,dropped,bytes,meanMs:count?totalMs/count:0,p95Ms,maxMs});
 };
 const run=async()=>{
  if(revoked||used.has(mode+':'+id))throw Error('Reused or revoked transform');
  used.add(mode+':'+id);
  const raw=o.frameKey;
  try{cipher=await (o.signed===true?(mode==='send'?createSignedSender({frameKey:raw,context:o.context,signingKey:o.signingKey}):createSignedReceiver({frameKey:raw,context:o.context,publicKey:o.publicKey})):createFrameCipher({frameKey:raw,context:o.context,mode}));}
  finally{if(raw instanceof Uint8Array)raw.fill(0);}
  if(revoked){cipher.close();throw Error('Revoked transform');}
  active.add(cipher);
  const stream=new TransformStream({async transform(frame,controller){
   if(revoked){dropped++;return;}
   const start=performance.now();
   try{
    const out=await cipher.transform(frame.data,frame.type);
    if(revoked){dropped++;return;}
    const elapsed=performance.now()-start;
    const size=out.byteLength;frame.data=out.buffer;controller.enqueue(frame);count++;bytes+=size;totalMs+=elapsed;maxMs=Math.max(maxMs,elapsed);histogram[Math.min(100,Math.ceil(elapsed))]++;
   }catch{dropped++;}
   if(count===1||(count>0&&count%20===0)||dropped===1)report();
  }});
  try{await t.readable.pipeThrough(stream).pipeTo(t.writable);}
  finally{cipher.close();active.delete(cipher);report();}
 };
 run().catch(()=>{if(cipher)cipher.close();self.postMessage({type:'fatal',id,mode});});
};
