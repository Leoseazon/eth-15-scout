// CI-only isolated local workerd exercise: synthetic DB, separate named
// local worker, no production config/network/credentials, no deployment.
// Actual Cloudflare PITR and full-cap recovery cannot be certified locally.
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {build} from 'esbuild';
const dir=await mkdtemp(join(tmpdir(),'eth15-main-fence-local-'));
const fencePath=fileURLToPath(new URL('../src/main-recovery-fence-worker.js',import.meta.url));
const {outputFiles}=await build({entryPoints:[fencePath],bundle:true,write:false,format:'esm',
 platform:'neutral',external:['cloudflare:workers'],logLevel:'silent'});
const seedSource=`
import {DurableObject} from 'cloudflare:workers';
export class ScoutEngineV4 extends DurableObject {
 async fetch(req){
  const s=this.ctx.storage,sql=s.sql;
  if(new URL(req.url).pathname==='/seed'){
   sql.exec('CREATE TABLE trades(ticker TEXT PRIMARY KEY,data TEXT); CREATE TABLE main_paper_funding(funding_id TEXT PRIMARY KEY,amount_cents INTEGER,data TEXT); CREATE TABLE runtime_status(id INTEGER PRIMARY KEY,armed INTEGER,monitoring INTEGER,observed_at INTEGER); CREATE TABLE decisions(id INTEGER); CREATE TABLE release_markers(id INTEGER); CREATE TABLE window_outcomes(id INTEGER); CREATE TABLE v4_settlement_predictions(id INTEGER); CREATE TABLE events(id INTEGER); CREATE TABLE v4_stream_samples(id INTEGER PRIMARY KEY,ticker TEXT,received_at INTEGER,source TEXT,stream_seq INTEGER,valid INTEGER,payload TEXT)');
   sql.exec('INSERT INTO trades VALUES(?,?)','local-trade',JSON.stringify({ticker:'local-trade',pnl:-1}));
   sql.exec('INSERT INTO runtime_status VALUES(1,1,1,1796802325512)');
   sql.exec('INSERT INTO v4_stream_samples VALUES(?,?,?,?,?,?,?)',1,'local-ticker',1796802325512,'local-source',null,1,'{"synthetic":true}');
   s.kv.put('runtime',{initial:100,cash:99,realized:-1,armed:true,monitoring:true,pending:[],open:null});
  }
  return Response.json({id:this.ctx.id.toString(),raw:s.kv.get('runtime'),
   trades:sql.exec('SELECT * FROM trades').toArray(),
   archive:sql.exec('SELECT * FROM v4_stream_samples').toArray(),
   runtime:sql.exec('SELECT * FROM runtime_status').toArray(),alarm:await s.getAlarm()});
 }
}
export default {fetch(req,env){return env.SCOUT_V4.getByName('v4-single-paper-scout').fetch(req)}};
`;
const token='LOCAL-ONLY-SYNTHETIC-CREDENTIAL-1234567890';
let mf;
async function start(source,expected=''){
 if(mf)await mf.dispose();mf=null;
 mf=new Miniflare(convertV4MiniflareOptions({
  name:'eth15-main-local-recovery-fence-test',modulesRoot:dir,
  modules:[{type:'ESModule',path:join(dir,'fixture.mjs'),contents:source}],
  compatibilityDate:'2026-11-18',host:'127.0.0.1',port:0,cf:false,
  durableObjects:{SCOUT_V4:{className:'ScoutEngineV4',useSQLite:true}},
  resourcePersistencePath:join(dir,'state'),
  bindings:{SCOUT_ADMIN_TOKEN:token,MAIN_RECOVERY_FENCE_ENABLED:'true',MAIN_RECOVERY_EXPECTED_OBJECT_ID:expected}
 }));
 await mf.ready;
}
const headers={Authorization:'Bearer '+token,'X-Main-Confirm':'READ_ONLY_MAIN_RECOVERY',
 'X-Main-Archive-Start':'1','X-Main-Archive-End':'3'};
const call=(path,method='GET',auth=true)=>mf.dispatchFetch('http://local.invalid'+path,{method,headers:auth?headers:{}});
try{
 await start(seedSource);
 let r=await call('/seed','POST');assert.equal(r.status,200);const before=await r.json();
 assert.match(before.id,/^[0-9a-f]{64}$/);assert.equal(before.raw.armed,true);assert.equal(before.archive.length,1);
 await start(outputFiles[0].text,before.id);
 for(const [path,method,auth,status] of [
  ['/v1/main-recovery/archive-plan','GET',false,401],['/bootstrap','GET',true,403],
  ['/v1/start','POST',true,403],['/v1/main-funding/commit','POST',true,403],
  ['/v1/main-recovery/archive-plan','POST',true,403],['/v1/main-recovery/restore','POST',true,403]
 ]){
  r=await call(path,method,auth);assert.equal(r.status,status,path);
 }
 r=await call('/v1/main-recovery/archive-plan');
 const plan=await r.json();assert.equal(r.status,200,JSON.stringify(plan));assert.equal(plan.objectId,before.id);
 assert.equal(plan.rowCount,1);assert.equal(plan.cleanupAuthorized,false);assert.equal(plan.rawDataExported,false);
 assert.match(plan.orderedRowsSha256,/^[0-9a-f]{64}$/);
 r=await call('/v1/main-recovery/fenced-bookmark');
 const book=await r.json();
 // Local PITR is unsupported: accept only explicit refusal or a local receipt
 // with the no-restore/no-backup boundary. Neither certifies provider PITR.
 if(r.status===200){assert.equal(book.restoreExecuted,false);assert.equal(book.externalBackup,false);assert.equal(book.cleanupAuthorized,false)}
 else assert.equal(r.status,503);
 await start(seedSource);
 r=await call('/inspect');assert.equal(r.status,200);
 assert.deepEqual(await r.json(),before);
 console.log('PASS: actual local workerd alternate entrypoint, authorized archive metadata, route refusals, existing armed raw state and SQL unchanged through restart; cloud PITR not certified');
}finally{if(mf)await mf.dispose();await rm(dir,{recursive:true,force:true})}
