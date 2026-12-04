// MAIN-only recovery evidence. Never restores, resets, credits, or trades.
// PITR is a Cloudflare production feature; local workerd cannot certify it.
export const MAIN_RECOVERY_PATH='/v1/main-recovery/checkpoint';
const RETENTION_MS=30*24*60*60*1000;
const fail=(status,error)=>({status,body:{error,paperOnly:true,readOnly:true}});
const ok=body=>({status:200,body:{...body,paperOnly:true,readOnly:true}});
const money=n=>typeof n==='number'&&Number.isFinite(n)&&Number.isSafeInteger(Math.round(n*100))&&Math.abs(n*100-Math.round(n*100))<1e-7;
const flat=r=>r&&r.monitoring===false&&r.armed===false&&r.open===null&&
 Array.isArray(r.pending)&&r.pending.length===0;
const bookmarkValid=s=>typeof s==='string'&&s.length>=16&&s.length<=256&&/^[A-Za-z0-9-]+$/.test(s);
export async function mainRecoveryCheckpoint(ctx,env,req,isBusy,clock=Date.now){
 if(typeof env.SCOUT_ADMIN_TOKEN!=='string'||!env.SCOUT_ADMIN_TOKEN)
  return fail(503,'MAIN_RECOVERY_ADMIN_NOT_CONFIGURED');
 if(req.headers.get('Authorization')!=='Bearer '+env.SCOUT_ADMIN_TOKEN)
  return fail(401,'UNAUTHORIZED');
 if(env.MAIN_RECOVERY_CHECKPOINT_ENABLED!=='true')
  return fail(403,'MAIN_RECOVERY_CHECKPOINT_DISABLED');
 if(req.method!=='GET')return fail(405,'METHOD_NOT_ALLOWED');
 // The existing outer Worker forwards only pathname. Use a header, not a
 // query parameter, for the optional historical UTC epoch milliseconds.
 if(new URL(req.url).pathname!==MAIN_RECOVERY_PATH||new URL(req.url).search)
  return fail(400,'INVALID_RECOVERY_REQUEST');
 const at=req.headers.get('X-Main-Recovery-At');
 const requestedAt=at===null?null:Number(at);
 const now=clock();
 if(at!==null&&(!/^\d{13}$/.test(at)||!Number.isSafeInteger(requestedAt)||
    requestedAt>=now||now-requestedAt>=RETENTION_MS))
  return fail(400,'INVALID_HISTORICAL_RECOVERY_TIME');
 const storage=ctx.storage;
 if(isBusy()||!flat(storage.kv.get('runtime')))
  return fail(409,'MAIN_MUST_BE_PAUSED_FLAT_AND_IDLE');
 if(typeof storage.getCurrentBookmark!=='function'||
    (requestedAt!==null&&typeof storage.getBookmarkForTime!=='function'))
  return fail(503,'PITR_UNAVAILABLE');
 try{
  // No background work, external network, or storage mutation. Concurrency
  // gate prevents a simultaneous start/stop from invalidating the snapshot.
  return await ctx.blockConcurrencyWhile(async()=>{
   try{
    const raw=storage.kv.get('runtime');
    if(isBusy()||!flat(raw)||await storage.getAlarm()!==null)
     return fail(409,'MAIN_MUST_BE_PAUSED_FLAT_AND_IDLE');
    if(!money(raw.initial)||raw.initial!==100||!money(raw.cash)||raw.cash<0||
       !money(raw.realized))
     return fail(409,'MAIN_ACCOUNT_SNAPSHOT_UNVERIFIED');
    const rows=storage.sql.exec('SELECT data FROM trades').toArray();
    let sum=0;const tickers=new Set();
    for(const row of rows){
     const t=JSON.parse(row.data);
     if(!t||typeof t.ticker!=='string'||!t.ticker||tickers.has(t.ticker)||!money(t.pnl))
      return fail(409,'MAIN_TRADE_JOURNAL_UNVERIFIED');
     tickers.add(t.ticker);sum+=Math.round(t.pnl*100);
     if(!Number.isSafeInteger(sum))return fail(409,'MAIN_TRADE_JOURNAL_UNVERIFIED');
    }
    // After funding, contributed cash differs from seed + trading P&L.
    // This recovery helper deliberately does not assume a pre-funding cash equation.
    if(sum!==Math.round(raw.realized*100))
     return fail(409,'MAIN_JOURNAL_REALIZED_PNL_MISMATCH');
    const before=clock();
    const bookmark=requestedAt===null?await storage.getCurrentBookmark():
      await storage.getBookmarkForTime(requestedAt);
    if(!bookmarkValid(bookmark))return fail(503,'PITR_BOOKMARK_UNAVAILABLE');
    const after=clock();
    return ok({kind:requestedAt===null?'CURRENT_MAIN_RECOVERY_BOOKMARK':'APPROXIMATE_HISTORICAL_MAIN_RECOVERY_BOOKMARK',
     objectId:ctx.id.toString(),objectName:'v4-single-paper-scout',
     bookmark,requestedAt,lookupStartedAt:before,lookupCompletedAt:after,
     snapshot:{observedAt:before,initial:raw.initial,cash:raw.cash,realized:raw.realized,
      completedTrades:rows.length,monitoring:false,armed:false,open:null,pending:0,
      matchesBookmark:requestedAt===null},
     retentionDays:30,restoreExecuted:false,externalBackup:false});
   }catch{return fail(503,'MAIN_RECOVERY_LOOKUP_FAILED')}
  });
 }catch{return fail(503,'MAIN_RECOVERY_LOOKUP_FAILED')}
}
