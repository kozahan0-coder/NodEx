"""Experimental MLS consensus repair, only for fresh disposable integration DBs.
Do not apply to production builds or migrate older hashes without protocol review.
"""
from pathlib import Path
import shutil
root=Path('source/kozzychat-v5.0.0-beta.8')
shutil.copyfile('ci/experimental/group-info-state.js', root/'public/group-info-state.js')
def replace(rel,old,new,count=1):
    p=root/rel
    s=p.read_text(encoding='utf-8')
    assert s.count(old)==count, 'Unexpected source: '+rel+' '+old
    p.write_text(s.replace(old,new),encoding='utf-8')
replace('server.js',"const APP_VERSION", "const {consensusBytes}=require('./public/group-info-state.js');\nconst APP_VERSION")
replace('server.js','const groupInfoHash = sha256Base64url(groupInfoBytes);','const groupInfoHash = sha256Base64url(consensusBytes(groupInfoBytes, {groupId:crypto.createHash("sha256").update("kozzychat-v4-room:"+body.roomId).digest().subarray(0,16),epoch:0}));')
replace('server.js',"const hash = sha256Base64url(bytes); if (body.groupInfoHash", 'const hash = sha256Base64url(consensusBytes(bytes, {groupId:crypto.createHash("sha256").update("kozzychat-v4-room:"+body.roomId).digest().subarray(0,16),epoch:Number(body.epoch)})); if (body.groupInfoHash')
replace('server.js','    networkPolicyVersion: 1,','    networkPolicyVersion: 1,\n    groupInfoConsensusVersion: 1,')
replace('desktop/policy.cjs',"'/app.js':'app.js',","'/app.js':'app.js','/group-info-state.js':'group-info-state.js',")
replace('public/crypto-worker.js',"import '/profile-scope.js';","import '/profile-scope.js';\nimport '/group-info-state.js';")
replace('public/crypto-worker.js',"    case 'hash.sha256':", "    case 'hash.groupInfoConsensus': return hashBase64url(globalThis.KozzyGroupInfoState.consensusBytes(base64urlToBytes(params.value)));\n    case 'hash.sha256':")
replace('public/app.js',"async function hashPayload(payload)", "async function hashGroupInfo(payload) { return rpc('hash.groupInfoConsensus', {value:payload}); }\nasync function hashPayload(payload)")
for expr,count in [('exported.groupInfoBytes',3),('merged.groupInfoBytes',2),('result.groupInfoBytes',2),('groupInfo',1),('mls.groupInfoBytes',1)]:
    replace('public/app.js','hashPayload('+expr+')','hashGroupInfo('+expr+')',count)
replace('public/app.js','state.capabilities.metadataPolicyVersion !== 1)', 'state.capabilities.metadataPolicyVersion !== 1 || state.capabilities.groupInfoConsensusVersion !== 1)')
# Ensure the exact incompatibility that blocked the real two-client test is covered
# using independently signed GroupInfo objects from the real bundled WASM engine.
replace('test/mls.test.js',"  assert.equal(processedCommit.epoch, 1);", """  assert.equal(processedCommit.epoch, 1);
  const {consensusBytes}=require('../public/group-info-state.js');
  const a=Buffer.from(module.exportGroupInfo(groupId, aliceCred.signingPrivateKey, aliceCred.signingPublicKey, aliceCred.credentialBytes).groupInfoBytes);
  const b=Buffer.from(merged.groupInfoBytes);
  assert.notDeepEqual(a,b);
  assert.deepEqual(consensusBytes(a),consensusBytes(b));
  assert.notDeepEqual(consensusBytes(Buffer.from(created.groupInfoBytes)),consensusBytes(a));
  const changed=Buffer.from(b); changed[changed.length-71]^=1;
  assert.notDeepEqual(consensusBytes(changed),consensusBytes(b));
  for(const bad of [b.subarray(0,-1),Buffer.concat([b,Buffer.from([0])]),Buffer.alloc(128)])assert.throws(()=>consensusBytes(bad));""")
