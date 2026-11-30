'use strict';
// Pilot protocol marker. No in-place migration from the legacy GroupInfo hash format.
const fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const MARKER=0x4b5a0501;
function guard(file){
 file=path.resolve(file);
 fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
 // Refuse symlinks and non-regular files rather than creating a different database.
 if(fs.existsSync(file)||fs.lstatSync(file,{throwIfNoEntry:false})){
  if(!fs.lstatSync(file).isFile())throw Error('Pilot database must be a regular file');
 }else{
  for(const suffix of ['-wal','-shm','-journal'])if(fs.lstatSync(file+suffix,{throwIfNoEntry:false}))throw Error('Orphan database sidecar');
  const fd=fs.openSync(file,'wx',0o600);fs.closeSync(fd);
 }
 const db=new DatabaseSync(file);
 try{
  db.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');
  try{
   const version=db.prepare('PRAGMA user_version').get().user_version;
   if(version!==MARKER){
    const existing=db.prepare("SELECT name FROM sqlite_schema LIMIT 1").get();
    if(version!==0||existing)throw Error('Legacy or unknown pilot database; migration is not supported');
    db.exec('PRAGMA user_version='+MARKER);
   }
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
 }finally{db.close();}
}
module.exports={guard,MARKER};
