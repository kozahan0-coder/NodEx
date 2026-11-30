'use strict';
// Operator-run external readiness check. No credentials, enrollment, invite, or media token.
const path=require('node:path');
const {readJson,parseDescriptor,probe}=require('../desktop/server-directory.cjs');
const {bounded}=require('../desktop/transport.cjs');
async function check(file,expected,{fetcher=globalThis.fetch,now=Date.now()}={}){
 if(process.env.NODE_TLS_REJECT_UNAUTHORIZED==='0')throw Error('TLS validation must be enabled');
 const v=parseDescriptor(readJson(file),now);
 if(typeof expected!=='string'||!/^[a-f0-9]{64}$/.test(expected)||expected!==v.fingerprint)throw Error('Independently verified operator fingerprint required');
 await probe(v.config,fetcher);
 const res=await fetcher(v.config.origin+'/readyz',{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(10000),headers:{accept:'application/json'}});
 if(!res.ok||!/^application\/json(?:\s*;|$)/i.test(res.headers.get('content-type')||''))throw Error('Invalid readiness response');
 const r=JSON.parse((await bounded(res.body,65536)).toString('utf8'));
 if(r.ok!==true||r.checks?.database!==true||r.checks?.livekit!==true||r.checks?.accessGate!==true)throw Error('Readiness checks failed');
 return {ok:true,origin:v.config.origin,operatorFingerprint:v.fingerprint,checks:['descriptor','fingerprint','https-capabilities','pilot-protocol','database','livekit','access-gate'],limitations:['No actual TURN media or independent security review; operator must verify external traffic and TLS from a separate network.']};
}
if(require.main===module){
 const [file,pin]=process.argv.slice(2);
 if(!file||!pin||process.argv.length!==4){console.error('Usage: node deploy/check-pilot.cjs DESCRIPTOR.json INDEPENDENT_SHA256');process.exitCode=1;}
 else check(path.resolve(file),pin).then(r=>console.log(JSON.stringify(r,null,2))).catch(()=>{console.error('Pilot verification failed; no trust catalog was modified.');process.exitCode=1;});
}
module.exports={check};
