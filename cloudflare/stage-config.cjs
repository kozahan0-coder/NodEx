'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
function parse(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!=='origin,stageToken,version'||v.version!==1)throw Error('Invalid connection');
 const u=new URL(v.origin);
 if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash||u.origin!==v.origin||!/^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.workers\.dev$/.test(u.hostname)||u.port||typeof v.stageToken!=='string'||! /^[A-Za-z0-9_-]{32,128}$/.test(v.stageToken))throw Error('Invalid origin or credential');
 return Object.freeze({version:1,origin:u.origin,stageToken:v.stageToken});
}
function requireVault(s,platform=process.platform){
 if(!s.isEncryptionAvailable()||(platform==='linux'&&!['gnome_libsecret','kwallet','kwallet5','kwallet6'].includes(s.getSelectedStorageBackend?.())))throw Error('OS vault required');
}
function read(file,limit=16384){const st=fs.lstatSync(file);if(!st.isFile()||st.size>limit)throw Error('Invalid connection file');const b=fs.readFileSync(file);if(b.length>limit)throw Error('Invalid connection file');return b;}
function readInvite(file){const raw=read(file,4096).toString('utf8').trim();if(/^[A-Za-z0-9_-]{32,128}$/.test(raw))return parse({version:1,origin:'https://kozzychat.kozahan0.workers.dev',stageToken:raw});return parse(JSON.parse(raw));}
function load(file,s){requireVault(s);if(!fs.existsSync(file))return null;return parse(JSON.parse(s.decryptString(read(file))));}
function save(file,s,v){
 requireVault(s);const data=s.encryptString(JSON.stringify(parse(v)));
 fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
 const tmp=path.join(path.dirname(file),crypto.randomUUID()+'.tmp');
 try{fs.writeFileSync(tmp,data,{flag:'wx',mode:0o600});fs.renameSync(tmp,file);}finally{try{fs.unlinkSync(tmp);}catch{}}
}
module.exports={parse,readInvite,load,save,requireVault};
