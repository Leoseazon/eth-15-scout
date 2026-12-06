'use strict';
/* Read-only dashboard classification. Never relax MAIN's execution gates.
 * Server observation times and browser display ages are different clocks.
 */
(function(root){
 const valid=n=>Number.isSafeInteger(n)&&n>1000000000000;
 const age=(t,now)=>valid(t)?now-t:null;
 const MAX_TICK=60000,MAX_DISPLAY=45000,MAX_BOOK=5000;
 function timing(data,now){
  const s=data?.status||{},q=s.streamConnection?.quote||{};
  const response=valid(data?.receivedAt)?data.receivedAt:null;
  let lower=null,upper=null,source='UNKNOWN';
  if(valid(data?.statusReadStartedAt)&&valid(data?.statusReadCompletedAt)&&
     data.statusReadStartedAt<=data.statusReadCompletedAt&&response!==null&&
     data.statusReadCompletedAt<=response){
   lower=data.statusReadStartedAt;upper=data.statusReadCompletedAt;source='VIEWER_READ_BOUNDS';
  }else if(valid(q.receivedAt)&&Number.isFinite(q.receiveAgeMs)&&q.receiveAgeMs>=0&&
     q.receiveAgeMs<=600000&&response!==null&&q.receivedAt+q.receiveAgeMs<=response){
   // Legacy viewer: the socket status includes its server-side receipt age.
   lower=upper=q.receivedAt+q.receiveAgeMs;source='SOCKET_STATUS_OBSERVATION';
  }
  const browserAge=age(response,now),tickAge=age(s.lastTick,now);
  const displayDelayed=browserAge===null||browserAge< -5000||browserAge>MAX_DISPLAY||
   (lower!==null&&now-lower>MAX_DISPLAY);
  const lowAge=lower===null?null:age(s.lastTick,lower);
  const highAge=upper===null?null:age(s.lastTick,upper);
  let heartbeat='UNVERIFIED';
  if(!valid(s.lastTick))heartbeat='NO_TICK';
  else if(lowAge!==null&&lowAge>MAX_TICK)heartbeat='STALE_AT_SERVER';
  else if(highAge!==null&&highAge>=-5000&&highAge<=MAX_TICK)heartbeat='READY';
  else if(upper===null&&response!==null&&response-s.lastTick>=-5000&&response-s.lastTick<=MAX_TICK)heartbeat='READY';
  else if(tickAge!==null&&tickAge< -5000)heartbeat='CLOCK_MISMATCH';
  return {heartbeat,source,lower,upper,response,browserAge,tickAge,displayDelayed};
 }
 function book(s,now){
  const ws=s?.streamConnection||{},q=ws.quote||{},ticker=s?.lastMarket||s?.open?.ticker||null;
  const delta=age(q.receivedAt,now),ageSec=delta===null?null:Math.max(0,Math.round(delta/1000));
  const result=(code,engineSnapshotFresh=false)=>({code,ageSec,engineSnapshotFresh});
  if(s?.streamCaptureEnabled!==true)return result('STREAM_DISABLED');
  if(!ticker)return result('NO_ACTIVE_MARKET');
  if(ws.needResync===true)return result('SEQUENCE_RESYNC_REQUIRED');
  if(ws.connected!==true)return result('WS_DISCONNECTED');
  if(ws.targetTicker!==ticker||q.ticker&&q.ticker!==ticker)return result('MARKET_SUBSCRIPTION_SWITCH');
  if(q.valid!==true)return result('BOOK_INVALID_OR_MISSING');
  if(q.reason==='LOCKED_OR_CROSSED'||q.crossed===true)return result('BOOK_CROSSED');
  if(delta===null||delta< -5000)return result('BOOK_CLOCK_UNVERIFIED');
  if(q.fresh!==true||(Number.isFinite(q.receiveAgeMs)&&(q.receiveAgeMs<0||q.receiveAgeMs>MAX_BOOK)))
   return result('BOOK_STALE_AT_ENGINE');
  // Server attested freshness is a historical observation, never a claim
  // that this browser-held quote is still executable.
  return result(delta>MAX_BOOK?'BOOK_AGED_DURING_VIEWER_POLL':'READY',true);
 }
 // Report actual server policy, not inference from chart levels or old receipts.
 function srPolicy(data,now){
  const s=data?.status||{},p=s.mainSupportResistancePolicy,t=timing(data,now);
  const unknown={label:'Unverified',detail:'No verified current policy',style:'neutral'};
  if(t.heartbeat!=='READY'||t.displayDelayed||!p||
     p.version!=='V4-MAIN-U3-ACTIVE-20261205-v1')return unknown;
  if(p.mode==='SHADOW_ONLY')return {label:'Shadow only',detail:'Observation only; no active entry protection',style:'neutral'};
  if(p.mode!=='ACTIVE_ENTRY_PROTECTION')return unknown;
  const base={label:'Active',detail:'Entry protection enabled; no current candidate assessment',style:'success'};
  const a=p.latest,ticker=s.lastMarket;
  if(!ticker||!a||a.version!==p.version||a.mode!==p.mode||a.ticker!==ticker||
     !['UP','DOWN'].includes(a.side)||!valid(a.at)||now-a.at< -5000||now-a.at>45000||
     typeof a.blockEntry!=='boolean'||a.decisionEffect!==a.blockEntry||
     typeof a.reason!=='string'||!a.reason)return base;
  // Only the actual MAIN receipt can supply a blocking zone. General chart
  // levels, historical observer levels and nonblocking receipts cannot.
  const z=a.barrier;
  const positive=x=>typeof x==='number'&&Number.isFinite(x)&&x>0;
  const validZone=a.blockEntry===true&&
   ['MAIN_SR_TARGET_CORRIDOR_REJECTION','MAIN_SR_FRAGILE_TARGET_MARGIN_REJECTION'].includes(a.reason)&&
   z&&positive(z.lower)&&positive(z.center)&&positive(z.upper)&&
   z.lower<=z.center&&z.center<=z.upper&&Number.isSafeInteger(z.touches)&&z.touches>=2&&
   valid(z.lastConfirmedAt)&&z.lastConfirmedAt<=a.at;
  const zone=validZone?{lower:z.lower,center:z.center,upper:z.upper,touches:z.touches,
   side:a.side,at:a.at,distance:positive(a.spot)?Math.max(0,a.side==='UP'?z.lower-a.spot:a.spot-z.upper):null}:null;
  return {...base,detail:(a.blockEntry?'WATCH · ':'No S/R block · ')+a.side+' · '+a.reason.replace(/_/g,' ').slice(0,120),
   style:a.blockEntry?'warning':'success',zone};
 }
 function riskThresholds(data,now){
  const s=data?.status||{},r=s.dailyRisk||{},t=timing(data,now);
  const unknown={soft:null,hard:null,softPercent:null,hardPercent:null,used:null};
  if(t.heartbeat!=='READY'||t.displayDelayed)return unknown;
  const positive=x=>typeof x==='number'&&Number.isFinite(x)&&x>0;
  const soft=positive(r.softLoss)?r.softLoss:null,hard=positive(r.hardLoss)?r.hardLoss:null;
  if(soft!==null&&hard!==null&&soft>=hard)return unknown;
  const initial=positive(s.initial)?s.initial:null;
  return {soft,hard,softPercent:soft!==null&&initial!==null?soft/initial*100:null,
   hardPercent:hard!==null&&initial!==null?hard/initial*100:null,
   used:hard!==null&&typeof r.netRiskPnl==='number'&&Number.isFinite(r.netRiskPnl)?
    Math.min(100,Math.max(0,-r.netRiskPnl/hard*100)):null};
 }
 root.V4HealthModel=Object.freeze({timing,book,srPolicy,riskThresholds});
})(globalThis);
