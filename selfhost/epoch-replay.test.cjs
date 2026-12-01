'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{plan}=require('./epoch-replay.js');
test('late join snapshot must not replay historical commits against a newer snapshot',()=>{assert.equal(plan(2,1,3),'already-applied');assert.equal(plan(2,2,3),'already-applied');assert.equal(plan(2,3,3),'apply');});
test('offline member catches up sequentially, not directly to latest epoch',()=>{let epoch=0;for(const target of [1,2,3]){assert.equal(plan(epoch,target,3),'apply');epoch=target;}assert.equal(epoch,3);});
test('reject gaps, future and malformed epochs',()=>{for(const args of [[0,2,3],[4,3,3],[1,3,2],[-1,1,3],[1,NaN,3],[0,0,0]])assert.throws(()=>plan(...args));});
