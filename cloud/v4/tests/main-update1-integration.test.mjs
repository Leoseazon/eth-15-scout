import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateSettlementFirst} from '../src/settlement-first.js';
import {settlementFirstPaperStep} from '../src/settlement-first-paper.js';
import {freshPaperState} from '../src/v2.js';
import {assessMainSupportResistanceEntry} from '../src/main-support-resistance-shadow.js';
const T=1795900000000,ticker='KXETH15M-26NOV281800-00';
const market={ticker,floor_strike:1700,close_time:new Date(T+600000).toISOString()};
const index={indexId:'ETHUSD_RTI',validValuesVerified:true,
 price:1699.60646519484,sourceAt:T-1000};
const one={
 sd:2.4014438228681683,last:1701.3054700172506,
 e8:1701.4990551290102,e21:1700.7551837065257,
 rNow:53.55754669290036,mNow:-1.0230081109330058,
 sNow:-1.6315788701176643,three:1.125489286147058
};
const five={rsi:64.98721867334098,e21:1697.0553216096014,
 e50:1698.7466537416913};
const context={three:{trend:'UP'},five:{trend:'DOWN'}};
const book={
 ticker,source:'KALSHI_WEBSOCKET_ORDERBOOK',valid:true,fresh:true,crossed:false,
 receivedAt:T-1000,sid:1,seq:100,
 yesBid:{price:.567,sizeFp:'300'},yesAsk:{price:.587,sizeFp:'300'},
 noBid:{price:.393,sizeFp:'300'},noAsk:{price:.413,sizeFp:'300'}
};
const args={market,index,one,five,context,book,now:T,profile:'OPPORTUNISTIC'};
test('MAIN Update 1: zero-family eligible candidate WATCHes, no debit, later same-contract BUY allowed',()=>{
 const d=evaluateSettlementFirst({...args,budget:3,riskMode:'NORMAL'});
 assert.equal(d.status,'CANDIDATE');
 assert.equal(d.familySupport,0);
 assert.equal(d.side,'DOWN');
 const s={...freshPaperState(),armed:true,monitoring:true,
  blocked:[],pending:[],decisions:[],trades:[],events:[]};
 const ledger=[];const first=settlementFirstPaperStep(s,{
  ...args,onPrediction:p=>ledger.push(p)});
 assert.equal(first.status,'WATCH');assert.match(first.notice,/ZERO_DIRECTIONAL_EVIDENCE_FAMILIES/);
 assert.equal(ledger.length,0);assert.equal(s.cash,100);
 assert.equal(s.open,null);assert.equal(s.blocked.length,0);
 const next={
  ...args,now:T+15000,
  index:{...index,price:1704,sourceAt:T+14000},
  one:{sd:1.2,last:1704,e8:1702,e21:1700,rNow:65,mNow:1,sNow:.25,three:2},
  five:{rsi:60,e21:1700,e50:1699},
  context:{three:{trend:'UP'},five:{trend:'UP'}},
  book:{...book,receivedAt:T+14000,seq:101,
   yesBid:{price:.43,sizeFp:'20'},yesAsk:{price:.45,sizeFp:'20'},
   noBid:{price:.55,sizeFp:'20'},noAsk:{price:.57,sizeFp:'20'}}
 };
 const second=settlementFirstPaperStep(s,{
  ...next,onPrediction:p=>ledger.push(p)});
 assert.equal(second.status,'PAPER_BUY');
 assert.equal(s.open?.side,'UP');assert.equal(ledger.length,1);
 assert.equal(s.blocked.length,1);assert.ok(s.open.cost<=3);
 assert.equal(s.open.fillVerified,false);
});

test('MAIN Update 3 active veto leaves cash and forecast untouched, later same ticker can buy',()=>{
 const s={...freshPaperState(),armed:true,monitoring:true,
  blocked:[],pending:[],decisions:[],trades:[],events:[]};
 const ledger=[];
 const qualified={...args,now:T+15000,
  index:{...index,price:1704,sourceAt:T+14000},
  one:{sd:1.2,last:1704,e8:1702,e21:1700,rNow:65,mNow:1,sNow:.25,three:2},
  five:{rsi:60,e21:1700,e50:1699},
  context:{three:{trend:'UP'},five:{trend:'UP'}},
  book:{...book,receivedAt:T+14000,seq:101,
   yesBid:{price:.43,sizeFp:'20'},yesAsk:{price:.45,sizeFp:'20'},
   noBid:{price:.55,sizeFp:'20'},noAsk:{price:.57,sizeFp:'20'}}};
 const gate=(at,block)=>d=>({version:'V4-MAIN-U3-ACTIVE-20261205-v1',
  mode:'ACTIVE_ENTRY_PROTECTION',ticker,side:d.side,at,blockEntry:block,decisionEffect:block,
  reason:block?'MAIN_SR_FRAGILE_TARGET_MARGIN_REJECTION':'SR_NO_CONFIRMED_RELEVANT_REJECTION'});
 const first=settlementFirstPaperStep(s,{...qualified,mainSrEntryAssessment:gate(T+15000,true),
  onPrediction:p=>ledger.push(p)});
 assert.equal(first.status,'WATCH');assert.match(first.notice,/MAIN_SR_FRAGILE/);
 assert.equal(s.cash,100);assert.equal(s.open,null);assert.equal(ledger.length,0);
 assert.equal(s.blocked.length,0);assert.equal(s.lastV4SettlementDecision.mainSupportResistanceEntry.blockEntry,true);
 const second=settlementFirstPaperStep(s,{...qualified,now:T+30000,
  index:{...qualified.index,sourceAt:T+29000},book:{...qualified.book,receivedAt:T+29000,seq:102},
  mainSrEntryAssessment:gate(T+30000,false),onPrediction:p=>ledger.push(p)});
 assert.equal(second.status,'PAPER_BUY');assert.equal(ledger.length,1);assert.equal(s.blocked.length,1);
 assert.equal(s.open.mainSupportResistanceEntry.blockEntry,false);
});

test('actual closed-candle S/R evaluator integrates with real qualified candidate, then allows recovered candidate',()=>{
 const s={...freshPaperState(),armed:true,monitoring:true,blocked:[],pending:[],decisions:[],trades:[],events:[]};
 const ledger=[],at=T+15000,base5=Math.floor(at/300000)*300-85*300,base1=Math.floor(at/60000)*60;
 const closedFive=Array.from({length:85},(_,i)=>[base5+i*300,1702,
  [40,60].includes(i)?1708+(i===60?.1:0):1705+(i%2)*.1,
  1698-(i%2)*.1,1702,1702,50]);
 const closedOne=[[base1-120,1705,1708,1703.9,1705],[base1-60,1705,1705.1,1703.5,1703.8]];
 const qualified={...args,now:at,
  index:{...index,price:1704,sourceAt:at-1000},
  one:{sd:1.2,last:1704,e8:1702,e21:1700,rNow:65,mNow:1,sNow:.25,three:2},
  five:{rsi:60,e21:1700,e50:1699},context:{three:{trend:'UP'},five:{trend:'UP'}},
  book:{...book,receivedAt:at-1000,seq:101,
   yesBid:{price:.43,sizeFp:'20'},yesAsk:{price:.45,sizeFp:'20'},
   noBid:{price:.55,sizeFp:'20'},noAsk:{price:.57,sizeFp:'20'}}};
 const gate=(q,spot,oneRows)=>d=>assessMainSupportResistanceEntry({
  closedFive,closedOne:oneRows,now:q.now,spot,spotFetchedAfter:q.now-2000,
  index:q.index,target:d.target,oneSd:q.one.sd,side:d.side,ticker});
 const first=settlementFirstPaperStep(s,{...qualified,mainSrEntryAssessment:gate(qualified,1703.9,closedOne),onPrediction:p=>ledger.push(p)});
 assert.equal(first.status,'WATCH');assert.match(first.notice,/MAIN_SR_FRAGILE_TARGET_MARGIN_REJECTION/);
 assert.equal(s.cash,100);assert.equal(s.open,null);assert.equal(ledger.length,0);assert.equal(s.blocked.length,0);
 const next={...qualified,now:at+15000,index:{...qualified.index,sourceAt:at+14000},
  book:{...qualified.book,receivedAt:at+14000,seq:102}};
 // New latest closed minute shows the rejection has not persisted.
 const recovered=[closedOne[1],[base1,1703.8,1704.3,1703.7,1704.2]];
 const result=settlementFirstPaperStep(s,{...next,mainSrEntryAssessment:gate(next,1704,recovered),onPrediction:p=>ledger.push(p)});
 assert.equal(result.status,'PAPER_BUY');assert.equal(ledger.length,1);
 assert.equal(s.open.mainSupportResistanceEntry.reason,'SR_NO_CONFIRMED_RELEVANT_REJECTION');
 assert.equal(s.open.mainSupportResistanceEntry.blockEntry,false);
});
test('invalid active S/R receipt fails safely before any paper debit',()=>{
 const s={...freshPaperState(),armed:true,monitoring:true,blocked:[],pending:[],decisions:[],trades:[],events:[]};
 const next={...args,now:T+15000,index:{...index,price:1704,sourceAt:T+14000},
 one:{sd:1.2,last:1704,e8:1702,e21:1700,rNow:65,mNow:1,sNow:.25,three:2},
 five:{rsi:60,e21:1700,e50:1699},context:{three:{trend:'UP'},five:{trend:'UP'}},
 book:{...book,receivedAt:T+14000,seq:101,yesBid:{price:.43,sizeFp:'20'},yesAsk:{price:.45,sizeFp:'20'},noBid:{price:.55,sizeFp:'20'},noAsk:{price:.57,sizeFp:'20'}}};
 const r=settlementFirstPaperStep(s,{...next,mainSrEntryAssessment:()=>({blockEntry:false}),onPrediction:()=>assert.fail('unexpected forecast')});
 assert.equal(r.status,'WATCH');assert.match(r.notice,/MAIN_SR_ENTRY_EVALUATION_ERROR/);assert.equal(s.cash,100);
});
