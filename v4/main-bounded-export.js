'use strict';
/* Manual, bounded, read-only MAIN downloads. No credential storage or polling. */
(function(root){
 const MAX_DOWNLOAD=256*1024, MAX_RESEARCH_RESPONSE=1024*1024, MAX_RESEARCH_ROWS=25;
 const size=s=>new TextEncoder().encode(s).length;
 const safeInt=n=>Number.isSafeInteger(n)&&n>=0;
 function fail(message){throw Error(message)}
 async function readBoundedJson(response,maxBytes){
  if(!response.ok)fail('Download unavailable (HTTP '+response.status+')');
  if(!response.body)fail('Missing download response');
  const advertised=response.headers.get('Content-Length');
  if(advertised!==null&&Number(advertised)>maxBytes)fail('Response exceeds download safety limit');
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
  let total=0,raw='';
  try{
   for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    total+=value.byteLength;
    if(total>maxBytes){await reader.cancel();fail('Response exceeds download safety limit')}
    raw+=decoder.decode(value,{stream:true});
   }
   raw+=decoder.decode();
  }finally{reader.releaseLock()}
  return JSON.parse(raw);
 }
 function checkpointText(data){
  if(data?.format!=='ETH-15 Scout MAIN compact checkpoint'||data.version!==1||
     data.sourceSystem!=='MAIN'||data.paperOnly!==true||data.readOnly!==true||
     data.evidence?.fullRuntimeBackup!==false||data.evidence?.completeTradeHistory!==false||
     !safeInt(data.account?.trades)||!Array.isArray(data.trades)||data.trades.length>100||
     data.evidence.includedTrades!==data.trades.length||
     !Number.isFinite(Date.parse(data.createdAt)))fail('Invalid MAIN checkpoint response');
  const raw=JSON.stringify(data);
  if(size(raw)>MAX_DOWNLOAD)fail('Checkpoint exceeds download safety limit');
  return raw;
 }
 function recentResearchText(page,now=Date.now()){
  if(page?.paperOnly!==true||page.readOnly!==true||!safeInt(page.anchor)||
     !safeInt(page.total)||!Array.isArray(page.ticks)||page.ticks.length>MAX_RESEARCH_ROWS||
     page.ticks.length>page.total)fail('Invalid bounded research page');
  const result={format:'ETH-15 Scout MAIN recent research evidence',version:1,
   paperOnly:true,readOnly:true,sourceSystem:'MAIN',createdAt:new Date(now).toISOString(),
   anchor:page.anchor,totalAtAnchor:page.total,requestedLimit:MAX_RESEARCH_ROWS,
   includedRows:page.ticks.length,completeArchive:false,fullRuntimeBackup:false,
   scope:'RECENT_RESEARCH_OBSERVATIONS_ONLY',note:'No full order-book archive or synchronized account snapshot. All stored history remains in the backend.',ticks:page.ticks.slice()};
  let raw=JSON.stringify(result);
  while(size(raw)>MAX_DOWNLOAD&&result.ticks.length){
   result.ticks.pop();result.includedRows=result.ticks.length;raw=JSON.stringify(result);
  }
  if(size(raw)>MAX_DOWNLOAD)fail('Research metadata exceeds download safety limit');
  if(page.ticks.length&&!result.ticks.length)fail('Recent observations exceed download size limit');
  return raw;
 }
 root.ScoutBoundedExport=Object.freeze({MAX_DOWNLOAD,MAX_RESEARCH_RESPONSE,MAX_RESEARCH_ROWS,readBoundedJson,checkpointText,recentResearchText});
})(globalThis);
