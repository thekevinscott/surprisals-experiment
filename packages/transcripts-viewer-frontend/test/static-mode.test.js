import test from 'node:test'
import assert from 'node:assert/strict'
import {canonical,shardName,chunk,staticValue,rangeBytes} from '../src/composables/staticResources.js'
import {transcriptRowText} from '../src/utils/transcript-row.js'

test('static row transport preserves original ordered, repeated, blank and incomplete source text',async()=>{
 const original=['{"role":"system","content":"same"}','{"role":"system","content":"same"}','','{"incomplete":','{"role":"user","content":"😀é"}']
 const values=original.map(text=>{try{JSON.parse(text);return text}catch{return JSON.stringify(text)}})
 const data=[{id:'runs/r/u/transcript.jsonl',total:5,roles:['system','system','record','record','user'],has_reasoning:[0,0,0,0,0],records:values.map((_,i)=>i+1)},...values]
 const index={transcripts:{'runs/r/u/transcript.jsonl':0}}
 const result=await staticValue('/api/transcripts/runs%2Fr%2Fu%2Ftranscript.jsonl?start_inclusive=0&end_inclusive=4',{},index,async n=>data[n])
 assert.deepEqual(result.rows.map(row=>transcriptRowText(row.content)),original)
 assert.deepEqual(result.rows.map(row=>row.position),[0,1,2,3,4])
 const single=await staticValue('/api/transcripts/runs%2Fr%2Fu%2Ftranscript.jsonl?start_inclusive=4&end_inclusive=4&content_start=2',{},index,async n=>data[n])
 assert.equal(single.rows[0].content,Array.from(values[4]).slice(2).join(''))
})
test('chunk boundaries follow SQLite Unicode codepoints and preserve null',()=>{
 const text='😀'.repeat(32769)+'é'
 assert.equal(chunk(text).content,'😀'.repeat(32768))
 assert.deepEqual(chunk(text,32768),{content:'😀é',total:32770,next:32770})
 assert.deepEqual(chunk(null),{content:null,total:null,next:null})
})
test('queries are canonical and study IDs remain in global shard',()=>{
 assert.equal(canonical('/api/x?z=2&a=1'),'/api/x?a=1&z=2')
 assert.equal(shardName('/api/runs/runs%2Fexample/advice-history'),'example')
 assert.equal(shardName('/api/samples/runs%2Fexample%2Fts%2F0'),'example')
 assert.equal(shardName('/api/studies/screen/cells/walkback%2Fruns%2Fcell%23history%2F0/samples/0'),'global')
})
test('range transport verifies exact Content-Range and refuses full archive downloads',async()=>{
 const fetcher=async(url,options)=>{
  assert.ok(url.endsWith('?range=3-5'));assert.equal(options.headers.Range,'bytes=3-5')
  return new Response(new Uint8Array([1,2,3]),{status:206,headers:{'Content-Range':'bytes 3-5/100'}})
 }
 assert.deepEqual(await rangeBytes('https://example.invalid/bundle',3,3,undefined,fetcher),new Uint8Array([1,2,3]))
 await assert.rejects(rangeBytes('x',3,3,undefined,async()=>new Response('whole bundle')),/requested byte range/)
 await assert.rejects(rangeBytes('x',3,3,undefined,async()=>new Response('abc',{status:206,headers:{'Content-Range':'bytes 0-2/100'}})),/requested byte range/)
})
test('missing static resources are explicit 404 errors',async()=>{
 await assert.rejects(staticValue('/api/files/missing',{}, {files:{}},async()=>{}),error=>error.status===404)
})
test('study answers stay in local storage and results reflect this visitor only',async()=>{
 const saved=new Map(),previous=globalThis.localStorage
 globalThis.localStorage={getItem:key=>saved.get(key)??null,setItem:(key,value)=>saved.set(key,value)}
 try{
  const data=[{items:[{item_id:'one',text:'hello',guess:null,note:''}]},{items:[{item_id:'one',arm:'characters',guess:null,note:'',correct:null}],totals:[{arm:'overall'}]}]
  const index={resources:{'/api/studies/guess-the-arm/items':0,'/api/studies/guess-the-arm/results':1}},read=async id=>structuredClone(data[id]),config={version:2,sourceRevision:'abc'}
  await staticValue('/api/studies/guess-the-arm/responses',config,index,read,{body:JSON.stringify({item_id:'one',guess:'characters',note:'clear'})})
  const restored=await staticValue('/api/studies/guess-the-arm/items',config,index,read)
  assert.equal(restored.items[0].note,'clear');assert.equal(restored.items[0].guess,'characters')
  const results=await staticValue('/api/studies/guess-the-arm/results',config,index,read)
  assert.deepEqual(results.totals,[{arm:'overall',answered:1,correct:1,accuracy:1}])
  assert.equal(data[0].items[0].guess,null)
 }finally{globalThis.localStorage=previous}
})
