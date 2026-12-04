// Local-only, synthetic MAIN maintenance fixture. Never use for deployment.
import main,{ScoutEngineV4} from '../../src/main-only-worker.js';
export class LocalMaintenanceHarness extends ScoutEngineV4{
 async fetch(req){
  const path=new URL(req.url).pathname;
  if(this.env.LOCAL_MAINTENANCE_TEST!=='1')return new Response('Forbidden',{status:403});
  const s=this.ctx.storage;
  if(path==='/__fixture/seed'){
   if(s.kv.get('runtime'))throw Error('already seeded');
   const raw={monitoring:true,armed:true,initial:100,cash:59.79,realized:-40.21,
    open:{ticker:'LOCAL-OPEN'},pending:[],blocked:['LOCAL-ONE'],
    dailyRisk:{mode:'NORMAL'},lastMarket:'LOCAL-ONE'};
   s.transactionSync(()=>{
    s.kv.put('runtime',raw);
    s.sql.exec('INSERT INTO trades(ticker,exit_at,data) VALUES(?,?,?)','LOCAL-ONE',1,JSON.stringify({ticker:'LOCAL-ONE',pnl:-40.21}));
    s.sql.exec('INSERT INTO runtime_status(id,armed,monitoring,observed_at,last_market,last_error) VALUES(1,1,1,1,?,NULL)','LOCAL-ONE');
   });
   await s.setAlarm(Date.now()+3600000);return Response.json({ok:true});
  }
  if(path==='/__fixture/flat'){
   const raw=s.kv.get('runtime');s.kv.put('runtime',{...raw,open:null});return Response.json({ok:true});
  }
  if(path==='/__fixture/snapshot'){
   return Response.json({raw:s.kv.get('runtime'),alarm:await s.getAlarm(),
    trades:s.sql.exec('SELECT * FROM trades').toArray(),
    runtimeStatus:s.sql.exec('SELECT * FROM runtime_status').toArray()});
  }
  return super.fetch(req);
 }
}
export default {fetch(req,env,ctx){
 const path=new URL(req.url).pathname;
 if(path.startsWith('/__fixture/'))return env.SCOUT_V4.getByName('v4-single-paper-scout').fetch(req);
 // Direct binding bypass test: no outer Worker authentication.
 if(path.startsWith('/__direct/'))return env.SCOUT_V4.getByName('v4-single-paper-scout').fetch(new Request('https://internal/'+path.slice(10),req));
 return main.fetch(req,env,ctx);
}};
