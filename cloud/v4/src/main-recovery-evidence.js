// MAIN recovery-only evidence. No storage mutation, provider requests, raw
// market-data export, restore, or trading. All SQL is fixed and parameterized.
export const FENCE_VERSION='MAIN-RECOVERY-FENCE-20261217-v1';
export const FENCE_BOOKMARK_PATH='/v1/main-recovery/fenced-bookmark';
export const FENCE_ARCHIVE_PATH='/v1/main-recovery/archive-plan';
export const MAX_ARCHIVE_IDS=500;
const MAX_PAYLOAD_BYTES=65536;
const MAX_PAGE_BYTES=4*1024*1024;
const MAX_TRADES=10000,MAX_FUNDING=100;
const tableNames=Object.freeze(['trades','decisions','main_paper_funding','release_markers',
 'window_outcomes','v4_settlement_predictions','events','runtime_status']);
const idPattern=/^[0-9a-f]{64}$/;
const positive=n=>Number.isSafeInteger(n)&&n>0;
const nonnegative=n=>Number.isSafeInteger(n)&&n>=0;
const bool=v=>typeof v==='boolean';
const money=n=>typeof n==='number'&&Number.isFinite(n)&&Number.isSafeInteger(Math.round(n*100))&&
 Math.abs(n-Math.round(n*100)/100)<1e-8?Math.round(n*100):null;
const fail=(status,error)=>({status,body:{error,paperOnly:true,readOnly:true,cleanupAuthorized:false}});
const ok=body=>({status:200,body:{...body,fenceVersion:FENCE_VERSION,paperOnly:true,readOnly:true,
 cleanupAuthorized:false,restoreExecuted:false,externalBackup:false}});
const validBookmark=s=>typeof s==='string'&&s.length>=16&&s.length<=256&&/^[a-zA-Z0-9-]+$/.test(s);
const sqlRows=(sql,query,...params)=>sql.exec(query,...params).toArray();
const sizeOf=sql=>{try{let n=sql.databaseSize;return nonnegative(n)?n:null}catch{return null}};
const dec=s=>typeof s==='string'&&/^[1-9][0-9]{0,15}$/.test(s)&&positive(Number(s))?Number(s):null;
export function fenceAuthorization(env,req){
 if(env.MAIN_RECOVERY_FENCE_ENABLED!=='true')return fail(503,'FENCE_DISABLED_NO_ENGINE_AVAILABLE');
 if(typeof env.SCOUT_ADMIN_TOKEN!=='string'||env.SCOUT_ADMIN_TOKEN.length<32)return fail(503,'ADMIN_NOT_CONFIGURED');
 if(req.headers.get('Authorization')!=='Bearer '+env.SCOUT_ADMIN_TOKEN)return fail(401,'UNAUTHORIZED');
 if(!idPattern.test(env.MAIN_RECOVERY_EXPECTED_OBJECT_ID||''))return fail(503,'EXPECTED_OBJECT_NOT_CONFIGURED');
 const u=new URL(req.url);
 if(u.search||req.method!=='GET'||req.body!==null||
    ![FENCE_BOOKMARK_PATH,FENCE_ARCHIVE_PATH].includes(u.pathname))
  return fail(403,'FENCE_READ_ONLY_ROUTE_NOT_ALLOWED');
 if(req.headers.get('X-Main-Confirm')!=='READ_ONLY_MAIN_RECOVERY')
  return fail(403,'EXPLICIT_READ_ONLY_CONFIRMATION_REQUIRED');
 return null;
}
async function sha256(value){
 const bytes=new TextEncoder().encode(JSON.stringify(value));
 const hash=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
}
function canonical(value,seen=new Set()){
 // Tagged encoding distinguishes absent, undefined, NaN, arrays and objects
 // without normalizing the stored runtime. Reject cycles/unsupported types.
 if(value===undefined)return ['undefined'];
 if(value===null)return ['null'];
 if(typeof value==='string'||typeof value==='boolean')return [typeof value,value];
 if(typeof value==='number')return ['number',Object.is(value,-0)?'-0':String(value)];
 if(typeof value==='bigint')return ['bigint',String(value)];
 if(value instanceof Date)return ['date',String(value.getTime())];
 if(!value||typeof value!=='object'||seen.has(value))throw Error('UNSUPPORTED_RAW_RUNTIME_VALUE');
 seen.add(value);
 try{
  if(Array.isArray(value))return ['array',Array.from({length:value.length},(_,i)=>
   Object.hasOwn(value,i)?canonical(value[i],seen):['hole'])];
  if([Object.prototype,null].includes(Object.getPrototypeOf(value)))
   return ['object',Object.keys(value).sort().map(k=>[k,canonical(value[k],seen)])];
  throw Error('UNSUPPORTED_RAW_RUNTIME_VALUE');
 }finally{seen.delete(value)}
}
async function snapshot(storage){
 const sql=storage.sql, raw=storage.kv.get('runtime');
 const counts=Object.fromEntries(tableNames.map(t=>{
  const n=sqlRows(sql,'SELECT COUNT(*) AS n FROM '+t)[0]?.n;
  if(!nonnegative(n))throw Error('COUNT_UNAVAILABLE');
  return [t,n];
 }));
 const stateRows=sqlRows(sql,'SELECT id,armed,monitoring,observed_at FROM runtime_status WHERE id=1');
 if(counts.trades>MAX_TRADES||counts.main_paper_funding>MAX_FUNDING)throw Error('LEDGER_TOO_LARGE');
 const trades=sqlRows(sql,'SELECT ticker,data FROM trades ORDER BY ticker LIMIT ?',MAX_TRADES+1);
 const funding=sqlRows(sql,'SELECT funding_id,amount_cents,data FROM main_paper_funding ORDER BY funding_id LIMIT ?',MAX_FUNDING+1);
 let realized=0,funded=0;
 if(trades.length!==counts.trades||funding.length!==counts.main_paper_funding)throw Error('LEDGER_COUNT_CHANGED');
 const seen=new Set();
 for(const row of trades){
  const t=JSON.parse(row.data),c=money(t?.pnl);
  if(typeof row.ticker!=='string'||t?.ticker!==row.ticker||seen.has(row.ticker)||
     c===null||!Number.isSafeInteger(realized+c))throw Error('INVALID_TRADE');
  seen.add(row.ticker);realized+=c;
 }
 const fundingIds=new Set();
 for(const row of funding){
  const f=JSON.parse(row.data);
  if(typeof row.funding_id!=='string'||f?.id!==row.funding_id||fundingIds.has(row.funding_id)||
     !positive(row.amount_cents)||typeof f?.amount!=='string'||!/^\d+\.\d{2}$/.test(f.amount)||
     money(Number(f.amount))!==row.amount_cents||!Number.isSafeInteger(funded+row.amount_cents))
    throw Error('INVALID_FUNDING');
  fundingIds.add(row.funding_id);funded+=row.amount_cents;
 }
 const exists=raw!==null&&typeof raw==='object'&&!Array.isArray(raw);
 const initial=exists?money(raw.initial):null,cash=exists?money(raw.cash):null,pnl=exists?money(raw.realized):null;
 const flat=exists&&raw.open===null&&Array.isArray(raw.pending)&&raw.pending.length===0;
 const flags=exists&&bool(raw.armed)&&bool(raw.monitoring);
 const state=stateRows.length===1?stateRows[0]:null;
 const flagsMatch=!!(flags&&state&&counts.runtime_status===1&&state.id===1&&
  state.armed===Number(raw.armed)&&state.monitoring===Number(raw.monitoring)&&positive(state.observed_at));
 const expected=initial===10000&&Number.isSafeInteger(initial+funded+realized)?initial+funded+realized:null;
 const reconciliation=!!(flat&&flagsMatch&&cash!==null&&cash>=0&&
   pnl===realized&&expected!==null&&cash===expected);
 return {
  counts,rawRuntimePresent:exists,rawRuntimeSha256:exists?await sha256(canonical(raw)):null,rawRuntimeFingerprintFormat:'MAIN_TAGGED_RUNTIME_V1',
  tradeRowsSha256:await sha256(trades.map(r=>[r.ticker,r.data])),
  fundingRowsSha256:await sha256(funding.map(r=>[r.funding_id,r.amount_cents,r.data])),
  initialCents:initial,cashCents:cash,realizedCents:pnl,ledgerRealizedCents:realized,fundingCents:funded,
  expectedFlatCashCents:expected,openPresent:exists&&Object.hasOwn(raw,'open')?raw.open!==null:null,
  pendingCount:exists&&Array.isArray(raw.pending)?raw.pending.length:null,
  rawArmed:flags?raw.armed:null,rawMonitoring:flags?raw.monitoring:null,flagsMatch,
  runtimeStatusAt:state?.observed_at??null,flatVerified:!!flat,ledgerReconciled:reconciliation
 };
}
async function archivePlan(sql,req){
 const start=dec(req.headers.get('X-Main-Archive-Start')),end=dec(req.headers.get('X-Main-Archive-End'));
 if(start===null||end===null||end<start||end-start>=MAX_ARCHIVE_IDS)
  return fail(400,'BOUNDED_ARCHIVE_ID_RANGE_REQUIRED');
 // Narrow primary-key range; never COUNT or scan the entire 10 GB archive.
 const meta=sqlRows(sql,'SELECT id,received_at,length(CAST(payload AS BLOB)) AS bytes FROM v4_stream_samples WHERE id>=? AND id<=? ORDER BY id LIMIT ?',start,end,MAX_ARCHIVE_IDS+1);
 let total=0,previous=start-1;
 for(const r of meta){
  if(!positive(r.id)||r.id<=previous||r.id>end||!positive(r.received_at)||
     !nonnegative(r.bytes)||r.bytes>MAX_PAYLOAD_BYTES) return fail(409,'ARCHIVE_RANGE_UNVERIFIED');
  previous=r.id;total+=r.bytes;
 }
 if(meta.length>MAX_ARCHIVE_IDS||total>MAX_PAGE_BYTES)return fail(409,'ARCHIVE_PAGE_TOO_LARGE');
 const rows=sqlRows(sql,'SELECT id,ticker,received_at,source,stream_seq,valid,payload FROM v4_stream_samples WHERE id>=? AND id<=? ORDER BY id LIMIT ?',start,end,MAX_ARCHIVE_IDS+1);
 if(rows.length!==meta.length)return fail(409,'ARCHIVE_CHANGED_DURING_READ');
 const enc=new TextEncoder();
 for(let i=0;i<rows.length;i++){
  const r=rows[i],m=meta[i];
  if(r.id!==m.id||r.received_at!==m.received_at||typeof r.ticker!=='string'||typeof r.source!=='string'||
     !(r.stream_seq===null||Number.isSafeInteger(r.stream_seq))||![0,1].includes(r.valid)||
     typeof r.payload!=='string'||enc.encode(r.payload).length!==m.bytes)
    return fail(409,'ARCHIVE_CHANGED_OR_INVALID');
 }
 const sha=await sha256(rows.map(r=>[r.id,r.ticker,r.received_at,r.source,r.stream_seq,r.valid,r.payload]));
 return ok({kind:'ARCHIVE_PAGE_METADATA_AND_HASH',table:'v4_stream_samples',startId:start,endId:end,
  rowCount:meta.length,candidateNonempty:meta.length>0,firstId:meta[0]?.id??null,lastId:meta.at(-1)?.id??null,
  firstReceivedAt:meta[0]?.received_at??null,lastReceivedAt:meta.at(-1)?.received_at??null,
  payloadBytes:total,orderedRowsSha256:sha,
  checksumFormat:'SHA256 UTF8 JSON array of ordered [id,ticker,received_at,source,stream_seq,valid,payload] rows',
  rawDataExported:false,planOnly:true});
}
export async function readFencedRecoveryEvidence(ctx,env,req,{clock=Date.now}={}){
 const denial=fenceAuthorization(env,req);if(denial)return denial;
 const objectId=ctx.id.toString();
 if(objectId!==env.MAIN_RECOVERY_EXPECTED_OBJECT_ID)return fail(409,'WRONG_OBJECT_ID');
 try{
  return await ctx.blockConcurrencyWhile(async()=>{
   try{
    if(new URL(req.url).pathname===FENCE_ARCHIVE_PATH){
     const result=await archivePlan(ctx.storage.sql,req);
     if(result.status===200)Object.assign(result.body,{objectId,observedAt:clock()});
     return result;
    }
    const startedAt=clock(),storage=ctx.storage;
    // Obtain the current bookmark without requiring a persisted pause or a
    // free database page. Do not restore; do not expose an approximate old bookmark.
    if(typeof storage.getCurrentBookmark!=='function')return fail(503,'PITR_UNAVAILABLE');
    const bookmark=await storage.getCurrentBookmark();
    if(!validBookmark(bookmark))return fail(503,'PITR_BOOKMARK_UNAVAILABLE');
    const bookmarkCapturedAt=clock();
    let state=null,alarmAt=null,alarmReadVerified=false;
    try{const a=await storage.getAlarm();alarmReadVerified=a===null||positive(a);alarmAt=alarmReadVerified?a:null}catch{}
    try{state=await snapshot(storage)}catch{}
    // Always preserve a valid bookmark even if critical evidence is incomplete.
    // Fencing observed here cannot attest that no old-version invocation or
    // externally submitted SQL mutation is in flight. Those are release gates.
    return ok({kind:'CURRENT_FENCED_MAIN_BOOKMARK',objectId,objectName:'v4-single-paper-scout',
     bookmark,startedAt,bookmarkCapturedAt,completedAt:clock(),retentionDays:30,
     databaseBytes:sizeOf(storage.sql),alarmAt,alarmReadVerified,
     stateReadVerified:state!==null,state,fenceCodeActive:true,persistedPauseExecuted:false,
     originalApplicationSnapshotMustBeConfirmed:true});
   }catch{return fail(503,'RECOVERY_EVIDENCE_UNAVAILABLE')}
  });
 }catch{return fail(503,'RECOVERY_EVIDENCE_UNAVAILABLE')}
}
