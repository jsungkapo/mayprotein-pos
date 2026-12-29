const fs=require('fs'),http=require('http'),cr=require('crypto');
const sheets={};
class R{constructor(s,r,c,h=1,w=1){Object.assign(this,{s,r,c,h,w})}
 getValues(){const o=[];for(let i=0;i<this.h;i++){const row=this.s.d[this.r-1+i]||[];o.push(Array.from({length:this.w},(_,j)=>row[this.c-1+j]??''))}return o}
 getValue(){return this.getValues()[0][0]}
 setValues(v){v.forEach((row,i)=>{const k=this.r-1+i;while(this.s.d.length<=k)this.s.d.push([]);row.forEach((x,j)=>this.s.d[k][this.c-1+j]=typeof x==='string'&&x[0]==="'"?x.slice(1):x)});return this}
 setValue(v){return this.setValues([[v]])} clearContent(){return this.setValues(Array.from({length:this.h},()=>Array(this.w).fill('')))}}
['setNumberFormat','setFontWeight','setBackground'].forEach(m=>R.prototype[m]=function(){return this});
class S{constructor(n){this.n=n;this.d=[]} getName(){return this.n} getRange(...a){return new R(this,...a)} getLastRow(){return this.d.length} getLastColumn(){return Math.max(0,...this.d.map(r=>r.length))}
 getMaxRows(){return 1000} getMaxColumns(){return 60} setFrozenRows(){} getDataRange(){return new R(this,1,1,Math.max(1,this.d.length),Math.max(1,this.getLastColumn()))}
 appendRow(r){new R(this,this.d.length+1,1,1,r.length).setValues([r])} deleteRow(i){this.d.splice(i-1,1)}}
const book={getSheetByName:n=>sheets[n]||null,insertSheet:n=>sheets[n]=new S(n),getSpreadsheetTimeZone:()=>'Asia/Bangkok',getId:()=>'x',getName:()=>'test',getSheets:()=>Object.values(sheets)};
const cm=new Map(),pm=new Map();
const cache={get:k=>cm.has(k)?cm.get(k):null,put:(k,v)=>{cm.set(k,String(v))},remove:k=>cm.delete(k),removeAll:a=>a.forEach(k=>cm.delete(k)),getAll:ks=>Object.fromEntries(ks.filter(k=>cm.has(k)).map(k=>[k,cm.get(k)])),putAll:o=>Object.entries(o).forEach(([k,v])=>cm.set(k,v))};
const props={getProperty:k=>pm.get(k)??null,setProperty:(k,v)=>pm.set(k,v),setProperties:o=>Object.entries(o).forEach(([k,v])=>pm.set(k,v)),deleteProperty:k=>pm.delete(k),getProperties:()=>Object.fromEntries(pm)};
const G={SpreadsheetApp:{getActiveSpreadsheet:()=>book,flush(){}},CacheService:{getScriptCache:()=>cache},PropertiesService:{getScriptProperties:()=>props},LockService:{getScriptLock:()=>({waitLock(){},tryLock:()=>true,releaseLock(){}})},
 ContentService:{MimeType:{JSON:1},createTextOutput:t=>({t,setMimeType(){return this}})},Logger:{log(){}},ScriptApp:{getProjectTriggers:()=>[]},UrlFetchApp:{fetch(){throw Error('nonet')}},
 DriveApp:{getFileById:()=>({makeCopy:n=>({getName:()=>n}),getName:()=>'t'}),getFoldersByName:()=>({hasNext:()=>true,next:()=>({createFile:()=>({getId:()=>'f',setSharing(){},setTrashed(){},setName(){}})})}),Access:{},Permission:{}},
 Utilities:{DigestAlgorithm:{SHA_256:1},Charset:{UTF_8:1},getUuid:()=>cr.randomUUID(),computeDigest:(a,t)=>[...cr.createHash('sha256').update(t).digest()].map(x=>x>127?x-256:x),base64Encode:b=>Buffer.from(b).toString('base64'),base64Decode:s=>[...Buffer.from(s,'base64')],newBlob:()=>({}),sleep(){},
  formatDate:(d,tz,f)=>{const x=new Date(d.getTime()+7*36e5).toISOString();return f.replace('yyyy',x.slice(0,4)).replace('MM',x.slice(5,7)).replace('dd',x.slice(8,10)).replace('HH',x.slice(11,13)).replace('mm',x.slice(14,16)).replace('ss',x.slice(17,19)).replace(/^H$/,String(+x.slice(11,13)))}}};
const src=fs.readFileSync(require('path').join(__dirname,'../../apps-script/Code.gs'),'utf8');
const B=new Function(...Object.keys(G),src+'\nreturn {doPost,setup};')(...Object.values(G));
const call=(action,payload,token,ctx)=>JSON.parse(B.doPost({postData:{contents:JSON.stringify({action,payload,token,ctx})}}).t);
module.exports={call,sheets};
