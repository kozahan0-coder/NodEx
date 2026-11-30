'use strict';
// Maps the existing synchronous Repository statement interface to DO SQLite.
// Every cursor is drained synchronously; no cursor crosses an await.
function adapt(storage){
 if(!storage?.sql||typeof storage.transactionSync!=='function')throw Error('SQLite Durable Object required');
 const sql=storage.sql;
 const all=(text,args)=>sql.exec(text,...args).toArray();
 return {
  exec(text){sql.exec(text).toArray();},
  prepare(text){
   return {
    all(...args){return all(text,args);},
    get(...args){return all(text,args)[0];},
    run(...args){const cursor=sql.exec(text,...args);cursor.toArray();return {changes:cursor.rowsWritten};}
   };
  }
 };
}
module.exports={adapt};
