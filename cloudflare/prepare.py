"""Assemble a Cloudflare-only private messaging prototype from reviewed source.
No deployment, no existing database migration, and no media permission.
"""
from pathlib import Path
import shutil
root=Path('source/kozzychat-v5.0.0-beta.8')
out=Path('cloudflare/generated')
assert not out.exists()
(out/'lib').mkdir(parents=True)
for name in ('canonical-json.js','security.js','protocol.js','metadata.js'):
    shutil.copyfile(root/'lib'/name,out/'lib'/name)
shutil.copyfile(root/'public/group-info-state.js',out/'lib/group-info-state.js')
# Real and fixture command namespaces remain separately authorized.
protocol=(out/'lib/protocol.js').read_text(encoding='utf8')
anchor='const ACTIONS = Object.freeze({'
assert protocol.count(anchor)==1
actions=['open','renew','publish','ready','list','subscribe','answer','close']
protocol=protocol.replace(anchor,anchor+'\n'+''.join("  MEDIA_FIXTURE_"+a.upper()+": 'media.fixture."+a+"',\n" for a in actions)+''.join("  MEDIA_REALTIME_"+a.upper()+": 'media.realtime."+a+"',\n" for a in actions))
(out/'lib/protocol.js').write_text(protocol,encoding='utf8')
repo=(root/'lib/repository.js').read_text(encoding='utf8')
def replace(s,a,b):
    assert s.count(a)==1, a
    return s.replace(a,b)
security=(out/'lib/security.js').read_text(encoding='utf8')
a=security.index('function verifyCommandSignature(')
b=security.index('\nfunction randomOpaqueId(',a)
security=security[:a]+"""async function verifyCommandSignature(command, publicJwk) {
  // WebCrypto ECDSA uses the same 64-byte IEEE P1363 representation.
  // Reject malformed/unverifiable keys, never relax signature validation.
  try {
    const signature=base64urlToBuffer(command.signature);
    if(signature.length!==64)return false;
    const key=await globalThis.crypto.subtle.importKey('jwk',canonicalJwk(publicJwk),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
    return await globalThis.crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,signature,Buffer.from(canonicalize(commandPayload(command)),'utf8'));
  } catch {return false;}
}
"""+security[b:]
(out/'lib/security.js').write_text(security,encoding='utf8')
repo=replace(repo,"const fs = require('node:fs');\nconst path = require('node:path');\nconst { DatabaseSync } = require('node:sqlite');\n","")
repo=replace(repo,"constructor({ filePath, auditRetentionHours = 24 })","constructor({ storage, auditRetentionHours = 24 })")
a=repo.index('    fs.mkdirSync(');b=repo.index('    this.migrate();',a)
repo=repo[:a]+"    this.storage=storage;\n    this.db=require('../../sqlite-adapter.cjs').adapt(storage);\n"+repo[b:]
# No in-place migration: initial DO database is exclusively ours, and transactionSync
# supplies rollback, rather than trying to execute forbidden BEGIN/COMMIT SQL.
a=repo.index('  transaction(fn) {');b=repo.index('\n  audit(',a)
repo=repo[:a]+"  transaction(fn) { return this.storage.transactionSync(fn); }\n"+repo[b:]
repo=replace(repo,'  close() { this.db.close(); }','  close() {}')
(out/'lib/repository.js').write_text(repo,encoding='utf8')
s=(root/'server.js').read_text(encoding='utf8')
def between(a,b):
    return s[s.index(a):s.index(b,s.index(a))]
imports=between('const {\n  ACTIONS,','const { mediaTransportPolicy')
imports=imports.replace("require('./lib/repository')","require('./lib/repository.js')")
helpers=between('function assertString(', 'function createRateLimiter(')
helpers=helpers[:helpers.index('function livekitConnectSource(')]+helpers[helpers.index('function secureStringEqual('):]
core=between('  function validateTime(', "  app.post('/api/v4/commands'")
core=replace(core,'async function dispatch(command, now)','function dispatch(command, now)')
def span_replace(start,end,replacement):
    global core
    a=core.index(start);b=core.index(end,a)
    core=core[:a]+replacement+core[b:]
span_replace('      case ACTIONS.DEVICE_REVOKE:', '      case ACTIONS.DEVICE_ADMIN_SET:', """      case ACTIONS.DEVICE_REVOKE: {
        const result = repository.revokeDevice({targetDeviceId:assertId(body.targetDeviceId,'dev','Hedef cihaz'),actorDeviceId:command.deviceId,now});
        return {...result,mediaEvictions:[]};
      }
""")
span_replace('      case ACTIONS.ROOM_STATUS:', '      case ACTIONS.ROOM_JOIN_REQUEST:', """      case ACTIONS.ROOM_STATUS: return repository.roomStatus(assertId(body.roomId,'room','Oda kimliği'),command.deviceId);
""")
core=replace(core,'        notifyRoom(body.roomId);\n','')
span_replace('        const observedVersion = roomVersions.get(roomId)', '      case ACTIONS.ROOM_COMMIT_CANDIDATE:', """        // Prototype only: no long polling yet. Hibernating notification channel is a separate gate.
        return repository.readRoomEvents({roomId,deviceId:command.deviceId,afterSequence,limit});
      }
""")
assert core.count('        await retirePreviousMediaRoom(result);\n')==2
core=core.replace('        await retirePreviousMediaRoom(result);\n','')
span_replace('      case ACTIONS.ROOM_LIVEKIT_TOKEN:', '      default:', """      case ACTIONS.ROOM_LIVEKIT_TOKEN: throw new StateError('Cloudflare medya henüz doğrulanmadı.');
      case ACTIONS.ROOM_CLOSE: return repository.closeRoom({roomId:assertId(body.roomId,'room','Oda kimliği'),actorDeviceId:command.deviceId,now});
""")
assert 'await ' not in core and 'roomService' not in core
core=replace(core,'function authenticate(command, now)','async function authenticate(command, now)')
assert core.count('!verifyCommandSignature(')==2
core=core.replace('!verifyCommandSignature(','!await verifyCommandSignature(')
prefix="'use strict';\nconst crypto=require('node:crypto');\n"+imports+"const {opaqueLabel}=require('./lib/metadata');\nconst {consensusBytes}=require('./lib/group-info-state.js');\n"+helpers
suffix="""
  return async function execute(command, now=Date.now()){
    try{
      await authenticate(command,now);
      // Recheck authorization and timestamp after asynchronous crypto, before synchronous dispatch.
      now=Date.now(); validateTime(command,now);
      const current=repository.getDevice(command.deviceId);
      if(current?.revokedAt || (command.action!==ACTIONS.DEVICE_REGISTER&&!current))throw new AuthorizationError('Cihaz kayıtlı değil veya iptal edilmiş.');
      repository.claimNonce(command.deviceId,command.requestId,command.issuedAt,now,MAX_CLOCK_SKEW_MS+60000);
      if(command.action.startsWith('media.fixture.')||command.action.startsWith('media.realtime.')){
        const controller=command.action.startsWith('media.fixture.')?config.fixtureMedia:config.realtimeMedia;
        if(!controller)throw new AuthorizationError('Media unavailable.');
        const result=await controller.dispatch(command.deviceId,command.action,command.body);
        return {status:200,body:{ok:true,result}};
      }
      const result=dispatch(command,now);
      // Chat mutations must remain committed even if provider cleanup fails.
      for(const controller of [config.fixtureMedia,config.realtimeMedia])if(controller)try{await controller.sweep();}catch{}
      return {status:200,body:{ok:true,result}};
    }catch(error){
      const [status,code]=errorResponse(error);
      if(config.localFixtureDiagnostics) console.error('fixture-command',error.name,String(error.message).slice(0,240));
      // Do not leak SQL text, stack traces, payloads or identity metadata.
      return {status,body:{ok:false,code,error:'Komut reddedildi.'}};
    }
  };
}
module.exports={makeCommands,Repository};
"""
(out/'commands.cjs').write_text(prefix+'function makeCommands(repository,config){\n'+core+suffix,encoding='utf8')
