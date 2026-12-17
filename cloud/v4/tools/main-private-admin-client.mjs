// Explicit operator-only local client. Never deploy or expose this helper publicly.
const routes=new Map([
 ['/v1/main-maintenance/pause-flat','POST'],
 ['/v1/main-recovery/checkpoint','GET'],
 ['/v1/main-recovery/fenced-bookmark','GET'],
 ['/v1/main-recovery/archive-plan','GET'],
 ['/v1/main-funding/preview','GET'],
 ['/v1/main-funding/commit','POST'],
 ['/v1/start','POST'],
 ['/v1/status','GET']
]);
const no=(status,error)=>Response.json({error},{status,headers:{'Cache-Control':'no-store'}});
export default {async fetch(req,env){
 const u=new URL(req.url);
 if(!['localhost','127.0.0.1','[::1]'].includes(u.hostname)||u.search||req.headers.has('Origin'))
  return no(403,'LOCAL_OPERATOR_ONLY');
 if(routes.get(u.pathname)!==req.method)return no(404,'ROUTE_NOT_ALLOWED');
 const auth=req.headers.get('Authorization');
 if(!auth||!auth.startsWith('Bearer ')||auth.length<39)return no(401,'ADMIN_CREDENTIAL_REQUIRED');
 if(!env.MAIN_ADMIN)return no(503,'PRIVATE_MAIN_BINDING_UNAVAILABLE');
 const h=new Headers({Authorization:auth});
 for(const n of ['X-Main-Confirm','X-Main-Recovery-At','X-Main-Archive-Start','X-Main-Archive-End','Content-Type'])
  if(req.headers.has(n))h.set(n,req.headers.get(n));
 let body;
 if(u.pathname==='/v1/main-funding/commit'){
  body=await req.text();if(body.length>1024)return no(413,'REQUEST_TOO_LARGE');
 }else if(req.body!==null)return no(400,'UNEXPECTED_BODY');
 try{return await env.MAIN_ADMIN.fetch(new Request('https://main.internal'+u.pathname,{method:req.method,headers:h,body}))}
 catch{return no(503,'PRIVATE_MAIN_REQUEST_FAILED')}
}};
