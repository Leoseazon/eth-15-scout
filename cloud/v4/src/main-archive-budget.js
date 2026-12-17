/* MAIN-only optional research storage budget. No deletes, migration, strategy,
 * credentials, real orders, or changes to critical paper writes.
 * Default conservative 1 GB cap until the owner verifies the paid-plan limit.
 * Deployment must explicitly attest an approved capacity; never infer it
 * from the existing size. Stop optional writes at 75% to reserve headroom.
 */
export function createMainArchiveBudget(sql,{limitBytes,paused=false,now=Date.now,cacheMs=5000}={}){
 const limit=limitBytes==='10000000000'?10000000000:1000000000;
 const threshold=Math.floor(limit*.75);
 let checkedAt=null,bytes=null,fullFault=false,criticalFullFault=false;
 function refresh(force=false){
  const t=now();
  if(force||checkedAt===null||t<checkedAt||t-checkedAt>=cacheMs){
   try{const value=sql.databaseSize;bytes=Number.isSafeInteger(value)&&value>=0?value:null}
   catch{bytes=null}
   checkedAt=t;
   // A failed write stays latched for this isolate; a stale or lower size
   // reading is not proof that a failed storage transaction has recovered.
  }
  return {databaseBytes:bytes,configuredLimitBytes:limit,
   optionalArchivePauseBytes:threshold,checkedAt,criticalFullFault,
   optionalArchivesAllowed:!paused&&bytes!==null&&bytes<threshold&&!fullFault,
   status:criticalFullFault?'CRITICAL_STORAGE_WRITE_FAILED':fullFault?'STORAGE_WRITE_FAILED':bytes===null?'SIZE_UNVERIFIED':
    bytes>=limit?'AT_OR_ABOVE_LIMIT':paused?'OWNER_ARCHIVE_PAUSE':bytes>=threshold?'OPTIONAL_ARCHIVES_PAUSED':'NORMAL'};
 }
 function markFull(error){if(isMainStorageFull(error))fullFault=true;}
 function markCriticalFull(error){if(isMainStorageFull(error)){fullFault=true;criticalFullFault=true;}}
 function write(fn){
  if(!refresh().optionalArchivesAllowed)return {written:false,reason:'MAIN_ARCHIVE_STORAGE_PRESSURE'};
  try{return {written:true,value:fn()}}
  catch(e){
   if(isMainStorageFull(e)){fullFault=true;return {written:false,reason:'MAIN_ARCHIVE_STORAGE_FULL'};}
   throw e;
  }
 }
 return {status:()=>refresh(true),write,markFull,markCriticalFull,criticalWriteBlocked:()=>criticalFullFault,allows:()=>refresh().optionalArchivesAllowed};
}
export function isMainStorageFull(error){
 return /(?:SQLITE_FULL|maximum database size|database or disk is full)/i.test(String(error?.message||error||''));
}
