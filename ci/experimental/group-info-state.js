(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.KozzyGroupInfoState=factory();
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  // RFC 9420 GroupInfo in MLSMessage; pinned X-Wing/Ed25519 suite.
  // Consensus fingerprint only, not signature verification.
  // OpenMLS must validate received GroupInfo and MLS commits.
  const domain=new TextEncoder().encode('KozzyChat MLS GroupInfo consensus v1\0');
  function consensusBytes(input, binding = null){
    if(!(input instanceof Uint8Array)||input.length<64||input.length>256*1024)throw Error('Invalid GroupInfo size');
    let p=0;
    function take(n){if(!Number.isSafeInteger(n)||n<0||p+n>input.length)throw Error('Truncated GroupInfo');const b=input.subarray(p,p+n);p+=n;return b;}
    function u16(){const b=take(2);return b[0]*256+b[1];}
    function vector(){
      const first=take(1)[0],prefix=first>>>6;
      if(prefix===3)throw Error('Invalid MLS vector length');
      let n=first&63;for(const b of take((1<<prefix)-1))n=n*256+b;
      if((prefix===1&&n<64)||(prefix===2&&n<16384))throw Error('Non-canonical MLS vector length');
      return take(n);
    }
    if(u16()!==1||u16()!==4||u16()!==1||u16()!==0x004d)throw Error('Unsupported GroupInfo version or ciphersuite');
    const groupId=vector();
    if(groupId.length!==16)throw Error('Invalid group ID size');
    const epoch=take(8),zeroEpoch=epoch.every(b=>b===0);
    if(binding!==null){
      if(!(binding.groupId instanceof Uint8Array)||binding.groupId.length!==16||!groupId.every((b,i)=>b===binding.groupId[i]))throw Error('GroupInfo belongs to another room');
      if(!Number.isSafeInteger(binding.epoch)||binding.epoch<0)throw Error('Invalid expected epoch');
      let actual=0n;for(const b of epoch)actual=actual*256n+BigInt(b);
      if(actual!==BigInt(binding.epoch))throw Error('GroupInfo epoch mismatch');
    }
    if(vector().length!==32||vector().length!==(zeroEpoch?0:32))throw Error('Invalid group context hash size');
    vector(); // GroupContext extensions
    vector(); // GroupInfo extensions, including tree and external key
    if(vector().length!==32)throw Error('Invalid confirmation tag');
    const end=p;
    take(4); // member-specific signer leaf index
    if(vector().length!==64||p!==input.length)throw Error('Invalid Ed25519 signature envelope');
    const result=new Uint8Array(domain.length+end);result.set(domain);result.set(input.subarray(0,end),domain.length);return result;
  }
  return Object.freeze({consensusBytes});
});
