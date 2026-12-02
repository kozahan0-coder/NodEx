'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{decodedFrames,decodedAfter}=require('./video-fixture.cjs');
test('actual renderer polling expression resolves async stats and requires new decoded video frames',async()=>{
 const call=n=>({stats:async()=>[new Map([['v',{type:'inbound-rtp',kind:'video',framesDecoded:n}],['a',{type:'inbound-rtp',kind:'audio',framesDecoded:1000}]]) ]});
 const evaluate=async(expr,n)=>new Function('selfHostCall','return ('+expr+');')(call(n));
 assert.equal(await evaluate(decodedFrames,20),20);
 assert.equal(await evaluate(decodedAfter(20),20),false);
 assert.equal(await evaluate(decodedAfter(20),25),false);
 assert.equal(await evaluate(decodedAfter(20),26),true);
 assert.equal(await evaluate(decodedAfter(0),6),true);
 assert.throws(()=>decodedAfter(NaN));
});
