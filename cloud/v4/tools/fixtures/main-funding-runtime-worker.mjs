// LOCAL WORKERD FIXTURE ONLY. Never reference from any production Wrangler config.
// Uses the real MAIN class, real SQLite and KV, synthetic records and local bindings.
import mainWorker,{ScoutEngineV4} from '../../src/main-only-worker.js';
import {MAIN_PAPER_FUNDING_ID} from '../../src/main-paper-funding.js';
const fixturePrefix='/__local-funding-test/';
const eventKey='MAIN_PAPER_FUNDING:'+MAIN_PAPER_FUNDING_ID;
export class LocalFundingHarness extends ScoutEngineV4 {
 async fetch(req){
  const path=new URL(req.url).pathname;
  if(!path.startsWith(fixturePrefix))return super.fetch(req);
  if(this.env.LOCAL_FUNDING_TEST!=='1')return new Response('Not found',{status:404});
  const sql=this.ctx.storage.sql,kv=this.ctx.storage.kv;
  const action=path.slice(fixturePrefix.length);
  if(action==='seed'&&req.method==='POST'){
   if(kv.get('runtime'))throw Error('Local fixture already seeded');
   this.ctx.storage.transactionSync(()=>{
    const runtime={initial:100,cash:54.19,realized:-45.81,monitoring:false,armed:false,
     open:null,pending:[],blocked:['LOCAL-ONE','LOCAL-TWO'],dailyRisk:{mode:'HARD',day:'2026-11-29'},
     window:{ticker:'LOCAL-TWO'},lastV4SettlementDecision:{status:'WATCH'}};
    for(const [ticker,pnl,at] of [['LOCAL-ONE',-40,1],['LOCAL-TWO',-5.81,2]])
     sql.exec('INSERT INTO trades(ticker,exit_at,data) VALUES(?,?,?)',ticker,at,
      JSON.stringify({ticker,pnl,exitAt:at,fillVerified:false}));
    kv.put('runtime',runtime);
   });
   return Response.json({seeded:true});
  }
  if(action==='inject-event-failure'&&req.method==='POST'){
   sql.exec('INSERT INTO events(key,happened_at,data) VALUES(?,?,?)',eventKey,1,
    JSON.stringify({type:'LOCAL_TEST_COLLISION'}));
   return Response.json({injected:true});
  }
  if(action==='clear-event-failure'&&req.method==='POST'){
   sql.exec('DELETE FROM events WHERE key=?',eventKey);
   return Response.json({cleared:true});
  }
  if(action==='snapshot'&&req.method==='GET'){
   return Response.json({runtime:kv.get('runtime'),
    trades:sql.exec('SELECT * FROM trades ORDER BY ticker').toArray(),
    funding:sql.exec('SELECT * FROM main_paper_funding ORDER BY funding_id').toArray(),
    events:sql.exec('SELECT * FROM events ORDER BY key').toArray()});
  }
  if(action==='defense-session'&&req.method==='GET'){
   if(typeof this.mainDefenseSession!=='function')return Response.json({supported:false});
   // No actual socket, no fetch: exercise the production identity helper with
   // synthetic connection generations and a real newly constructed isolate.
   const prior=this.stream;
   try{
    this.stream={generation:1};const first=this.mainDefenseSession();
    this.stream={generation:2};const next=this.mainDefenseSession();
    return Response.json({supported:true,first,next});
   }finally{this.stream=prior;}
  }
  return new Response('Not found',{status:404});
 }
}
export default {
 fetch(req,env,ctx){
  if(new URL(req.url).pathname.startsWith(fixturePrefix)){
   if(env.LOCAL_FUNDING_TEST!=='1')return new Response('Not found',{status:404});
   return env.SCOUT_V4.getByName('v4-single-paper-scout').fetch(req);
  }
  return mainWorker.fetch(req,env,ctx);
 }
};
