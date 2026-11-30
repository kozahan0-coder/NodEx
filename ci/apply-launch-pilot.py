"""Build a fresh-database pilot candidate from the reviewed integration source.
Requires apply-bootstrap.py and apply-mls-state.py first.
Not a migration or a production release approval.
"""
from pathlib import Path
import shutil
root=Path('source/kozzychat-v5.0.0-beta.8')
for src,dst in [
    ('pilot-db-guard.cjs','lib/pilot-db-guard.cjs'),
    ('pilot-db-guard.test.cjs','test/pilot-db-guard.test.cjs'),
    ('pilot-groupinfo-fixture.cjs','scripts/pilot-groupinfo-fixture.cjs')]:
    target=root/dst
    assert not target.exists(), dst
    shutil.copyfile(Path('ci/launch')/src,target)
def replace(rel,old,new,count=1):
    p=root/rel
    s=p.read_text(encoding='utf-8')
    assert s.count(old)==count, 'Unexpected source: '+rel+' '+old
    p.write_text(s.replace(old,new),encoding='utf-8')
replace('server.js',"function createApplication({ config = configFromEnv(), repository = new Repository({ filePath: config.dbFile, auditRetentionHours: config.auditRetentionHours }), logger = createLogger(config.logLevel) } = {}) {", """function openPilotRepository(config) {
  require('./lib/pilot-db-guard.cjs').guard(config.dbFile);
  return new Repository({ filePath: config.dbFile, auditRetentionHours: config.auditRetentionHours });
}
function createApplication({ config = configFromEnv(), repository = openPilotRepository(config), logger = createLogger(config.logLevel) } = {}) {""")
# Native probe must not accept a legacy server; renderer already requires this capability.
replace('desktop/server-directory.cjs','if(v.protocolVersion!==4||','if(v.groupInfoConsensusVersion!==1||v.protocolVersion!==4||')
replace('test/server-directory.test.js','networkPolicyVersion:1,publicLivekitUrl:','networkPolicyVersion:1,groupInfoConsensusVersion:1,publicLivekitUrl:')
replace('test/server-directory.test.js',"{mediaTransportPolicy:'standard'},{mediaActive:false}","{groupInfoConsensusVersion:0},{mediaTransportPolicy:'standard'},{mediaActive:false}")
# Carry forward the previous verified native fixes.
replace('lib/snapshot.js',"const handle=await fsp.open(temp,'r');","const handle=await fsp.open(temp,'r+');")
replace('test/api.test.js',"assert.equal(refreshed.json.result.enrollments.find((entry)=>entry.id===enrollmentId).state,'EXHAUSTED');","assert.equal(refreshed.json.result.enrollments.some((entry)=>entry.id===enrollmentId),false);\n  assert.equal(refreshed.json.result.stats.activeEnrollments,0);")
# Existing API state-machine tests use dummy MLS commit payloads but now use real GroupInfo envelopes.
replace('test/api.test.js',"const { createApplication } = require('../server');","const { createApplication } = require('../server');\nconst {fixture}=require('../scripts/pilot-groupinfo-fixture.cjs');")
replace('test/api.test.js',"const groupInfo=crypto.randomBytes(128).toString('base64url'); const groupInfoHash=crypto.createHash('sha256').update(Buffer.from(groupInfo,'base64url')).digest('base64url');","const {value:groupInfo,hash:groupInfoHash}=await fixture(roomId,0);")
replace('test/api.test.js',"const groupInfo=crypto.randomBytes(128).toString('base64url');\n  const groupInfoHash=crypto.createHash('sha256').update(Buffer.from(groupInfo,'base64url')).digest('base64url');","const {value:groupInfo,hash:groupInfoHash}=await fixture(roomId,0);")
replace('test/api.test.js',"const nextInfo=crypto.randomBytes(128).toString('base64url'), nextHash=crypto.createHash('sha256').update(Buffer.from(nextInfo,'base64url')).digest('base64url');","const {value:nextInfo,hash:nextHash}=await fixture(roomId,1);")
replace('test/api.test.js',"const nextInfo=crypto.randomBytes(128).toString('base64url');\n  const nextHash=crypto.createHash('sha256').update(Buffer.from(nextInfo,'base64url')).digest('base64url');","const {value:nextInfo,hash:nextHash}=await fixture(roomId,1);")
replace('test/api.test.js',"const removeInfo=crypto.randomBytes(128).toString('base64url');\n  const removeInfoHash=crypto.createHash('sha256').update(Buffer.from(removeInfo,'base64url')).digest('base64url');","const {value:removeInfo,hash:removeInfoHash}=await fixture(roomId,2);")
replace('test/hardening.test.js',"const { createApplication } = require('../server');","const { createApplication } = require('../server');\nconst {fixture}=require('../scripts/pilot-groupinfo-fixture.cjs');")
replace('test/hardening.test.js',"const initialInfo = payload(128);","const initialInfo = await fixture(roomId,0);")
replace('test/hardening.test.js',"const nextInfo = payload(128);","const nextInfo = await fixture(roomId,1);")
# The server must not start from an old hash database, including an empty legacy schema.
# Compose uses a named volume; the new protocol marker travels with SQLite backups.

(root/'deploy').mkdir(exist_ok=True)
for filename in ['pilot-prepare.py','build-bootstrap-catalog.cjs','check-pilot.cjs']:
    shutil.copyfile(Path('deploy')/filename,root/'deploy'/filename)
shutil.copyfile('ci/launch/check-pilot.test.cjs',root/'test/check-pilot.test.cjs')
for filename in ['PRODUCT_ACCEPTANCE.md','FREE_PILOT.md','DEPLOYMENT_PILOT_RUNBOOK.md']:
    shutil.copyfile(Path('docs')/filename,root/'docs'/filename)
for shellfile in root.rglob('*.sh'):
    shellfile.chmod(0o755)
