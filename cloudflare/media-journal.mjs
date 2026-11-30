// Durable intent journal. Never assumes a timed-out provider mutation failed.
// Fixture only until real SFU reconciliation and account cost controls exist.
export function createMediaJournal(storage){
 const q=(s,...args)=>storage.sql.exec(s,...args).toArray();
 storage.transactionSync(()=>{
  q('CREATE TABLE IF NOT EXISTS media_session_journal (id TEXT PRIMARY KEY, provider_id TEXT, mids TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN (\'active\',\'pending\',\'uncertain\'))) STRICT');
  q('CREATE TABLE IF NOT EXISTS media_turn_journal (id TEXT PRIMARY KEY, username TEXT NOT NULL) STRICT');
  q('CREATE TABLE IF NOT EXISTS media_journal_gate (id INTEGER PRIMARY KEY CHECK(id=1), blocked INTEGER NOT NULL CHECK(blocked IN (0,1))) STRICT');
  q('INSERT OR IGNORE INTO media_journal_gate VALUES (1,0)');
  // A recreated controller cannot prove what happened to previous sessions.
  // Preserve all unresolved IDs and fail closed, even if the previous state was active.
  if(q('SELECT id FROM media_session_journal LIMIT 1').length)q('UPDATE media_journal_gate SET blocked=1 WHERE id=1');
 });
 const midList=s=>JSON.stringify([...s.mids].sort());
 function write(s,state){
  if(!/^med_[a-zA-Z0-9_-]{16,64}$/.test(s.id)||s.providerId&&!/^[a-zA-Z0-9_-]{1,128}$/.test(s.providerId)||s.mids.size>24||[...s.mids].some(m=>!/^[a-zA-Z0-9_-]{1,32}$/.test(m)))throw Error('Invalid media journal record');
  if(s.turnUsername){if(! /^[A-Za-z0-9_-]{16,256}$/.test(s.turnUsername))throw Error('Invalid TURN journal record');q('INSERT INTO media_turn_journal VALUES (?,?) ON CONFLICT(id) DO UPDATE SET username=excluded.username',s.id,s.turnUsername);}
  q('INSERT INTO media_session_journal VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET provider_id=excluded.provider_id,mids=excluded.mids,state=excluded.state',s.id,s.providerId||null,midList(s),state);
 }
 return Object.freeze({
  blocked:()=>q('SELECT blocked FROM media_journal_gate WHERE id=1')[0].blocked===1,
  begin(s){storage.transactionSync(()=>write(s,'pending'));},
  complete(s){storage.transactionSync(()=>write(s,'active'));},
  uncertain(s){storage.transactionSync(()=>{write(s,'uncertain');q('UPDATE media_journal_gate SET blocked=1 WHERE id=1');});},
  closed(s){storage.transactionSync(()=>{q('DELETE FROM media_session_journal WHERE id=? AND state!=\'uncertain\'',s.id);if(!q('SELECT id FROM media_session_journal WHERE id=?',s.id).length)q('DELETE FROM media_turn_journal WHERE id=?',s.id);});},
  records:()=>q('SELECT j.id,j.provider_id,j.mids,j.state,t.username AS turn_username FROM media_session_journal j LEFT JOIN media_turn_journal t ON j.id=t.id ORDER BY j.id')
 });
}
