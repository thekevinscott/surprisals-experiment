#!/usr/bin/env node
// The API and exporter share one read-only connection to the persisted viewer
// database. Independent gzip members allow bounded reads of original records.
import {mkdir,writeFile,open,access,rename} from 'node:fs/promises'
import {join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {createApi} from '../server.js'
import {createDatabase} from '../lib/experiment-database.ts'
const [directory,database,output,...selected]=process.argv.slice(2)
if(!output)throw Error('Usage: export-static.js EXPERIMENT_DIRECTORY DATABASE OUTPUT [RUN_NAME ...]')
await mkdir(output,{recursive:true})
const db=await createDatabase(directory,undefined,database,true)
const api=createApi(directory,db)
await api.ready()
const runs=await db.query('SELECT id FROM runs ORDER BY id')
const ids=runs.map(r=>r.id).filter(id=>!selected.length||selected.includes(id.split('/').at(-1)))
const snapshot={version:2,created:new Date().toISOString(),sourceRevision:'b8e88723c4c3b52ea95ecdb41c81ff26240a8699',viewerRevision:'d18b766',shards:['global',...ids.map(id=>id.split('/').at(-1))]}
async function bundle(name,build){
  try{await access(join(output,`${name}.json.gz`));console.log(`resume ${name}`);return}catch{}
  const file=await open(join(output,`${name}.bin.partial`),'w')
  let offset=0
  const index={resources:{},transcripts:{},files:{},tests:{},problems:{}}
  async function put(value){
    const bytes=gzipSync(Buffer.from(JSON.stringify(value)),{level:6}),location=[offset,bytes.length]
    await file.write(bytes,0,bytes.length,offset);offset+=bytes.length
    return location
  }
  async function endpoint(url){
    const response=await api.inject({method:'GET',url})
    if(response.statusCode!==200)throw Error(`${url}: ${response.statusCode} ${response.body.slice(0,300)}`)
    const parsed=new URL(url,'http://viewer.local');parsed.searchParams.sort()
    const value=response.json()
    // Personal pilot answers/notes are not part of the public experiment bank.
    if(url.includes('/guess-the-arm/')){
      for(const item of value.items){item.guess=null;item.note='';if('correct' in item)item.correct=null}
      if(value.totals)for(const total of value.totals){total.answered=0;total.correct=0;total.accuracy=null}
    }
    index.resources[parsed.pathname+parsed.search]=await put(value)
  }
  try{
    await build(index,put,endpoint)
    await file.close()
    await rename(join(output,`${name}.bin.partial`),join(output,`${name}.bin`))
    await writeFile(join(output,`${name}.json.gz`),gzipSync(JSON.stringify(index)))
    console.log(`done ${name}: ${offset} bytes, ${Object.keys(index.resources).length} endpoints, ${Object.keys(index.transcripts).length} transcripts`)
  }catch(error){await file.close();throw error}
}
try{
 await bundle('global',async(index,put,endpoint)=>{
  for(const url of ['/api/runs/index','/api/advice/index',...['advice-characters','advice-surprisal','improvements','difficulty','window-bests'].map(x=>`/api/graphs/${x}`),'/api/studies/screen','/api/studies/bits-against-characters','/api/studies/how-chains-compress',...['all','short','finals','finals-points'].map(x=>`/api/studies/text-features?mode=${x}`),...['all','chain'].map(x=>`/api/studies/reliability-at-length?mode=${x}`),'/api/studies/guess-the-arm/items','/api/studies/guess-the-arm/results'])await endpoint(url)
  for(const row of await db.query('SELECT * FROM problems'))for(const field of ['question.txt','input_output.json','solutions.json'])index.problems[`${row.id}/${field}`]=await put(row[field])
  for(const cell of await db.query('SELECT id FROM screen_cells'))for(let sample=0;sample<20;sample++)await endpoint(`/api/studies/screen/cells/${encodeURIComponent(cell.id)}/samples/${sample}`)
 })
 for(const id of ids){
  const name=id.split('/').at(-1),encoded=encodeURIComponent(id)
  await bundle(name,async(index,put,endpoint)=>{
   for(const suffix of ['metadata','advice-history','advice-trend','windows'])await endpoint(`/api/runs/${encoded}/${suffix}`)
   for(const window of await db.query('SELECT id FROM windows WHERE run_id=?',[id])){
    for(const suffix of ['forks','advice-trend'])await endpoint(`/api/windows/${encodeURIComponent(window.id)}/${suffix}`)
    for(const fork of await db.query('SELECT id FROM forks WHERE window_id=?',[window.id]))for(const phase of ['parallel','solo'])for(const suffix of ['get-run-fork','advice-trend'])await endpoint(`/api/forks/${encodeURIComponent(fork.id)}/${suffix}?phase=${phase}`)
   }
   for(const row of await db.query('SELECT id FROM advices WHERE id LIKE ?',[`${id}/%`]))await endpoint(`/api/advices/${encodeURIComponent(row.id)}`)
   for(const row of await db.query('SELECT id FROM ts WHERE id LIKE ?',[`${id}/%`]))await endpoint(`/api/samples/${encodeURIComponent(row.id)}`)
   for(const row of await db.query('SELECT id,content FROM files WHERE id LIKE ?',[`${id}/%`]))index.files[row.id]=await put(row.content)
   const tests=new Map()
   for(const row of await db.query('SELECT * FROM test_results WHERE id LIKE ?',[`${id}/%`])){
    const hash=row.id.lastIndexOf('#'),path=row.id.slice(0,hash),key=row.id.slice(hash+1)
    if(!tests.has(path))tests.set(path,{})
    const {t_id,...value}=row;tests.get(path)[key]=value
   }
   for(const [path,rows] of tests)index.tests[path]=await put(rows)
   tests.clear()
   for(const transcript of await db.query('SELECT id FROM transcripts WHERE id LIKE ?',[`${id}/%`])){
    const rows=await db.query('SELECT position,content FROM transcript_rows WHERE transcript_id=? ORDER BY position',[transcript.id])
    const response=await api.inject({url:`/api/transcripts/${encodeURIComponent(transcript.id)}?start_inclusive=0&end_inclusive=0`})
    if(response.statusCode!==200)throw Error(`${transcript.id}: ${response.body}`)
    const {rows:unused,...metadata}=response.json()
    metadata.records=[]
    for(const row of rows)metadata.records.push(await put(row.content))
    index.transcripts[transcript.id]=await put(metadata)
   }
  })
 }
 await writeFile(join(output,'snapshot.json'),JSON.stringify(snapshot,null,2)+'\n')
 console.log('Complete snapshot',snapshot.shards.length-1,'runs')
}finally{await api.close()}
