import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {commitMainPaperFunding,ensureMainFundingTable,paperFundingSummary,
 previewMainPaperFunding,MAIN_PAPER_FUNDING_ID,PaperFundingRefusal}
 from '../src/main-paper-funding.js';
const NOW=1796000000000;
const RELEASE='a'.repeat(40);
const baseRuntime=()=>({initial:100,cash:54.19,realized:-45.81,
 monitoring:false,armed:false,open:null,pending:[],
 blocked:['HISTORICAL-MARKET'],window:{ticker:'HISTORICAL-MARKET'},
 lastV4SettlementDecision:{status:'WATCH',reason:'NO_ELIGIBLE_SETUP'}});
const request=(other={})=>({confirmation:'CONFIRM_MAIN_PAPER_DEPOSIT_TO_100',
 expectedCash:'54.19',expectedRealized:'-45.81',expectedTrades:223,approvedReleaseId:RELEASE,...other});
function setup(runtime=baseRuntime(),trades=223){
 const state={runtime:structuredClone(runtime),trades,
  funding:new Map(),events:new Map(),injectEventFailure:false,journalPnl:-45.81};
 const rows=items=>({toArray:()=>items});
 const sql={exec:(statement,...params)=>{
  if(statement.startsWith('CREATE TABLE IF NOT EXISTS main_paper_funding'))return rows([]);
  if(statement==='SELECT COUNT(*) AS count FROM trades')return rows([{count:state.trades}]);
  // Synthetic cent-denominated journal fixture; not historical trade records.
  if(statement==='SELECT data FROM trades')return rows(Array.from({length:state.trades},
   (_,i)=>({data:JSON.stringify({pnl:i===0?state.journalPnl:0})})));
  if(statement.startsWith('SELECT data FROM main_paper_funding WHERE funding_id=')){
   const item=state.funding.get(params[0]);return rows(item?[{data:JSON.stringify(item.receipt)}]:[]);
  }
  if(statement==='SELECT COUNT(*) AS count FROM main_paper_funding')
   return rows([{count:state.funding.size}]);
  if(statement.startsWith('SELECT COUNT(*) AS count, COALESCE(SUM(amount_cents)'))
   return rows([{count:state.funding.size,
    totalCents:[...state.funding.values()].reduce((a,v)=>a+v.amount,0)}]);
  if(statement==='SELECT data FROM main_paper_funding ORDER BY created_at DESC LIMIT 1'){
   const last=[...state.funding.values()].at(-1);
   return rows(last?[{data:JSON.stringify(last.receipt)}]:[]);
  }
  if(statement.startsWith('INSERT INTO main_paper_funding(')){
   const [id,at,amount,prior,after,pnl,count,blob]=params;
   if(state.funding.has(id))throw Error('duplicate SQL primary key');
   assert.ok(at>0&&amount>0&&prior+amount===after);
   assert.equal(pnl,-4581);assert.equal(count,state.trades);
   state.funding.set(id,{amount,receipt:JSON.parse(blob)});
   return rows([]);
  }
  if(statement==='INSERT INTO events(key,happened_at,data) VALUES(?,?,?)'){
   if(state.injectEventFailure)throw Error('injected SQLite journal write error');
   if(state.events.has(params[0]))throw Error('duplicate event primary key');
   state.events.set(params[0],JSON.parse(params[2]));return rows([]);
  }
  throw Error('UNEXPECTED_SQL_IN_TEST: '+statement);
 }};
 const storage={
  sql,
  kv:{get:k=>k==='runtime'?structuredClone(state.runtime):undefined,
   put:(k,v)=>{assert.equal(k,'runtime');state.runtime=structuredClone(v)}},
  transactionSync:fn=>{
   const prev={runtime:structuredClone(state.runtime),
    funding:new Map(state.funding),events:new Map(state.events)};
   try{return fn()}catch(e){
    state.runtime=prev.runtime;state.funding=prev.funding;state.events=prev.events;
    throw e;
   }
  }
 };
 ensureMainFundingTable(sql);
 return {storage,state};
}
const apply=(x,req=request())=>commitMainPaperFunding({
 storage:x.storage,request:req,now:NOW});
const fails=(f,code)=>assert.throws(f,e=>
 e instanceof PaperFundingRefusal&&e.code===code);
test('Fund preview is read-only, showing exact $45.81 deposit from $54.19',()=>{
 const x=setup(),p=previewMainPaperFunding({sql:x.storage.sql,raw:x.state.runtime});
 assert.equal(p.status,'ELIGIBLE_WHEN_APPROVED');
 assert.equal(p.currentCash,'54.19');assert.equal(p.requiredDeposit,'45.81');
 assert.equal(p.targetCash,'100.00');assert.equal(p.realizedPnl,'-45.81');
 assert.equal(p.completedTrades,223);
 assert.equal(x.state.funding.size,0);assert.equal(x.state.events.size,0);
 assert.equal(x.state.runtime.cash,54.19);
});
test('Approved one-time deposit makes cash $100, leaves trading P&L, original $100 and 223 unchanged',()=>{
 const x=setup(),before=structuredClone(x.state.runtime);
 const out=apply(x);
 assert.equal(out.status,'APPLIED');
 assert.equal(out.receipt.id,MAIN_PAPER_FUNDING_ID);
 assert.equal(out.receipt.amount,'45.81');
 assert.equal(out.receipt.kind,'PAPER_FUNDING_DEPOSIT');
 assert.equal(out.receipt.approvedReleaseId,RELEASE);
 assert.equal(out.receipt.purpose,'RESTORE_MAIN_PAPER_CASH_TO_100');
 assert.equal(x.state.runtime.cash,100);
 assert.equal(x.state.runtime.realized,before.realized);
 assert.equal(x.state.runtime.initial,before.initial);
 assert.equal(x.state.runtime.open,null);
 assert.deepEqual(x.state.runtime.pending,[]);
 assert.deepEqual(x.state.runtime.blocked,before.blocked);
 assert.deepEqual(x.state.runtime.window,before.window);
 assert.deepEqual(x.state.runtime.lastV4SettlementDecision,before.lastV4SettlementDecision);
 assert.equal(x.state.trades,223);
 assert.equal(x.state.funding.size,1);assert.equal(x.state.events.size,1);
 const event=[...x.state.events.values()][0];
 assert.equal(event.type,'PAPER FUNDING');
 assert.match(event.msg,/trading P&L unchanged/);
 const summary=paperFundingSummary(x.storage.sql);
 assert.equal(summary.count,1);
 assert.equal(summary.totalDeposits,'45.81');
 assert.equal(summary.lastDeposit.afterCash,'100.00');
});
test('Replaying the same signed snapshot is idempotent, not a second deposit',()=>{
 const x=setup();
 apply(x);const out=apply(x);
 assert.equal(out.status,'ALREADY_APPLIED');
 assert.equal(x.state.funding.size,1);assert.equal(x.state.events.size,1);
 assert.equal(x.state.runtime.cash,100);
});
test('After deposit a changed replay request is rejected by immutable transaction id',()=>{
 const x=setup();apply(x);
 fails(()=>apply(x,request({expectedCash:'50.00'})),
  'FUNDING_ID_ALREADY_USED_FOR_ANOTHER_SNAPSHOT');
});
test('Fresh cash, trade count and P&L preconditions catch moving runtime',()=>{
 const a=setup({...baseRuntime(),cash:54.2});
 fails(()=>apply(a),'MAIN_SNAPSHOT_CHANGED_REPREVIEW_REQUIRED');
 const b=setup(baseRuntime(),224);
 fails(()=>apply(b),'MAIN_SNAPSHOT_CHANGED_REPREVIEW_REQUIRED');
 const c=setup({...baseRuntime(),realized:-44.81});
 fails(()=>apply(c),'MAIN_SNAPSHOT_CHANGED_REPREVIEW_REQUIRED');
 for(const x of [a,b,c]){
  assert.equal(x.state.funding.size,0);
  assert.equal(x.state.runtime.cash===100,false);
 }
});
test('Cannot deposit if MAIN monitoring is running or PAPER is armed',()=>{
 const a=setup({...baseRuntime(),monitoring:true});
 fails(()=>apply(a),'PAUSE_MAIN_MONITORING_FIRST');
 const b=setup({...baseRuntime(),armed:true});
 fails(()=>apply(b),'PAUSE_MAIN_MONITORING_FIRST');
 assert.equal(a.state.runtime.cash,54.19);
});
test('Cannot deposit with an open position or pending settlement',()=>{
 const a=setup({...baseRuntime(),open:{ticker:'KXETH15M-TEST'}});
 fails(()=>apply(a),'MAIN_OPEN_POSITION_PRESENT');
 const b=setup({...baseRuntime(),pending:[{ticker:'KXETH15M-PENDING'}]});
 fails(()=>apply(b),'UNRESOLVED_MAIN_PAPER_SETTLEMENTS');
});
test('Does not perform deposits when cash is already >= $100 or negative',()=>{
 fails(()=>apply(setup({...baseRuntime(),cash:100})),
  'NO_POSITIVE_DEPOSIT_NEEDED');
 fails(()=>apply(setup({...baseRuntime(),cash:101})),
  'NO_POSITIVE_DEPOSIT_NEEDED');
 fails(()=>apply(setup({...baseRuntime(),cash:-1})),
  'NEGATIVE_PAPER_CASH_REQUIRES_AUDIT');
});
test('Fails closed on missing runtime, missing pending array, or changed historical initial bankroll',()=>{
 fails(()=>apply(setup(null)),'NO_PERSISTED_MAIN_RUNTIME');
 fails(()=>apply(setup({...baseRuntime(),pending:undefined})),
  'UNRESOLVED_MAIN_PAPER_SETTLEMENTS');
 fails(()=>apply(setup({...baseRuntime(),initial:145.81})),
  'ORIGINAL_INITIAL_BANKROLL_CHANGED');
});
test('Atomic failure during the journal insertion rolls back funding table and KV cash',()=>{
 const x=setup();x.state.injectEventFailure=true;
 assert.throws(()=>apply(x),/injected SQLite/);
 assert.equal(x.state.funding.size,0);
 assert.equal(x.state.events.size,0);
 assert.equal(x.state.runtime.cash,54.19);
 assert.equal(x.state.runtime.realized,-45.81);
 x.state.injectEventFailure=false;
 assert.equal(apply(x).status,'APPLIED');
 assert.equal(x.state.funding.size,1);
});
test('Malformed amounts, wrong confirmation or unknown fields cannot credit cash',()=>{
 const samples=[
  request({expectedCash:54.19}),
  request({expectedCash:'54.191'}),
  request({expectedCash:'054.19'}),
  request({expectedRealized:'invalid'}),
  request({expectedTrades:223.3}),
  request({confirmation:'YES'}),
  request({approvedReleaseId:'not-a-commit'}),
  request({approvedReleaseId:undefined}),
  {...request(),extra:true}
 ];
 for(const body of samples){
  const x=setup();
  assert.throws(()=>apply(x,body),PaperFundingRefusal);
  assert.equal(x.state.runtime.cash,54.19);
  assert.equal(x.state.funding.size,0);
 }
});
test('Funding preview refuses active positions without mutating state',()=>{
 const x=setup({...baseRuntime(),monitoring:true});
 const p=previewMainPaperFunding({sql:x.storage.sql,raw:x.state.runtime});
 assert.equal(p.status,'BLOCKED');
 assert.equal(p.reason,'PAUSE_MAIN_MONITORING_FIRST');
 assert.equal(x.state.funding.size,0);
});
test('After JSON persistence and restart, transaction receipt and funding total are still distinct',()=>{
 const x=setup();apply(x);
 const r=JSON.parse(JSON.stringify(x.state.runtime));
 assert.equal(r.cash,100);assert.equal(r.realized,-45.81);
 assert.equal(paperFundingSummary(x.storage.sql).totalDeposits,'45.81');
 assert.equal(previewMainPaperFunding({sql:x.storage.sql,raw:r}).status,'ALREADY_FUNDED');
});
test('Static architecture: no schedule or decision path calls the funding primitive',()=>{
 const worker=readFileSync(new URL('../src/main-only-worker.js',import.meta.url),'utf8');
 const paper=readFileSync(new URL('../src/settlement-first-paper.js',import.meta.url),'utf8');
 assert.equal(paper.includes('main-paper-funding'),false);
 assert.ok(worker.includes("this.env.MAIN_PAPER_FUNDING_ENABLED!=='true'"));
 assert.ok(worker.includes("path==='/v1/main-funding/commit'&&req.method==='POST'"));
 assert.ok(worker.includes("req.headers.get('Authorization')!=='Bearer '+env.SCOUT_ADMIN_TOKEN"));
 assert.ok(!worker.slice(worker.indexOf('async scheduled(')).includes('commitMainPaperFunding('));
});


test('Flat runtime with matching request but unreconciled cash is refused in preview and commit',()=>{
 const x=setup({...baseRuntime(),cash:54.20});
 const p=previewMainPaperFunding({sql:x.storage.sql,raw:x.state.runtime});
 assert.equal(p.reason,'MAIN_FLAT_CASH_RECONCILIATION_FAILED');
 fails(()=>apply(x,request({expectedCash:'54.20'})),'MAIN_FLAT_CASH_RECONCILIATION_FAILED');
 assert.equal(x.state.funding.size,0);assert.equal(x.state.events.size,0);
 assert.equal(x.state.runtime.cash,54.20);
});
test('Complete trade journal must independently reconcile lifetime realized P&L',()=>{
 const x=setup();x.state.journalPnl=-45.80;
 assert.equal(previewMainPaperFunding({sql:x.storage.sql,raw:x.state.runtime}).reason,
  'MAIN_JOURNAL_REALIZED_PNL_MISMATCH');
 fails(()=>apply(x),'MAIN_JOURNAL_REALIZED_PNL_MISMATCH');
 x.state.journalPnl=null;
 fails(()=>apply(x),'MAIN_JOURNAL_PNL_UNAVAILABLE');
 assert.equal(x.state.runtime.cash,54.19);assert.equal(x.state.funding.size,0);
});
test('Unknown flat state and a different approved release replay fail closed',()=>{
 fails(()=>apply(setup({...baseRuntime(),open:undefined})),'MAIN_FLAT_POSITION_UNVERIFIED');
 const x=setup();apply(x);
 fails(()=>apply(x,request({approvedReleaseId:'b'.repeat(40)})),
  'FUNDING_ID_ALREADY_USED_FOR_ANOTHER_SNAPSHOT');
 assert.equal(x.state.funding.size,1);assert.equal(x.state.events.size,1);
});
test('Existing other funding row blocks a fresh preview and commit',()=>{
 const x=setup();x.state.funding.set('OTHER',{amount:100,receipt:{id:'OTHER'}});
 assert.equal(previewMainPaperFunding({sql:x.storage.sql,raw:x.state.runtime}).reason,
  'ONLY_ONE_TOPUP_PER_MAIN_ACCOUNT_ALLOWED');
 fails(()=>apply(x),'ONLY_ONE_TOPUP_PER_MAIN_ACCOUNT_ALLOWED');
 assert.equal(x.state.runtime.cash,54.19);
});
