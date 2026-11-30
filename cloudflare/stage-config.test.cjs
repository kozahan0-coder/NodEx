'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const c=require('./stage-config.cjs'),sample={version:1,origin:'https://kozzychat-private-stage.example.workers.dev',stageToken:'a'.repeat(48)};
test('strict connection root and token',()=>{
 assert.deepEqual(c.parse(sample),sample);
 for(const origin of ['http://a.b.workers.dev','https://a.b.workers.dev/','https://a.b.workers.dev/path','https://x@y.z.workers.dev','https://a.b.workers.dev.evil.test','https://a.b.workers.dev:8080','https://127.0.0.1','https://a.b.workers.dev?x=1'])assert.throws(()=>c.parse({...sample,origin}));
 assert.throws(()=>c.parse({...sample,stageToken:'short'}));assert.throws(()=>c.parse({...sample,mediaActive:true}));
});
test('persistence requires OS vault, no plaintext fallback (test double only)',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'kozzy-config-')),file=path.join(root,'secret.enc');
 const safe={isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=> 'gnome_libsecret',encryptString:s=>Buffer.from(s).map(x=>x^0x55),decryptString:b=>b.map(x=>x^0x55).toString()};
 try{assert.equal(c.load(file,safe),null);c.save(file,safe,sample);assert.deepEqual(c.load(file,safe),sample);assert.ok(!fs.readFileSync(file).includes(Buffer.from(sample.stageToken)));assert.throws(()=>c.load(file,{isEncryptionAvailable:()=>false}));assert.throws(()=>c.requireVault({isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=> 'basic_text'},'linux'));}finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('existing local token file connects only to the operator-approved origin',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'kozzy-token-')),file=path.join(root,'token.txt');
 try{fs.writeFileSync(file,sample.stageToken+'\n');assert.deepEqual(c.readInvite(file),{version:1,origin:'https://kozzychat.kozahan0.workers.dev',stageToken:sample.stageToken});fs.writeFileSync(file,'invalid');assert.throws(()=>c.readInvite(file));}finally{fs.rmSync(root,{recursive:true,force:true});}
});
