import test from 'node:test';
import assert from 'node:assert/strict';
import {rejectZeroFamilyBuy,advanceMainPositionDefense,contractDrawdownAtLeast40}
 from '../src/main-position-defense.js';
import {settlementFirstPaperStep} from '../src/settlement-first-paper.js';
import {freshPaperState} from '../src/v2.js';
const T=1795900000000;
const ticker='KXETH15M-26NOV281800-00';
const pos=(extra={})=>({ticker,side:'UP',target:1700,indexValue:1699,entry:.50,
 entryFee:.04,cost:1.54,qty:3,time:T,closeTime:new Date(T+600000).toISOString(),
 strategy:'V4_SETTLEMENT_FIRST',entryStrategyProfile:'OPPORTUNISTIC',...extra});
const index=(price=1699,at=T-1000)=>({
 indexId:'ETHUSD_RTI',validValuesVerified:true,price,sourceAt:at});
const one={sd:1.2,last:1699,e8:1700,e21:1701,rNow:40,mNow:-.5,sNow:0,three:-1};
const five={rsi:40,e21:1701,e50:1702};
const context={three:{trend:'DOWN'},five:{trend:'DOWN'}};
const market={ticker,floor_strike:1700,close_time:new Date(T+600000).toISOString()};
const book=(at,bid,depth=20,seq=Math.floor((at-T)/1000)+100)=>({
 ticker,source:'KALSHI_WEBSOCKET_ORDERBOOK',
 valid:true,fresh:true,crossed:false,receivedAt:at-1000,sid:1,seq,
 yesBid:{price:bid,sizeFp:String(depth)},yesAsk:{price:Math.min(.99,bid+.02),sizeFp:'20'},
 noBid:{price:.4,sizeFp:'20'},noAsk:{price:.42,sizeFp:'20'}});
const setup=()=>({...freshPaperState(),armed:true,monitoring:true,
 open:pos(),blocked:[ticker],pending:[],decisions:[],trades:[],events:[]});
const run=(s,ms,bid,price=1699,depth=20,extra={})=>settlementFirstPaperStep(s,{
 market,index:index(price,T+ms-1000),one,five,context,
 book:{...book(T+ms,bid,depth),...extra},now:T+ms,
 defenseSession:'fixture-session-a'});
const advance=(p,bid,ms,price=1699,extra={})=>advanceMainPositionDefense(p,{
 bid,bookReceivedAt:T+ms-1000,bookSession:'fixture-session-a',bookSid:1,bookSeq:100+ms/1000,
 now:T+ms,index:index(price,T+ms-1000),threeTrend:'DOWN',...extra});
test('MAIN Update 1 blocks zero-family only and preserves discounted one-family candidates',()=>{
 assert.equal(rejectZeroFamilyBuy({status:'CANDIDATE',familySupport:0},'OPPORTUNISTIC'),true);
 assert.equal(rejectZeroFamilyBuy({status:'CANDIDATE',familySupport:1,ask:.3},'OPPORTUNISTIC'),false);
 assert.equal(rejectZeroFamilyBuy({status:'CANDIDATE',familySupport:3},'OPPORTUNISTIC'),false);
 assert.equal(rejectZeroFamilyBuy({status:'WATCH',familySupport:0},'OPPORTUNISTIC'),false);
 assert.equal(rejectZeroFamilyBuy({status:'CANDIDATE',familySupport:0},'CONSERVATIVE'),false);
});
test('MAIN Update 2 requires second independent 40pct bid before final six minutes',()=>{
 const s=setup();
 assert.equal(run(s,0,.30).status,'HOLD');
 assert.equal(s.open.defenseAssessment.earlyThresholdPct,40);
 const next=run(s,15000,.29);
 assert.equal(next.status,'PAPER_SELL');
 assert.match(next.notice,/EARLY_TWO_BID_40_PERCENT/);
 assert.equal(s.trades[0].fillVerified,false);
 assert.equal(s.open,null);
});
test('The same subscription/sequence never provides a second confirmation',()=>{
 const p=pos();advance(p,.29,0);
 const r=advance(p,.29,15000,1699,{bookSeq:100});
 assert.equal(r.exit,false);
 assert.equal(r.reason,'SAME_EXCHANGE_EVENT_NOT_NEW_CONFIRMATION');
});
test('Rebound above the 40pct drawdown resets prior confirmation',()=>{
 const p=pos();
 advance(p,.29,0);
 assert.equal(advance(p,.31,15000).reason,'EARLY_DRAWDOWN_NOT_CONFIRMED');
 assert.equal(advance(p,.29,30000).exit,false);
 assert.equal(advance(p,.29,45000).exit,true);
});
test('Same 40pct rule applies whether official index favors or opposes the held side',()=>{
 const s=setup();
 assert.equal(run(s,0,.34,1703).status,'HOLD');
 assert.equal(run(s,15000,.325,1703).status,'HOLD');
 assert.equal(run(s,30000,.3,1703).status,'HOLD');
 assert.match(run(s,45000,.29,1703).notice,/EARLY_TWO_BID_40_PERCENT/);
});
test('Missing official index never authorizes grace but two authenticated bids can defend',()=>{
 const p=pos();
 assert.equal(advance(p,.29,0,1699,{index:null}).exit,false);
 assert.equal(advance(p,.29,15000,1699,{index:null}).exit,true);
});
test('No unapproved immediate one-bid 60pct panic sale',()=>{
 const s=setup();
 assert.equal(run(s,0,.19).status,'HOLD');
 assert.equal(run(s,15000,.19).status,'PAPER_SELL');
 assert.equal(s.trades.length,1);
});
test('Insufficient full-position bid depth cannot cause paper sale',()=>{
 const s=setup();
 assert.equal(run(s,0,.29,1699,2).status,'HOLD');
 assert.equal(run(s,15000,.29,1699,2).status,'HOLD');
 assert.equal(s.trades.length,0);
});
test('Stale quote cannot claim an exit',()=>{
 const s=setup();
 const r=settlementFirstPaperStep(s,{market,index:index(),one,five,context,
  book:book(T,.15),now:T+30000});
 assert.equal(r.status,'HOLD');
 assert.ok(s.open);
});
test('Final six-minute 40pct emergency stop remains first-bid',()=>{
 const s=setup();
 assert.equal(run(s,0,.29).status,'HOLD');
 const r=run(s,240000,.29);
 assert.equal(r.status,'PAPER_SELL');
 assert.match(r.notice,/40% contract-price emergency stop/);
});
test('Exact 45c to 27c is 40pct in both early and late rules',()=>{
 assert.equal(contractDrawdownAtLeast40(.45,.27),true);
 assert.equal(contractDrawdownAtLeast40(.45,.2701),false);
 const s=setup();s.open.entry=.45;
 const r=run(s,240000,.27);
 assert.equal(r.status,'PAPER_SELL');
});
test('Original 96c profit exit preserved',()=>{
 const s=setup();
 assert.equal(run(s,15000,.96).status,'PAPER_SELL');
});
test('Other entry profiles unaffected by early protection',()=>{
 const s=setup();s.open.entryStrategyProfile='CONSERVATIVE';
 assert.equal(run(s,0,.19).status,'HOLD');
 assert.equal(s.open.defenseAssessment,undefined);
});
