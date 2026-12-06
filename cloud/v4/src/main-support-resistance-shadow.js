/* ETH-15 Scout V4 MAIN Update 3 — LIGHTWEIGHT S/R OBSERVER, SHADOW ONLY.
 * Reuses completed Kraken ETH/USD 5m candles already fetched by MAIN.
 * Never changes a BUY/WATCH/HOLD/SELL, cash, fills, fees or settlement result.
 * Price zones are cross-venue CONTEXT, not official Kalshi ETHUSD_RTI levels.
 */
export const MAIN_SR_SHADOW_VERSION='V4-MAIN-U3-SR-SHADOW-20261129-v1';
const isNum=x=>typeof x==='number'&&Number.isFinite(x);
const round=(n,p=2)=>Number(n.toFixed(p));
const fail=(reason,at)=>({version:MAIN_SR_SHADOW_VERSION,asOf:at,
 status:'UNAVAILABLE',reason,mode:'SHADOW_ONLY',decisionEffect:false,
 source:'KRAKEN_ETHUSD_CLOSED_5M',support:null,resistance:null,
 suggestedEntryCaution:null});
function validateClosed5m(rows,now){
 if(!Array.isArray(rows)||rows.length<30)return {reason:'INSUFFICIENT_CLOSED_5M'};
 const data=rows.slice(-85).map(r=>({
  t:Number(r?.[0]),o:Number(r?.[1]),h:Number(r?.[2]),
  l:Number(r?.[3]),c:Number(r?.[4]),v:Number(r?.[6])
 }));
 let prev=null;
 for(const b of data){
  if(![b.t,b.o,b.h,b.l,b.c,b.v].every(isNum)||
   !Number.isSafeInteger(b.t)||b.t<=0||b.t%300!==0||
   b.l<=0||b.l>Math.min(b.o,b.c)||b.h<Math.max(b.o,b.c)||
   b.h<b.l||b.v<0)
   return {reason:'INVALID_CLOSED_5M_OHLC'};
  if(prev!==null&&b.t-prev!==300)return {reason:'NONCONSECUTIVE_5M_BARS'};
  if((b.t+300)*1000>now)return {reason:'UNFINISHED_5M_BAR'};
  prev=b.t;
 }
 const lastClosedAt=(data.at(-1).t+300)*1000;
 if(now-lastClosedAt>10*60_000)return {reason:'STALE_CLOSED_5M'};
 return {data,lastClosedAt};
}
function wilderAtr14(data){
 const ranges=[];
 for(let i=1;i<data.length;i++){
  const b=data[i],prev=data[i-1].c;
  ranges.push(Math.max(b.h-b.l,Math.abs(b.h-prev),Math.abs(b.l-prev)));
 }
 if(ranges.length<14)return null;
 let atr=ranges.slice(0,14).reduce((a,b)=>a+b,0)/14;
 for(const v of ranges.slice(14))atr=(13*atr+v)/14;
 return Number.isFinite(atr)&&atr>0?atr:null;
}
function confirmedSwings(data){
 const hi=[],lo=[];
 // Exactly TWO closed bars left and TWO closed bars right of each pivot.
 for(let i=2;i<data.length-2;i++){
  const b=data[i];
  const isHigh=b.h>data[i-1].h&&b.h>data[i-2].h&&
   b.h>=data[i+1].h&&b.h>=data[i+2].h;
  const isLow=b.l<data[i-1].l&&b.l<data[i-2].l&&
   b.l<=data[i+1].l&&b.l<=data[i+2].l;
  // The second right-side bar closes 15 minutes after pivot bar OPEN.
  const confirmedAt=(b.t+3*300)*1000;
  if(isHigh)hi.push({value:b.h,index:i,confirmedAt});
  if(isLow)lo.push({value:b.l,index:i,confirmedAt});
 }
 return {hi,lo};
}
function clusteredZones(points,halfWidth,strict=false){
 const sorted=[...points].sort((a,b)=>a.value-b.value);
 const groups=[];
 for(const p of sorted){
  const g=groups.at(-1);
  if(g&&Math.abs(p.value-g.center)<=halfWidth&&
   (!strict||p.value-g.points[0].value<=halfWidth)){
   // Avoid classifying adjacent swing noise as independent repeat touches.
   if(g.points.every(v=>Math.abs(v.index-p.index)>=3)){
    g.points.push(p);g.center=g.points.reduce((s,x)=>s+x.value,0)/g.points.length;
   }
  }else groups.push({center:p.value,points:[p]});
 }
 return groups.filter(g=>g.points.length>=2).map(g=>({
  center:g.center,lower:g.center-halfWidth,upper:g.center+halfWidth,
  touches:g.points.length,points:g.points,
  firstConfirmedAt:Math.min(...g.points.map(x=>x.confirmedAt)),
  lastConfirmedAt:Math.max(...g.points.map(x=>x.confirmedAt)),
  strength:g.points.length>=3?'MULTI_TOUCH':'CONFIRMED_TWO_TOUCH'
 }));
}
const simpleZone=z=>z?({
 lower:round(z.lower),center:round(z.center),upper:round(z.upper),
 touches:z.touches,lastConfirmedAt:z.lastConfirmedAt,strength:z.strength
}):null;
function candleBreakout(three,side,z,atr,now){
 if(!z||!three||!isNum(three.price)||!isNum(three.prevClose)||
  !Number.isSafeInteger(three.closedAt)||
  (three.closedAt+180)*1000>now||three.closedAt*1000<z.lastConfirmedAt)
  return false;
 const buffer=Math.max(.10,atr*.10);
 return side==='UP'?
  three.price>z.upper+buffer&&three.prevClose>z.upper+buffer:
  three.price<z.lower-buffer&&three.prevClose<z.lower-buffer;
}
function assessPath({side,indexPrice,target,zones,three,atr,now}){
 const outOfMoney=side==='UP'?indexPrice<target:indexPrice>target;
 if(!outOfMoney)return {outOfMoney:false,barrier:null,
  wouldCautionEntry:false,reason:'ALREADY_FAVORABLE_OR_AT_TARGET'};
 const relevant=zones.filter(z=>side==='UP'?
  z.center>indexPrice&&z.center<target:
  z.center<indexPrice&&z.center>target);
 relevant.sort((a,b)=>side==='UP'?
  a.center-b.center:b.center-a.center);
 const barrier=relevant[0]||null;
 if(!barrier)return {outOfMoney:true,barrier:null,
  wouldCautionEntry:false,reason:'NO_CONFIRMED_ZONE_IN_TARGET_CORRIDOR'};
 const broken=candleBreakout(three,side,barrier,atr,now);
 return {outOfMoney:true,barrier:simpleZone(barrier),
  breakoutConfirmed:broken,wouldCautionEntry:!broken,
  reason:broken?'COMPLETED_3M_BREAKOUT_CONFIRMED':'CONFIRMED_5M_BARRIER_IN_CORRIDOR'};
}
export function observeMainSupportResistance({
 closedFive,now,spot,index,target,oneSd,three
}={}){
 if(!Number.isSafeInteger(now)||now<=0)return fail('INVALID_TIME',now??null);
 const v=validateClosed5m(closedFive,now);
 if(v.reason)return fail(v.reason,now);
 const atr=wilderAtr14(v.data);
 if(atr===null)return fail('ATR14_UNAVAILABLE',now);
 const lastPrice=v.data.at(-1).c;
 const halfWidth=Math.max(.4,Math.min(
  Math.max(.35*atr,lastPrice*.0002),lastPrice*.0014));
 const swings=confirmedSwings(v.data);
 const supports=clusteredZones(swings.lo,halfWidth);
 const resistances=clusteredZones(swings.hi,halfWidth);
 const nearestSupport=supports.filter(z=>z.center<=lastPrice+halfWidth)
  .sort((a,b)=>b.center-a.center)[0]||null;
 const nearestResistance=resistances.filter(z=>z.center>=lastPrice-halfWidth)
  .sort((a,b)=>a.center-b.center)[0]||null;
 const base={version:MAIN_SR_SHADOW_VERSION,mode:'SHADOW_ONLY',
  decisionEffect:false,asOf:now,source:'KRAKEN_ETHUSD_CLOSED_5M',
  sourceClaim:'Kraken context is NOT official ETHUSD_RTI',
  method:'2-left/2-right confirmed swing, >=2 independent touches, Wilder ATR14 zones',
  lookbackBars:v.data.length,lastClosedAt:v.lastClosedAt,
  zoneHalfWidth:round(halfWidth,3),atr14:round(atr,3),
  support:simpleZone(nearestSupport),resistance:simpleZone(nearestResistance),
  observedZoneCounts:{support:supports.length,resistance:resistances.length},
  suggestedEntryCaution:null};
 if(!supports.length&&!resistances.length)
  return {...base,status:'NO_CONFIRMED_ZONES',reason:'MULTI_TOUCH_NOT_ESTABLISHED'};
 const officialOk=index?.indexId==='ETHUSD_RTI'&&
  index.validValuesVerified===true&&isNum(index.price)&&index.price>0&&
  Number.isSafeInteger(index.sourceAt)&&index.sourceAt<=now&&
  now-index.sourceAt<=15000&&isNum(Number(target))&&Number(target)>0;
 if(!officialOk)return {...base,status:'LEVELS_ONLY',reason:'OFFICIAL_TARGET_SOURCE_UNVERIFIED'};
 if(!isNum(spot)||spot<=0||!isNum(oneSd)||oneSd<=0)
  return {...base,status:'LEVELS_ONLY',reason:'SPOT_OR_VOLATILITY_CONTEXT_UNVERIFIED'};
 const basis=index.price-spot;
 const basisLimit=Math.max(3,4*oneSd);
 if(Math.abs(basis)>basisLimit)
  return {...base,status:'LEVELS_ONLY',reason:'KRAKEN_OFFICIAL_INDEX_BASIS_WIDE',
   observedBasis:round(basis),basisLimit:round(basisLimit)};
 const up=assessPath({side:'UP',indexPrice:index.price,
  target:Number(target),zones:resistances,three,atr,now});
 const down=assessPath({side:'DOWN',indexPrice:index.price,
  target:Number(target),zones:supports,three,atr,now});
 return {...base,status:'TARGET_AWARE_SHADOW',
  officialIndexAsOf:index.sourceAt,officialIndexValue:round(index.price),
  originalKalshiTarget:round(Number(target)),
  observedBasis:round(basis),basisLimit:round(basisLimit),
  suggestedEntryCaution:{UP:up,DOWN:down},
  reason:'OBSERVATION_ONLY_NO_MAIN_ENTRY_OR_EXIT_EFFECT'};
}

/* MAIN Update 3 active extension. Existing observer remains a historical
 * diagnostic; this is a distinct, causal candidate-only entry safeguard.
 * Thresholds are conservative engineering hypotheses, not fitted win odds.
 */
export const MAIN_SR_ENTRY_VERSION='V4-MAIN-U3-ACTIVE-20261205-v1';
const ACTIVE_MODE='ACTIVE_ENTRY_PROTECTION';
const receipt=(now,ticker,side,reason,extra={})=>({
 version:MAIN_SR_ENTRY_VERSION,mode:ACTIVE_MODE,at:now,ticker,side,
 blockEntry:false,decisionEffect:false,reason,...extra
});
function recentClosedOnePair(rows,now){
 if(!Array.isArray(rows)||rows.length<2)return null;
 const pair=rows.slice(-2).map(r=>({t:Number(r?.[0]),o:Number(r?.[1]),
  h:Number(r?.[2]),l:Number(r?.[3]),c:Number(r?.[4])}));
 if(pair.some(b=>![b.t,b.o,b.h,b.l,b.c].every(isNum)||
  !Number.isSafeInteger(b.t)||b.t<=0||b.t%60!==0||b.l<=0||
  b.l>Math.min(b.o,b.c)||b.h<Math.max(b.o,b.c)))return null;
 if(pair[1].t-pair[0].t!==60||
  (pair[1].t+60)*1000!==Math.floor(now/60000)*60000)return null;
 return pair;
}
function lastBreakAt(z,data,side,buffer){
 let count=0,brokenAt=null;
 for(const b of data){
  if(b.t*1000<z.firstConfirmedAt)continue;
  const beyond=side==='UP'?b.c>z.upper+buffer:b.c<z.lower-buffer;
  count=beyond?count+1:0;
  if(count>=2)brokenAt=(b.t+300)*1000;
 }
 return brokenAt;
}
function activeZones(points,data,side,halfWidth,buffer){
 // Strict grouping bounds the entire pivot-price range. A structural
 // break resets the touch count; only newly formed pivots can rebuild it.
 const pending=clusteredZones(points,halfWidth,true),valid=[];
 while(pending.length){
  const z=pending.pop(),brokenAt=lastBreakAt(z,data,side,buffer);
  if(brokenAt===null){valid.push(z);continue}
  const later=z.points.filter(p=>data[p.index].t*1000>=brokenAt);
  if(later.length>=2&&later.length<z.points.length)
   pending.push(...clusteredZones(later,halfWidth,true));
 }
 return valid;
}
function rejected(z,pair,spot,side,buffer){
 const [a,b]=pair;
 // Touch and subsequent adverse close must both occur AFTER confirmation.
 if(a.t*1000<z.lastConfirmedAt)return false;
 const touched=a.h>=z.lower&&a.l<=z.upper;
 if(!touched)return false;
 return side==='UP'?
  a.o<=z.upper+buffer&&b.c<z.lower-buffer&&b.c<a.c&&spot<z.lower-buffer:
  a.o>=z.lower-buffer&&b.c>z.upper+buffer&&b.c>a.c&&spot>z.upper+buffer;
}
export function assessMainSupportResistanceEntry({
 closedFive,closedOne,now,spot,spotFetchedAfter,index,target,oneSd,side,ticker
}={}){
 const out=(reason,extra)=>receipt(now,ticker,side,reason,extra);
 if(!Number.isSafeInteger(now)||now<=0||
  !/^KXETH15M-/.test(ticker||'')||!['UP','DOWN'].includes(side))
  return out('SR_INVALID_CANDIDATE_IDENTITY');
 if(index?.indexId!=='ETHUSD_RTI'||index.validValuesVerified!==true||
  !isNum(index.price)||index.price<=0||!Number.isSafeInteger(index.sourceAt)||
  index.sourceAt>now||now-index.sourceAt>15000||!isNum(target)||target<=0)
  return out('SR_OFFICIAL_TARGET_UNAVAILABLE');
 // spotFetchedAfter is the current network batch START, a conservative
 // upper bound on receipt age, not an exchange event timestamp.
 if(!isNum(spot)||spot<=0||!isNum(oneSd)||oneSd<=0||
  !Number.isSafeInteger(spotFetchedAfter)||spotFetchedAfter>now||
  now-spotFetchedAfter>15000)return out('SR_SPOT_CONTEXT_UNAVAILABLE');
 const v=validateClosed5m(closedFive,now);
 if(v.reason)return out(v.reason);
 if(v.lastClosedAt!==Math.floor(now/300000)*300000)
  return out('SR_LATEST_CLOSED_5M_UNAVAILABLE');
 const pair=recentClosedOnePair(closedOne,now);
 if(!pair)return out('SR_LATEST_CLOSED_1M_UNAVAILABLE');
 const atr=wilderAtr14(v.data);
 if(atr===null)return out('ATR14_UNAVAILABLE');
 const basis=index.price-spot;
 const basisLimit=Math.max(3,4*oneSd);
 if(Math.abs(basis)>basisLimit)return out('SR_KRAKEN_RTI_BASIS_WIDE');
 const halfWidth=Math.max(.4,Math.min(
  Math.max(.35*atr,v.data.at(-1).c*.0002),v.data.at(-1).c*.0014));
 const buffer=Math.max(.10,atr*.10);
 // Translate strike into Kraken coordinates only for context. Include
 // a conservative extra separation margin for basis uncertainty.
 const uncertainty=Math.max(buffer,Math.abs(basis));
 const targetOnKraken=target-basis;
 const sign=side==='UP'?1:-1;
 const margin=sign*(index.price-target);
 const pivots=confirmedSwings(v.data);
 const zones=activeZones(side==='UP'?pivots.hi:pivots.lo,v.data,side,halfWidth,buffer);
 const base={source:'KRAKEN_CLOSED_5M_AND_1M_CONTEXT_NOT_SETTLEMENT',
  target,officialIndex:index.price,indexSourceAt:index.sourceAt,
  spot,spotFetchedAfter,basis,estimatedTargetOnKraken:targetOnKraken,
  basisUncertaintyMargin:uncertainty,atr14:atr,zoneHalfWidth:halfWidth,
  lastFiveClosedAt:v.lastClosedAt,lastOneClosedAt:(pair[1].t+60)*1000,
  signedTargetMargin:margin,zoneCount:zones.length};
 const relevant=zones.filter(z=>{
  if(!rejected(z,pair,spot,side,buffer))
   return false;
  const gap=side==='UP'?z.lower-spot:spot-z.upper;
  if(gap<0||gap>atr)return false;
  if(margin<0)return side==='UP'?
    z.upper+uncertainty<targetOnKraken:z.lower-uncertainty>targetOnKraken;
  return margin<=atr;
 }).sort((a,b)=>side==='UP'?a.lower-b.lower:b.upper-a.upper);
 if(!relevant.length)return out('SR_NO_CONFIRMED_RELEVANT_REJECTION',base);
 const z=relevant[0];
 return out(margin<0?'MAIN_SR_TARGET_CORRIDOR_REJECTION':
  'MAIN_SR_FRAGILE_TARGET_MARGIN_REJECTION',{
  ...base,barrier:simpleZone(z),rejectionTouchClosedAt:(pair[0].t+60)*1000,
  rejectionFollowThroughClosedAt:(pair[1].t+60)*1000,
  blockEntry:true,decisionEffect:true});
}
