/* ETH-15 Scout V4 MAIN — draft candidate MAIN Update 2, PAPER ONLY.
 * Proposed offline policy: 12m > remaining > 6m, uniform 40%, two independently
 * identified Kalshi WS held-side books 10–30s apart. Recovery grace OFF by
 * default; original final-six-minute and 96c exits remain in paper state machine.
 * No broker orders, external fetches or calibrated prediction probabilities.
 */
export const MAIN_DEFENSE_VERSION='V4-MAIN-U2-CANDIDATE-20261129-v2';
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const safeTime=x=>Number.isSafeInteger(x)&&x>0;
const priceTicks=p=>{
 if(!finite(p)||p<=0||p>1)return null;
 const n=Math.round(p*10000);
 return Number.isSafeInteger(n)&&Math.abs(n/10000-p)<1e-7?n:null;
};
// Exact tick/rational comparison; prevents 45c->27c missing the 40% trigger.
export function contractDrawdownAtLeast40(entry,bid){
 const e=priceTicks(entry),b=priceTicks(bid);
 return e!==null&&b!==null&&5*(e-b)>=2*e;
}
export function rejectZeroFamilyBuy(candidate,profile){
 return profile==='OPPORTUNISTIC'&&candidate?.status==='CANDIDATE'&&
  candidate.familySupport===0;
}
// Parent must validate market ticker/source, valid noncrossed WS book,
// full held-side quantity depth and quote/source ages. sid/seq identify
// exchange frames; receipt timestamps ALONE cannot confirm two updates.
export function advanceMainPositionDefense(position,{
 bid,bookReceivedAt,bookSid,bookSeq,now,index,threeTrend,
 allowRecoveryGrace=false
}={}){
 const wait=(reason,extra={})=>({exit:false,reason,version:MAIN_DEFENSE_VERSION,...extra});
 if(position?.entryStrategyProfile!=='OPPORTUNISTIC')return wait('OTHER_PROFILE_UNCHANGED');
 if(!safeTime(now)||!safeTime(bookReceivedAt)||bookReceivedAt>now||
    now-bookReceivedAt>5000||!Number.isSafeInteger(bookSid)||bookSid<1||
    !Number.isSafeInteger(bookSeq)||bookSeq<1||
    priceTicks(position?.entry)===null||priceTicks(bid)===null)
  return wait('INVALID_HELD_BID_EVIDENCE');
 const close=Date.parse(position.closeTime);
 const remaining=Number.isFinite(close)?(close-now)/60000:NaN;
 if(!Number.isFinite(remaining))return wait('INVALID_POSITION_CLOCK');
 if(!(remaining<12&&remaining>6)){
  position.earlyDefenseCandidate=null;
  return wait('OUTSIDE_EARLY_DEFENSE_WINDOW',{remaining});
 }
 const direction=position.side==='UP'?1:position.side==='DOWN'?-1:0;
 if(!direction)return wait('INVALID_HELD_DIRECTION');
 const verifiedIndex=index?.indexId==='ETHUSD_RTI'&&index.validValuesVerified===true&&
   finite(index.price)&&safeTime(index.sourceAt)&&
   index.sourceAt<=now&&now-index.sourceAt<=15000&&
   finite(position.target)&&position.target>0;
 const margin=verifiedIndex?direction*(index.price-position.target):null;
 const trend=['UP','DOWN','NEUTRAL'].includes(threeTrend)?threeTrend:'UNVERIFIED';
 const entryTicks=priceTicks(position.entry),bidTicks=priceTicks(bid);
 const dropPct=Math.round(10000*(entryTicks-bidTicks)/entryTicks)/100;
 position.defenseAssessment={version:MAIN_DEFENSE_VERSION,asOf:now,
  bidReceiptAt:bookReceivedAt,bidSid:bookSid,bidSeq:bookSeq,
  declinePct:dropPct,earlyThresholdPct:40,
  officialTargetSide:verifiedIndex?(margin<0?'OPPOSING':'FAVORING'):'UNVERIFIED',
  signedTargetMargin:margin,threeMinuteTrend:trend,action:'WATCH'};
 if(!contractDrawdownAtLeast40(position.entry,bid)){
  position.earlyDefenseCandidate=null;
  position.defenseGraceUntil=null;
  return wait('EARLY_DRAWDOWN_NOT_CONFIRMED',{declinePct:dropPct});
 }
 // A previously verified pair may receive only one bounded grace, if
 // explicitly enabled in a separately authorized research configuration.
 if(safeTime(position.defenseGraceUntil)){
  if(now<position.defenseGraceUntil)return wait('RECOVERY_GRACE_ACTIVE');
  position.defenseGraceUntil=null;
  position.earlyDefenseCandidate=null;
  position.defenseAssessment.action='EARLY_CONFIRMED_EXIT_AFTER_GRACE';
  return {exit:true,reason:'EARLY_TWO_BID_40_PERCENT_AFTER_GRACE',
   version:MAIN_DEFENSE_VERSION,declinePct:dropPct};
 }
 const prior=position.earlyDefenseCandidate;
 if(prior&&prior.sid===bookSid&&prior.seq===bookSeq)
  return wait('SAME_EXCHANGE_EVENT_NOT_NEW_CONFIRMATION');
 const elapsed=prior?bookReceivedAt-prior.at:null;
 const independent=prior&&prior.sid===bookSid&&bookSeq>prior.seq&&
  bookReceivedAt>prior.at&&elapsed>=10000&&elapsed<=30000;
 if(independent){
  const priorMargin=prior.margin;
  const improving=verifiedIndex&&finite(priorMargin)&&
   safeTime(prior.indexAt)&&index.sourceAt>prior.indexAt&&
   margin>priorMargin&&trend===position.side;
  if(allowRecoveryGrace===true&&position.defenseGraceUsed!==true&&improving){
   position.defenseGraceUsed=true;
   position.defenseGraceUntil=now+20000;
   position.earlyDefenseCandidate=null;
   position.defenseAssessment.action='ONE_TIME_RECOVERY_GRACE';
   return wait('ONE_TIME_RECOVERY_GRACE',{until:position.defenseGraceUntil});
  }
  position.defenseAssessment.action='EARLY_CONFIRMED_EXIT';
  return {exit:true,reason:'EARLY_TWO_BID_40_PERCENT_CONTRACT_DROP',
   version:MAIN_DEFENSE_VERSION,declinePct:dropPct};
 }
 position.earlyDefenseCandidate={at:bookReceivedAt,sid:bookSid,
  seq:bookSeq,firstBid:bid,margin,indexAt:verifiedIndex?index.sourceAt:null};
 return wait('EARLY_DRAWDOWN_WAIT_SECOND_FRESH_BID',{declinePct:dropPct});
}
