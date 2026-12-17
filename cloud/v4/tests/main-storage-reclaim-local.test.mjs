// Local SQLite simulation, NOT workerd, PITR, a cloud export, or permission to
// delete production rows. The database is in-memory and entirely synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
test('real local SQLite reaches page limit, SELECT and bounded DELETE still work, protected ledger unchanged',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec('PRAGMA page_size=1024; PRAGMA auto_vacuum=FULL; VACUUM; CREATE TABLE trades(id INTEGER PRIMARY KEY,pnl INTEGER); CREATE TABLE v4_stream_samples(id INTEGER PRIMARY KEY,payload TEXT); INSERT INTO trades VALUES(1,-7715); PRAGMA max_page_count=100;');
  const insert=db.prepare('INSERT INTO v4_stream_samples(id,payload) VALUES(?,?)');
  let count=0,error;
  for(let i=1;i<=1000;i++){
   try{insert.run(i,'x'.repeat(700));count++}catch(e){error=e;break}
  }
  assert.ok(error);assert.match(String(error.message),/full/i);
  assert.ok(count>=20);assert.equal(db.prepare('SELECT count(*) n FROM v4_stream_samples').get().n,count);
  const before=db.prepare('PRAGMA page_count').get().page_count;
  const ledger=db.prepare('SELECT * FROM trades').all();
  const removed=db.prepare('DELETE FROM v4_stream_samples WHERE id>=? AND id<=?').run(1,10);
  assert.equal(Number(removed.changes),10);
  const after=db.prepare('PRAGMA page_count').get().page_count;
  assert.ok(after<before);assert.deepEqual(db.prepare('SELECT * FROM trades').all(),ledger);
  assert.equal(db.prepare('SELECT count(*) n FROM v4_stream_samples').get().n,count-10);
  insert.run(count+1,'y'.repeat(700));
  assert.equal(db.prepare('SELECT count(*) n FROM v4_stream_samples').get().n,count-9);
  assert.deepEqual(db.prepare('SELECT * FROM trades').all(),ledger);
 }finally{db.close()}
});
