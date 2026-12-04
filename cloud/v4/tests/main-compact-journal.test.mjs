import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {compactMainJournal} from '../src/main-compact-journal.js';
function setup(n=456){
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE trades(ticker TEXT PRIMARY KEY,exit_at INTEGER,data TEXT)');
 const ins=db.prepare('INSERT INTO trades VALUES(?,?,?)');
 for(let i=0;i<n;i++)ins.run('LOCAL-'+i,i,JSON.stringify({ticker:'LOCAL-'+i,pnl:-.01}));
 const raw={initial:100,cash:(10000-n)/100,realized:-n/100,monitoring:true,armed:true,open:null,pending:[]};
 const storage={kv:{get:k=>{assert.equal(k,'runtime');return raw}},sql:{exec:(q,...v)=>({toArray:()=>db.prepare(q).all(...v)})}};
 return {db,raw,storage};
}
test('compact export uses one fresh account snapshot and keeps all historical rows',()=>{
 const {db,raw,storage}=setup();
 try{
  const r=compactMainJournal(storage,()=>false,()=>1796350000000);
  assert.equal(r.status,200);assert.equal(r.body.account.trades,456);
  assert.equal(r.body.trades.length,100);assert.equal(r.body.evidence.tradePnlReconciled,true);
  assert.equal(r.body.evidence.flatCashReconciled,true);assert.equal(r.body.evidence.completeTradeHistory,false);
  assert.equal(r.body.evidence.fullRuntimeBackup,false);assert.equal(db.prepare('SELECT count(*) n FROM trades').get().n,456);
  assert.equal(raw.cash,95.44);
 }finally{db.close()}
});
test('funding is separate from realized PnL and open positions cannot claim flat cash reconciliation',()=>{
 const {db,raw,storage}=setup();
 try{
  db.exec('CREATE TABLE main_paper_funding(amount_cents INTEGER);INSERT INTO main_paper_funding VALUES(456)');
  raw.cash=100;
  let r=compactMainJournal(storage,()=>false);
  assert.equal(r.body.account.totalDeposits,4.56);assert.equal(r.body.evidence.flatCashReconciled,true);
  raw.open={ticker:'LOCAL-OPEN'};r=compactMainJournal(storage,()=>false);
  assert.equal(r.body.evidence.flat,false);assert.equal(r.body.evidence.flatCashReconciled,null);
  assert.equal(r.body.account.open.ticker,'LOCAL-OPEN');
 }finally{db.close()}
});
test('busy, malformed, mismatched and large rows are handled honestly',()=>{
 const {db,raw,storage}=setup(101);
 try{
  assert.equal(compactMainJournal(storage,()=>true).status,409);
  raw.realized=-2;
  assert.equal(compactMainJournal(storage,()=>false).body.evidence.tradePnlReconciled,false);
  db.prepare('UPDATE trades SET data=? WHERE ticker=?').run(JSON.stringify({ticker:'LOCAL-100',pnl:-.01,detail:'x'.repeat(300000)}),'LOCAL-100');
  const r=compactMainJournal(storage,()=>false);
  assert.equal(r.status,200);assert.ok(Buffer.byteLength(JSON.stringify(r.body))<=256*1024);
  assert.equal(db.prepare('SELECT count(*) n FROM trades').get().n,101);
  delete raw.open;assert.equal(compactMainJournal(storage,()=>false).status,409);
 }finally{db.close()}
});
