'use strict';
// Operator/release tooling only. No network access and no private key input.
// Each fingerprint must have been verified through an independent channel.
const fs=require('node:fs');
const path=require('node:path');
function build(source,inventory,out,now=Date.now()){
 const dir=require(path.resolve(source,'desktop/server-directory.cjs'));
 const inv=dir.readJson(inventory);
 if(!inv||inv.version!==1||!Array.isArray(inv.operators)||inv.operators.length<1||inv.operators.length>8)throw Error('Provide 1–8 independently verified operators');
 const anchors={version:1,operators:[]},catalog={version:1,entries:[]},seen=new Set();
 for(const op of inv.operators){
  if(!op||typeof op.file!=='string'||typeof op.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(op.fingerprint))throw Error('Explicit independent fingerprint required');
  const v=dir.parseDescriptor(dir.readJson(path.resolve(path.dirname(inventory),op.file)),now);
  if(v.fingerprint!==op.fingerprint||seen.has(v.config.origin))throw Error('Fingerprint mismatch or duplicate operator');
  seen.add(v.config.origin);
  anchors.operators.push({origin:v.config.origin,fingerprint:op.fingerprint});
  catalog.entries.push(v.descriptor);
 }
 const root=path.resolve(out);
 // Publish a new pair atomically. Never overwrite a signed release or trust anchors.
 if(fs.existsSync(root))throw Error('Output directory already exists');
 const temp=fs.mkdtempSync(path.join(path.dirname(root),'.kozzy-catalog-'));
 try{
  for(const [name,data] of [['bootstrap-anchors.json',anchors],['bootstrap-catalog.json',catalog]]){
   fs.writeFileSync(path.join(temp,name),JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600});
  }
  fs.renameSync(temp,root);
 }finally{fs.rmSync(temp,{recursive:true,force:true});}
 return {operators:seen.size,output:root};
}
if(require.main===module){
 try{
  if(process.argv.length!==5)throw Error('Usage: node build-bootstrap-catalog.cjs SOURCE INVENTORY_JSON NEW_OUTPUT_DIR');
  const r=build(...process.argv.slice(2));console.log('Verified '+r.operators+' operator descriptors; wrote new catalog pair. No network requests.');
 }catch(e){console.error('Catalog not created:',e.message);process.exitCode=1;}
}
module.exports={build};
