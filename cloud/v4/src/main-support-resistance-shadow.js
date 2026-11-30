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
function clusteredZones(points,halfWidth){
 const sorted=[...points].sort((a,b)=>a.value-b.value);
 const groups=[];
 for(const p of sorted){
  const g=groups.at(-1);
  if(g&&Math.abs(p.value-g.center)<=halfWidth){
   // Avoid classifying adjacent swing noise as independent repeat touches.
   if(g.points.every(v=>Math.abs(v.index-p.index)>=3)){
    g.points.push(p);g.center=g.points.reduce((s,x)=>s+x.value,0)/g.points.length;
   }
  }else groups.push({center:p.value,points:[p]});
 }
 return groups.filter(g=>g.points.length>=2).map(g=>({
  center:g.center,lower:g.center-halfWidth,upper:g.center+halfWidth,
  touches:g.points.length,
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
