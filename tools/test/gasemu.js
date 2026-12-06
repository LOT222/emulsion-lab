// Minimal Google Apps Script emulator to run Code.gs locally
const http=require('http'),crypto=require('crypto'),vm=require('vm'),fs=require('fs');
const toSigned=buf=>Array.from(buf).map(b=>b>127?b-256:b);
const toBuf=x=>Buffer.isBuffer(x)?x:Array.isArray(x)?Buffer.from(x.map(b=>b&255)):Buffer.from(String(x),'utf8');
let idn=0;const nid=p=>p+(++idn);
const files={},folders={};
function Blob(data,mime,name){const buf=toBuf(data);return {getDataAsString:()=>buf.toString('utf8'),getBytes:()=>toSigned(buf),_buf:buf,mime,name}}
function File(name,buf,mime){const id=nid('file');const f={id,name,buf,mime,desc:'',getId:()=>id,getName:()=>name,getUrl:()=>'https://drive.google.com/file/d/'+id+'/view',
  getBlob:()=>Blob(f.buf),setTrashed:t=>{f.trashed=t},getParents:()=>iter(Object.values(folders).filter(F=>F.fileIds.includes(id))),setContent:c=>{f.buf=Buffer.from(String(c),'utf8');return f},setDescription:d=>{f.desc=d;return f},getDescription:()=>f.desc};files[id]=f;return f}
function iter(a){let i=0;return {hasNext:()=>i<a.length,next:()=>a[i++]}}
function Folder(name,parent){const id=nid('fold');const F={id,name,parent,kids:[],fileIds:[],getId:()=>id,setTrashed:()=>1,getUrl:()=>'https://drive.google.com/drive/folders/'+id,
  getFoldersByName:n=>iter(F.kids.filter(k=>k.name===n)),createFolder:n=>{const k=Folder(n,F);F.kids.push(k);return k},
  getFilesByName:n=>iter(F.fileIds.map(i=>files[i]).filter(f=>f.name===n&&!f.trashed)),getFiles:()=>iter(F.fileIds.map(i=>files[i]).filter(f=>!f.trashed)),getFolders:()=>iter(F.kids),
  createFile:(a,b,c)=>{let f;if(typeof a==='object'&&a._buf)f=File(a.name,a._buf,a.mime);else f=File(a,Buffer.from(String(b||''),'utf8'),c);F.fileIds.push(f.id);return f}};folders[id]=F;return F}
const DriveApp={searchFiles:q=>{const m=/title contains "([^"]+)"/.exec(q);return iter(Object.values(files).filter(f=>!f.trashed&&f.name.includes(m[1])))},createFolder:n=>Folder(n,null),getFolderById:id=>{if(!folders[id])throw new Error('nf');return folders[id]},getFileById:id=>{if(!files[id])throw new Error('nf');return files[id]}};
function Sheet(name){const S={name,rows:[],frozen:0};
  const rng=(r,c,nr,nc)=>({getValues:()=>{const o=[];for(let i=0;i<nr;i++){const row=S.rows[r-1+i]||[];o.push(Array.from({length:nc},(_,j)=>row[c-1+j]??''))}return o},
    getValue:()=>((S.rows[r-1]||[])[c-1]??''),setValue:x=>{(S.rows[r-1]||(S.rows[r-1]=[]))[c-1]=x},
    setValues(v){v.forEach((row,i)=>{const R=S.rows[r-1+i]||(S.rows[r-1+i]=[]);row.forEach((x,j)=>R[c-1+j]=x)});return this},
    setNumberFormat:()=>1,setFontWeight(){return this},clearContent:()=>{for(let i=0;i<nr;i++){if(S.rows[r-1+i])for(let j=0;j<nc;j++)S.rows[r-1+i][c-1+j]=''}},
    createTextFinder:t=>({matchEntireCell:()=>({findNext:()=>{for(let i=0;i<nr;i++){const v=(S.rows[r-1+i]||[])[c-1];if(String(v)===String(t))return {getRow:()=>r+i}}return null}})})});
  Object.assign(S,{getName:()=>name,appendRow:a=>{S.rows.push(a.slice());return S},getLastRow:()=>{let n=S.rows.length;while(n>0&&S.rows[n-1].every(x=>x===''||x==null))n--;return n},getLastColumn:()=>Math.max(1,...S.rows.map(r=>r.length)),
    getRange:(a,b,c,d)=>typeof a==='string'?rng(1,1,1,1):rng(a,b,c||1,d||1),setFrozenRows:()=>1,deleteRow:r=>{S.rows.splice(r-1,1)},deleteRows:(r,n)=>{S.rows.splice(r-1,n)},clear:()=>{S.rows=[]}});return S}
const SS={sheets:[Sheet('Sheet1')]};
const SpreadsheetApp={getActive:()=>({getSheetByName:n=>SS.sheets.find(s=>s.name===n)||null,insertSheet:n=>{const s=Sheet(n);SS.sheets.push(s);return s},getSheets:()=>SS.sheets,deleteSheet:s=>{SS.sheets=SS.sheets.filter(x=>x!==s)}})};
const cache={},props={};
const ctx={
  Utilities:{getUuid:()=>crypto.randomUUID(),DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},
    computeDigest:(a,s)=>toSigned(crypto.createHash('sha256').update(String(s),'utf8').digest()),
    computeHmacSha256Signature:(v,k)=>toSigned(crypto.createHmac('sha256',String(k)).update(String(v),'utf8').digest()),
    base64EncodeWebSafe:x=>toBuf(x).toString('base64').replace(/\+/g,'-').replace(/\//g,'_'),
    base64DecodeWebSafe:s=>toSigned(Buffer.from(String(s).replace(/-/g,'+').replace(/_/g,'/'),'base64')),
    base64Decode:s=>toSigned(Buffer.from(String(s),'base64')),
    newBlob:(d,m,n)=>Blob(d,m,n),formatDate:(d)=>d.toISOString().replace(/[-:T]/g,'').slice(0,15)},
  SpreadsheetApp,DriveApp,
  CacheService:{getScriptCache:()=>({get:k=>cache[k]??null,put:(k,v)=>{cache[k]=String(v)},remove:k=>{delete cache[k]}})},
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]??null,setProperty:(k,v)=>{props[k]=String(v)},deleteProperty:k=>{delete props[k]},getProperties:()=>({...props})})},
  ScriptApp:{getProjectTriggers:()=>[],deleteTrigger:()=>1,newTrigger:()=>({timeBased:()=>({everyMinutes:()=>({create:()=>1})})})},
  LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>1})},
  ContentService:{MimeType:{JSON:'json'},createTextOutput:s=>({s,setMimeType(){return this}})},
  Logger:{log:x=>console.log('[Logger]',x)},console,JSON,Date,Math,Number,String,Object,Array,Error};
vm.createContext(ctx);vm.runInContext(fs.readFileSync(process.argv[2],'utf8'),ctx);
ctx.setup();
http.createServer((q,s)=>{const h={'Access-Control-Allow-Origin':'*','Content-Type':'application/json'};
  if(q.method==='OPTIONS'){s.writeHead(204,{...h,'Access-Control-Allow-Headers':'*'});return s.end()}
  let b='';q.on('data',c=>b+=c);q.on('end',()=>{
    if(q.method==='GET'){s.writeHead(200,h);return s.end(ctx.doGet({}).s)}
    let body=b;try{const r=JSON.parse(b);if(r.action==='_dump'){s.writeHead(200,h);return s.end(JSON.stringify({ok:true,sheets:SS.sheets.map(x=>[x.name,x.rows.length]),files:Object.values(files).filter(f=>!f.trashed).map(f=>[f.name,f.buf.length]),props:Object.keys(props).filter(k=>k.startsWith('stu_')).length,queue:Object.values(files).filter(f=>!f.trashed&&f.name.startsWith('q_')).length}))}}catch(e){}
    const o=ctx.doPost({postData:{contents:body}});s.writeHead(200,h);s.end(o.s)})}).listen(8788,()=>console.log('gas emu on 8788'));
