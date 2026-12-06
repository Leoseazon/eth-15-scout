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
 root.V4HealthModel=Object.freeze({timing,book});
})(globalThis);
