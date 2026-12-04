// MAIN-only compact read-only export. No writes, trading changes or archive deletion.
// One synchronous DO request keeps account and trade totals at the same read boundary.
export const MAIN_CHECKPOINT_PATH='/v1/main-journal/checkpoint';
const ROW_LIMIT=100;
const RECONCILE_LIMIT=10000;
const MAX_BYTES=256*1024;
const cents=n=>typeof n==='number'&&Number.isFinite(n)&&Number.isSafeInteger(Math.round(n*100))&&Math.abs(n*100-Math.round(n*100))<1e-7?Math.round(n*100):null;
const failure=(status,error)=>({status,body:{error,paperOnly:true,readOnly:true}});
export function compactMainJournal(storage,isBusy,now=Date.now){
 if(isBusy())return failure(409,'MAIN_BUSY_RETRY');
 try{
  const raw=storage.kv.get('runtime'),sql=storage.sql;
  if(!raw||typeof raw.monitoring!=='boolean'||typeof raw.armed!=='boolean'||
    !Object.hasOwn(raw,'open')||!(raw.open===null||typeof raw.open==='object')||
    !Array.isArray(raw.pending)||cents(raw.initial)!==10000||cents(raw.cash)===null||cents(raw.realized)===null)
   return failure(409,'MAIN_ACCOUNT_STATE_UNVERIFIED');
  const count=sql.exec('SELECT COUNT(*) n FROM trades').toArray()[0]?.n;
  if(!Number.isSafeInteger(count)||count<0)return failure(409,'MAIN_TRADE_COUNT_UNVERIFIED');
  const rows=sql.exec('SELECT data FROM trades ORDER BY exit_at DESC,ticker DESC LIMIT ?',ROW_LIMIT).toArray();
  if(rows.length!==Math.min(count,ROW_LIMIT))return failure(409,'MAIN_RECENT_TRADE_COUNT_UNVERIFIED');
  let reconciled=false;
  if(count<=RECONCILE_LIMIT){
   const sums=sql.exec("SELECT COUNT(*) n, COALESCE(SUM(CASE WHEN json_type(data,'$.pnl') IN ('integer','real') AND ABS(json_extract(data,'$.pnl')*100-ROUND(json_extract(data,'$.pnl')*100))<0.0000001 THEN CAST(ROUND(json_extract(data,'$.pnl')*100) AS INTEGER) ELSE 0 END),0) pnl, COALESCE(SUM(CASE WHEN json_type(data,'$.pnl') IN ('integer','real') AND ABS(json_extract(data,'$.pnl')*100-ROUND(json_extract(data,'$.pnl')*100))<0.0000001 THEN 0 ELSE 1 END),0) invalid FROM trades").toArray()[0];
   reconciled=sums?.n===count&&sums?.invalid===0&&Number.isSafeInteger(sums?.pnl)&&sums.pnl===cents(raw.realized);
  }
  // Funding table is absent before first funding release. Never create it here.
  let deposits=0;
  if(sql.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='main_paper_funding'").toArray().length){
   deposits=sql.exec('SELECT COALESCE(SUM(amount_cents),0) n FROM main_paper_funding').toArray()[0]?.n;
   if(!Number.isSafeInteger(deposits)||deposits<0)return failure(409,'MAIN_FUNDING_LEDGER_UNVERIFIED');
  }
  const flat=raw.open===null&&raw.pending.length===0;
  const cashReconciled=flat?cents(raw.cash)===10000+deposits+cents(raw.realized):null;
  const stamp=now();
  const body={format:'ETH-15 Scout MAIN compact checkpoint',version:1,sourceSystem:'MAIN',
   paperOnly:true,readOnly:true,createdAt:new Date(stamp).toISOString(),anchor:stamp,
   account:{initial:raw.initial,cash:raw.cash,realized:raw.realized,trades:count,
    monitoring:raw.monitoring,armed:raw.armed,open:raw.open===null?null:{ticker:raw.open.ticker??null},
    pending:raw.pending.length,totalDeposits:deposits/100},
   evidence:{scope:'RECENT_TRADES_ONLY',rowLimit:ROW_LIMIT,byteLimit:MAX_BYTES,
    completeTradeHistory:false,fullRuntimeBackup:false,tradePnlReconciled:reconciled,
    reconciliationLimit:RECONCILE_LIMIT,flatCashReconciled:cashReconciled,flat,
    backendHistoryDeleted:false},trades:rows.map(r=>JSON.parse(r.data))};
  // Payload cap is a download limit only, never a storage retention limit.
  const size=()=>new TextEncoder().encode(JSON.stringify(body)).length;
  while(body.trades.length&&size()>MAX_BYTES)body.trades.pop();
  body.evidence.includedTrades=body.trades.length;
  if(size()>MAX_BYTES)return failure(413,'MAIN_CHECKPOINT_METADATA_TOO_LARGE');
  return {status:200,body};
 }catch{return failure(503,'MAIN_CHECKPOINT_UNAVAILABLE')}
}
