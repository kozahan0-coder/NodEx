import test from 'node:test';import assert from 'node:assert/strict';import {inspectLaunch} from './launch-gate.mjs';
import {readFileSync} from 'node:fs';
const config=JSON.parse(readFileSync(new URL('./wrangler.jsonc',import.meta.url)));
test('offline launch gate refuses unverified release and never performs deployment',()=>{
 const r=inspectLaunch({config,evidence:{}});assert.equal(r.ready,false);assert.equal(r.deploymentPerformed,false);
 assert.ok(r.checks.find(c=>c.name==='worker disabled by default').pass);
 assert.ok(!r.checks.find(c=>c.name==='realCloudflareSfuTurn').pass);
});
test('boolean claims and unsafe config do not pass',()=>{
 const r=inspectLaunch({config:{...config,workers_dev:true,vars:{STAGING_ENABLED:'1',STAGING_TOKEN:'not-a-real-token'}},evidence:{realCloudflareSfuTurn:{verified:true}}});
 assert.equal(r.ready,false);assert.ok(!r.checks.find(c=>c.name==='worker disabled by default').pass);
 assert.ok(!r.checks.find(c=>c.name==='no fixture diagnostics or credentials in config').pass);
 assert.ok(!r.checks.find(c=>c.name==='realCloudflareSfuTurn').pass);
});
