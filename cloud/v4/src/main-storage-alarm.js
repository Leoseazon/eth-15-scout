// MAIN-only alarm handling for the preventive patch. A critical SQLITE_FULL
// is not a reason to write an error heartbeat or rearm the failed alarm.
// Optional archive full is distinct: do not stop critical held-position
// accounting merely because the optional sink was refused.
import {isMainStorageFull} from './main-archive-budget.js';
export async function runMainStorageAwareAlarm({
 budget,run,persistError,isMonitoring,schedule,now=Date.now,intervalMs=15000,
 report=()=>console.error('MAIN_STORAGE_FULL_CRITICAL_WRITE')
}){
 if(budget.criticalWriteBlocked()){try{report()}catch{}return;}
 const startedAt=now();
 let failed=false,failure;
 const capture=e=>{
  if(isMainStorageFull(e)){budget.markCriticalFull(e);try{report()}catch{}}
  if(!failed){failed=true;failure=e;}
 };
 try{await run()}
 catch(e){
  if(isMainStorageFull(e))capture(e);
  else try{await persistError(e)}catch(persistFailure){capture(persistFailure)}
 }
 // Unlike a finally block this never attempts another storage write after a
 // confirmed critical full failure. Non-full error handling retains cadence.
 if(!budget.criticalWriteBlocked()){
  try{if(isMonitoring())await schedule(Math.max(now()+1000,startedAt+intervalMs))}
  catch(e){capture(e)}
 }
 if(failed)throw failure;
}
export async function mainStorageAwareBootstrap({budget,isMonitoring,getAlarm,schedule,now=Date.now}){
 if(budget.criticalWriteBlocked())return {ok:false,reason:'MAIN_CRITICAL_STORAGE_FAULT_LATCHED'};
 try{
  const monitoring=isMonitoring();
  if(monitoring){
   const alarm=await getAlarm();
   if(budget.criticalWriteBlocked())return {ok:false,reason:'MAIN_CRITICAL_STORAGE_FAULT_LATCHED'};
   if(alarm===null)await schedule(now()+1000);
  }
  return {ok:true,monitoring};
 }catch(e){
  if(isMainStorageFull(e))budget.markCriticalFull(e);
  throw e;
 }
}
