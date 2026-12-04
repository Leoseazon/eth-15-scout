import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mainRecoveryCheckpoint,MAIN_RECOVERY_PATH} from '../src/main-recovery-checkpoint.js';
const NOW=1796279000000,MARK='0000007b-0000b26e-00001538-0c3e87bb37b3db5cc52eedb93cd3b96b';
const env={SCOUT_ADMIN_TOKEN:'TEST-ONLY',MAIN_RECOVERY_CHECKPOINT_ENABLED:'true'};
function harness(){
 const raw={initial:100,cash:59.79,realized:-40.21,monitoring:false,armed:false,open:null,pending:[]};
 const trades=[{ticker:'SYNTHETIC-1',pnl:-40.21}];let calls=[];
 const ctx={id:{toString:()=> 'synthetic-object-id'},storage:{
  kv:{get:k=>{assert.equal(k,'runtime');calls.push('read-kv');return raw}},
  sql:{exec:q=>{assert.equal(q,'SELECT data FROM trades');calls.push('read-sql');return {toArray:()=>trades.map(t=>({data:JSON.stringify(t)}))}}},
  getAlarm:async()=>null,getCurrentBookmark:async()=>{calls.push('current');return MARK},
  getBookmarkForTime:async t=>{calls.push(t);return MARK}
 },blockConcurrencyWhile:async cb=>{calls.push('gate');return cb()}};
 return {raw,trades,ctx,calls};
}
function req({auth='Bearer TEST-ONLY',method='GET',at=null,path=MAIN_RECOVERY_PATH}={}){
 const headers={};if(auth!==null)headers.Authorization=auth;
 if(at!==null)headers['X-Main-Recovery-At']=String(at);
 return new Request('https://internal'+path,{method,headers});
}
const run=(h,r=req(),e=env,busy=false)=>mainRecoveryCheckpoint(h.ctx,e,r,()=>busy,()=>NOW);
test('MAIN checkpoint requires private admin credential and explicit opt-in before storage access',async()=>{
 const h=harness();
 assert.equal((await run(h,req({auth:null}))).status,401);
 assert.equal((await run(h,req(),{})).status,503);
 assert.equal((await run(h,req(),{...env,MAIN_RECOVERY_CHECKPOINT_ENABLED:'false'})).status,403);
 assert.equal((await run(h,req({method:'POST'}))).status,405);
 assert.deepEqual(h.calls,[]);
});
test('current bookmark is captured with paused flat reconciled synthetic state and no writes',async()=>{
 const h=harness(),before=JSON.stringify(h.raw);
 const r=await run(h);assert.equal(r.status,200);
 assert.equal(r.body.bookmark,MARK);assert.equal(r.body.snapshot.completedTrades,1);
 assert.equal(r.body.snapshot.matchesBookmark,true);assert.equal(r.body.externalBackup,false);
 assert.equal(r.body.restoreExecuted,false);assert.equal(JSON.stringify(h.raw),before);
 assert.equal(h.calls.filter(x=>x==='current').length,1);
});
test('historical bookmark is approximate and current snapshot is not historical accounting',async()=>{
 const h=harness(),at=NOW-60000,r=await run(h,req({at}));
 assert.equal(r.status,200);assert.equal(r.body.requestedAt,at);
 assert.equal(r.body.snapshot.matchesBookmark,false);
 assert.ok(h.calls.includes(at));assert.ok(!h.calls.includes('current'));
});
test('invalid historical date or query cannot call bookmark API',async()=>{
 const h=harness();for(const at of [NOW,NOW+1,NOW-30*86400000,'bad','123'])
  assert.equal((await run(h,req({at}))).status,400);
 assert.equal((await run(h,req({path:MAIN_RECOVERY_PATH+'?at=1'}))).status,400);
 assert.deepEqual(h.calls,[]);
});
test('monitoring, armed, unknown open, open position, pending, busy and alarm all block recovery',async()=>{
 for(const update of [{monitoring:true},{armed:true},{open:undefined},{open:{}},{pending:[{}]},{pending:undefined}]){
  const h=harness();Object.assign(h.raw,update);assert.equal((await run(h)).status,409);
  assert.ok(!h.calls.includes('current'));
 }
 const h=harness();assert.equal((await run(h,req(),env,true)).status,409);
 h.ctx.storage.getAlarm=async()=>NOW+1000;assert.equal((await run(h)).status,409);
 assert.ok(!h.calls.includes('current'));
});
test('missing or inconsistent journal and malformed bookmark fail closed',async()=>{
 const h=harness();h.trades[0].pnl=-40;
 assert.equal((await run(h)).body.error,'MAIN_JOURNAL_REALIZED_PNL_MISMATCH');
 h.trades[0].pnl=-40.21;h.ctx.storage.getCurrentBookmark=async()=>null;
 assert.equal((await run(h)).status,503);
 h.ctx.storage.getCurrentBookmark=async()=>{throw Error('private error')};
 assert.equal((await run(h)).body.error,'MAIN_RECOVERY_LOOKUP_FAILED');
 h.ctx.storage.getCurrentBookmark=undefined;assert.equal((await run(h)).body.error,'PITR_UNAVAILABLE');
});
test('recovery endpoint is MAIN only and has no restore or mutation code',()=>{
 const source=readFileSync(new URL('../src/main-recovery-checkpoint.js',import.meta.url),'utf8');
 const main=readFileSync(new URL('../src/main-only-worker.js',import.meta.url),'utf8');
 const research=readFileSync(new URL('../src/controls-only-worker.js',import.meta.url),'utf8');
 const viewer=readFileSync(new URL('../viewer-worker.js',import.meta.url),'utf8');
 assert.match(main,/if\(path===MAIN_RECOVERY_PATH\)/);
 assert.doesNotMatch(research+viewer,/MAIN_RECOVERY_PATH|main-recovery-checkpoint/);
 assert.doesNotMatch(source,/onNextSessionRestoreBookmark|\.abort\(|\.put\(|\.delete\(|\.setAlarm\(|\b(?:INSERT|UPDATE|DELETE|DROP|ALTER)\s+(?:INTO|FROM|TABLE|trades)/);
});
