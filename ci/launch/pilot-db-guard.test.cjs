'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{DatabaseSync}=require('node:sqlite');
const {guard,MARKER}=require('../lib/pilot-db-guard.cjs');
function tmp(fn){const d=fs.mkdtempSync(path.join(os.tmpdir(),'kozzy-pilot-db-'));try{fn(path.join(d,'db.sqlite'))}finally{fs.rmSync(d,{recursive:true,force:true})}}
test('fresh pilot database receives version marker and restarts without losing records',()=>tmp(f=>{
 guard(f);let db=new DatabaseSync(f);db.exec('CREATE TABLE probe(n INTEGER); INSERT INTO probe VALUES(7)');db.close();
 guard(f);db=new DatabaseSync(f);try{assert.equal(db.prepare('PRAGMA user_version').get().user_version,MARKER);assert.equal(db.prepare('SELECT n FROM probe').get().n,7)}finally{db.close()}
}));
test('legacy populated or empty-schema DB is rejected byte-for-byte unchanged',()=>tmp(f=>{
 let db=new DatabaseSync(f);db.exec('CREATE TABLE rooms(id TEXT); INSERT INTO rooms VALUES("legacy")'.replace('"legacy"',"'legacy'"));db.close();
 const before=fs.readFileSync(f);assert.throws(()=>guard(f),/Legacy or unknown/);assert.deepEqual(fs.readFileSync(f),before);
 db=new DatabaseSync(f);db.exec('DELETE FROM rooms');db.close();assert.throws(()=>guard(f),/Legacy or unknown/);
}));
test('unknown marker and orphan WAL are rejected',()=>tmp(f=>{
 let db=new DatabaseSync(f);db.exec('PRAGMA user_version=123');db.close();assert.throws(()=>guard(f),/Legacy or unknown/);
 fs.unlinkSync(f);fs.writeFileSync(f+'-wal','unrelated');assert.throws(()=>guard(f),/Orphan/);assert.ok(!fs.existsSync(f));
}));
