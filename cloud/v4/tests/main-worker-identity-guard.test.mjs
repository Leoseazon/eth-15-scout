/**
 * ETH-15 Scout V4: static MAIN/research isolation regression.
 *
 * Pure source/config assertions. Does not run Workers, call APIs,
 * access Durable Objects, make paper orders, or alter BUY/HOLD/SELL policy.
 * Passing tests cannot certify live deployment SHA, shared provider quotas,
 * dynamic/runtime isolation or trading profitability.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=relative=>readFileSync(new URL(relative,import.meta.url),'utf8');
const mainConfig=read('../../wrangler.v4paper.toml');
const researchConfig=read('../../wrangler.v4controls.toml');
const mainSource=read('../src/main-only-worker.js');
const researchSource=read('../src/controls-only-worker.js');
const mainPaperSource=read('../src/settlement-first-paper.js');

function quotedValues(source,key){
 return [...source.matchAll(new RegExp(
  '^\\s*'+key+'\\s*=\\s*"([^"]+)"\\s*(?:#.*)?$','gm'
 ))].map(x=>x[1]);
}

test('MAIN Worker identity and entrypoint are not the research Worker',()=>{
 assert.deepEqual(quotedValues(mainConfig,'name'),[
  'eth-15-scout-cloud-v4test','SCOUT_V4']);
 assert.deepEqual(quotedValues(mainConfig,'main'),[
  'v4/src/main-only-worker.js']);
 assert.deepEqual(quotedValues(researchConfig,'name'),[
  'eth-15-scout-v4-controls','SCOUT_CONTROLS']);
 assert.deepEqual(quotedValues(researchConfig,'main'),[
  'v4/src/controls-only-worker.js']);
});

test('MAIN and research Durable Object classes stay distinct',()=>{
 assert.deepEqual(quotedValues(mainConfig,'class_name'),['ScoutEngineV4']);
 assert.deepEqual(quotedValues(researchConfig,'class_name'),[
  'ScoutControlResearchV4']);
 assert.match(mainSource,/export class ScoutEngineV4 extends DurableObject/);
 assert.match(researchSource,
  /export class ScoutControlResearchV4 extends DurableObject/);
 assert.doesNotMatch(mainSource,
  /export class ScoutControlResearchV4 extends DurableObject/);
 assert.doesNotMatch(researchSource,
  /export class ScoutEngineV4 extends DurableObject/);
});

test('research Worker remains disarmed for MAIN paper trading',()=>{
 assert.deepEqual(quotedValues(mainConfig,'SCOUT_V4_PAPER_MODE'),
  ['enabled']);
 assert.deepEqual(quotedValues(researchConfig,'SCOUT_V4_PAPER_MODE'),
  ['disabled']);
 assert.deepEqual(quotedValues(researchConfig,'V4_PHYSICAL_ISOLATION_ROLE'),
  ['CONTROLS_ONLY']);
 assert.deepEqual(quotedValues(researchConfig,'V4_RESEARCH_CONTROLS_ENABLED'),
  ['true']);
 assert.deepEqual(quotedValues(mainConfig,'V4_MAIN_PROFILE'),
  ['OPPORTUNISTIC']);
 assert.deepEqual(quotedValues(researchConfig,'V4_MAIN_PROFILE'),[]);
});

test('MAIN entrypoint and paper state machine do not import side research policies',()=>{
 const mainText=mainSource+'\n'+mainPaperSource;
 const researchOnly=[
  'shadow-research-observer.js',
  'shadow-opportunity-policies.js',
  'candidate-c-observer.js',
  'shadow-quality-revisions.js',
  'conservative-control.js'
 ];
 for(const moduleName of researchOnly){
  assert.equal(mainText.includes(moduleName),false,
   'MAIN references research-only module '+moduleName);
 }
 assert.doesNotMatch(mainText,
  /\bSCOUT_CONTROLS\b|eth-15-scout-v4-controls/);
});
