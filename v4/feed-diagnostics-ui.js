'use strict';
/* V4 FEED DIAGNOSTIC — observational only; never makes network calls.
 * Uses EXISTING 15s authenticated dashboard-health events, keeps at most
 * 180 distinct-engine-tick samples in volatile browser memory and can
 * export ONLY sanitized reason codes (no tokens, order prices, or keys).
 * It does not enable/disable paper trading or change any price freshness gate.
 */
(function(){
 const root=document.getElementById('v4-feed-diagnostics');
 if(!root)return;
 const field=id=>document.getElementById('v4-feed-diag-'+id);
 const put=(id,value)=>{const el=field(id);if(el)el.textContent=String(value)};
 const MAX=180,MAX_AGE=60000;
 const model=globalThis.V4HealthModel;if(!model)return;
 let samples=[],refreshSamples=[],lastTick=0,lastResponse=0,viewerUnavailable=false;
 const validMs=n=>Number.isSafeInteger(n)&&n>1000000000000;
 const age=(at,now)=>validMs(at)?now-at:null;
 const safeCode=v=>typeof v==='string'&&/^[A-Z][A-Z0-9_]{0,59}$/.test(v)?v:'UNKNOWN';
 const faultCode=e=>{
  const x=String(e||'');
  if(/too many requests|rate.?limit|\b429\b/i.test(x))return 'RATE_LIMIT';
  if(/cooldown|cooling.down/i.test(x))return 'COOLDOWN';
  if(/latest closed candle|stale|freshness|timestamp/i.test(x))return 'CANDLE_STALE';
  if(/unavailable|missing|invalid|incomplete/i.test(x))return 'INVALID_DATA';
  if(/HTTP [1-5][0-9][0-9]/i.test(x))return 'PROVIDER_HTTP_ERROR';
  return 'FEED_ERROR';
 };
 function kraken(check,now){
  const delta=age(check?.checkedAt,now);
  if(delta===null||delta< -5000||delta>MAX_AGE)return 'CHECK_UNAVAILABLE';
  if(check.ok===true)return 'READY';
  if(check.ok===false)return faultCode(check.error);
  return 'CHECK_UNVERIFIED';
 }
 function officialIndex(s,now){
  const x=s.officialIndexFeedCheck||{},delta=age(x.at,now);
  if(delta===null||delta< -5000||delta>MAX_AGE)return 'NOT_VERIFIED_RECENTLY';
  if(x.fresh===true)return 'READY';
  if(x.state==='SKIPPED_NO_FRESH_WS_BOOK')return 'SKIPPED_BOOK_GATE';
  if(x.state==='SKIPPED_OTHER_ENTRY_PREREQUISITE')return 'SKIPPED_OTHER_GATE';
  if(x.state==='NOT_YET_CHECKED')return 'NOT_CHECKED';
  return 'UNAVAILABLE_OR_STALE';
 }
 function classify(data,now){
  const s=data.status||{},clock=model.timing(data,now);
  const engine=clock.heartbeat==='STALE_AT_SERVER'?'TICK_STALE':
   clock.heartbeat!=='READY'?'TICK_UNVERIFIED':
   s.monitoring===true?'RUNNING':'MONITORING_PAUSED';
  return {at:now,engineTickAt:validMs(s.lastTick)?s.lastTick:null,
   engine,book:model.book(s,now),
   heartbeat:clock.heartbeat,display:clock.displayDelayed?'DISPLAY_DELAYED':'RECEIVED',
   serverResponseAt:clock.response,statusReadTimingSource:clock.source,
   kraken1m:kraken(s.feedChecks?.kraken1m,now),
   kraken5m:kraken(s.feedChecks?.kraken5m,now),
   index:officialIndex(s,now),
   engineBuyDataReady:s.paperFeedHealth?.liveSourcesReady===true,
   indexNote:'SKIPPED_* is a prerequisite gate, not proof of index outage'};
 }
 function count(key,value){
  return samples.reduce((n,s)=>n+((key==='book'?s.book.code:s[key])===value?1:0),0);
 }
 // Start/end are OBSERVATION bounds from sampled dashboard ticks, not
 // exact exchange outage times. A 45s observation gap begins a new episode.
 function episodes(key){
  const out=[];let run=null,lastAt=0;
  const ignore=new Set(['READY','NO_ACTIVE_MARKET','STREAM_DISABLED',
    'CHECK_UNAVAILABLE','CHECK_UNVERIFIED','NOT_VERIFIED_RECENTLY',
    'BOOK_AGED_DURING_VIEWER_POLL']);
  for(const s of samples){
   const code=key==='book'?s.book.code:s[key];
   const bad=!ignore.has(code);
   if(!bad){if(run){run.recovered=true;out.push(run);run=null}lastAt=s.at;continue}
   if(!run||run.reason!==code||s.at-lastAt>45000){
    if(run)out.push(run);
    run={reason:code,firstObservedAt:s.at,lastObservedAt:s.at,
     observedBadTicks:0,recovered:false};
   }
   run.lastObservedAt=s.at;run.observedBadTicks++;lastAt=s.at;
  }
  if(run)out.push(run);
  return out.slice(-100).map(e=>({...e,
   observedSpanMs:e.lastObservedAt-e.firstObservedAt}));
 }
 function show(row){
  put('book',row.book.code.replaceAll('_',' ')+
   (row.book.ageSec!==null?' · last update ~'+row.book.ageSec+'s ago':'')+
   (row.book.lastFailure&&row.book.lastFailure!=='UNKNOWN'?' · '+row.book.lastFailure:''));
  put('kraken','1m '+row.kraken1m.replaceAll('_',' ')+' · 5m '+row.kraken5m.replaceAll('_',' '));
  put('index',row.index.replaceAll('_',' '));
  put('latest',row.engine==='RUNNING'?'Engine reporting · '+(row.engineBuyDataReady?'all required entry sources reported ready':'entry sources not fully verified'):
   row.engine.replaceAll('_',' '));
  const bookReady=samples.filter(s=>s.book.engineSnapshotFresh).length,r1=count('kraken1m','READY'),r5=count('kraken5m','READY');
  put('coverage',samples.length+' distinct engine ticks · server book fresh on '+bookReady+
   ', Kraken 1m ready on '+r1+', Kraken 5m ready on '+r5+
   ' · local observations only, not unique trading rounds');
  const btn=field('export');
  if(btn)btn.disabled=refreshSamples.length===0;
 }
 function reset(){
  samples=[];refreshSamples=[];lastTick=0;lastResponse=0;viewerUnavailable=false;
  for(const id of ['book','kraken','index','latest','coverage'])put(id,'Waiting for authenticated dashboard data');
  const btn=field('export');if(btn)btn.disabled=true;
 }
 function exportFile(){
  if(!refreshSamples.length)return;
  const payload={format:'ETH-15 Scout V4 browser feed diagnostic',version:2,
   generatedAt:new Date().toISOString(),readOnly:true,paperOnly:true,
   sources:'Existing authenticated dashboard refresh only; no additional market requests',
   retention:'Last 180 distinct observed running engine ticks and last 180 distinct viewer responses; not continuous server history',
   timestamps:'observedAt is browser clock; engineTickAt is server clock; neither proves exchange event time',
   sampleCount:samples.length,refreshSampleCount:refreshSamples.length,
   refreshObservations:refreshSamples,
   observedIssueEpisodes:{kalshiBook:episodes('book'),kraken1m:episodes('kraken1m'),kraken5m:episodes('kraken5m')},
   episodeNote:'Start/end timestamps bound observations only; do not assume exact outage duration or missed fills',
   observations:samples};
  const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
  const u=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=u;a.download='ETH15-V4-Feed-Diagnostics-'+
   new Date().toISOString().replace(/[:.]/g,'-')+'.json';
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(u),2000);
 }
 const button=field('export');if(button)button.addEventListener('click',exportFile);
 document.addEventListener('v4:dashboard-health',ev=>{
  const data=ev.detail;
  if(data?.paperOnly!==true||data?.readOnly!==true)return;
  const now=Date.now(),row=classify(data,now),tick=row.engineTickAt;
  viewerUnavailable=false;
  if(Number.isSafeInteger(row.serverResponseAt)&&row.serverResponseAt>lastResponse){
   lastResponse=row.serverResponseAt;refreshSamples.push(row);
   if(refreshSamples.length>MAX)refreshSamples.shift();
  }
  if(tick!==null&&row.engine==='RUNNING'&&tick>lastTick){
   lastTick=tick;
   samples.push(row);
   if(samples.length>MAX)samples.shift();
  }
  show(row);
 });
 document.addEventListener('v4:dashboard-error',()=>{
  viewerUnavailable=true;
  put('latest','Viewer refresh unavailable · previously sampled data not live');
 });
 document.addEventListener('v4:dashboard-reset',reset);
 reset();
})();