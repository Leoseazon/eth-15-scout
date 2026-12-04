import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import '../main-bounded-export.js';
const h=globalThis.ScoutBoundedExport;
const source={paperOnly:true,readOnly:true,anchor:400,total:1000,ticks:Array.from({length:25},(_,id)=>({id,detail:'x'.repeat(20000)}))};
test('recent export caps bytes, keeps anchor and labels partial evidence',()=>{
 const data=JSON.parse(h.recentResearchText(source,1796364000000));
 assert.equal(data.anchor,400);assert.equal(data.totalAtAnchor,1000);assert.equal(data.completeArchive,false);
 assert.equal(data.includedRows,data.ticks.length);assert.ok(data.includedRows>0&&data.includedRows<25);
 assert.ok(Buffer.byteLength(JSON.stringify(data))<=h.MAX_DOWNLOAD);assert.equal(source.ticks.length,25);
});
test('reject wrong checkpoint system or backup claim; accept compact receipt',()=>{
 const c={format:'ETH-15 Scout MAIN compact checkpoint',version:1,sourceSystem:'MAIN',paperOnly:true,readOnly:true,createdAt:'2026-12-04T05:00:00Z',account:{trades:458},evidence:{fullRuntimeBackup:false,completeTradeHistory:false,includedTrades:1},trades:[{pnl:-.21}]};
 assert.equal(JSON.parse(h.checkpointText(c)).account.trades,458);
 assert.throws(()=>h.checkpointText({...c,sourceSystem:'RESEARCH'}));
 assert.throws(()=>h.checkpointText({...c,evidence:{...c.evidence,fullRuntimeBackup:true}}));
});
test('bounded read rejects oversized and unsuccessful responses',async()=>{
 assert.deepEqual(await h.readBoundedJson(new Response('{"ok":true}'),20),{ok:true});
 await assert.rejects(()=>h.readBoundedJson(new Response('x'.repeat(100)),20),/safety limit/);
 await assert.rejects(()=>h.readBoundedJson(new Response('{}',{status:409}),20),/HTTP 409/);
});
test('HTML keeps old archive access and new controls; app uses authenticated GET',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
 for(const id of ['export-journal','research-export','export-checkpoint','research-recent-export'])assert.ok(html.includes('id="'+id+'"'));
 assert.ok(html.indexOf('main-bounded-export.js')<html.indexOf('src="./app.js"'));
 assert.ok(app.includes("method:'GET',cache:'no-store',headers:{Authorization:'Bearer '+session}"));
 assert.ok(app.includes('accountSnapshotIsIndependent:true'));
});
