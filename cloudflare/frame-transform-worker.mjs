import {createFrameCipher} from './frame-crypto.mjs';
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
 let cipher=null,count=0,dropped=0;
 const report=()=>self.postMessage({type:'stats',id,mode,count,dropped});
 const run=async()=>{
  if(revoked||used.has(mode+':'+id))throw Error('Reused or revoked transform');
  used.add(mode+':'+id);
  const raw=o.frameKey;
  try{cipher=await createFrameCipher({frameKey:raw,context:o.context,mode});}
  finally{if(raw instanceof Uint8Array)raw.fill(0);}
  if(revoked){cipher.close();throw Error('Revoked transform');}
  active.add(cipher);
  const stream=new TransformStream({async transform(frame,controller){
   if(revoked){dropped++;return;}
   try{
    const out=await cipher.transform(frame.data,frame.type);
    if(revoked){dropped++;return;}
    frame.data=out.buffer;controller.enqueue(frame);count++;
   }catch{dropped++;}
   if(count===1||count%20===0||dropped===1)report();
  }});
  try{await t.readable.pipeThrough(stream).pipeTo(t.writable);}
  finally{cipher.close();active.delete(cipher);report();}
 };
 run().catch(()=>{if(cipher)cipher.close();self.postMessage({type:'fatal',id,mode});});
};
