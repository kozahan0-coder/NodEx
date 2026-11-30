'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createLookup}=require('./worker-dns.cjs');
const host='kozzychat.kozahan0.workers.dev',err=Object.assign(Error('dns'),{code:'ENOTFOUND'});
const query=(lookup,name=host,options={all:true})=>new Promise((resolve,reject)=>lookup(name,options,(e,a,f)=>e?reject(e):resolve({a,f})));
const reply=ip=>({Status:0,Question:[{name:host+'.',type:1}],Answer:[{name:host+'.',type:1,TTL:30,data:ip}]});
test('OS lookup first; encrypted DNS fallback scoped to exact worker, cached only within TTL',async()=>{
 let n=0,t=0,ok=false;
 const lookup=createLookup(host,{system:(h,o,cb)=>ok?cb(null,[{address:'1.2.3.4',family:4}]):cb(err),resolve:async h=>{assert.equal(h,host);n++;return reply('172.67.222.240');},now:()=>t});
 assert.deepEqual((await query(lookup)).a,[{address:'172.67.222.240',family:4}]);await query(lookup);assert.equal(n,1);
 t=31000;await query(lookup);assert.equal(n,2);
 await assert.rejects(query(lookup,'other.example'));assert.equal(n,2);
 ok=true;assert.deepEqual((await query(lookup)).a,[{address:'1.2.3.4',family:4}]);assert.equal(n,2);
});
test('reject wrong question, private addresses and unsupported family',async()=>{
 for(const r of [reply('127.0.0.1'),reply('192.168.1.2'),{...reply('172.67.222.240'),Question:[{name:'other.example.',type:1}]}]){
  const l=createLookup(host,{system:(_h,_o,cb)=>cb(err),resolve:async()=>r});
  await assert.rejects(query(l));await assert.rejects(query(l,host,{family:6}));
 }
});
