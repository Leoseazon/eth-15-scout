import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {observeMainSupportResistance,MAIN_SR_SHADOW_VERSION}
 from '../src/main-support-resistance-shadow.js';
const START=1800000000;
const makeRows=(highPivots=[40,60],lowPivots=[45,65])=>{
 const rows=[];
 for(let i=0;i<85;i++){
  const h=highPivots.includes(i)?107+(i===60?.15:0):102+(i%2)*.05;
  const l=lowPivots.includes(i)?98.5+(i===65?.15:0):100-(i%2)*.05;
  rows.push([START+i*300,101,h,l,101.1,101,50]);
 }
 return rows;
};
const NOW=(START+85*300+60)*1000;
const ix=(price)=>({indexId:'ETHUSD_RTI',validValuesVerified:true,
 price,sourceAt:NOW-1000});
const three={
 price:101.8,prevClose:101.4,closedAt:START+84*300,
 trend:'NEUTRAL'
};
const assess=(over={})=>observeMainSupportResistance({
 closedFive:makeRows(),now:NOW,spot:101.5,index:ix(101.7),
 target:112,oneSd:.7,three,...over
});
test('Confirmed 2-touch swing + ATR14 creates precise finite zones and source times',()=>{
 const r=assess();
 assert.equal(r.status,'TARGET_AWARE_SHADOW');
 assert.equal(r.version,MAIN_SR_SHADOW_VERSION);
 assert.equal(r.decisionEffect,false);assert.equal(r.mode,'SHADOW_ONLY');
 assert.equal(r.method.includes('Wilder ATR14'),true);
 assert.ok(r.atr14>0&&r.zoneHalfWidth>0);
 assert.equal(r.resistance.touches,2);
 assert.ok(r.resistance.lower<107&&r.resistance.upper>107);
 assert.equal(r.support.touches,2);
 assert.ok(r.support.lower<99&&r.support.upper>98.5);
 assert.ok(r.resistance.lastConfirmedAt<=NOW);
 assert.equal(r.lastClosedAt,(START+85*300)*1000);
});
test('An out-of-money UP path intersecting confirmed resistance reports a possible caution only',()=>{
 const r=assess();
 assert.equal(r.suggestedEntryCaution.UP.outOfMoney,true);
 assert.equal(r.suggestedEntryCaution.UP.wouldCautionEntry,true);
 assert.equal(r.suggestedEntryCaution.UP.reason,'CONFIRMED_5M_BARRIER_IN_CORRIDOR');
 assert.equal(r.suggestedEntryCaution.DOWN.outOfMoney,false);
 assert.equal(r.decisionEffect,false);
});
test('Mirror: out-of-money DOWN route faces support, not resistance',()=>{
 const r=assess({index:ix(103),spot:102.9,target:95});
 assert.equal(r.status,'TARGET_AWARE_SHADOW');
 assert.equal(r.suggestedEntryCaution.DOWN.wouldCautionEntry,true);
 assert.equal(r.suggestedEntryCaution.DOWN.barrier.touches,2);
 assert.equal(r.suggestedEntryCaution.UP.outOfMoney,false);
});
test('A barrier outside the original target corridor cannot create a caution',()=>{
 const r=assess({target:104});
 assert.equal(r.suggestedEntryCaution.UP.wouldCautionEntry,false);
 assert.equal(r.suggestedEntryCaution.UP.reason,'NO_CONFIRMED_ZONE_IN_TARGET_CORRIDOR');
});
test('Already favorable or at target has no out-of-money barrier veto',()=>{
 const r=assess({index:ix(112),spot:111.8,target:112,oneSd:1});
 assert.equal(r.suggestedEntryCaution.UP.outOfMoney,false);
 assert.equal(r.suggestedEntryCaution.UP.wouldCautionEntry,false);
});
test('Unconfirmed near-last-bar pivot never counts as a second zone touch',()=>{
 const r=assess({closedFive:makeRows([40,83],[])});
 assert.equal(r.observedZoneCounts.resistance,0);
 assert.equal(r.resistance,null);
});
test('Completed 3m breakout marks old resistance as already cleared',()=>{
 const r=assess({three:{closedAt:START+84*300,price:110,prevClose:109,
  trend:'UP'}});
 assert.equal(r.suggestedEntryCaution.UP.breakoutConfirmed,true);
 assert.equal(r.suggestedEntryCaution.UP.wouldCautionEntry,false);
});
test('Unknown official RTI never turns Kraken level into an authenticated Kalshi target signal',()=>{
 const r=assess({index:null});
 assert.equal(r.status,'LEVELS_ONLY');
 assert.equal(r.suggestedEntryCaution,null);
 assert.ok(r.resistance&&r.support);
});
test('Wide cross-venue Kraken/RTI basis blocks target-aware claims',()=>{
 const r=assess({index:ix(108),oneSd:.5,spot:101.5});
 assert.equal(r.status,'LEVELS_ONLY');
 assert.equal(r.reason,'KRAKEN_OFFICIAL_INDEX_BASIS_WIDE');
 assert.equal(r.suggestedEntryCaution,null);
});
test('Stale official index timestamp blocks target-aware claims',()=>{
 const r=assess({index:{...ix(101.7),sourceAt:NOW-16000}});
 assert.equal(r.status,'LEVELS_ONLY');
});
test('Unfinished candle and delayed candle evidence fail closed',()=>{
 const incomplete=assess({now:(START+84*300+200)*1000});
 assert.equal(incomplete.status,'UNAVAILABLE');
 assert.equal(incomplete.reason,'UNFINISHED_5M_BAR');
 const stale=assess({now:NOW+11*60000});
 assert.equal(stale.status,'UNAVAILABLE');
 assert.equal(stale.reason,'STALE_CLOSED_5M');
});
test('Missing bar, duplicate bar or malformed OHLC fail without fabricated zones',()=>{
 const missing=makeRows();missing[30][0]+=300;
 assert.equal(assess({closedFive:missing}).status,'UNAVAILABLE');
 const duplicate=makeRows();duplicate[40][0]=duplicate[39][0];
 assert.equal(assess({closedFive:duplicate}).status,'UNAVAILABLE');
 const bad=makeRows();bad[12][2]=99;
 assert.equal(assess({closedFive:bad}).status,'UNAVAILABLE');
});
test('No sufficient history or no independently clustered touches is UNAVAILABLE or no opinion',()=>{
 assert.equal(assess({closedFive:makeRows().slice(-20)}).reason,'INSUFFICIENT_CLOSED_5M');
 const flat=makeRows([],[]);
 const r=assess({closedFive:flat});
 assert.equal(r.status,'NO_CONFIRMED_ZONES');
 assert.equal(r.suggestedEntryCaution,null);
});
test('Observer is read-only and leaves original source rows and official input unchanged',()=>{
 const candles=makeRows(),copy=JSON.stringify(candles);
 const official=ix(101.7),officialCopy=JSON.stringify(official);
 const r=assess({closedFive:candles,index:official});
 assert.equal(r.decisionEffect,false);
 assert.equal(JSON.stringify(candles),copy);
 assert.equal(JSON.stringify(official),officialCopy);
});
test('Architecture: observer is called after the MAIN paper decision and not from trade rules',()=>{
 const worker=readFileSync(new URL('../src/main-only-worker.js',import.meta.url),'utf8');
 const paper=readFileSync(new URL('../src/settlement-first-paper.js',import.meta.url),'utf8');
 const start=worker.indexOf('report=settlementFirstPaperStep(');
 const shadow=worker.indexOf('s.mainSupportResistanceShadow=observeMainSupportResistance(');
 assert.ok(start>0&&shadow>start);
 assert.equal(paper.includes("from './main-support-resistance-shadow.js'"),false);
 assert.ok(worker.includes('mainSupportResistanceShadow:s.mainSupportResistanceShadow||null'));
 assert.ok(worker.includes('supportResistanceShadow:s.mainSupportResistanceShadow'));
});
