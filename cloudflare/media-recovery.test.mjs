import test from 'node:test';import assert from 'node:assert/strict';import {reconcileKnownResources} from './media-recovery.mjs';
test('restart closes inspected tracks and revokes TURN independently without unlocking admission',async()=>{
 const calls=[];let closed=false;const journal={blocked:()=>true,records:()=>[{provider_id:'s',turn_username:'u',state:'active'}]};
 const p={async inspectSession(){calls.push('inspect');return {tracks:closed?[]:[{mid:'0',status:'active'}],dataChannelCount:0};},async forceClose(_,m){assert.deepEqual(m,['0']);calls.push('close');closed=true;},async revokeTurn(){calls.push('revoke');return {revoked:true};}};
 assert.deepEqual(await reconcileKnownResources(journal,p),{records:1,knownCleanupConfirmed:1,unconfirmed:0,admissionBlocked:true});assert.equal(calls.filter(x=>x==='inspect').length,2);assert.ok(calls.includes('revoke'));
});
test('unknown mutations and failed inspection never clear gate; TURN cleanup still attempted',async()=>{
 let revoked=0;const j={blocked:()=>true,records:()=>[{provider_id:'s',turn_username:'u',state:'pending'},{provider_id:null,state:'uncertain'}]};
 const p={async inspectSession(){throw Error('network');},async revokeTurn(){revoked++;return {revoked:true};}};
 const result=await reconcileKnownResources(j,p);assert.equal(result.unconfirmed,2);assert.equal(result.admissionBlocked,true);assert.equal(revoked,1);
});
