import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceMainPositionDefense,contractDrawdownAtLeast40}
 from '../src/main-position-defense.js';
import {settlementFirstPaperStep} from '../src/settlement-first-paper.js';
import {freshPaperState} from '../src/v2.js';
const T=1795900000000,ticker='KXETH15M-26NOV281800-00';
const pos=(minutes=10,more={})=>({
 ticker,side:'UP',target:1700,indexValue:1699,entry:.50,
 entryFee:.04,cost:1.54,qty:3,time:T,
 closeTime:new Date(T+minutes*60000).toISOString(),
 strategy:'V4_SETTLEMENT_FIRST',entryStrategyProfile:'OPPORTUNISTIC',...more
});
const index=(price=1699,at=T-1000)=>({
 indexId:'ETHUSD_RTI',validValuesVerified:true,price,sourceAt:at
});
const step=(p,ms,bid,over={})=>advanceMainPositionDefense(p,{
 bid,bookReceivedAt:T+ms-1000,bookSession:'fixture-session-a',bookSid:1,bookSeq:100+ms/1000,
 now:T+ms,index:index(1699,T+ms-1000),threeTrend:'DOWN',...over
});
const market={ticker,close_time:new Date(T+600000).toISOString()};
const book=(ms,bid,depth=20,extra={})=>({
 ticker,source:'KALSHI_WEBSOCKET_ORDERBOOK',valid:true,fresh:true,
 crossed:false,receivedAt:T+ms-1000,sid:1,seq:100+ms/1000,
 yesBid:{price:bid,sizeFp:String(depth)},yesAsk:{price:Math.min(.99,bid+.02),sizeFp:'20'},
 noBid:{price:.4,sizeFp:'20'},noAsk:{price:.42,sizeFp:'20'},...extra
});
const state=()=>({...freshPaperState(),armed:true,monitoring:true,
 open:pos(),blocked:[ticker],pending:[],decisions:[],trades:[],events:[]});
const run=(s,ms,bid,extra={})=>settlementFirstPaperStep(s,{
 market,index:index(1699,T+ms-1000),one:null,five:null,context:null,
 book:book(ms,bid,20,extra),now:T+ms,
 defenseSession:Object.hasOwn(extra,'defenseSession')?extra.defenseSession:'fixture-session-a'
});
test('12m exact is excluded, immediately under 12m eligible, 6m exact excluded',()=>{
 assert.equal(step(pos(12),0,.29).reason,'OUTSIDE_EARLY_DEFENSE_WINDOW');
 assert.equal(step(pos(11.999),0,.29).reason,
  'EARLY_DRAWDOWN_WAIT_SECOND_FRESH_BID');
 assert.equal(step(pos(6),0,.29).reason,'OUTSIDE_EARLY_DEFENSE_WINDOW');
 assert.equal(step(pos(5.999),0,.29).reason,'OUTSIDE_EARLY_DEFENSE_WINDOW');
});
test('40pct tick equality and one tick on either side',()=>{
 assert.equal(contractDrawdownAtLeast40(.45,.27),true);
 assert.equal(contractDrawdownAtLeast40(.45,.2701),false);
 assert.equal(contractDrawdownAtLeast40(.45,.2699),true);
 assert.equal(contractDrawdownAtLeast40(.5,.3),true);
 assert.equal(contractDrawdownAtLeast40(.5,.3001),false);
});
test('same sequence with a new receipt timestamp cannot be two independent bids',()=>{
 const p=pos();step(p,0,.29);
 assert.equal(step(p,15000,.29,{bookSeq:100}).reason,
  'SAME_EXCHANGE_EVENT_NOT_NEW_CONFIRMATION');
});
test('new subscription ID does not confirm old subscription',()=>{
 const p=pos();step(p,0,.29);
 assert.equal(step(p,15000,.29,{bookSid:2}).exit,false);
 assert.equal(step(p,30000,.29,{bookSid:2,bookSeq:130}).exit,true);
});
test('9s is too soon; 31s resets the pending bid',()=>{
 const p=pos();step(p,0,.29);
 assert.equal(step(p,9000,.29).exit,false);
 assert.equal(step(p,24000,.29).exit,true);
 const q=pos();step(q,0,.29);
 assert.equal(step(q,31000,.29).exit,false);
 assert.equal(step(q,46000,.29).exit,true);
});
test('stale, malformed or absent quote identity fails closed',()=>{
 const p=pos();step(p,0,.29);
 assert.equal(step(p,15000,.29,{bookSid:null}).exit,false);
 assert.equal(step(p,15000,.29,{bookReceivedAt:T+2000}).exit,false);
 assert.equal(step(p,15000,NaN).exit,false);
});
test('recovery only matters to a separately enabled grace; default remains OFF',()=>{
 const p=pos();
 step(p,0,.29,{index:index(1699,T-1000),threeTrend:'UP'});
 assert.equal(step(p,15000,.29,{
  index:index(1699.5,T+14000),threeTrend:'UP'}).exit,true);
});
test('optional grace needs two newer official index timestamps plus matching trend',()=>{
 const p=pos();step(p,0,.29,{
  index:index(1699,T-1000),threeTrend:'UP',allowRecoveryGrace:true});
 const second=step(p,15000,.29,{
  index:index(1699.5,T+14000),threeTrend:'UP',allowRecoveryGrace:true});
 assert.equal(second.reason,'ONE_TIME_RECOVERY_GRACE');
 assert.equal(p.defenseGraceUsed,true);
 assert.equal(step(p,30000,.29,{index:null,allowRecoveryGrace:true}).reason,
  'RECOVERY_GRACE_ACTIVE');
 assert.equal(step(p,45000,.29,{index:null,allowRecoveryGrace:true}).exit,true);
});
test('no optional grace if RTI timestamp is reused or 3m trend is adverse',()=>{
 const a=pos();step(a,0,.29,{
  index:index(1699,T-1000),threeTrend:'UP',allowRecoveryGrace:true});
 assert.equal(step(a,15000,.29,{
  index:index(1699.5,T-1000),threeTrend:'UP',allowRecoveryGrace:true}).exit,true);
 const b=pos();step(b,0,.29,{
  index:index(1699,T-1000),threeTrend:'DOWN',allowRecoveryGrace:true});
 assert.equal(step(b,15000,.29,{
  index:index(1699.5,T+14000),threeTrend:'DOWN',allowRecoveryGrace:true}).exit,true);
});
test('rebound clears first confirmation; new decline needs a new pair',()=>{
 const p=pos();step(p,0,.29);
 assert.equal(step(p,15000,.31).reason,'EARLY_DRAWDOWN_NOT_CONFIRMED');
 assert.equal(step(p,30000,.29).exit,false);
 assert.equal(step(p,45000,.29).exit,true);
});
test('fast held-bid path runs without optional one/five/candle context',()=>{
 const s=state();
 assert.equal(run(s,0,.29).status,'HOLD');
 assert.equal(run(s,15000,.29).status,'PAPER_SELL');
 assert.equal(s.trades.length,1);assert.equal(s.trades[0].fillVerified,false);
});
test('one paper sale only; original final-six-minute stop still first-bid',()=>{
 const s=state();
 assert.equal(run(s,240000,.29).status,'PAPER_SELL');
 assert.notEqual(run(s,240001,.29).status,'PAPER_SELL');
 assert.equal(s.trades.length,1);
});
test('96c >one-minute exit preserved; exactly one minute is HOLD',()=>{
 const s=state();assert.equal(run(s,0,.96).status,'PAPER_SELL');
 const q=state();assert.equal(run(q,540000,.96).status,'HOLD');
});
test('shallow book cannot exit and unrelated profiles stay unchanged',()=>{
 const s=state();
 assert.equal(run(s,0,.29,{yesBid:{price:.29,sizeFp:'2'}}).status,'HOLD');
 assert.equal(run(s,15000,.29,{yesBid:{price:.29,sizeFp:'2'}}).status,'HOLD');
 assert.equal(s.trades.length,0);
 const q=state();q.open.entryStrategyProfile='CONSERVATIVE';
 assert.equal(run(q,0,.19).status,'HOLD');
 assert.equal(run(q,15000,.19).status,'HOLD');
});


test('serialized candidate in same connection cannot double-confirm identical frame',()=>{
 const p=pos();step(p,0,.29);
 const restored=JSON.parse(JSON.stringify(p));
 assert.equal(restored.earlyDefenseCandidate.seq,100);
 assert.equal(step(restored,15000,.29,{bookSeq:100}).exit,false);
 assert.equal(step(restored,15000,.29,{bookSeq:115}).exit,true);
});
test('one-use grace flag survives JSON restart and never grants a second grace',()=>{
 const p=pos();
 step(p,0,.29,{index:index(1699,T-1000),
  threeTrend:'UP',allowRecoveryGrace:true});
 step(p,15000,.29,{index:index(1699.5,T+14000),
  threeTrend:'UP',allowRecoveryGrace:true});
 const restored=JSON.parse(JSON.stringify(p));
 assert.equal(restored.defenseGraceUsed,true);
 assert.equal(step(restored,45000,.29,{index:null,
  allowRecoveryGrace:true}).exit,true);
});
test('incorrect ticker, crossed and stale websocket books never authorize a paper sale',()=>{
 const s=state();assert.equal(run(s,0,.29,{ticker:'KXETH15M-OTHER'}).status,'HOLD');
 assert.equal(run(s,15000,.29,{crossed:true}).status,'HOLD');
 assert.equal(run(s,30000,.29,{receivedAt:T}).status,'HOLD');
 assert.equal(s.trades.length,0);
});


test('Early qualifying frames do not restart the 10-second confirmation clock',()=>{
 const p=pos();step(p,0,.30);
 const first=p.earlyDefenseCandidate.at;
 assert.equal(step(p,5000,.30).reason,'EARLY_DRAWDOWN_WAIT_MINIMUM_CONFIRMATION_INTERVAL');
 assert.equal(p.earlyDefenseCandidate.at,first);
 assert.equal(step(p,9999,.30,{bookSeq:109}).exit,false);
 assert.equal(p.earlyDefenseCandidate.at,first);
 assert.equal(step(p,10000,.30).exit,true);
});
test('Out-of-order receipt and sequence cannot confirm or replace the first valid bid',()=>{
 const p=pos();step(p,0,.30);
 assert.equal(step(p,15000,.30,{bookSeq:99}).reason,'OUT_OF_ORDER_EXCHANGE_EVENT');
 assert.equal(p.earlyDefenseCandidate.seq,100);
 assert.equal(step(p,15000,.30,{bookSeq:115}).exit,true);
});
test('New connection or restarted isolate cannot confirm the old session despite reused sid',()=>{
 const p=pos();step(p,0,.30);
 const restored=JSON.parse(JSON.stringify(p));
 assert.equal(step(restored,15000,.30,{bookSession:'fixture-session-b'}).exit,false);
 assert.equal(restored.earlyDefenseCandidate.session,'fixture-session-b');
 assert.equal(step(restored,30000,.30,{bookSession:'fixture-session-b'}).exit,true);
});
test('Main paper integration requires connection identity for early defense only',()=>{
 const s=state();
 assert.equal(run(s,0,.30,{defenseSession:null}).status,'HOLD');
 assert.equal(run(s,15000,.30,{defenseSession:null}).status,'HOLD');
 assert.equal(run(s,30000,.30).status,'HOLD');
 assert.equal(run(s,45000,.30,{defenseSession:'fixture-session-b'}).status,'HOLD');
 assert.equal(run(s,60000,.30,{defenseSession:'fixture-session-b'}).status,'PAPER_SELL');
 const q=state();
 assert.equal(run(q,240000,.30,{defenseSession:null}).status,'PAPER_SELL');
});
test('Persisted recovery grace cannot override the explicitly disabled live policy',()=>{
 const p=pos(10,{defenseGraceUntil:T+20000,defenseGraceUsed:true});
 assert.equal(step(p,0,.30).exit,false);
 assert.equal(p.defenseGraceUntil,null);
 assert.equal(step(p,10000,.30).exit,true);
});
