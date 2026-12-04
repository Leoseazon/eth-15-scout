import test from 'node:test';
import assert from 'node:assert/strict';
import {pauseMainFlat,mainAdminAuthorized,MAIN_MAINTENANCE_PATH} from '../src/main-maintenance.js';
const env={SCOUT_ADMIN_TOKEN:'LOCAL-TEST',MAIN_RECOVERY_CHECKPOINT_ENABLED:'true'};
const request=(auth='Bearer LOCAL-TEST',confirm='PAUSE_FLAT_MAIN',method='POST')=>new Request('https://internal'+MAIN_MAINTENANCE_PATH,{method,headers:{Authorization:auth,'X-Main-Confirm':confirm}});
function fixture(extra={}){
 let raw={monitoring:true,armed:true,open:null,pending:[],initial:100,cash:59.79,realized:-40.21,blocked:['X'],...extra};
 let alarm=123,calls=[];
 const ctx={blockConcurrencyWhile:async cb=>cb(),storage:{
  kv:{get:()=>raw,put:(k,v)=>{assert.equal(k,'runtime');raw=v;calls.push('put')}},
  sql:{exec:(q,t)=>{assert.match(q,/^UPDATE runtime_status SET monitoring=0, armed=0/);calls.push('status')}},
  transactionSync:cb=>cb(),deleteAlarm:async()=>{alarm=null;calls.push('alarm')},
  getAlarm:async()=>alarm,sync:async()=>calls.push('sync')}};
 return {ctx,calls,raw:()=>raw,stop:()=>calls.push('streams')};
}
const run=(f,r=request(),e=env,busy=false)=>pauseMainFlat(f.ctx,e,r,()=>busy,f.stop,()=>123);
test('flat pause authenticates and requires explicit opt in and confirmation',async()=>{
 const f=fixture();
 assert.equal(mainAdminAuthorized(env,request('bad')),false);
 assert.equal((await run(f,request('bad'))).status,401);
 assert.equal((await run(f,request(),{})).status,401);
 assert.equal((await run(f,request(),{...env,MAIN_RECOVERY_CHECKPOINT_ENABLED:'false'})).status,403);
 assert.equal((await run(f,request('Bearer LOCAL-TEST','bad'))).status,400);
 assert.equal((await run(f,request('Bearer LOCAL-TEST','PAUSE_FLAT_MAIN','GET'))).status,405);
 assert.deepEqual(f.calls,[]);
});
test('flat pause refuses open, pending, malformed or busy state without writes',async()=>{
 for(const extra of [{open:{}},{open:undefined},{pending:[{}]},{pending:undefined},{monitoring:undefined}]){
  const f=fixture(extra);assert.equal((await run(f)).status,409);assert.deepEqual(f.calls,[]);
 }
 const f=fixture();assert.equal((await run(f,request(),env,true)).status,409);assert.deepEqual(f.calls,[]);
});
test('flat pause changes only activation flags and drains streams and alarm',async()=>{
 const f=fixture(),before=structuredClone(f.raw());
 assert.equal((await run(f)).status,200);
 assert.deepEqual(f.raw(),{...before,monitoring:false,armed:false});
 assert.deepEqual(f.calls,['put','status','streams','alarm','sync']);
 assert.equal((await run(f)).status,200);
});
test('teardown failure does not claim success and remains paused',async()=>{
 const f=fixture();f.ctx.storage.deleteAlarm=async()=>{throw Error('test')};
 assert.equal((await run(f)).status,503);
 assert.equal(f.raw().monitoring,false);
});
