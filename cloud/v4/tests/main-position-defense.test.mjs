import test from 'node:test';
import assert from 'node:assert/strict';
import {rejectZeroFamilyBuy,advanceMainPositionDefense}
 from '../src/main-position-defense.js';
import {settlementFirstPaperStep} from '../src/settlement-first-paper.js';
import {freshPaperState} from '../src/v2.js';
const T=1795900000000;
const ticker='KXETH15M-26NOV281800-00';
const pos=(extra={})=>({ticker,side:'UP',target:1700,entry:.50,
 entryFee:.04,cost:1.54,qty:3,time:T,closeTime:new Date(T+600000).toISOString(),
 strategy:'V4_SETTLEMENT_FIRST',entryStrategyProfile:'OPPORTUNISTIC',...extra});
const index=(price=1699,sourceAt=T-1000)=>({
 indexId:'ETHUSD_RTI',validValuesVerified:true,price,sourceAt});
const one={sd:1.2,last:1699,e8:1700,e21:1701,rNow:40,mNow:-.5,sNow:0,three:-1};
const five={rsi:40,e21:1701,e50:1702};
const context={three:{trend:'DOWN'},five:{trend:'DOWN'}};
const market={ticker,floor_strike:1700,close_time:new Date(T+600000).toISOString()};
const book=(at,bid,depth=20)=>({ticker,source:'KALSHI_WEBSOCKET_ORDERBOOK',
 valid:true,fresh:true,crossed:false,receivedAt:at-1000,
 yesBid:{price:bid,sizeFp:String(depth)},yesAsk:{price:Math.min(.99,bid+.02),sizeFp:'20'},
 noBid:{price:.4,sizeFp:'20'},noAsk:{price:.42,sizeFp:'20'}});
const setup=()=>({...freshPaperState(),armed:true,monitoring:true,
 open:pos(),blocked:[ticker],pending:[],decisions:[],trades:[],events:[]});
const run=(s,ms,bid,price=1699,depth=20)=>settlementFirstPaperStep(s,{
 market,index:index(price,T+ms-1000),one,five,context,book:book(T+ms,bid,depth),now:T+ms});
const advance=(p,bid,ms,price=1699)=>advanceMainPositionDefense(p,{
 bid,bookReceivedAt:T+ms-1000,now:T+ms,index:index(price,T+ms-1000),
 threeTrend:'DOWN'});
test('Only zero-family Opportunistic candidates vetoed, not one-family discounts',()=>{
 assert.equal(rejectZeroFamilyBuy({status:'CANDIDATE',familySupport:0},'OPPORTUNISTIC'),true);
 assert.equal(rejectZeroFamilyBuy({status:'CANDIDATE',familySupport:1},'OPPORTUNISTIC'),false);
 assert.equal(rejectZeroFamilyBuy({status:'WATCH',familySupport:0},'OPPORTUNISTIC'),false);
 assert.equal(rejectZeroFamilyBuy({status:'CANDIDATE',familySupport:0},'CONSERVATIVE'),false);
});
test('MAIN position sells on second independent 30% bid before last 6 minutes',()=>{
 const s=setup();assert.equal(run(s,0,.35).status,'HOLD');
 assert.equal(s.open.defenseAssessment.officialTargetSide,'OPPOSING');
 const next=run(s,15000,.34);
 assert.equal(next.status,'PAPER_SELL');assert.match(next.notice,/TWO_BID_30/);
 assert.equal(s.trades[0].fillVerified,false);assert.equal(s.open,null);
});
test('The same receipt does not provide a second confirmation',()=>{
 const p=pos();advance(p,.35,0);
 const r=advanceMainPositionDefense(p,{bid:.35,bookReceivedAt:T-1000,
  now:T+3000,index:index(),threeTrend:'DOWN'});
 assert.equal(r.exit,false);assert.equal(r.reason,'SAME_QUOTE_NOT_NEW_CONFIRMATION');
});
test('A rebound resets pending early-loss confirmation',()=>{
 const p=pos();advance(p,.35,0);advance(p,.4,15000);
 assert.equal(advance(p,.34,30000).exit,false);
 assert.equal(advance(p,.34,45000).exit,true);
});
test('Index favoring held side uses the 35% two-bid threshold',()=>{
 const s=setup();
 assert.equal(run(s,0,.34,1703).status,'HOLD');
 assert.equal(run(s,15000,.34,1703).status,'HOLD');
 assert.equal(run(s,30000,.325,1703).status,'HOLD');
 assert.match(run(s,45000,.32,1703).notice,/TWO_BID_35/);
});
test('Unverified index uses 40% two-bid fallback',()=>{
 const p=pos();
 assert.equal(advanceMainPositionDefense(p,{bid:.34,bookReceivedAt:T-1000,now:T,index:null}).exit,false);
 assert.equal(advanceMainPositionDefense(p,{bid:.29,bookReceivedAt:T+14000,now:T+15000,index:null}).exit,false);
 assert.equal(advanceMainPositionDefense(p,{bid:.28,bookReceivedAt:T+29000,now:T+30000,index:null}).exit,true);
});
// PR #24 correction: the draft contains NO authorized one-bid 60% panic exit.
// This tests existing draft behavior only; MAIN Update 2's uniform 40% policy
// and 12m-to-6m timing must be implemented and approved separately.
test('Severe 60% decline waits for a second fresh bid; no first-bid override',()=>{
 const s=setup();
 const first=run(s,0,.19);
 assert.equal(first.status,'HOLD');
 assert.ok(s.open);assert.equal(s.trades.length,0);
 const second=run(s,15000,.19);
 assert.equal(second.status,'PAPER_SELL');
 assert.match(second.notice,/EARLY_TWO_BID_/);
 assert.equal(s.trades.length,1);
 assert.equal(s.trades[0].fillVerified,false);
});
test('Insufficient held-side bid depth cannot authorize a sale',()=>{
 const s=setup();assert.equal(run(s,0,.34,1699,2).status,'HOLD');
 assert.equal(run(s,15000,.33,1699,2).status,'HOLD');
 assert.equal(s.trades.length,0);
});
test('Stale quote cannot claim an exit',()=>{
 const s=setup();
 const r=settlementFirstPaperStep(s,{market,index:index(),one,five,context,
  book:book(T,.15),now:T+30000});
 assert.equal(r.status,'HOLD');assert.ok(s.open);
});
test('Original 40% stop still operates on the first quote within 6m',()=>{
 const s=setup();assert.equal(run(s,0,.29).status,'HOLD');
 const r=run(s,250000,.29);
 assert.equal(r.status,'PAPER_SELL');assert.match(r.notice,/40% contract-price emergency stop/);
});
test('The established 96-cent exit is preserved',()=>{
 const s=setup();const r=run(s,15000,.96);
 assert.equal(r.status,'PAPER_SELL');assert.match(r.notice,/96c/);
});
test('Other strategy profiles retain earlier behavior',()=>{
 const s=setup();s.open.entryStrategyProfile='CONSERVATIVE';
 assert.equal(run(s,0,.19).status,'HOLD');
 assert.equal(s.open.defenseAssessment,undefined);
});
