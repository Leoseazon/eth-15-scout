/* ETH-15 Scout MAIN — one-time, auditable PAPER bankroll funding.
 * Never a scheduled or trade-decision action. No broker or real money API.
 * Requires admin authentication in the MAIN Worker, an explicit enable flag,
 * stopped monitoring, no open/pending position, and fresh cash/P&L/count checks.
 * The funding ledger, journal event and KV cash update are atomic.
 * NEVER rewrites initial=100, realized trading P&L or historical trades.
 */
export const MAIN_PAPER_FUNDING_ID='MAIN-ONE-TIME-CASH-RESTORE-TO-100-V1';
export const MAIN_PAPER_FUNDING_VERSION='V4-MAIN-FUNDING-PREDEPLOY-20261202-v2';
const TARGET_CENTS=10000;
const isInt=x=>Number.isSafeInteger(x);
export class PaperFundingRefusal extends Error {
 constructor(code,status=409){
  super(code);this.name='PaperFundingRefusal';this.code=code;this.status=status;
 }
}
const deny=(code,status)=>{throw new PaperFundingRefusal(code,status)};
function cents(n){
 if(typeof n!=='number'||!Number.isFinite(n))return null;
 const value=Math.round(n*100);
 return isInt(value)&&Math.abs(value/100-n)<1e-8?value:null;
}
const money=n=>(n/100).toFixed(2);
const parseMoney=s=>{
 if(typeof s!=='string'||!(/^-?(?:0|[1-9]\d{0,7})\.\d{2}$/).test(s))return null;
 const parts=s.match(/^(-?)(\d+)\.(\d{2})$/);
 if(!parts)return null;
 const v=(Number(parts[2])*100+Number(parts[3]))*(parts[1]==='-'?-1:1);
 return isInt(v)?v:null;
};
export function ensureMainFundingTable(sql){
 sql.exec('CREATE TABLE IF NOT EXISTS main_paper_funding('+
  'funding_id TEXT PRIMARY KEY,'+
  'created_at INTEGER NOT NULL,'+
  'amount_cents INTEGER NOT NULL CHECK(amount_cents>0),'+
  'prior_cash_cents INTEGER NOT NULL,'+
  'resulting_cash_cents INTEGER NOT NULL,'+
  'realized_pnl_cents INTEGER NOT NULL,'+
  'trade_count INTEGER NOT NULL,'+
  'data TEXT NOT NULL)');
}
export function paperFundingSummary(sql){
 const totals=sql.exec(
  'SELECT COUNT(*) AS count, COALESCE(SUM(amount_cents),0) AS totalCents FROM main_paper_funding'
 ).toArray()[0];
 const last=sql.exec(
  'SELECT data FROM main_paper_funding ORDER BY created_at DESC LIMIT 1'
 ).toArray()[0];
 return {paperOnly:true,count:Number(totals?.count||0),
  totalDeposits:money(Number(totals?.totalCents||0)),
  lastDeposit:last?JSON.parse(last.data):null,
  note:'Funding is not trading P&L; original historical bankroll is unchanged.'};
}
function readTradeCount(sql){
 const r=sql.exec('SELECT COUNT(*) AS count FROM trades').toArray()[0];
 const n=Number(r?.count);
 if(!isInt(n)||n<0)deny('TRADE_COUNT_UNAVAILABLE');
 return n;
}
function recorded(sql){
 const r=sql.exec('SELECT data FROM main_paper_funding WHERE funding_id=?',
  MAIN_PAPER_FUNDING_ID).toArray()[0];
 return r?JSON.parse(r.data):null;
}
function fundingReadiness(raw,tradeCount){
 if(!raw||typeof raw!=='object')deny('NO_PERSISTED_MAIN_RUNTIME');
 if(raw.monitoring!==false||raw.armed!==false)deny('PAUSE_MAIN_MONITORING_FIRST');
 if(raw.open===undefined)deny('MAIN_FLAT_POSITION_UNVERIFIED');
 if(raw.open!==null)deny('MAIN_OPEN_POSITION_PRESENT');
 if(!Array.isArray(raw.pending)||raw.pending.length!==0)
  deny('UNRESOLVED_MAIN_PAPER_SETTLEMENTS');
 const current=cents(raw.cash),realized=cents(raw.realized),original=cents(raw.initial);
 if(current===null||realized===null||original===null)
  deny('INVALID_PAPER_LEDGER_BALANCES');
 if(original!==TARGET_CENTS)deny('ORIGINAL_INITIAL_BANKROLL_CHANGED');
 if(current>=TARGET_CENTS)deny('NO_POSITIVE_DEPOSIT_NEEDED');
 if(current<0)deny('NEGATIVE_PAPER_CASH_REQUIRES_AUDIT');
 if(!isInt(tradeCount)||tradeCount<0)deny('TRADE_COUNT_UNAVAILABLE');
 return {current,realized,tradeCount,amount:TARGET_CENTS-current};
}
// Only the first deposit is permitted. When flat, reconcile both the runtime
// balance equation and every completed trade's cent-denominated P&L.
function assertFlatReconciled(sql,q){
 if(q.current!==TARGET_CENTS+q.realized)deny('MAIN_FLAT_CASH_RECONCILIATION_FAILED');
 const rows=sql.exec('SELECT data FROM trades').toArray();
 if(rows.length!==q.tradeCount)deny('MAIN_JOURNAL_COUNT_MISMATCH');
 let sum=0;
 for(const row of rows){
  let trade;
  try{trade=JSON.parse(row.data)}catch{deny('MAIN_JOURNAL_PNL_UNAVAILABLE')}
  const n=cents(trade?.pnl);
  if(n===null||!isInt(sum+n))deny('MAIN_JOURNAL_PNL_UNAVAILABLE');
  sum+=n;
 }
 if(sum!==q.realized)deny('MAIN_JOURNAL_REALIZED_PNL_MISMATCH');
}
export function previewMainPaperFunding({sql,raw}){
 const tradeCount=readTradeCount(sql),existing=recorded(sql);
 if(existing)return {status:'ALREADY_FUNDED',paperOnly:true,
  receipt:existing,monitoring:raw?.monitoring??null};
 try{
  const count=sql.exec('SELECT COUNT(*) AS count FROM main_paper_funding').toArray()[0];
  if(Number(count?.count)!==0)deny('ONLY_ONE_TOPUP_PER_MAIN_ACCOUNT_ALLOWED');
  const q=fundingReadiness(raw,tradeCount);
  assertFlatReconciled(sql,q);
  return {status:'ELIGIBLE_WHEN_APPROVED',paperOnly:true,
   currentCash:money(q.current),requiredDeposit:money(q.amount),
   targetCash:money(TARGET_CENTS),realizedPnl:money(q.realized),
   completedTrades:q.tradeCount,mainPaused:true,
   warning:'Read-only estimate; no funding transaction has been made.'};
 }catch(e){
  if(e instanceof PaperFundingRefusal)return {status:'BLOCKED',paperOnly:true,reason:e.code};
  throw e;
 }
}
function validateRequest(req){
 if(!req||typeof req!=='object'||Array.isArray(req))deny('INVALID_FUNDING_REQUEST',400);
 const keys=Object.keys(req).sort();
 const expected=['confirmation','expectedCash','expectedRealized','expectedTrades','approvedReleaseId'].sort();
 if(keys.length!==expected.length||keys.some((x,i)=>x!==expected[i]))
  deny('FUNDING_REQUEST_FIELDS_INVALID',400);
 if(req.confirmation!=='CONFIRM_MAIN_PAPER_DEPOSIT_TO_100')
  deny('EXPLICIT_CONFIRMATION_REQUIRED',403);
 const cash=parseMoney(req.expectedCash),realized=parseMoney(req.expectedRealized);
 if(cash===null||realized===null||!isInt(req.expectedTrades)||req.expectedTrades<0)
  deny('FUNDING_PRECONDITIONS_INVALID',400);
 if(typeof req.approvedReleaseId!=='string'||!(/^[a-f0-9]{40}$/).test(req.approvedReleaseId))
  deny('APPROVED_RELEASE_ID_REQUIRED',400);
 return {cash,realized,trades:req.expectedTrades,releaseId:req.approvedReleaseId};
}
// The caller must authenticate the MAIN-only admin bearer, verify the
// funding action flag, and await any active MAIN engine tick first.
export function commitMainPaperFunding({storage,request,now=Date.now()}){
 if(!storage?.sql||!storage?.kv||typeof storage.transactionSync!=='function')
  deny('DURABLE_OBJECT_STORAGE_REQUIRED',500);
 if(!isInt(now)||now<=0)deny('INVALID_COMMIT_TIME',400);
 const x=validateRequest(request);
 let outcome;
 storage.transactionSync(()=>{
  const sql=storage.sql;
  const old=recorded(sql);
  if(old){
   if(old.beforeCash!==money(x.cash)||old.realizedPnl!==money(x.realized)||
      old.completedTrades!==x.trades||old.approvedReleaseId!==x.releaseId)
    deny('FUNDING_ID_ALREADY_USED_FOR_ANOTHER_SNAPSHOT');
   outcome={status:'ALREADY_APPLIED',paperOnly:true,receipt:old};
   return;
  }
  const count=sql.exec('SELECT COUNT(*) AS count FROM main_paper_funding').toArray()[0];
  if(Number(count?.count)!==0)deny('ONLY_ONE_TOPUP_PER_MAIN_ACCOUNT_ALLOWED');
  const raw=storage.kv.get('runtime');
  const actualCount=readTradeCount(sql),q=fundingReadiness(raw,actualCount);
  if(x.cash!==q.current||x.realized!==q.realized||x.trades!==q.tradeCount)
   deny('MAIN_SNAPSHOT_CHANGED_REPREVIEW_REQUIRED');
  assertFlatReconciled(sql,q);
  const receipt={id:MAIN_PAPER_FUNDING_ID,kind:'PAPER_FUNDING_DEPOSIT',
   asOf:now,beforeCash:money(q.current),amount:money(q.amount),
   afterCash:money(TARGET_CENTS),realizedPnl:money(q.realized),
   completedTrades:q.tradeCount,originalStartingBankroll:'100.00',
   approvedReleaseId:x.releaseId,purpose:'RESTORE_MAIN_PAPER_CASH_TO_100',
   paperOnly:true,fillVerified:false,
   note:'External simulated funding only; NOT paper trading income'};
  sql.exec('INSERT INTO main_paper_funding('+
   'funding_id,created_at,amount_cents,prior_cash_cents,resulting_cash_cents,'+
   'realized_pnl_cents,trade_count,data) VALUES (?,?,?,?,?,?,?,?)',
   MAIN_PAPER_FUNDING_ID,now,q.amount,q.current,TARGET_CENTS,
   q.realized,q.tradeCount,JSON.stringify(receipt));
  const event={time:now,type:'PAPER FUNDING',ticker:'',
   msg:'One-time simulated deposit $'+money(q.amount)+
   ' changed available cash from $'+money(q.current)+
   ' to $100.00; trading P&L unchanged'};
  sql.exec('INSERT INTO events(key,happened_at,data) VALUES(?,?,?)',
   'MAIN_PAPER_FUNDING:'+MAIN_PAPER_FUNDING_ID,now,JSON.stringify(event));
  // Durable Object transaction atomically saves SQL + KV runtime cash.
  storage.kv.put('runtime',{...raw,cash:TARGET_CENTS/100});
  outcome={status:'APPLIED',paperOnly:true,receipt};
 });
 return outcome;
}
