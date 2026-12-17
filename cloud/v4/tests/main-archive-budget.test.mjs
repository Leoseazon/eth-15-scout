import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createMainArchiveBudget,isMainStorageFull} from '../src/main-archive-budget.js';
test('default conservative limit, exact pressure boundary, optional archive recovery',()=>{
 let now=100,bytes=749999999,writes=0;
 const sql={get databaseSize(){return bytes}};
 const b=createMainArchiveBudget(sql,{now:()=>now});
 const fn=()=>++writes;
 assert.equal(b.write(fn).value,1);
 bytes=750000000;now+=5000;
 assert.equal(b.write(fn).written,false);assert.equal(writes,1);
 assert.equal(b.status().status,'OPTIONAL_ARCHIVES_PAUSED');
 bytes=100;now+=5000;assert.equal(b.write(fn).value,2);
});
test('explicit 10 GB capacity only; unknown/invalid sizes pause, not fake data',()=>{
 let bytes=7499999999;
 const b=createMainArchiveBudget({get databaseSize(){return bytes}},{limitBytes:'10000000000'});
 assert.equal(b.status().optionalArchivesAllowed,true);
 bytes=7500000000;assert.equal(b.status().optionalArchivesAllowed,false);
 bytes=undefined;assert.equal(b.status().status,'SIZE_UNVERIFIED');
 assert.equal(createMainArchiveBudget({databaseSize:800000000},{limitBytes:'999999999999'}).status().optionalArchivesAllowed,false);
});
test('full fault blocks subsequent archive attempts without swallowing unrelated failures',()=>{
 let now=0,bytes=100;
 const b=createMainArchiveBudget({get databaseSize(){return bytes}},{now:()=>now});
 assert.equal(b.write(()=>{throw Error('Exceeded the maximum database size.')}).reason,'MAIN_ARCHIVE_STORAGE_FULL');
 assert.equal(b.write(()=>{throw Error('should not run')}).written,false);
 bytes=1e9;now+=5000;assert.equal(b.allows(),false);
 bytes=100;now+=5000;assert.equal(b.allows(),false);
 const fresh=createMainArchiveBudget({databaseSize:100});
 assert.throws(()=>fresh.write(()=>{throw Error('other failure')}),/other failure/);
 assert.equal(isMainStorageFull(Error('database or disk is full: SQLITE_FULL')),true);
 assert.equal(isMainStorageFull(Error('network unavailable')),false);
});
test('MAIN-only integration keeps live transport and critical paper accounting, no destructive SQL',()=>{
 const s=readFileSync(new URL('../src/main-only-worker.js',import.meta.url),'utf8');
 assert.match(s,/onObservation:observation=>recordObservation\(observation\)/);
 assert.match(s,/createMainStreamRecorder\(this.ctx.storage.sql,this.mainArchiveBudget\)/);
 assert.match(s,/new KalshiReadOnlySocket/);
 assert.match(s,/this.stream.ensure\(market.ticker/);
 assert.match(s,/this.ctx.storage.transactionSync/);
 assert.match(s,/this.ctx.storage.kv.put\('runtime',runtime\)/);
 assert.match(s,/runMainStorageAwareAlarm\(/);
 assert.match(s,/mainStorageAwareBootstrap\(/);
 assert.match(s,/recordOptionalStreamEvent\(event\)/);
 assert.match(s,/mainArchiveBudget.write\(\(\)=>recordQuote/);
 assert.match(s,/mainArchiveBudget.write\(\(\)=>recordResearchTick/);
 assert.match(s,/else s.lastResearchError=archived.reason/);
 assert.match(s,/mainStoragePressure:this.mainArchiveBudget.status/);
 const helper=readFileSync(new URL('../src/main-archive-budget.js',import.meta.url),'utf8');
 assert.doesNotMatch(helper,/\b(?:DELETE FROM|DROP TABLE|VACUUM|ALTER TABLE)\b/i);
});

test('owner pause applies even below capacity; critical full latch survives refreshed size',()=>{
 const b=createMainArchiveBudget({databaseSize:100},{paused:true});
 assert.equal(b.status().status,'OWNER_ARCHIVE_PAUSE');
 assert.equal(b.write(()=>{throw Error('must not execute')}).written,false);
 const c=createMainArchiveBudget({databaseSize:100});
 c.markFull(Error('Exceeded the maximum database size.'));
 assert.equal(c.status().optionalArchivesAllowed,false);
});

test('MAIN sampler is isolated from the research Worker and shared sampler',()=>{
 const s=readFileSync(new URL('../src/controls-only-worker.js',import.meta.url),'utf8');
 assert.doesNotMatch(s,/createMainStreamRecorder|main-stream-archive/);
});
