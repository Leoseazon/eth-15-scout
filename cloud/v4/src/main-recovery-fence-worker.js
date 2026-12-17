// ALTERNATE MAIN-ONLY INCIDENT ENTRYPOINT. NOT configured for deployment.
// If separately approved, use the SAME existing MAIN Worker, class, named
// object and namespace, never a new migration. This module deliberately has
// no trading engine, storage setup, feed, mutation or balance methods.
import {DurableObject} from 'cloudflare:workers';
import {fenceAuthorization,readFencedRecoveryEvidence} from './main-recovery-evidence.js';
const response=r=>Response.json(r.body,{status:r.status,headers:{
 'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const unavailable=()=>response({status:503,body:{error:'FENCE_UNAVAILABLE',readOnly:true,paperOnly:true}});
export class ScoutEngineV4 extends DurableObject {
 constructor(ctx,env){super(ctx,env);} // No storage access, even if full.
 async alarm(){} // Acknowledge without running or rescheduling. No deliberate mutation.
 async fetch(req){return response(await readFencedRecoveryEvidence(this.ctx,this.env,req));}
}
export default {
 async fetch(req,env){
  const denied=fenceAuthorization(env,req);
  if(denied)return response(denied);
  try{
   const stub=env.SCOUT_V4.getByName('v4-single-paper-scout');
   if(stub.id.toString()!==env.MAIN_RECOVERY_EXPECTED_OBJECT_ID)return unavailable();
   return await stub.fetch(req);
  }catch{return unavailable()}
 },
 async scheduled(){} // Deliberately no DO lookup, including on invalid flags.
};
