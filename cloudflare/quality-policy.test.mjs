import test from 'node:test';import assert from 'node:assert/strict';import {createQualityPolicy} from './quality-policy.mjs';
const good={availableBitrate:12000000,lossRatio:0,rttMs:35,encodeP95Ms:3,cryptoP95Ms:1,decodedFps:60};
test('slow upgrade and rapid downgrade with bounded user ceiling',()=>{
 const p=createQualityPolicy({ceiling:'1080p30'});let t=0;
 for(let i=0;i<5;i++)p.sample({...good,now:t+=2000});assert.equal(p.current().name,'720p30');
 p.sample({...good,now:t+=2000});assert.equal(p.current().name,'1080p30');
 for(let i=0;i<10;i++)p.sample({...good,now:t+=2000});assert.equal(p.current().name,'1080p30');
 const bad={...good,availableBitrate:400000,lossRatio:.1};
 p.sample({...bad,now:t+=2000});assert.equal(p.current().name,'1080p30');
 p.sample({...bad,now:t+=2000});assert.equal(p.current().name,'720p30');
});
test('reject impossible measurements, ignore too frequent samples',()=>{
 const p=createQualityPolicy();p.sample({...good,now:2000});
 for(let i=1;i<10;i++)p.sample({...good,now:2000+i});assert.equal(p.current().name,'720p30');
 assert.throws(()=>p.sample({...good,lossRatio:2,now:4000}));
 assert.throws(()=>p.sample({...good,now:1000}));
});
