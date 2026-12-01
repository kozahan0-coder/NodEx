(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.KozzyEpochReplay=factory();})(globalThis,function(){
 'use strict';
 function plan(local,target,server){
  if(![local,target,server].every(v=>Number.isSafeInteger(v)&&v>=0)||target<1||target>server||local>server)throw Error('Invalid finalized MLS epoch ordering');
  if(local>=target)return 'already-applied';
  if(local===target-1)return 'apply';
  throw Error('MLS history has a gap; refusing to skip an unauthenticated epoch');
 }
 return Object.freeze({plan});
});
