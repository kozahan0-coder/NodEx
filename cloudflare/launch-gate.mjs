// Offline publication gate. This tool MUST NOT deploy anything.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
export function inspectLaunch({config,evidence}){
 const checks=[];
 const check=(name,ok)=>checks.push({name,pass:ok===true});
 check('worker disabled by default',config.vars?.STAGING_ENABLED==='0'&&config.workers_dev===false&&config.preview_urls===false&&!(config.routes?.length));
 check('SQLite Durable Object migration',config.durable_objects?.bindings?.some(b=>b.name==='STATE'&&b.class_name==='KozzyState')&&config.migrations?.some(m=>m.new_sqlite_classes?.includes('KozzyState')));
 check('no fixture diagnostics or credentials in config',!Object.keys(config.vars||{}).some(k=>/TOKEN|SECRET|ACCESS_CODE|FIXTURE|API_KEY/.test(k)));
 // Evidence comes from an operator reviewed release record, not flags that are
 // automatically set by local tests. Missing or unknown records never pass.
 const required=['realCloudflareSfuTurn','relaySelectedPairs','e2eeSenderAuthenticity','revocationAndDurableCleanup','providerBillingLimit','accountWideUsage','independentSecurityReview','windowsNativeInstaller','ubuntuNativeInstaller','crossNetworkMedia','physicalScreenAndSystemAudio','signedOperatorCatalog'];
 for(const name of required){
  const e=evidence?.[name];
  check(name,e?.verified===true&&typeof e.reference==='string'&&e.reference.trim().length>=12&&typeof e.reviewedBy==='string'&&e.reviewedBy.trim().length>=3);
 }
 return {mode:'offline-readiness-only',checks,ready:checks.every(c=>c.pass),deploymentPerformed:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const result=inspectLaunch({config:JSON.parse(readFileSync(new URL('./wrangler.local.jsonc',import.meta.url),'utf8')),evidence:JSON.parse(readFileSync(new URL('./release-evidence.json',import.meta.url),'utf8'))});
  console.log(JSON.stringify(result,null,2));process.exitCode=result.ready?0:2;
 }catch{console.error('Launch readiness data unavailable or invalid');process.exitCode=2;}
}
