/* ETH-15 Scout V4 MAIN — actual paper-entry/exit safeguards.
 * No real orders. No external fetches. All decisions use current verified
 * displayed bids and, when available, the official ETH index at this tick.
 * These rules do NOT claim calibrated settlement win probabilities.
 */
export const MAIN_DEFENSE_VERSION='V4-MAIN-EARLY-POSITION-DEFENSE-20261128-v1';
const finite=x=>typeof x==='number'&&Number.isFinite(x);
export function rejectZeroFamilyBuy(candidate,profile){
 return profile==='OPPORTUNISTIC'&&candidate?.status==='CANDIDATE'&&
   candidate.familySupport===0;
}
// Called only after the parent paper engine checks the held-side WebSocket
// bid's freshness, authenticity, spread state and available order-book depth.
// A repeated receipt timestamp is NEVER a second independent confirmation.
export function advanceMainPositionDefense(position,{bid,bookReceivedAt,now,index,threeTrend}={}){
 const wait=(reason,extra={})=>({exit:false,reason,version:MAIN_DEFENSE_VERSION,...extra});
 if(position?.entryStrategyProfile!=='OPPORTUNISTIC')return wait('OTHER_PROFILE_UNCHANGED');
 if(!finite(position.entry)||position.entry<=0||!finite(bid)||bid<=0||bid>1||
    !Number.isSafeInteger(now)||!Number.isSafeInteger(bookReceivedAt)||
    bookReceivedAt>now||now-bookReceivedAt>5000)
  return wait('INVALID_HELD_BID_EVIDENCE');
 const decline=(position.entry-bid)/position.entry;
 const verifiedIndex=index?.indexId==='ETHUSD_RTI'&&index.validValuesVerified===true&&
   finite(index.price)&&Number.isSafeInteger(index.sourceAt)&&
   index.sourceAt<=now+3000&&now-index.sourceAt<=15000&&
   finite(position.target)&&position.target>0;
 const direction=position.side==='UP'?1:position.side==='DOWN'?-1:0;
 if(!direction)return wait('INVALID_HELD_DIRECTION');
 const targetMargin=verifiedIndex?direction*(index.price-position.target):null;
 const threshold=verifiedIndex?(targetMargin<0?.30:.35):.40;
 position.defenseAssessment={version:MAIN_DEFENSE_VERSION,asOf:now,
   bidReceiptAt:bookReceivedAt,declinePct:Math.round(decline*10000)/100,
   officialTargetSide:verifiedIndex?(targetMargin<0?'OPPOSING':'FAVORING'):'UNVERIFIED',
   threeMinuteTrend:['UP','DOWN','NEUTRAL'].includes(threeTrend)?threeTrend:'UNVERIFIED',
   earlyThresholdPct:Math.round(threshold*100),
   action:'WATCH'};
 // Do not create an unvalidated single-quote 60% panic sale.
 // Severe drawdowns follow the same two-independent-receipt confirmation
 // before the final-six-minute legacy hard stop. Exact severe policy is
 // reserved for matched bid-path forward research.
 if(decline+1e-10<threshold){
  position.earlyDefenseCandidate=null;
  return wait('EARLY_DRAWDOWN_NOT_CONFIRMED',{threshold,decline});
 }
 const prior=position.earlyDefenseCandidate;
 if(prior&&prior.level===threshold&&bookReceivedAt>prior.at&&
    bookReceivedAt-prior.at>=10000&&bookReceivedAt-prior.at<=30000){
  position.defenseAssessment.action='EARLY_CONFIRMED_EXIT';
  return {exit:true,reason:'EARLY_TWO_BID_'+Math.round(threshold*100)+
   '_PERCENT_CONTRACT_DROP',version:MAIN_DEFENSE_VERSION,threshold,decline};
 }
 if(prior&&bookReceivedAt===prior.at)return wait('SAME_QUOTE_NOT_NEW_CONFIRMATION',
   {threshold,decline});
 position.earlyDefenseCandidate={at:bookReceivedAt,level:threshold,firstBid:bid};
 return wait('EARLY_DRAWDOWN_WAIT_SECOND_FRESH_BID',{threshold,decline});
}
