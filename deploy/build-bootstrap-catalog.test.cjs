'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {build}=require('./build-bootstrap-catalog.cjs');
const source=path.resolve(process.env.KOZZY_TEST_SOURCE||'source/kozzychat-v5.0.0-beta.8');
const d=require(path.join(source,'desktop/server-directory.cjs'));
const now=Date.now();
test('catalog build requires separately supplied trust and never writes private keys',()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kozzy-catalog-'));
 try{
  const keys=crypto.generateKeyPairSync('ed25519');
  const descriptor=d.createDescriptor({name:'CI fixture only',origin:'https://fixture.example',issuedAt:now},keys.privateKey);
  const fingerprint=d.parseDescriptor(descriptor,now).fingerprint;
  fs.writeFileSync(path.join(tmp,'operator.json'),JSON.stringify(descriptor));
  const file=path.join(tmp,'inventory.json'),out=path.join(tmp,'out');
  const write=operators=>fs.writeFileSync(file,JSON.stringify({version:1,operators}));
  const entry={file:'operator.json',fingerprint};
  for(const operators of [[],[{file:entry.file}],[{...entry,fingerprint:'0'.repeat(64)}],[entry,entry]]){
   write(operators);assert.throws(()=>build(source,file,out,now));assert.ok(!fs.existsSync(out));
  }
  write([entry]);assert.throws(()=>build(source,file,out,descriptor.expiresAt));assert.ok(!fs.existsSync(out));
  assert.equal(build(source,file,out,now).operators,1);
  const anchors=JSON.parse(fs.readFileSync(path.join(out,'bootstrap-anchors.json'),'utf8'));
  assert.deepEqual(anchors.operators,[{origin:descriptor.origin,fingerprint}]);
  const catalog=JSON.parse(fs.readFileSync(path.join(out,'bootstrap-catalog.json'),'utf8'));
  assert.deepEqual(catalog.entries,[descriptor]);assert.doesNotMatch(JSON.stringify(catalog),/PRIVATE KEY/);
  assert.throws(()=>build(source,file,out,now),/already exists/);
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
