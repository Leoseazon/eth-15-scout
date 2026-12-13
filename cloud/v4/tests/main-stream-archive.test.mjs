import test from 'node:test';
import assert from 'node:assert/strict';
import {createMainStreamRecorder} from '../src/main-stream-archive.js';
import {createMainArchiveBudget} from '../src/main-archive-budget.js';
const t=1796800000000;
function obs(receivedAt,price=0.4,type='orderbook_delta',ticker='KXETH15M-26DEC090215-15'){
 return {type,receivedAt,quote:{ticker,source:'KALSHI_WEBSOCKET_ORDERBOOK',receivedAt,valid:true,fresh:false,
  yesBid:{price,sizeFp:'1.00'},yesAsk:{price:0.6,sizeFp:'1.00'}}};
}
function harness(){
 let writes=[],bytes=100,error=null,warnings=0;
 const sql={get databaseSize(){return bytes},exec(q,...a){
  if(error)throw error;
  assert.match(q,/^INSERT INTO v4_stream_samples/);writes.push(a);
 }};
 const budget=createMainArchiveBudget(sql,{now:()=>t});
 const record=createMainStreamRecorder(sql,budget,{warn:()=>warnings++});
 return {writes,budget,record,setBytes:n=>{bytes=n;budget.status()},setError:e=>error=e,warnings:()=>warnings};
}
test('burst of price changes, snapshots and ticker rollover cannot bypass the per-isolate cap',()=>{
 const h=harness();
 for(let i=0;i<2000;i++){
  h.record(obs(t+i*10,i%2?0.4:0.5,i%3?'orderbook_snapshot':'orderbook_delta',
   i%5?'KXETH15M-26DEC090215-15':'KXETH15M-26DEC090230-30'));
 }
 assert.ok(h.writes.length>0&&h.writes.length<=20);
 for(let i=1;i<h.writes.length;i++)assert.ok(h.writes[i][1]-h.writes[i-1][1]>=1000);
});
test('unchanged quotes maintain a 15 second heartbeat, clock regression cannot bypass cap',()=>{
 const h=harness();
 assert.equal(h.record(obs(t)).written,true);
 assert.equal(h.record(obs(t+999,0.5,'orderbook_snapshot')).reason,'MAIN_ARCHIVE_RATE_LIMIT');
 assert.equal(h.record(obs(t-100)).written,false);
 assert.equal(h.record(obs(t+1000)).reason,'UNCHANGED_BOOK');
 assert.equal(h.record(obs(t+15000)).written,true);
 assert.equal(h.writes.length,2);
});
test('storage full is visible to budget and latches; skipped samples are not write receipts',()=>{
 const h=harness();
 h.setError(Error('Exceeded the maximum database size.'));
 assert.equal(h.record(obs(t)).reason,'MAIN_ARCHIVE_STORAGE_FULL');
 assert.equal(h.budget.status().optionalArchivesAllowed,false);
 h.setError(null);
 assert.equal(h.record(obs(t+1000)).written,false);
 assert.equal(h.writes.length,0);
});
test('pressure pause and nonstorage errors cannot create false receipts or corrupt quote',()=>{
 const h=harness(),o=obs(t),before=JSON.stringify(o);
 h.setBytes(750000000);assert.equal(h.record(o).written,false);
 h.setBytes(100);h.setError(Error('injected unrelated archive failure'));
 assert.equal(h.record(obs(t+1000)).reason,'MAIN_OPTIONAL_STREAM_SAMPLE_FAILED');
 assert.equal(h.warnings(),1);h.setError(null);
 assert.equal(h.record(obs(t+2000)).written,false);
 assert.equal(h.record(obs(t+61000)).written,true);
 assert.equal(JSON.stringify(o),before);
});
