/* MAIN-only bounded optional sample recorder. The shared research Worker
 * keeps its original recorder. Live transport sees every accepted frame.
 * Limit attempts, including snapshots and ticker changes, to one per second
 * per running isolate. Keep the 15s unchanged-price heartbeat. No deletes.
 */
import {appendStreamSample} from './stream-audit.js';
export const MAIN_STREAM_MIN_INTERVAL_MS=1000;
const HEARTBEAT_MS=15000;
export function createMainStreamRecorder(sql,budget,{warn=()=>console.warn('MAIN_OPTIONAL_STREAM_SAMPLE_FAILED')}={}){
 let nextAttemptAt=0,nextHeartbeatAt=0,lastTicker,lastBid,lastAsk;
 const skip=reason=>({written:false,reason});
 return ({type,quote,receivedAt}={})=>{
  if(!Number.isSafeInteger(receivedAt)||receivedAt<=0||!quote)return skip('INVALID_OBSERVATION');
  if(receivedAt<nextAttemptAt)return skip('MAIN_ARCHIVE_RATE_LIMIT');
  const snapshot=type==='orderbook_snapshot';
  const bid=quote.yesBid?.price??null,ask=quote.yesAsk?.price??null;
  const changed=quote.ticker!==lastTicker||bid!==lastBid||ask!==lastAsk;
  if(!snapshot&&!changed&&receivedAt<nextHeartbeatAt)return skip('UNCHANGED_BOOK');
  nextAttemptAt=receivedAt+MAIN_STREAM_MIN_INTERVAL_MS;
  try{
   // Let the storage budget classify a real full error before isolation.
   const result=budget.write(()=>appendStreamSample(sql,{
    quote,at:receivedAt,kind:snapshot?'snapshot':'delta',
    archiveIntervalMs:HEARTBEAT_MS,
    archiveTrigger:snapshot?'snapshot':changed?'price_change':'heartbeat'}));
   if(result.written){
    lastTicker=quote.ticker;lastBid=bid;lastAsk=ask;
    nextHeartbeatAt=receivedAt+HEARTBEAT_MS;
   }
   return result;
  }catch{
   nextAttemptAt=receivedAt+60000;
   try{warn()}catch{}
   return skip('MAIN_OPTIONAL_STREAM_SAMPLE_FAILED');
  }
 };
}
