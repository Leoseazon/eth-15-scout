// Offline only. Compares an independently preserved private archive page
// against a fenced read-only manifest. Never contacts Cloudflare, emits raw
// market data, deletes a row, or grants cleanup authorization.
import {createHash} from 'node:crypto';
import {readFile,stat} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const maxIds=500,maxBytes=4*1024*1024,maxPayload=65536;
const integer=n=>Number.isSafeInteger(n);
const hex=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const refusal=code=>{throw Error(code)};
export function verifyArchivePage(manifest,backup){
 if(manifest?.kind!=='ARCHIVE_PAGE_METADATA_AND_HASH'||manifest?.table!=='v4_stream_samples'||
    manifest?.planOnly!==true||manifest?.cleanupAuthorized!==false||!hex(manifest.objectId)||
    !hex(manifest.orderedRowsSha256)||!integer(manifest.startId)||!integer(manifest.endId)||
    manifest.startId<1||manifest.endId<manifest.startId||manifest.endId-manifest.startId>=maxIds)
   refusal('INVALID_FENCED_MANIFEST');
 if(backup?.objectId!==manifest.objectId||backup?.table!==manifest.table||
    backup?.startId!==manifest.startId||backup?.endId!==manifest.endId||
    !Array.isArray(backup.rows)||backup.rows.length!==manifest.rowCount||backup.rows.length>maxIds||
    backup.rows.length===0)refusal('BACKUP_RANGE_OR_COUNT_MISMATCH');
 let total=0,previous=manifest.startId-1;
 const rows=backup.rows.map(r=>{
  if(!Array.isArray(r)||r.length!==7)refusal('INVALID_BACKUP_ROW');
  const [id,ticker,at,source,seq,valid,payload]=r;
  if(!integer(id)||id<=previous||id>manifest.endId||!integer(at)||at<=0||
     typeof ticker!=='string'||typeof source!=='string'||!(seq===null||integer(seq))||
     ![0,1].includes(valid)||typeof payload!=='string')refusal('INVALID_BACKUP_ROW');
  const bytes=Buffer.byteLength(payload,'utf8');
  if(bytes>maxPayload)refusal('BACKUP_PAYLOAD_TOO_LARGE');
  previous=id;total+=bytes;
  if(total>maxBytes)refusal('BACKUP_PAGE_TOO_LARGE');
  return r;
 });
 if(rows[0][0]!==manifest.firstId||rows.at(-1)[0]!==manifest.lastId||
    rows[0][2]!==manifest.firstReceivedAt||rows.at(-1)[2]!==manifest.lastReceivedAt||
    total!==manifest.payloadBytes)refusal('BACKUP_METADATA_MISMATCH');
 const sha=createHash('sha256').update(JSON.stringify(rows),'utf8').digest('hex');
 if(sha!==manifest.orderedRowsSha256)refusal('BACKUP_HASH_MISMATCH');
 return {kind:'LOCAL_ARCHIVE_PAGE_MATCH',objectId:backup.objectId,table:backup.table,
  startId:backup.startId,endId:backup.endId,rowCount:rows.length,payloadBytes:total,orderedRowsSha256:sha,
  localFilesMatched:true,cleanupAuthorized:false,externalBackupDurabilityUnverified:true};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.argv.length!==4)refusal('USAGE: node verify-main-archive-page.mjs manifest.json backup-page.json');
  const paths=process.argv.slice(2);
  const stats=await Promise.all(paths.map(p=>stat(p)));
  if(stats.some(s=>!s.isFile()||s.size>16*1024*1024))refusal('INPUT_TOO_LARGE');
  const files=await Promise.all(paths.map(p=>readFile(p,'utf8')));
  if(files.some(f=>Buffer.byteLength(f,'utf8')>16*1024*1024))refusal('INPUT_TOO_LARGE');
  console.log(JSON.stringify(verifyArchivePage(...files.map(f=>JSON.parse(f))),null,2));
 }catch(e){console.error('ARCHIVE_PAGE_VERIFICATION_FAILED: '+(e instanceof SyntaxError?'INVALID_JSON':e.message));process.exitCode=1;}
}
