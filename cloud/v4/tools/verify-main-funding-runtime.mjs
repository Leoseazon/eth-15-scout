// Explicit CI invocation AFTER npm ci. No production credentials or bindings.
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {build} from 'esbuild';
const dir=await mkdtemp(join(tmpdir(),'eth15-main-funding-local-'));
const worker=fileURLToPath(new URL('./fixtures/main-funding-runtime-worker.mjs',import.meta.url));
// Miniflare 5 no longer discovers modules. Bundle the fixture exactly once
// with the already locked esbuild, and provide an explicit ES module manifest.
const {outputFiles}=await build({entryPoints:[worker],bundle:true,write:false,
 format:'esm',platform:'neutral',external:['cloudflare:workers'],logLevel:'silent'});
assert.equal(outputFiles.length,1);
const testToken='LOCAL-FUNDING-TEST-NOT-A-PRODUCTION-SECRET';
const request={confirmation:'CONFIRM_MAIN_PAPER_DEPOSIT_TO_100',
 expectedCash:'54.19',expectedRealized:'-45.81',expectedTrades:2,approvedReleaseId:'a'.repeat(40)};
const expectDefense=process.argv.includes('--expect-defense');
const fixture='/__local-funding-test/';
let mf=null;
async function restart(enabled){
 if(mf){await mf.dispose();mf=null;}
 // The pinned v5 beta accepts its config-based format via the official converter.
 mf=new Miniflare(convertV4MiniflareOptions({
  name:'eth15-main-local-funding-test',modulesRoot:dir,
  modules:[{type:'ESModule',path:join(dir,'fixture.mjs'),contents:outputFiles[0].text}],
  compatibilityDate:'2026-11-18',host:'127.0.0.1',port:0,cf:false,
  durableObjects:{SCOUT_V4:{className:'LocalFundingHarness',useSQLite:true}},
  resourcePersistencePath:join(dir,'state'),
  bindings:{LOCAL_FUNDING_TEST:'1',SCOUT_ADMIN_TOKEN:testToken,
   SCOUT_V4_PAPER_MODE:'disabled',V4_SETTLEMENT_FIRST_EXPERIMENT:'false',
   MAIN_PAPER_FUNDING_ENABLED:enabled?'true':'false'}
 }));
 await mf.ready;
}
async function call(path,{method='GET',body,auth=true,status=200}={}){
 const headers=auth?{Authorization:'Bearer '+testToken}:{};
 if(body!==undefined)headers['Content-Type']='application/json';
 const response=await mf.dispatchFetch('http://local.invalid'+path,
  {method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
 const raw=await response.text();
 assert.equal(response.status,status,path+' returned '+raw.slice(0,300));
 return JSON.parse(raw);
}
const snapshot=()=>call(fixture+'snapshot');
const commit=(status=200,auth=true)=>call('/v1/main-funding/commit',{method:'POST',body:request,status,auth});
try{
 await restart(false);
 await call(fixture+'seed',{method:'POST'});
 const before=await snapshot();
 assert.equal(before.runtime.cash,54.19);
 assert.equal(before.trades.length,2);
 assert.equal(before.funding.length,0);
 assert.equal((await call('/v1/main-funding/preview',{auth:false,status:401})).error,'Unauthorized');
 assert.equal((await commit(403)).error,'PAPER_FUNDING_ACTION_DISABLED');
 const preview=await call('/v1/main-funding/preview');
 assert.equal(preview.status,'ELIGIBLE_WHEN_APPROVED');assert.equal(preview.requiredDeposit,'45.81');
 assert.deepEqual(await snapshot(),before);
 const epoch1=await call(fixture+'defense-session');
 assert.equal(epoch1.supported,expectDefense);
 if(expectDefense){assert.ok(epoch1.first);assert.notEqual(epoch1.first,epoch1.next);}
 await restart(true);
 assert.deepEqual(await snapshot(),before);
 const epoch2=await call(fixture+'defense-session');
 assert.equal(epoch2.supported,expectDefense);
 if(expectDefense){assert.ok(epoch2.first);assert.notEqual(epoch1.first,epoch2.first);}
 await call(fixture+'inject-event-failure',{method:'POST'});
 const faultSnapshot=await snapshot();
 assert.equal((await commit(500)).error,'MAIN_FUNDING_TRANSACTION_FAILED');
 assert.deepEqual(await snapshot(),faultSnapshot,'Real transaction must roll back SQL AND KV');
 await call(fixture+'clear-event-failure',{method:'POST'});
 assert.deepEqual(await snapshot(),before);
 const applied=await commit();
 assert.equal(applied.status,'APPLIED');assert.equal(applied.receipt.amount,'45.81');
 assert.equal(applied.receipt.approvedReleaseId,request.approvedReleaseId);
 const after=await snapshot();
 assert.deepEqual(after.runtime,{...before.runtime,cash:100});
 assert.deepEqual(after.trades,before.trades);
 assert.equal(after.funding.length,1);assert.equal(after.events.length,1);
 const replay=await commit();assert.equal(replay.status,'ALREADY_APPLIED');
 assert.deepEqual(replay.receipt,applied.receipt);
 assert.deepEqual(await snapshot(),after);
 await restart(true);
 assert.deepEqual(await snapshot(),after,'SQLite, KV and receipt must survive runtime restart');
 assert.equal((await commit()).status,'ALREADY_APPLIED');
 assert.deepEqual(await snapshot(),after);
 console.log('PASS: local workerd MAIN class, disabled/unauthorized funding, atomic SQL+KV rollback, deposit, immutable journal, idempotent replay and persisted restart'+(expectDefense?', fresh connection epoch':''));
}finally{
 if(mf)await mf.dispose();
 await rm(dir,{recursive:true,force:true});
}
