import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assessDailyRisk,PAPER_POLICY} from '../src/v3-policy.js';
import {settlementFirstPaperStep,MAIN_SOFT_RISK_FRACTION} from '../src/settlement-first-paper.js';
import {freshPaperState} from '../src/v2.js';
const now=Date.parse('2026-12-05T18:00:00Z');
const day=at=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(at));
const state=(loss=0)=>({...freshPaperState(),armed:true,monitoring:true,open:null,pending:[],blocked:[],trades:loss?[{exitAt:now-60000,pnl:-loss}]:[],decisions:[],events:[]});
const step=(s,at=now,enabled=true)=>settlementFirstPaperStep(s,{now:at,mainSoftRiskRoom:enabled});
test('MAIN opt-in: normal until $16, SOFT at $16, HARD at $20',()=>{
 for(const [loss,mode] of [[12,'NORMAL'],[15.99,'NORMAL'],[16,'SOFT'],[19.99,'SOFT'],[20,'HARD']]){
  const s=state(loss);step(s);assert.equal(s.dailyRisk.mode,mode);
  assert.equal(s.dailyRisk.softLoss,16);assert.equal(s.dailyRisk.hardLoss,20);
 }
 assert.equal(MAIN_SOFT_RISK_FRACTION,.16);
});
test('default shared risk policy remains $12 / $20 for non-opted-in callers',()=>{
 assert.equal(PAPER_POLICY.dailySoftLossFraction,.12);
 assert.equal(assessDailyRisk({initial:100,realizedToday:-12}).mode,'SOFT');
 const s=state(14);step(s,now,false);assert.equal(s.dailyRisk.mode,'SOFT');assert.equal(s.dailyRisk.softLoss,12);
});
test('reconsider old SOFT latch once, keep losses, cash and trade history',()=>{
 const s=state(14);s.cash=65;s.realized=-35;s.dailyRisk={day:day(now),mode:'SOFT',softLoss:12};
 const trades=structuredClone(s.trades);step(s);
 assert.equal(s.dailyRisk.mode,'NORMAL');assert.equal(s.dailyRisk.realizedToday,-14);
 assert.equal(s.cash,65);assert.equal(s.realized,-35);assert.deepEqual(s.trades,trades);
 const t=state(16);t.dailyRisk={day:day(now),mode:'SOFT',softLoss:12};step(t);assert.equal(t.dailyRisk.mode,'SOFT');
 const u=state(20);u.dailyRisk={day:day(now),mode:'SOFT',softLoss:12};step(u);assert.equal(u.dailyRisk.mode,'HARD');
});
test('never clear same-day HARD, current SOFT, or unidentified old latch',()=>{
 for(const [prior,expected] of [[{mode:'HARD',softLoss:12},'HARD'],[{mode:'SOFT',softLoss:16},'SOFT'],[{mode:'SOFT'},'SOFT']]){
  const s=state(4);s.dailyRisk={day:day(now),...prior};step(s);assert.equal(s.dailyRisk.mode,expected);
 }
});
test('both daily latches clear at Houston midnight, not before',()=>{
 const midnight=Date.parse('2026-12-06T06:00:00Z');
 for(const mode of ['SOFT','HARD']){
  const s=state(0);s.dailyRisk={day:day(now),mode,softLoss:16};
  step(s,midnight-1);assert.equal(s.dailyRisk.mode,mode);
  step(s,midnight);assert.equal(s.dailyRisk.mode,'NORMAL');
  assert.equal(s.dailyRisk.day,day(midnight));
 }
});
test('pending exposure can still trigger SOFT and HARD',()=>{
 for(const [cost,mode] of [[2,'SOFT'],[6,'HARD']]){
  const s=state(14);s.pending=[{time:now-60000,cost}];step(s);assert.equal(s.dailyRisk.mode,mode);
 }
});
test('invalid threshold fails closed',()=>{
 for(const softLossFraction of [0,.2,.3,NaN])assert.equal(assessDailyRisk({initial:100,softLossFraction}).mode,'HARD');
});
test('both MAIN paths explicitly opt in, research Worker does not',()=>{
 const main=readFileSync(new URL('../src/main-only-worker.js',import.meta.url),'utf8');
 const controls=readFileSync(new URL('../src/controls-only-worker.js',import.meta.url),'utf8');
 assert.equal(main.split("mainSoftRiskRoom:this.env.MAIN_SOFT_RISK_ROOM_ENABLED==='true'").length-1,2);
 assert.ok(!controls.includes('MAIN_SOFT_RISK_ROOM_ENABLED'));
});
