import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {FENCE_BOOKMARK_PATH,FENCE_ARCHIVE_PATH,FENCE_VERSION,readFencedRecoveryEvidence} from '../src/main-recovery-evidence.js';
import {verifyArchivePage} from '../tools/verify-main-archive-page.mjs';
const ID='a'.repeat(64),TOKEN='x'.repeat(48);
const env={MAIN_RECOVERY_FENCE_ENABLED:'true',MAIN_RECOVERY_EXPECTED_OBJECT_ID:ID,SCOUT_ADMIN_TOKEN:TOKEN};
const baseHeaders={Authorization:'Bearer '+TOKEN,'X-Main-Confirm':'READ_ONLY_MAIN_RECOVERY'};
const req=(path=FENCE_BOOKMARK_PATH,headers={},method='GET')=>new Request('https://main.internal'+path,{method,headers:{...baseHeaders,...headers}});
const raw={initial:100,cash:47.13,realized:-77.15,open:null,pending:[],armed:true,monitoring:true,
 lastTick:1796802325512,extra:undefined,nested:{z:2,a:1}};
const bk='0000007b-0000b26e-00001538-0c3e87bb37b3db5cc52eedb93cd3b96b';
function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec(`CREATE TABLE trades(ticker TEXT PRIMARY KEY,data TEXT);
 CREATE TABLE main_paper_funding(funding_id TEXT PRIMARY KEY,amount_cents INTEGER,data TEXT);
 CREATE TABLE runtime_status(id INTEGER PRIMARY KEY,armed INTEGER,monitoring INTEGER,observed_at INTEGER);
 CREATE TABLE decisions(id INTEGER); CREATE TABLE release_markers(id INTEGER);
 CREATE TABLE window_outcomes(id INTEGER); CREATE TABLE v4_settlement_predictions(id INTEGER);
 CREATE TABLE events(id INTEGER);
 CREATE TABLE v4_stream_samples(id INTEGER PRIMARY KEY,ticker TEXT,received_at INTEGER,
 source TEXT,stream_seq INTEGER,valid INTEGER,payload TEXT);
 INSERT INTO runtime_status VALUES(1,1,1,1796802325512);
 INSERT INTO decisions VALUES(1); INSERT INTO release_markers VALUES(1); INSERT INTO window_outcomes VALUES(1);
 INSERT INTO v4_settlement_predictions VALUES(1); INSERT INTO events VALUES(1);`);
 db.prepare('INSERT INTO trades VALUES(?,?)').run('A',JSON.stringify({ticker:'A',pnl:-77.15}));
 db.prepare('INSERT INTO main_paper_funding VALUES(?,?,?)').run('F',2428,JSON.stringify({id:'F',amount:'24.28'}));
 const archived=[[1,'KXETH15M-A',1795310245839,'KALSHI_WEBSOCKET_ORDERBOOK',null,1,'{"price":0.3,"note":"é"}'],
 [3,'KXETH15M-A',1795310246840,'KALSHI_WEBSOCKET_ORDERBOOK',2,1,'{"price":0.4}']];
 for(const row of archived)db.prepare('INSERT INTO v4_stream_samples VALUES(?,?,?,?,?,?,?)').run(...row);
 const log=[];let saved=structuredClone(raw);
 const storage={sql:{get databaseSize(){return 10000000000},exec(q,...p){
  assert.match(q,/^SELECT /);log.push(q);return {toArray:()=>db.prepare(q).all(...p)};
 }},kv:{get(key){assert.equal(key,'runtime');log.push('raw-read');return structuredClone(saved)}},
 getCurrentBookmark:async()=>{log.push('bookmark');return bk},getAlarm:async()=>123456};
 const ctx={id:{toString:()=>ID},storage,blockConcurrencyWhile:async fn=>fn()};
 return {db,log,ctx,archived,changeRaw:r=>saved=r};
}
test('fence receipt works with armed/monitoring persisted true and full measured size; no storage writes',async t=>{
 const f=fixture(t),r=await readFencedRecoveryEvidence(f.ctx,env,req(),{clock:()=>1797520000000});
 assert.equal(r.status,200);const a=r.body;
 assert.equal(a.fenceVersion,FENCE_VERSION);assert.equal(a.bookmark,bk);assert.equal(a.databaseBytes,10000000000);
 assert.equal(a.state.rawArmed,true);assert.equal(a.state.rawMonitoring,true);assert.equal(a.state.flatVerified,true);
 assert.equal(a.state.ledgerReconciled,true);assert.equal(a.state.cashCents,4713);
 assert.equal(a.state.ledgerRealizedCents,-7715);assert.equal(a.state.fundingCents,2428);
 assert.match(a.state.rawRuntimeSha256,/^[a-f0-9]{64}$/);
 assert.equal(a.state.counts.trades,1);assert.equal(a.persistedPauseExecuted,false);
 assert.equal(a.cleanupAuthorized,false);assert.equal(a.externalBackup,false);assert.equal(a.alarmAt,123456);
 assert.ok(f.log[0]==='bookmark');assert.ok(!JSON.stringify(a).includes('"extra"'));
 const before=a.state.rawRuntimeSha256;
 f.changeRaw({...raw,nested:{a:1,z:2}});
 assert.equal((await readFencedRecoveryEvidence(f.ctx,env,req())).body.state.rawRuntimeSha256,before);
 f.changeRaw({...raw,extra:null});
 assert.notEqual((await readFencedRecoveryEvidence(f.ctx,env,req())).body.state.rawRuntimeSha256,before);
});
test('wrong object, disabled mode, missing config, auth, confirmation, query string, mutation and unrelated routes never touch storage',async t=>{
 const f=fixture(t);
 for(const [e,r] of [[{...env,MAIN_RECOVERY_FENCE_ENABLED:'false'},req()],
 [{...env,MAIN_RECOVERY_EXPECTED_OBJECT_ID:'b'.repeat(64)},req()],
 [{...env,MAIN_RECOVERY_EXPECTED_OBJECT_ID:'bad'},req()],
 [env,req(FENCE_BOOKMARK_PATH,{Authorization:'Bearer bad'})],
 [env,req(FENCE_BOOKMARK_PATH,{'X-Main-Confirm':'DELETE'})],
 [env,req(FENCE_BOOKMARK_PATH+'?x=1')],
 [env,req(FENCE_BOOKMARK_PATH,{},'POST')],[env,req('/bootstrap')],[env,req('/v1/main-funding/commit',{},'POST')]]){
  const receipt=await readFencedRecoveryEvidence(f.ctx,e,r);assert.ok(receipt.status>=400);
  assert.equal(receipt.body.cleanupAuthorized,false);
 }
 assert.deepEqual(f.log,[]);
});
test('bookmark preserved even if raw ledger invalid or snapshot read fails; no false cleanup readiness',async t=>{
 const f=fixture(t);
 for(const r of [{...raw,open:{ticker:'A'}},{...raw,pending:[{}]},{...raw,cash:999},{...raw,armed:false}]){
  f.changeRaw(r);const x=await readFencedRecoveryEvidence(f.ctx,env,req());
  assert.equal(x.body.bookmark,bk);assert.equal(x.body.state.ledgerReconciled,false);assert.equal(x.body.cleanupAuthorized,false);
 }
 f.changeRaw(null);let x=await readFencedRecoveryEvidence(f.ctx,env,req());
 assert.equal(x.body.state.rawRuntimePresent,false);assert.equal(x.body.state.ledgerReconciled,false);
 f.ctx.storage.kv.get=()=>{throw Error('SQLITE_FULL')};
 x=await readFencedRecoveryEvidence(f.ctx,env,req());
 assert.equal(x.body.bookmark,bk);assert.equal(x.body.stateReadVerified,false);assert.equal(x.body.state,null);
});
test('bookmark API refused or invalid; no success or accidental historical restore',async t=>{
 const f=fixture(t);f.ctx.storage.getCurrentBookmark=undefined;
 assert.equal((await readFencedRecoveryEvidence(f.ctx,env,req())).status,503);
 f.ctx.storage.getCurrentBookmark=async()=>'bad';
 assert.equal((await readFencedRecoveryEvidence(f.ctx,env,req())).status,503);
 f.ctx.storage.getCurrentBookmark=async()=>{throw Error('unavailable')};
 assert.equal((await readFencedRecoveryEvidence(f.ctx,env,req())).status,503);
 assert.deepEqual(f.log,[]);
});
test('bounded archive plan uses indexed ID range, hashes actual gapped rows, never sends raw market data; offline backup verifier rejects substitutions',async t=>{
 const f=fixture(t),headers={'X-Main-Archive-Start':'1','X-Main-Archive-End':'3'};
 const x=await readFencedRecoveryEvidence(f.ctx,env,req(FENCE_ARCHIVE_PATH,headers));
 assert.equal(x.status,200);const m=x.body;
 assert.equal(m.rowCount,2);assert.equal(m.firstId,1);assert.equal(m.lastId,3);assert.equal(m.rawDataExported,false);
 assert.ok(!JSON.stringify(m).includes('0.3'));assert.equal(m.cleanupAuthorized,false);
 assert.ok(f.log.every(q=>q.includes('WHERE id>=? AND id<=? ORDER BY id LIMIT ?')));
 const backup={objectId:ID,table:m.table,startId:1,endId:3,rows:structuredClone(f.archived)};
 assert.equal(verifyArchivePage(m,backup).localFilesMatched,true);
 assert.equal(verifyArchivePage(m,backup).cleanupAuthorized,false);
 const altered=structuredClone(backup);altered.rows[0][6]=altered.rows[0][6].replace('0.3','0.7');
 assert.throws(()=>verifyArchivePage(m,altered),/BACKUP_HASH_MISMATCH/);
 assert.throws(()=>verifyArchivePage(m,{...backup,rows:[backup.rows[1],backup.rows[0]]}),/INVALID_BACKUP_ROW/);
 assert.throws(()=>verifyArchivePage(m,{...backup,objectId:'b'.repeat(64)}),/BACKUP_RANGE_OR_COUNT_MISMATCH/);
 for(const h of [{},{'X-Main-Archive-Start':'1','X-Main-Archive-End':'501'},
  {'X-Main-Archive-Start':'2','X-Main-Archive-End':'1'},{'X-Main-Archive-Start':'1.0','X-Main-Archive-End':'3'}]){
  assert.equal((await readFencedRecoveryEvidence(f.ctx,env,req(FENCE_ARCHIVE_PATH,h))).status,400);
 }
});
test('oversized archive row and empty range cannot be certified as a backed-up nonempty batch',async t=>{
 const f=fixture(t);
 f.db.prepare('INSERT INTO v4_stream_samples VALUES(?,?,?,?,?,?,?)').run(5,'A',1,'s',null,1,'x'.repeat(65537));
 assert.equal((await readFencedRecoveryEvidence(f.ctx,env,req(FENCE_ARCHIVE_PATH,{'X-Main-Archive-Start':'5','X-Main-Archive-End':'5'}))).status,409);
 const x=await readFencedRecoveryEvidence(f.ctx,env,req(FENCE_ARCHIVE_PATH,{'X-Main-Archive-Start':'6','X-Main-Archive-End':'8'}));
 assert.equal(x.body.rowCount,0);assert.equal(x.body.candidateNonempty,false);
});
test('alternate entrypoint has no normal engine import, startup writes, alarm rearm or scheduled bootstrap; normal and research deployment configs unchanged',async()=>{
 const file=new URL('../src/main-recovery-fence-worker.js',import.meta.url);
 const source=readFileSync(file,'utf8');
 assert.doesNotMatch(source,/from ['"].*(?:main-only-worker|controls-only-worker|settlement-first|main-paper-funding|stream-audit)/);
 // Run the actual module with ONLY the Cloudflare base class replaced in Node.
 // This is a module-level simulation, not a workerd/platform deployment.
 const fakeClass='export class DurableObject{constructor(ctx,env){this.ctx=ctx;this.env=env}}';
 const mod=await import('data:text/javascript;base64,'+Buffer.from(source
  .replace("'cloudflare:workers'",JSON.stringify('data:text/javascript;base64,'+Buffer.from(fakeClass).toString('base64')))
  .replace("'./main-recovery-evidence.js'",JSON.stringify(new URL('../src/main-recovery-evidence.js',import.meta.url).href))).toString('base64'));
 const bomb=new Proxy({},{get(){throw Error('unexpected access')}});
 const instance=new mod.ScoutEngineV4(bomb,env);
 await instance.alarm();await mod.default.scheduled({},bomb,bomb);
 const disabled=await mod.default.fetch(req(),{...env,MAIN_RECOVERY_FENCE_ENABLED:'false',SCOUT_V4:bomb});
 assert.equal(disabled.status,503);
 const invalid=await mod.default.fetch(req('/v1/start',{},'POST'),{...env,SCOUT_V4:bomb});
 assert.equal(invalid.status,403);
 for(const c of ['wrangler.v4test.toml','wrangler.v4paper.toml','wrangler.v4controls.toml']){
  assert.doesNotMatch(readFileSync(new URL('../../'+c,import.meta.url),'utf8'),/main-recovery-fence-worker/);
 }
});
