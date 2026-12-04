import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {build} from 'esbuild';
const dir=await mkdtemp(join(tmpdir(),'eth15-main-maintenance-local-'));
const worker=fileURLToPath(new URL('./fixtures/main-maintenance-runtime-worker.mjs',import.meta.url));
const {outputFiles}=await build({entryPoints:[worker],bundle:true,write:false,format:'esm',
 platform:'neutral',external:['cloudflare:workers'],logLevel:'silent'});
const token='LOCAL-ONLY-TEST-NOT-PRODUCTION';
let mf;
async function restart(){
 if(mf)await mf.dispose();mf=null;
 mf=new Miniflare(convertV4MiniflareOptions({
  name:'eth15-main-local-maintenance-test',modulesRoot:dir,
  modules:[{type:'ESModule',path:join(dir,'fixture.mjs'),contents:outputFiles[0].text}],
  compatibilityDate:'2026-11-18',host:'127.0.0.1',port:0,cf:false,
  durableObjects:{SCOUT_V4:{className:'LocalMaintenanceHarness',useSQLite:true}},
  resourcePersistencePath:join(dir,'state'),
  bindings:{LOCAL_MAINTENANCE_TEST:'1',SCOUT_ADMIN_TOKEN:token,
   MAIN_RECOVERY_CHECKPOINT_ENABLED:'true',SCOUT_V4_PAPER_MODE:'disabled',
   V4_SETTLEMENT_FIRST_EXPERIMENT:'false'}
 }));await mf.ready;
}
async function call(path,method='GET',auth=true,status=200){
 const headers={'X-Main-Confirm':'PAUSE_FLAT_MAIN'};
 if(auth)headers.Authorization='Bearer '+token;
 const r=await mf.dispatchFetch('http://local.invalid'+path,{method,headers});
 const body=await r.text();assert.equal(r.status,status,path+' '+body.slice(0,300));return JSON.parse(body);
}
const snapshot=()=>call('/__fixture/snapshot');
const pause='/v1/main-maintenance/pause-flat';
try{
 await restart();
 await call('/__fixture/seed','POST');
 const open=await snapshot();
 for(const path of [pause,'/v1/start','/v1/stop','/v1/main-funding/commit'])
  await call('/__direct'+path,'POST',false,401);
 await call('/__direct/v1/main-funding/preview','GET',false,401);
 await call('/__direct/v1/main-recovery/checkpoint','GET',false,401);
 await call(pause,'POST',true,409);assert.deepEqual(await snapshot(),open);
 await call('/__fixture/flat','POST');
 const before=await snapshot();
 await call('/v1/stop','POST',true,409);
 assert.deepEqual(await snapshot(),before);
 await call(pause,'POST');
 const after=await snapshot();
 assert.deepEqual(after.raw,{...before.raw,monitoring:false,armed:false});
 assert.equal(after.alarm,null);assert.deepEqual(after.trades,before.trades);
 assert.equal(after.runtimeStatus[0].monitoring,0);assert.equal(after.runtimeStatus[0].armed,0);
 await restart();assert.deepEqual(await snapshot(),after);
 console.log('PASS: actual local MAIN class flat-only pause, direct DO auth, alarm deletion, immutable trade accounting and persisted restart');
}finally{if(mf)await mf.dispose();await rm(dir,{recursive:true,force:true})}
