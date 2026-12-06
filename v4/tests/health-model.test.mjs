import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const ctx=vm.createContext({});vm.runInContext(read('health-model.js'),ctx);
const {timing,book}=ctx.V4HealthModel;
const T=1796531766714,ticker='KXETH15M-26DEC052245-45';
const fixture=()=>({receivedAt:T-1000,statusReadStartedAt:T-8000,statusReadCompletedAt:T-7800,
 status:{monitoring:true,lastTick:T-8254,lastMarket:ticker,streamCaptureEnabled:true,
 streamConnection:{connected:true,targetTicker:ticker,needResync:false,quote:{ticker,valid:true,fresh:true,receivedAt:T-8001,receiveAgeMs:1}}}});
test('actual diagnostic pattern: aged browser book with healthy server snapshot',()=>{
 const d=fixture();assert.equal(book(d.status,T).code,'BOOK_AGED_DURING_VIEWER_POLL');
 assert.equal(book(d.status,T).engineSnapshotFresh,true);assert.equal(timing(d,T).heartbeat,'READY');
});
test('genuine server failures remain distinct',()=>{
 const d=fixture();d.status.streamConnection.needResync=true;
 assert.equal(book(d.status,T).code,'SEQUENCE_RESYNC_REQUIRED');d.status.streamConnection.needResync=false;
 d.status.streamConnection.connected=false;assert.equal(book(d.status,T).code,'WS_DISCONNECTED');
 d.status.streamConnection.connected=true;d.status.streamConnection.quote.fresh=false;
 assert.equal(book(d.status,T).code,'BOOK_STALE_AT_ENGINE');
 d.status.streamConnection.quote.fresh=true;d.status.streamConnection.quote.ticker='OTHER';
 assert.equal(book(d.status,T).code,'MARKET_SUBSCRIPTION_SWITCH');
});
test('browser stale display not falsely declared stalled; real server stale heartbeat is detected',()=>{
 const d=fixture();assert.equal(timing(d,T+65000).heartbeat,'READY');
 assert.equal(timing(d,T+65000).displayDelayed,true);
 d.status.lastTick=T-80000;assert.equal(timing(d,T).heartbeat,'STALE_AT_SERVER');
});
test('legacy viewer uses server socket capture age; missing bounds do not fabricate stall',()=>{
 const d=fixture();delete d.statusReadStartedAt;delete d.statusReadCompletedAt;
 assert.equal(timing(d,T).source,'SOCKET_STATUS_OBSERVATION');
 delete d.status.streamConnection.quote.receiveAgeMs;d.status.lastTick=T-100000;
 assert.equal(timing(d,T).heartbeat,'UNVERIFIED');
});
test('source order, no extra polling in health code, and bounded authenticated refresh',()=>{
 const html=read('index.html'),app=read('app.js'),health=read('health-ui.js'),diag=read('feed-diagnostics-ui.js');
 assert.ok(html.indexOf('health-model.js')<html.indexOf('health-ui.js'));
 assert.ok(!/\bfetch\(/.test(health));assert.ok(!/\bfetch\(/.test(diag));
 assert.ok(app.includes('setTimeout(()=>controller.abort(),25000)'));
 assert.ok(app.includes('risk.softLoss'));assert.ok(diag.includes('refreshObservations:refreshSamples'));
 assert.ok(health.includes('sampleAt'));
});

function healthHarness(){
 let now=T;const nodes=new Map(),events=new Map(),timers=[];
 const node=()=>({dataset:{},children:[],textContent:'',hidden:false,open:false,
  replaceChildren(){this.children=[]},append(...xs){this.children.push(...xs)}});
 const document={hidden:false,getElementById(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)},
  createElement:node,addEventListener(name,fn){events.set(name,fn)}};
 const fake=vm.createContext({document,Date:class extends Date{static now(){return now}},
  setInterval:fn=>{timers.push(fn)}});
 vm.runInContext(read('health-model.js'),fake);vm.runInContext(read('health-ui.js'),fake);
 const bar=()=>document.getElementById('v4-health').dataset.level;
 const codes=()=>document.getElementById('v4-health-list').children.map(n=>n.children[0].textContent);
 const emit=(d,at)=>{now=at;events.get('v4:dashboard-health')({detail:{...d,paperOnly:true,readOnly:true,
  status:{...d.status,armed:true,paperMode:'enabled'}}});return bar()};
 return {emit,bar,codes,redraw:at=>{now=at;timers.forEach(fn=>fn())},event:name=>events.get(name)()};
}
const shiftFixture=offset=>{
 const d=fixture();for(const key of ['receivedAt','statusReadStartedAt','statusReadCompletedAt'])d[key]+=offset;
 d.status.lastTick+=offset;d.status.streamConnection.quote.receivedAt+=offset;return d;
};
test('actual warning strip: repeated server-fresh but browser-aged books never become red',()=>{
 const h=healthHarness();
 for(let i=0;i<6;i++){assert.equal(h.emit(shiftFixture(i*15000),T+i*15000),'warning');
  assert.ok(h.codes().includes('BOOK DISPLAY AGED'));assert.ok(!h.codes().includes('KALSHI BOOK'));}
 h.redraw(T+150000);assert.equal(h.bar(),'warning');assert.ok(h.codes().includes('DISPLAY DELAYED'));
 assert.ok(!h.codes().includes('ENGINE STALLED'));
});
test('actual warning strip: real disconnect needs consecutive evidence; recovery clears',()=>{
 const h=healthHarness(),bad=offset=>{const d=shiftFixture(offset);d.status.streamConnection.connected=false;return d};
 assert.equal(h.emit(bad(0),T),'warning');h.redraw(T+31000);assert.equal(h.bar(),'warning');
 assert.equal(h.emit(bad(15000),T+15000),'warning');
 assert.equal(h.emit(bad(30000),T+30000),'error');assert.ok(h.codes().includes('KALSHI BOOK'));
 assert.equal(h.emit(shiftFixture(45000),T+45000),'warning');assert.ok(!h.codes().includes('KALSHI BOOK'));
 assert.equal(h.emit(bad(60000),T+60000),'warning');
 assert.equal(h.emit(bad(120000),T+120000),'warning');
});
test('actual warning strip: stale at server and sequence loss remain red',()=>{
 const h=healthHarness();const stale=fixture();stale.status.lastTick=T-80000;
 assert.equal(h.emit(stale,T),'error');assert.ok(h.codes().includes('ENGINE STALLED'));
 const d=shiftFixture(15000);d.status.streamConnection.needResync=true;
 assert.equal(h.emit(d,T+15000),'error');assert.ok(h.codes().includes('BOOK SEQUENCE'));
 assert.equal(h.emit(shiftFixture(30000),T+30000),'warning');
 h.event('v4:dashboard-error');assert.equal(h.bar(),'error');assert.ok(h.codes().includes('DASHBOARD LINK'));
});
test('actual app refresh: capability negotiation, three deferred polls, full refresh, timeout cleanup',async()=>{
 const s=read('app.js'),fn=s.slice(s.indexOf('async function load(){'),s.indexOf('function markTrend'));
 let now=T,requests=[],callbacks=[],timed=false,events=[];
 const ctx=vm.createContext({Date:class extends Date{static now(){return now}},AbortController,
  token:'session',expiresAt:T+1000000,lastPayload:null,busy:false,lightViewer:false,archiveReadAt:0,
  refreshController:null,API:'https://example.invalid/dashboard',
  txt:()=>{},reset:()=>{},sanitizeErr:()=>'',synchronizeJournal:()=>{},synchronizeResearch:()=>{},
  window:{},connectionVisible:()=>{},render:()=>{},connectMessage:()=>{},ago:()=>'',CustomEvent:class{constructor(type){this.type=type}},
  document:{dispatchEvent:e=>events.push(e.type)},setTimeout:cb=>{callbacks.push(cb);return callbacks.length},clearTimeout:()=>{},
  fetch:async(url,opt)=>{requests.push(url);if(timed)return new Promise((_,reject)=>opt.signal.addEventListener('abort',()=>reject(Object.assign(new Error('abort'),{name:'AbortError'}))));
   const deferred=url.includes('?detail=live');
   return {ok:true,status:200,json:async()=>({paperOnly:true,readOnly:true,receivedAt:now,supportsLightRefresh:true,
    archiveRefreshMode:deferred?'DEFERRED':'FULL',quoteHistory:deferred?[]:[{at:now}],quoteHistoryAvailable:!deferred})};}});
 vm.runInContext(fn,ctx);
 await ctx.load();assert.equal(ctx.lastPayload.archiveObservedAt,T);
 for(let i=1;i<=3;i++){now=T+i*15000;await ctx.load();
  assert.equal(ctx.lastPayload.archiveObservedAt,T);assert.equal(ctx.lastPayload.quoteHistory[0].at,T);}
 now=T+60000;await ctx.load();assert.equal(ctx.lastPayload.archiveObservedAt,now);
 assert.deepEqual(requests.map(x=>x.includes('?detail=live')),[false,true,true,true,false]);
 timed=true;const pending=ctx.load();callbacks.at(-1)();await pending;
 assert.equal(ctx.busy,false);assert.equal(ctx.refreshController,null);assert.ok(events.includes('v4:dashboard-error'));
});

test('runtime S/R mode and candidate receipt stay distinct from reference chart levels',()=>{
 const d=fixture(),version='V4-MAIN-U3-ACTIVE-20261205-v1',p={version,mode:'ACTIVE_ENTRY_PROTECTION'};
 const label=()=>ctx.V4HealthModel.srPolicy(d,T);
 assert.equal(label().label,'Unverified');
 d.status.mainSupportResistancePolicy=p;
 assert.equal(label().label,'Active');assert.match(label().detail,/no current candidate/);
 p.latest={version,mode:p.mode,ticker,side:'DOWN',at:T-8254,blockEntry:true,decisionEffect:true,reason:'TARGET_CORRIDOR_BLOCKED'};
 assert.match(label().detail,/WATCH · DOWN/);assert.equal(label().style,'warning');
 p.latest.blockEntry=false;p.latest.decisionEffect=false;assert.match(label().detail,/No S\/R block/);
 p.latest.ticker='OTHER';assert.match(label().detail,/no current candidate/);
 p.latest.ticker=ticker;p.latest.at=T-46000;assert.match(label().detail,/no current candidate/);
 p.mode='SHADOW_ONLY';assert.equal(label().label,'Shadow only');
 p.mode='ACTIVE_ENTRY_PROTECTION';assert.equal(ctx.V4HealthModel.srPolicy(d,T+65000).label,'Unverified');
 p.version='unknown';assert.equal(label().label,'Unverified');
});
test('runtime risk thresholds and utilization are never hardcoded',()=>{
 const d=fixture();d.status.initial=100;d.status.dailyRisk={softLoss:16,hardLoss:20,netRiskPnl:-10};
 const get=()=>ctx.V4HealthModel.riskThresholds(d,T);
 assert.equal(get().softPercent,16);assert.equal(get().hardPercent,20);assert.equal(get().used,50);
 d.status.dailyRisk.softLoss=12;assert.equal(get().soft,12);
 d.status.initial=200;d.status.dailyRisk.hardLoss=40;assert.equal(get().used,25);assert.equal(get().hardPercent,20);
 d.status.dailyRisk.softLoss=null;assert.equal(get().soft,null);
 d.status.dailyRisk.softLoss=50;assert.equal(get().hard,null);
 assert.equal(ctx.V4HealthModel.riskThresholds(d,T+65000).soft,null);
 const html=read('index.html'),app=read('app.js');
 assert.ok(!html.includes('Reference only; not a V4 BUY gate'));assert.ok(!html.includes('−12% · −$12'));
 assert.ok(!app.includes('3 aligned independent families'));assert.ok(!app.includes('-risk.netRiskPnl/20'));
 for(const id of ['sig-sr-policy','sig-sr-assessment','risk-soft-threshold','risk-hard-threshold','metric-risk-thresholds']){
  assert.equal(html.split('id="'+id+'"').length,2);assert.ok(app.includes("'"+id+"'"));
 }
});

test('display real active policy receipt zones only, never reference S/R',()=>{
 const d=fixture(),version='V4-MAIN-U3-ACTIVE-20261205-v1',mode='ACTIVE_ENTRY_PROTECTION';
 d.market={primary:{five:{support:{center:100},resistance:{center:200}}}};
 const a={version,mode,ticker,side:'DOWN',at:T-8254,blockEntry:true,decisionEffect:true,
  reason:'MAIN_SR_TARGET_CORRIDOR_REJECTION',spot:1390,barrier:{lower:1385,center:1386,upper:1387,touches:2,lastConfirmedAt:T-600000}};
 d.status.mainSupportResistancePolicy={version,mode,latest:a};
 const get=()=>ctx.V4HealthModel.srPolicy(d,T);
 assert.equal(get().zone.center,1386);assert.equal(get().zone.distance,3);
 a.side='UP';a.spot=1383;assert.equal(get().zone.distance,2);
 a.barrier.touches=1;assert.equal(get().zone,null);a.barrier.touches=2;
 a.barrier.lastConfirmedAt=T;assert.equal(get().zone,null);a.barrier.lastConfirmedAt=T-600000;
 a.blockEntry=false;a.decisionEffect=false;assert.equal(get().zone,null);
 a.blockEntry=true;a.decisionEffect=true;a.ticker='OTHER';assert.equal(get().zone,undefined);
 a.ticker=ticker;a.at=T-46000;assert.equal(get().zone,undefined);
 assert.equal(ctx.V4HealthModel.srPolicy(d,T+65000).zone,undefined);
 delete d.status.mainSupportResistancePolicy;assert.equal(get().zone,undefined);
});
test('actual policy/risk renderer clears unavailable zones and uses runtime summary',()=>{
 const s=read('app.js'),fn=s.slice(s.indexOf('function renderPolicyAndThresholds('),s.indexOf('function render(data)'));
 const values={},fake=vm.createContext({V4HealthModel:ctx.V4HealthModel,txt:(id,v)=>values[id]=v,
  cls:()=>{},money:n=>'$'+n.toFixed(2),ct:()=> '00:32:00',$:()=>null});
 vm.runInContext(fn,fake);
 const d=fixture();d.status.initial=100;d.status.dailyRisk={softLoss:16,hardLoss:20};
 const version='V4-MAIN-U3-ACTIVE-20261205-v1',mode='ACTIVE_ENTRY_PROTECTION';
 d.status.mainSupportResistancePolicy={version,mode,latest:{version,mode,ticker,side:'UP',at:T-8254,
  reason:'MAIN_SR_FRAGILE_TARGET_MARGIN_REJECTION',blockEntry:true,decisionEffect:true,spot:1390,
  barrier:{lower:1391,center:1392,upper:1393,touches:3,lastConfirmedAt:T-600000}}};
 fake.renderPolicyAndThresholds(d,T);
 assert.equal(values['metric-risk-thresholds'],'16% soft · 20% hard');
 assert.equal(values['sig-sr-resistance'],'$1391.00 – $1393.00');assert.equal(values['sig-sr-support'],'—');
 fake.renderPolicyAndThresholds(null,T);
 assert.equal(values['sig-sr-resistance'],'—');assert.equal(values['metric-risk-thresholds'],'soft unverified · hard unverified');
 const html=read('index.html');assert.ok(!html.includes('12% soft · 20% hard'));assert.ok(!html.includes('id="sig-levels"'));
 for(const id of ['sig-sr-support','sig-sr-resistance','sig-sr-support-note','sig-sr-resistance-note'])
  assert.equal(html.split('id="'+id+'"').length,2);
});
