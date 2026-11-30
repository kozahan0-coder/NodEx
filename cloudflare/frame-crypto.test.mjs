import test from 'node:test';
import assert from 'node:assert/strict';
import {createFrameCipher,freshStreamContext} from './frame-crypto.mjs';
const frameKey=crypto.getRandomValues(new Uint8Array(32));
const base={roomId:'room_'+'A'.repeat(24),deviceId:'dev_'+'B'.repeat(24),epoch:1,kind:'screen',codec:'VP8'};
const context=freshStreamContext(base);
const make=(mode,c=context,key=frameKey)=>createFrameCipher({mode,context:c,frameKey:key});
test('VP8 and Opus round trips preserve only authenticated codec prefix',async()=>{
 for(const [kind,codec,type,p] of [['screen','VP8','key',10],['screen','VP8','delta',3],['mic','opus',undefined,1],['system-audio','opus',undefined,1]]){
  const c=freshStreamContext({...base,kind,codec}),s=await make('send',c),r=await make('receive',c);
  const raw=crypto.getRandomValues(new Uint8Array(512)),out=await s.transform(raw,type);
  assert.deepEqual(out.subarray(0,p),raw.subarray(0,p));assert.notDeepEqual(out.subarray(p,p+raw.length-p),raw.subarray(p));
  assert.equal(out.length,raw.length+28);assert.deepEqual(await r.transform(out,type),raw);
  await assert.rejects(r.transform(out,type),/Replay/);s.close();r.close();
 }
});
test('tampering prefix, counter, ciphertext, tag and plaintext rejected without consuming valid counter',async()=>{
 const s=await make('send'),r=await make('receive'),raw=new Uint8Array(256).fill(77),out=await s.transform(raw,'key');
 for(const pos of [0,10,21,40,out.length-1]){const bad=out.slice();bad[pos]^=1;await assert.rejects(r.transform(bad,'key'));}
 await assert.rejects(r.transform(raw,'key'));assert.deepEqual(await r.transform(out,'key'),raw);
});
test('room, device, epoch, stream and media kind domain separation; wrong keys rejected',async()=>{
 const s=await make('send'),out=await s.transform(new Uint8Array(256).fill(12),'delta');
 for(const c of [{...context,roomId:'room_'+'Z'.repeat(24)},{...context,deviceId:'dev_'+'Z'.repeat(24)},{...context,epoch:2},freshStreamContext(base),{...context,kind:'mic',codec:'opus'}]){
  const r=await make('receive',c);await assert.rejects(r.transform(out,c.codec==='opus'?undefined:'delta'));
 }
 const r=await make('receive',context,new Uint8Array(32).fill(1));await assert.rejects(r.transform(out,'delta'));
});
test('out-of-order permitted in bounded replay window; stale and duplicate rejected',async()=>{
 const s=await make('send'),r=await make('receive'),frames=[];
 for(let i=0;i<132;i++)frames.push(await s.transform(Uint8Array.of(1,2,3,i),'delta'));
 await r.transform(frames[131],'delta');await r.transform(frames[130],'delta');await assert.rejects(r.transform(frames[130],'delta'),/Replay/);await assert.rejects(r.transform(frames[0],'delta'),/Replay/);
});
test('revocation, unsupported codec and invalid key fail closed; reconnect contexts differ',async()=>{
 const s=await make('send');s.close();await assert.rejects(s.transform(new Uint8Array(100),'key'));
 await assert.rejects(make('send',{...context,codec:'H264'}));
 await assert.rejects(make('receive',context,new Uint8Array(16)));
 assert.notEqual(freshStreamContext(base).streamId,freshStreamContext(base).streamId);
 const valid=await make('send');await assert.rejects(valid.transform(new Uint8Array(10),'unknown'));
});
