// RFC 9420 MLSMessage framing. External commits are public MLS messages.
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.KozzyExternalEpoch=factory();})(globalThis,function(){
 'use strict';
 function readEpoch(input,kind,expectedGroupId){
  if(!(input instanceof Uint8Array)||input.length<32||input.length>256*1024)throw Error('Invalid MLS envelope size');
  if(!(expectedGroupId instanceof Uint8Array)||expectedGroupId.length!==16)throw Error('Invalid expected group ID');
  let p=0;
  function take(n){if(!Number.isSafeInteger(n)||n<0||p+n>input.length)throw Error('Truncated MLS envelope');const b=input.subarray(p,p+n);p+=n;return b;}
  function u16(){const b=take(2);return b[0]*256+b[1];}
  function vector(){const first=take(1)[0],prefix=first>>>6;if(prefix===3)throw Error('Invalid MLS vector');let n=first&63;for(const b of take((1<<prefix)-1))n=n*256+b;if(prefix===1&&n<64||prefix===2&&n<16384)throw Error('Noncanonical MLS vector');return take(n);}
  if(u16()!==1||u16()!==(kind==='commit'?1:4))throw Error('Unexpected MLS message type');
  if(kind==='info'&&(u16()!==1||u16()!==0x004d))throw Error('Unexpected MLS group context');
  const id=vector();if(id.length!==16||!id.every((b,i)=>b===expectedGroupId[i]))throw Error('MLS envelope belongs to another room');
  let epoch=0n;for(const b of take(8))epoch=epoch*256n+BigInt(b);
  if(epoch>BigInt(Number.MAX_SAFE_INTEGER))throw Error('MLS epoch out of range');
  if(p>=input.length)throw Error('Empty MLS envelope');
  return Number(epoch);
 }
 function externalCommitEpoch(commit,info,expectedGroupId,currentEpoch){
  const base=readEpoch(commit,'commit',expectedGroupId), advertised=readEpoch(info,'info',expectedGroupId);
  if(!Number.isSafeInteger(currentEpoch)||base!==advertised||base!==currentEpoch)throw Error('External MLS epoch mismatch: commit '+base+', GroupInfo '+advertised+', room '+currentEpoch);
  return base;
 }
 return Object.freeze({readEpoch,externalCommitEpoch});
});
