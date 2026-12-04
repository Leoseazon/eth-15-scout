// MAIN-only maintenance. No strategy change, automatic pause, restore or funding.
export const MAIN_MAINTENANCE_PATH='/v1/main-maintenance/pause-flat';
export function mainAdminAuthorized(env,req){
 return typeof env.SCOUT_ADMIN_TOKEN==='string'&&env.SCOUT_ADMIN_TOKEN.length>0&&
  req.headers.get('Authorization')==='Bearer '+env.SCOUT_ADMIN_TOKEN;
}
const no=(status,error)=>({status,body:{error,paperOnly:true}});
const flat=r=>r&&r.open===null&&Array.isArray(r.pending)&&r.pending.length===0&&
 typeof r.monitoring==='boolean'&&typeof r.armed==='boolean';
export async function pauseMainFlat(ctx,env,req,isBusy,stopStreams,clock=Date.now){
 if(!mainAdminAuthorized(env,req))return no(401,'Unauthorized');
 if(env.MAIN_RECOVERY_CHECKPOINT_ENABLED!=='true')return no(403,'MAIN_MAINTENANCE_DISABLED');
 if(req.method!=='POST')return no(405,'METHOD_NOT_ALLOWED');
 if(req.headers.get('X-Main-Confirm')!=='PAUSE_FLAT_MAIN')return no(400,'MAIN_PAUSE_CONFIRMATION_REQUIRED');
 if(isBusy())return no(409,'MAIN_BUSY_RETRY_LATER');
 const s=ctx.storage;
 try{return await ctx.blockConcurrencyWhile(async()=>{
  try{
   const raw=s.kv.get('runtime');
   if(isBusy()||!flat(raw))return no(409,'MAIN_NOT_VERIFIED_FLAT_AND_IDLE');
   // Persist only the two activation flags; preserve every other runtime field.
   s.transactionSync(()=>{
    s.kv.put('runtime',{...raw,monitoring:false,armed:false});
    s.sql.exec('UPDATE runtime_status SET monitoring=0, armed=0, observed_at=? WHERE id=1',clock());
   });
   // If teardown fails, stay paused and refuse a successful receipt.
   stopStreams();
   await s.deleteAlarm();
   await s.sync();
   if(await s.getAlarm()!==null)return no(503,'MAIN_PAUSED_ALARM_UNVERIFIED');
   return {status:200,body:{paperOnly:true,monitoring:false,armed:false,open:null,pending:0,pausedAt:clock()}};
  }catch{return no(503,'MAIN_PAUSE_INCOMPLETE_CHECK_STATUS')}
 })}catch{return no(503,'MAIN_PAUSE_INCOMPLETE_CHECK_STATUS')}
}
