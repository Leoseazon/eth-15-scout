
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assessMainSupportResistanceEntry as assess} from '../src/main-support-resistance-shadow.js';
const START=1800000000,NOW=(START+85*300+120)*1000,ticker='KXETH15M-26DEC052030-30';
function rows(){
 return Array.from({length:85},(_,i)=>[START+i*300,101,
  [40,60].includes(i)?107+(i===60?.15:0):102+(i%2)*.05,
  [45,65].includes(i)?95.5+(i===65?.15:0):100-(i%2)*.05,
  101.1,101,50]);
}
const upPair=[[NOW/1000-120,106.1,107,105.8,106.1],[NOW/1000-60,106.1,106.2,105.4,105.6]];
const downPair=[[NOW/1000-120,96.5,96.8,95.6,96.5],[NOW/1000-60,96.5,97.2,96.4,97.0]];
const ix=price=>({indexId:'ETHUSD_RTI',validValuesVerified:true,price,sourceAt:NOW-1000});
const args={closedFive:rows(),closedOne:upPair,now:NOW,spot:105.6,spotFetchedAfter:NOW-4000,
 index:ix(105.7),target:112,oneSd:.7,side:'UP',ticker};
const check=(over={})=>assess({...args,...over});
test('active UP corridor rejection veto; evidence is causal and target is unchanged',()=>{
 const r=check();assert.equal(r.blockEntry,true);assert.equal(r.decisionEffect,true);
 assert.equal(r.reason,'MAIN_SR_TARGET_CORRIDOR_REJECTION');
 assert.equal(r.target,112);assert.equal(r.ticker,ticker);assert.equal(r.side,'UP');
 assert.ok(r.barrier.lastConfirmedAt<=r.rejectionTouchClosedAt);
 assert.ok(r.rejectionFollowThroughClosedAt<=NOW);
});
test('active DOWN mirror support rejection veto',()=>{
 const r=check({side:'DOWN',spot:97,index:ix(97.1),target:90,closedOne:downPair});
 assert.equal(r.reason,'MAIN_SR_TARGET_CORRIDOR_REJECTION');assert.equal(r.blockEntry,true);
});
test('fragile favorable target is protected only near strike with rejection',()=>{
 assert.equal(check({target:105.6}).reason,'MAIN_SR_FRAGILE_TARGET_MARGIN_REJECTION');
 assert.equal(check({target:95}).blockEntry,false);
 assert.equal(check({side:'DOWN',spot:97,index:ix(97.1),target:97.2,closedOne:downPair}).blockEntry,true);
});
test('no relevant barrier, no rejection or recovered spot leaves base logic eligible',()=>{
 assert.equal(check({target:106}).blockEntry,false);
 assert.equal(check({closedOne:[[NOW/1000-120,105,105.5,104.5,105],[NOW/1000-60,105,106,104.9,105.6]]}).blockEntry,false);
 assert.equal(check({spot:108,index:ix(108.1)}).blockEntry,false);
});
test('old broken resistance cannot be reused without a later confirmed zone',()=>{
 const data=rows();for(const i of [77,78])data[i]=[START+i*300,109,109.1,108.9,109,109,50];
 assert.equal(check({closedFive:data}).blockEntry,false);
});
test('unknown, stale, future, gapped or malformed data is no S/R opinion',()=>{
 for(const over of [{index:null},{index:{...ix(105.7),sourceAt:NOW-16000}},
 {index:{...ix(105.7),sourceAt:NOW+1}},{spotFetchedAfter:NOW-16000},
 {spot:95},{closedFive:rows().slice(0,-1)},
 {closedOne:upPair.slice(0,1)},{closedOne:upPair.map(x=>[x[0]+60,...x.slice(1)])},
 {closedOne:[upPair[0],[...upPair[1].slice(0,2),1,...upPair[1].slice(3)]]},
 {closedFive:rows().slice(-10)},{target:NaN}]){
  const r=check(over);assert.equal(r.blockEntry,false);assert.equal(r.decisionEffect,false);
 }
});
test('unconfirmed pivot cannot generate active resistance',()=>{
 const data=rows();data[60][2]=102;data[83][2]=107.15;
 assert.equal(check({closedFive:data}).blockEntry,false);
});
test('active policy leaves inputs unchanged and cannot claim settlement odds',()=>{
 const data=structuredClone(args);const r=assess(data);
 assert.deepEqual(data,args);assert.equal('probability' in r,false);
});
test('explicit MAIN opt-in only, shared paper guard before forecast/debit, no fast exit callback',()=>{
 const worker=readFileSync(new URL('../src/main-only-worker.js',import.meta.url),'utf8');
 const paper=readFileSync(new URL('../src/settlement-first-paper.js',import.meta.url),'utf8');
 const controls=readFileSync(new URL('../src/controls-only-worker.js',import.meta.url),'utf8');
 assert.ok(worker.includes("mainSrEntryAssessment:this.env.MAIN_SR_ENTRY_PROTECTION_ENABLED==='true'"));
 const fast=worker.slice(worker.indexOf('const exit=settlementFirstPaperStep'),worker.indexOf('if(exit.status'));
 assert.ok(!fast.includes('mainSrEntryAssessment'));
 assert.ok(!controls.includes('mainSrEntryAssessment'));
 assert.ok(paper.indexOf('if(mainSrEntryAssessment!==null)')>paper.indexOf('if(s.open){'));
 assert.ok(paper.indexOf('if(mainSrEntryAssessment!==null)')<paper.indexOf('onPrediction(pos)'));
 assert.ok(worker.includes('decision:s.lastV4SettlementDecision||null'));
});

test('an old touch plus one new touch after a structural break is insufficient; two new touches can requalify',()=>{
 const data=rows();for(const i of [50,51])data[i]=[START+i*300,109,109.1,108.9,109,109,50];
 assert.equal(check({closedFive:data}).blockEntry,false);
 data[70][2]=107.1;
 assert.equal(check({closedFive:data}).blockEntry,true);
});
