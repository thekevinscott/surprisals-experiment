// Audit every active endpoint across current entities, including concurrent UI batches.
// VIEWER_DB_PATH=/tmp/viewer.db VIEWER_URL=http://localhost:5173 node all-api.mjs
import {DatabaseSync} from 'node:sqlite';
const db=new DatabaseSync(process.env.VIEWER_DB_PATH,{readOnly:true});const enc=encodeURIComponent;
const groups=[['index',['/api/runs/index','/api/advice/index']]];
for(const r of db.prepare('select id from runs').all())groups.push(['run',['metadata','windows','advice-trend'].map(p=>`/api/runs/${enc(r.id)}/${p}`)]);
for(const w of db.prepare('select id from windows').all())groups.push(['window',['forks','advice-trend'].map(p=>`/api/windows/${enc(w.id)}/${p}`)]);
for(const f of db.prepare('select id,transcript_id from forks').all())groups.push(['fork',['parallel','solo'].flatMap(phase=>['get-run-fork','advice-trend'].map(p=>`/api/forks/${enc(f.id)}/${p}?phase=${phase}`)).concat(`/api/transcripts/${enc(f.transcript_id)}?start_inclusive=0&end_inclusive=7`)]);
for(const p of db.prepare('select id from problems').all())groups.push(['problem',['question.txt','input_output.json','solutions.json'].map(file=>`/api/problems/${enc(p.id)}?file=${enc(file)}&start=0`)]);
for(const a of db.prepare('select id from advices').all())groups.push(['advice',[`/api/advices/${enc(a.id)}`]]);
const stats={};let slow=[];
for(const [kind,urls]of groups){const results=await Promise.all(urls.map(async url=>{let t=performance.now();const res=await fetch((process.env.VIEWER_URL ?? 'http://localhost:5173')+url);const body=await res.text();return {url,ms:performance.now()-t,status:res.status,bytes:body.length}}));for(const r of results){(stats[kind]??=[]).push(r.ms);if(r.ms>250||r.status!==200){slow.push(r);console.log('SLOW/ERROR',JSON.stringify(r));}}}
const report={stats:Object.fromEntries(Object.entries(stats).map(([k,values])=>{values.sort((a,b)=>a-b);return[k,{count:values.length,min:values[0],median:values[values.length>>1],max:values.at(-1),mean:values.reduce((s,v)=>s+v,0)/values.length}]})),slow};console.log(JSON.stringify(report,null,2));if(slow.length) process.exitCode=1;
