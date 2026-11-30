'use strict';
// Trust anchors are distributed separately from signed operator descriptors
// in the signed application. Never accept an anchor from a descriptor or invite.
const directory=require('./server-directory.cjs');
const {parseConfig}=require('./policy.cjs');
function catalog(raw,anchors,now=Date.now()){
 if(!raw||raw.version!==1||!Array.isArray(raw.entries)||raw.entries.length>8||!anchors||anchors.version!==1||!Array.isArray(anchors.operators)||anchors.operators.length>8)throw Error('Invalid bootstrap catalog');
 const pins=new Map();
 for(const p of anchors.operators){
  const origin=parseConfig(p.origin).origin;
  if(origin!==p.origin||pins.has(origin)||typeof p.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(p.fingerprint))throw Error('Invalid bootstrap trust anchor');
  pins.set(origin,p.fingerprint);
 }
 const seen=new Set(),result=[];
 for(const d of raw.entries){
  const v=directory.parseDescriptor(d,now);
  if(seen.has(v.config.origin)||pins.get(v.config.origin)!==v.fingerprint)throw Error('Untrusted or duplicate bootstrap descriptor');
  seen.add(v.config.origin);result.push({descriptor:v.descriptor,expected:v.fingerprint,name:v.name,origin:v.config.origin});
 }
 return result;
}
// A link is input only. It cannot set a pin or create a manual server profile.
function parseInvite(raw,now=Date.now()){
 if(typeof raw!=='string'||raw.length>4096)throw Error('Invalid invitation');
 const u=new URL(raw);
 const origin=parseConfig(u.origin).origin;
 if(u.protocol!=='https:'||u.username||u.password||u.search||u.pathname!=='/')throw Error('Invalid invitation origin');
 const hash=u.hash;
 if(/^#(?:enroll|quick)=[A-Za-z0-9_-]{43}$/.test(hash))return {origin,hash,kind:hash.startsWith('#quick=')?'quick':'enrollment'};
 const m=/^#invite=([A-Za-z0-9_-]{1,3500})$/.exec(hash);
 if(!m)throw Error('Invalid invitation fragment');
 const bytes=Buffer.from(m[1],'base64url');
 if(bytes.toString('base64url')!==m[1])throw Error('Invalid invitation encoding');
 const v=JSON.parse(bytes.toString('utf8'));
 if(v.version!==4||!/^grp_[A-Za-z0-9_-]{24}$/.test(v.groupId)||!/^inv_[A-Za-z0-9_-]{24}$/.test(v.inviteId)||!/^[-_A-Za-z0-9]{43}$/.test(v.inviteToken)||!Number.isSafeInteger(v.expiresAt)||v.expiresAt<=now)throw Error('Invalid or expired group invitation');
 return {origin,hash,kind:'group'};
}
function prepare(state,entries,invite=null,now=Date.now()){
 let next=directory.normalize(state);
 if(entries.length)next=directory.importBatch(next,entries,now);
 if(invite){
  const p=next.profiles.find(x=>x.origin===invite.origin&&x.descriptor);
  if(!p)throw Error('Invitation server is not trusted');
  return directory.select(next,p.id,now);
 }
 return next;
}

 // Resolve exactly one trusted destination, without probing unrelated servers.
 // Never save, navigate, or include the secret in a network probe here.
async function resolveInvite(state,entries,raw,{confirm,probe,now=Date.now}={}){
 if(typeof confirm!=='function'||typeof probe!=='function')throw Error('Missing connection authorization');
 const at=now(),invite=parseInvite(raw,at);
 let next=directory.normalize(state);
 const offered=entries.find(e=>e.origin===invite.origin);
 let stored=next.profiles.find(p=>p.origin===invite.origin);
 if(offered){
  if(stored?.fingerprint && stored.fingerprint!==offered.expected)throw Error('Operator key conflict');
  // A newer, already trusted descriptor must not be downgraded by a bundled catalog.
  if(!stored?.descriptor||offered.descriptor.issuedAt>stored.descriptor.issuedAt){
   next=directory.importDescriptor(next,offered.descriptor,offered.expected,at);
   stored=next.profiles.find(p=>p.origin===invite.origin);
  }
 }
 if(!stored?.descriptor)throw Error('Invitation server is not trusted');
 const selected=directory.select(next,stored.id,at);
 if(!await confirm({name:selected.profile.name,origin:selected.config.origin,kind:invite.kind}))return null;
 // Revalidate expiry after the human confirmation and before making a request.
 parseInvite(raw,now());
 const checked=directory.select(selected.state,stored.id,now());
 if(await probe(checked.config)!==true)throw Error('Invitation server unreachable or incompatible');
 // No fallback or retry against another destination.
 parseInvite(raw,now());
 directory.select(checked.state,stored.id,now());
 return {...checked,launchHash:invite.hash};
}
module.exports={catalog,parseInvite,prepare,resolveInvite};
