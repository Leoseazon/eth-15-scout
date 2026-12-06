'use strict';
/* V4 lightweight private status strip. Consumes the EXISTING authenticated
 * dashboard poll; ZERO extra HTTP/Cloudflare API requests or write operations.
 * Checks operational availability, not statistical forecast correctness.
 */
(function(){
 const $=id=>document.getElementById(id);
 const bar=$('v4-health'),state=$('v4-health-state'),
  message=$('v4-health-message'),age=$('v4-health-age'),
  detail=$('v4-health-detail'),list=$('v4-health-list'),
  toggle=$('v4-health-details');
 if(!bar||!state||!message||!age||!detail||!list||!toggle)return;
 let lastData=null,lastFetchedAt=0,networkFailureAt=null;
 const firstFault=new Map();
 const maxAge=60000,grace=30000;
 const model=globalThis.V4HealthModel;
 if(!model)return;
 const time=x=>Number.isSafeInteger(x)&&x>1000000000000?x:null;
 const activeAge=(x,now)=>{const t=time(x);return t===null?null:now-t};
 const issue=(code,severity,text,fix,{delay=false}={})=>
  ({code,severity,text,fix,delay});
 // Safe diagnostic categories only. Never show raw provider messages, stack
 // traces, account data, or secrets. No extra network requests.
 const diagnoseEngine=s=>{
  const raw=String(s?.lastError||'');
  const rateLimited=x=>/too many requests|rate.?limit|cooldown|429/i.test(x);
  if(/v4_decision_processing_error/i.test(raw))
   return {text:'V4 paper decision processing failed on the latest tick.',
    fix:'Possible decision-code regression. Check V4 Worker logs; consider the prior tested release if recurring.'};
  if(/uncaught cloud tick/i.test(raw))
   return {text:'V4 engine threw an uncaught processing error.',
    fix:'Inspect V4 Durable Object/Worker logs before trusting new entry eligibility.'};
  for(const [key,label] of [
   ['kraken5m','Kraken 5-minute candles'],
   ['kraken1m','Kraken 1-minute candles'],
   ['krakenTicker','Kraken ETH ticker'],
   ['kalshi','Kalshi market feed']]){
   const check=s?.feedChecks?.[key];
   const affected=new RegExp(key,'i').test(raw)||
    (check?.ok===false&&typeof check.error==='string'&&
     raw.includes(String(check.error).slice(0,70)));
   if(!affected)continue;
   const limited=rateLimited(raw)||rateLimited(String(check?.error||''));
   return {text:label+' '+(limited?'was rate-limited or is cooling down.':
    /stale|latest closed candle/i.test(raw+' '+(check?.error||''))?
     'did not pass the freshness check.':'failed validation during the latest tick.'),
    fix:'New paper BUYs require valid feeds. Inspect feed checks and Worker logs; Kalshi-book protective exits remain separate.'};
  }
  if(/entryindicators/i.test(raw))
   return {text:'Kraken indicator calculation failed on the latest tick.',
    fix:'Check completed-candle freshness and Worker logs.'};
  if(/recorder:/i.test(raw))
   return {text:'V4 paper quote or research recording failed.',
    fix:'Check Durable Object SQLite and Worker logs; verify journal health.'};
  if(/kalshi/i.test(raw))
   return {text:'A Kalshi market-data operation failed.',
    fix:'Check Kalshi price/target feed and Worker logs.'};
  return {text:'V4 reported an error with an as-yet-unidentified source.',
   fix:'Inspect authenticated status.lastError and feedChecks, or the V4 Worker logs.'};
 };
 const fault=(code,now)=>{
  const old=firstFault.get(code);
  // Redrawing a cached response cannot prove persistence. Long gaps in
  // observations are missing evidence, not a continuous outage.
  if(!old||now<old.last||now-old.last>45000){
   firstFault.set(code,{first:now,last:now});return 0;
  }
  old.last=now;return now-old.first;
 };
 const add=(issues,item,now)=>{
  if(item.delay){
   const howLong=fault(item.code,now);
   issues.push({...item,severity:howLong>=grace?'error':'warning'});
  }else issues.push(item);
 };
 function evaluate(data,now){
  const s=data?.status||{},issues=[];
  const running=s.monitoring===true,paper=s.paperMode==='enabled'||
    s.settlementPaperAllowed===true,open=s.open?.strategy==='V4_SETTLEMENT_FIRST';
  const liveMarket=s.lastMarket||s.open?.ticker||null;
  const clock=model.timing(data,now),tickAge=clock.tickAge;
  const sampleAt=clock.response||lastFetchedAt;
  const hasActiveMarket=typeof liveMarket==='string'&&
    liveMarket.startsWith('KXETH15M-');
  if(networkFailureAt!==null&&lastFetchedAt<=networkFailureAt){
   add(issues,issue('DASHBOARD_LINK','error',
    'Dashboard connection lost; displayed market information may be old.',
    'Check internet/Cloudflare viewer; refresh and sign in again.'),sampleAt);
  }
  if(running){
   if(clock.heartbeat==='STALE_AT_SERVER'){
    add(issues,issue('ENGINE_STALLED','error',
      'Engine heartbeat was stale at the server observation.',
      'Check V4 Worker alarms, logs and deployment; verify a new server tick.'),sampleAt);
   }else if(clock.heartbeat!=='READY'){
    add(issues,issue('ENGINE_HEARTBEAT_UNVERIFIED','warning',
      'Engine heartbeat cannot be verified from this snapshot.',
      'Check fresh viewer response and server observation time.'),sampleAt);
   }
   if(clock.displayDelayed){
    add(issues,issue('DISPLAY_DELAYED','warning',
      'Dashboard snapshot delayed; live engine state is not verified.',
      'Check viewer refresh and connection. This alone is not an engine stall.'),sampleAt);
   }
   if(clock.heartbeat==='READY'&&
      typeof s.lastError==='string'&&s.lastError.trim()){
    const diagnostic=diagnoseEngine(s);
    add(issues,issue('ENGINE_ERROR','error',
      diagnostic.text,diagnostic.fix),sampleAt);
   }
  }
  // Only check REQUIRED live-paper inputs when a paper engine is running.
  // Optional research archives are intentionally off and are NOT failures.
  if(running&&paper&&hasActiveMarket&&clock.heartbeat==='READY'){
   const book=model.book(s,now);
   if(book.code==='SEQUENCE_RESYNC_REQUIRED'||book.code==='BOOK_CROSSED'){
    add(issues,issue('BOOK_SEQUENCE','error',
      'Kalshi book was invalid at the server observation.',
      'Check book resynchronization and WebSocket connection.'),sampleAt);
   }else if(book.code==='MARKET_SUBSCRIPTION_SWITCH'){
    add(issues,issue('BOOK_ROLLOVER','warning',
      'Kalshi subscription is switching contracts.',
      'Confirm the next same-ticker snapshot.',{delay:true}),sampleAt);
   }else if(book.engineSnapshotFresh){
    if(book.code==='BOOK_AGED_DURING_VIEWER_POLL')
     add(issues,issue('BOOK_DISPLAY_AGED','warning',
      'Book was fresh at the server; displayed snapshot has aged.',
      'MAIN still requires fresh execution evidence. This is not a feed outage.'),sampleAt);
   }else{
    add(issues,issue('KALSHI_BOOK','warning',
      'Kalshi book unavailable or stale at the server observation: '+book.code.replace(/_/g,' ')+'.',
      'Check authenticated WebSocket, ticker and latest book receipt.',{delay:true}),sampleAt);
   }
   if(!s.armed&&s.dailyRisk?.mode!=='HARD'){
    add(issues,issue('PAPER_NOT_ARMED','warning',
     'Paper simulator is configured but not armed.',
     'Verify V4 monitoring state and paper-only release flags.'),sampleAt);
   }
   const checks=s.feedChecks||{};
   const names=[['kalshi','Kalshi market/target'],
     ['kraken1m','Kraken 1-minute candles'],
     ['kraken5m','Kraken 5-minute candles'],
     ['krakenTicker','Kraken ETH price']];
   for(const [key,label] of names){
    const c=checks[key],ageCheck=activeAge(c?.checkedAt,now);
    if(c&&c.ok===false&&ageCheck!==null&&ageCheck<=maxAge){
     add(issues,issue('FEED_'+key,'warning',label+' feed failed validation.',
       'Inspect source freshness and V4 feed logs.',{delay:true}),sampleAt);
    }
   }
   const index=s.officialIndexFeedCheck||{};
   const recentIndex=activeAge(index.at,now);
   if(recentIndex!==null&&recentIndex>=0&&recentIndex<=maxAge&&
      typeof index.state==='string'&&
      (/^HTTP_/.test(index.state)||index.state==='CREDENTIALS_NOT_CONFIGURED')&&
      index.fresh===false){
    add(issues,issue('OFFICIAL_INDEX','warning',
      'Official ETHUSD_RTI index is unavailable or stale.',
      'Check Kalshi index access, authentication and source timestamp.',{delay:true}),sampleAt);
   }
   if(open&&s.open?.liveConfidence?.status==='UNAVAILABLE'){
    add(issues,issue('CONFIDENCE_UNAVAILABLE','warning',
      'Held-position confidence cannot be updated from valid sources.',
      'Check index, Kraken candles and Kalshi book freshness.'),sampleAt);
   }
  }
  // Verification/research failures are informative but do not imply a failed
  // BUY/SELL: the actual paper ledger is kept separately.
  if(running&&paper&&s.dailyRisk?.mode==='HARD'){
   add(issues,issue('DAILY_RISK_HALT','warning',
    'Daily paper risk limit reached; new entries are intentionally blocked.',
    'Review paper P&L and risk controls. Do not override the halt.'),sampleAt);
  }
  if(running&&paper&&data?.activity?.journalAvailable===false){
   add(issues,issue('JOURNAL_VIEW','warning',
    'Recent paper journal could not be read by the dashboard.',
    'Check the private viewer journal endpoint; paper execution still requires its own ledger.'),sampleAt);
  }
  if(running&&typeof data?.marketError==='string'&&data.marketError){
   add(issues,issue('CHART_REFERENCE','warning',
    'Dashboard chart reference is temporarily unavailable.',
    'Check Kraken chart requests; verify trading data independently.'),sampleAt);
  }
  if(running&&typeof s.lastResearchError==='string'&&
      s.lastResearchError.length>0&&tickAge!==null&&tickAge<=maxAge){
    add(issues,issue('RESEARCH_JOURNAL','warning',
      'Supplementary research logging reported an error.',
      'Check V4 SQLite research journal and Worker logs.'),sampleAt);
  }
  if(running&&typeof s.lastWindowScanError==='string'&&
      s.lastWindowScanError.length>0&&(open||Number(s.pending)>0)){
    add(issues,issue('SETTLEMENT_SCAN','warning',
      'Official outcome verification is temporarily unavailable.',
      'Check Kalshi result endpoint; unsettled paper positions remain pending.'),sampleAt);
  }
  // Forget recovered fault timers. Temporary 15m rollover/reconnect
  // should clear on the next verified healthy snapshot, not stay red forever.
  const activeCodes=new Set(issues.map(x=>x.code));
  for(const key of firstFault.keys())if(!activeCodes.has(key))firstFault.delete(key);
  issues.sort((a,b)=>Number(b.severity==='error')-Number(a.severity==='error'));
  let mode='healthy',title='No detected system issues';
  if(issues.some(x=>x.severity==='error')){
   mode='error';title='System issue detected';
  }else if(issues.length){
   mode='warning';title='System needs attention';
  }else if(!running){
   mode='idle';title=paper?'Paper monitoring paused':'Paper simulator not active';
  }else if(!paper){
   mode='idle';title='Research monitoring active · paper disabled';
  }
  return {mode,title,issues,at:now,running,paper,tickAge};
 }
 function render(){
  if(!lastData){
   bar.dataset.level='idle';
   state.textContent=networkFailureAt!==null?'Connection unavailable':'Waiting for dashboard';
   message.textContent=networkFailureAt!==null?
    'Unable to reach the private viewer. Sign in or check the connection.':
    'Sign in to verify engine and feed health.';
   age.textContent='—';
   list.replaceChildren();
   toggle.hidden=true;
   return;
  }
  const now=Date.now(),result=evaluate(lastData,now);
  bar.dataset.level=result.mode;
  state.textContent=result.title;
  message.textContent=result.issues.length?
   result.issues[0].text+(result.issues.length>1?
    ' · +'+(result.issues.length-1)+' more':''):
   result.mode==='healthy'?'Engine is reporting; no monitored error is active.':
    result.mode==='idle'?'No paper entries expected in this mode.':
    'Monitoring continues with reduced data availability.';
  age.textContent=result.tickAge===null?'Tick unknown':
   result.tickAge<0?'Clock mismatch':
   'Last engine tick '+Math.round(result.tickAge/1000)+'s ago';
  list.replaceChildren();
  for(const x of result.issues.slice(0,6)){
   const li=document.createElement('li');
   const name=document.createElement('strong');
   name.textContent=x.code.replace(/_/g,' ');
   const description=document.createElement('span');
   description.textContent=x.text+' '+x.fix;
   li.append(name,description);list.append(li);
  }
  toggle.hidden=result.issues.length===0;
  if(result.issues.length===0)toggle.open=false;
 }
 document.addEventListener('v4:dashboard-health',e=>{
  if(e?.detail?.paperOnly!==true||e.detail.readOnly!==true)return;
  lastData=e.detail;lastFetchedAt=Date.now();networkFailureAt=null;render();
 });
 document.addEventListener('v4:dashboard-error',()=>{
  if(networkFailureAt===null)networkFailureAt=Date.now();
  render();
 });
 document.addEventListener('v4:dashboard-reset',()=>{
  lastData=null;lastFetchedAt=0;networkFailureAt=null;
  firstFault.clear();render();
 });
 // Only local clock / UI freshness updates, never an additional network poll.
 setInterval(()=>{if(!document.hidden)render()},15000);
 render();
})();
