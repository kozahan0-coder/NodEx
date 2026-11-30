'use strict';
// Scope DNS recovery to the operator's exact previously approved workers.dev
// origin. Only the DNS hostname is sent to Google; never headers or chat data.
// No TLS override, static Worker IP or application-level POST retry.
const https=require('node:https'),dns=require('node:dns'),net=require('node:net');
const {Readable}=require('node:stream');
const KNOWN='kozzychat.kozahan0.workers.dev';
function publicV4(a){
 if(net.isIP(a)!==4)return false;
 const [x,y]=a.split('.').map(Number);
 return x>0&&x<224&&x!==10&&x!==127&&!(x===169&&y===254)&&!(x===172&&y>=16&&y<=31)&&!(x===192&&y===168)&&!(x===100&&y>=64&&y<=127)&&!(x===198&&(y===18||y===19));
}
async function googleResolve(host){
 if(host!==KNOWN)throw Error('DNS recovery not authorized');
 return new Promise((resolve,reject)=>{
  const q=https.request({hostname:'dns.google',servername:'dns.google',port:443,path:'/resolve?name='+encodeURIComponent(host)+'&type=A',method:'GET',lookup:(_h,o,cb)=>o?.all?cb(null,[{address:'8.8.8.8',family:4}]):cb(null,'8.8.8.8',4),family:4,agent:false,headers:{accept:'application/dns-json'},signal:AbortSignal.timeout(5000),rejectUnauthorized:true},res=>{
   let size=0,chunks=[];res.on('data',c=>{size+=c.length;if(size>16384)res.destroy(Error('DNS response too large'));else chunks.push(c);});res.on('error',reject);
   res.on('end',()=>{try{if(res.statusCode!==200)throw Error('DNS unavailable');resolve(JSON.parse(Buffer.concat(chunks)));}catch(e){reject(e);}});
  });q.on('error',reject);q.end();
 });
}
function createLookup(host,{system=dns.lookup,resolve=googleResolve,now=Date.now}={}){
 let cache=null,pending=null;
 async function fallback(){
  if(cache&&cache.until>now())return cache.addresses;
  if(!pending)pending=(async()=>{
   const v=await resolve(host);if(v?.Status!==0||v.Question?.length!==1||v.Question[0].name?.toLowerCase()!==host+'.'||v.Question[0].type!==1||!Array.isArray(v.Answer))throw Error('DNS recovery rejected');
   const a=v.Answer.filter(r=>r.name?.toLowerCase()===host+'.'&&r.type===1&&publicV4(r.data)&&Number.isInteger(r.TTL)&&r.TTL>0);
   if(!a.length)throw Error('No valid DNS record');
   const addresses=[...new Set(a.map(r=>r.data))];cache={addresses,until:now()+Math.min(300,...a.map(r=>r.TTL))*1000};return addresses;
  })().finally(()=>pending=null);
  return pending;
 }
 return (name,options,callback)=>{
  if(name!==host||host!==KNOWN)return system(name,options,callback);
  system(name,options,(err,address,family)=>{
   if(!err)return callback(null,address,family);
   if(!['ENOTFOUND','EAI_AGAIN','EAI_FAIL'].includes(err.code)||options?.family===6)return callback(err);
   fallback().then(a=>options?.all?callback(null,a.map(address=>({address,family:4}))):callback(null,a[0],4),()=>callback(err));
  });
 };
}
function createWorkerFetcher(origin){
 const host=new URL(origin).hostname;
 if(host!==KNOWN)return globalThis.fetch;
 const lookup=createLookup(host);
 return async(url,init)=>{
  const u=new URL(url);
  if(u.origin!==origin||!['/api/v4/capabilities','/api/v4/commands'].includes(u.pathname)||u.search||u.hash||u.username||u.password||!['GET','POST'].includes(init.method)||init.redirect!=='error')throw Error('Invalid worker request');
  return new Promise((resolve,reject)=>{
   const req=https.request(u,{method:init.method,headers:{...init.headers,'accept-encoding':'identity'},lookup,agent:false,rejectUnauthorized:true,signal:init.signal},res=>{
    if(res.statusCode>=300&&res.statusCode<400){res.destroy();reject(Error('Redirect denied'));return;}
    if(res.headers['content-encoding']&&res.headers['content-encoding']!=='identity'){res.destroy();reject(Error('Unexpected compression'));return;}
    const headers=new Headers();for(const [k,v] of Object.entries(res.headers))if(typeof v==='string')headers.set(k,v);
    try{resolve(new Response([204,205,304].includes(res.statusCode)?null:Readable.toWeb(res),{status:res.statusCode,headers}));}catch(e){res.destroy();reject(e);}
   });req.on('error',reject);req.end(init.body);
  });
 };
}
module.exports={createLookup,createWorkerFetcher};
