import test from 'node:test';
import assert from 'node:assert/strict';
import {createMainArchiveBudget} from '../src/main-archive-budget.js';
import {runMainStorageAwareAlarm,mainStorageAwareBootstrap} from '../src/main-storage-alarm.js';
const full=()=>Error('Exceeded the maximum database size.');
function fixture(){
 const budget=createMainArchiveBudget({databaseSize:100}),calls=[];
 const args={budget,run:async()=>{calls.push('tick')},persistError:()=>{calls.push('persist-error')},
 isMonitoring:()=>{calls.push('monitoring');return true},schedule:async at=>{calls.push(['schedule',at])},
 getAlarm:async()=>{calls.push('alarm');return null},now:()=>2000,report:()=>{calls.push('full')},intervalMs:15000};
 return {budget,args,calls};
}
test('normal alarm cadence and nonstorage errors preserve monitoring and heartbeat reporting',async()=>{
 const {args,calls}=fixture();await runMainStorageAwareAlarm(args);
 assert.deepEqual(calls,['tick','monitoring',['schedule',17000]]);
 calls.length=0;args.run=async()=>{throw Error('network')};await runMainStorageAwareAlarm(args);
 assert.deepEqual(calls,['persist-error','monitoring',['schedule',17000]]);
});
test('critical tick full: original fault, no false heartbeat, no reschedule, later bootstrap cannot write in this isolate',async()=>{
 const {args,calls,budget}=fixture();const fault=full();args.run=async()=>{throw fault};
 await assert.rejects(runMainStorageAwareAlarm(args),e=>e===fault);
 assert.deepEqual(calls,['full']);assert.equal(budget.status().status,'CRITICAL_STORAGE_WRITE_FAILED');
 assert.equal(budget.allows(),false);calls.length=0;
 assert.deepEqual(await mainStorageAwareBootstrap(args),{ok:false,reason:'MAIN_CRITICAL_STORAGE_FAULT_LATCHED'});
 await runMainStorageAwareAlarm(args);assert.deepEqual(calls,['full']);
});
test('error heartbeat full and alarm rearm full both latch and avoid repeat writes',async()=>{
 const f=fixture();f.args.run=async()=>{throw Error('network')};f.args.persistError=()=>{throw full()};
 await assert.rejects(runMainStorageAwareAlarm(f.args),/maximum database size/);
 assert.deepEqual(f.calls,['full']);assert.equal(f.budget.criticalWriteBlocked(),true);
 const g=fixture();g.args.schedule=async()=>{g.calls.push('schedule');throw full()};
 await assert.rejects(runMainStorageAwareAlarm(g.args),/maximum database size/);
 assert.deepEqual(g.calls,['tick','monitoring','schedule','full']);assert.equal(g.budget.criticalWriteBlocked(),true);
});
test('optional archive full does not prohibit critical monitoring, original full status retained',async()=>{
 const {args,calls,budget}=fixture();budget.write(()=>{throw full()});
 assert.equal(budget.status().status,'STORAGE_WRITE_FAILED');assert.equal(budget.criticalWriteBlocked(),false);
 await runMainStorageAwareAlarm(args);assert.deepEqual(calls,['tick','monitoring',['schedule',17000]]);
});
test('bootstrap guards full writes and a critical fault arriving during alarm read',async()=>{
 const f=fixture();f.args.schedule=async()=>{throw full()};
 await assert.rejects(mainStorageAwareBootstrap(f.args),/maximum database size/);
 assert.equal(f.budget.criticalWriteBlocked(),true);f.calls.length=0;
 assert.equal((await mainStorageAwareBootstrap(f.args)).ok,false);assert.deepEqual(f.calls,[]);
 const g=fixture();g.args.getAlarm=async()=>{g.budget.markCriticalFull(full());return null};
 assert.equal((await mainStorageAwareBootstrap(g.args)).ok,false);assert.deepEqual(g.calls,['monitoring']);
});
