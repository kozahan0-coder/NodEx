'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {readEpoch,externalCommitEpoch}=require('./external-epoch.js');
const id=Buffer.alloc(16,7);
function envelope(kind,epoch,group=id){const header=kind==='commit'?[0,1,0,1]:[0,1,0,4,0,1,0,0x4d];const e=Buffer.alloc(8);e.writeBigUInt64BE(BigInt(epoch));return Buffer.concat([Buffer.from([...header,16]),group,e,Buffer.alloc(20,1)]);}
test('external join uses the authenticated envelope base epoch, including nonzero epochs',()=>{for(const n of [0,1,2,257])assert.equal(externalCommitEpoch(envelope('commit',n),envelope('info',n),id,n),n);});
test('mismatched, stale, wrong-room and malformed framing fails closed',()=>{assert.throws(()=>externalCommitEpoch(envelope('commit',0),envelope('info',1),id,1));assert.throws(()=>externalCommitEpoch(envelope('commit',1),envelope('info',1),id,2));assert.throws(()=>readEpoch(envelope('commit',1,Buffer.alloc(16,9)),'commit',id));assert.throws(()=>readEpoch(envelope('info',1),'commit',id));assert.throws(()=>readEpoch(Buffer.alloc(4),'commit',id));});
