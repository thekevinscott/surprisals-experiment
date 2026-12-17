import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {exportStatic} from '../lib/static-export.js'
import {staticJson,staticText} from '../../transcripts-viewer-frontend/src/composables/staticResources.js'

test('static snapshot keeps lazy API shapes and exact source bytes across ranged/whole-file responses',async t=>{
  const root=await mkdtemp(join(tmpdir(),'viewer-static-')),output=join(root,'site')
  t.after(()=>rm(root,{recursive:true,force:true}))
  const put=async(path,value)=>{const file=join(root,path);await mkdir(dirname(file),{recursive:true});await writeFile(file,typeof value==='string'?value:JSON.stringify(value))}
  const source='windows/0/forks/0/u/transcript.jsonl',sample='windows/0/forks/0/turns/0/ts/0'
  const lines=['\uFEFF','{"role":"system","content":"repeated π 🍊"}\r','','{"role":"system","content":"repeated π 🍊"}',
    '{"role":"assistant","content":"incomplete","_complete":false}','  ','{"role":','']
  const raw=Buffer.from(lines.join('\n')),prefix='runs/static-test/'
  const files={
    'run.json':{created:'2026-01-01T00:00:00Z',invocations:[{started:'2026-01-01T00:00:00Z',ended:'2026-01-01T00:01:00Z',exit_code:0}]},
    'settings.json':{problem_dir:'/private/not-for-export',cap_strategy:'characters',fork_turns:1,t_samples:1},
    [source]:raw.toString(),
    [sample+'/attempts/0/transcripts/session/a #%.jsonl']:raw.toString(),
    'windows/0/window.json':{},'windows/0/forks/0/fork.json':{},
    'windows/0/forks/0/turns/0/metadata.json':{advice:'advices/abc'},
    'advices/abc/advice.txt':'advice\r\n','advices/abc/advice.json':{score:8},
    [sample+'/attempts/0/tests.json']:{all_passed:true,passed:1,total:1,cases:[{stdout:'detail only'}]},
    [sample+'/attempts/0/src/main.py']:'print("original")\r\n',
  }
  const urls=Object.fromEntries(Object.keys(files).map(path=>[path,'https://huggingface.co/datasets/owner/bank/resolve/'+'a'.repeat(40)+'/run/'+path]))
  for(const [path,value] of Object.entries(files))await put(prefix+path,value)
  await put('sources.json',{version:1,created:'2026-01-01T00:02:00Z',dataset:'owner/bank',revision:'a'.repeat(40),runs:{'static-test':urls}})
  await exportStatic(root,output)
  const read=async url=>JSON.parse(await readFile(join(output,'data',url+'.json'),'utf8'))
  const summary=await read('/api/runs'),diagram=await read('/api/runs/static-test')
  assert.equal(summary.rows[0].best,8)
  assert.ok(!JSON.stringify(summary).includes('/private/'))
  assert.ok(!JSON.stringify(diagram).includes('detail only'))
  assert.ok(!JSON.stringify(diagram).includes('repeated'))
  assert.equal((await read('/api/runs/static-test/'+sample)).attempts[0].tests.cases[0].stdout,'detail only')
  const metadata=await read('/api/runs/static-test/transcripts/'+source)
  assert.equal((await read('/api/runs/static-test/transcripts/'+sample+'/attempts/0/transcripts/session/a #%.jsonl')).total,7,'static servers decode escaped URL paths before reading filenames')
  assert.equal(metadata.total,7)
  assert.deepEqual(metadata.blocks.map(b=>b.type),['','system','','system','assistant','',''])
  assert.ok(!JSON.stringify(metadata).includes('repeated'))
  const original=globalThis.fetch,requests=[]
  t.after(()=>{globalThis.fetch=original})
  for(const ranged of [true,false]){
    globalThis.fetch=async(url,options={})=>{
      requests.push(String(url))
      if(String(url).startsWith('/data'))return new Response(await readFile(join(output,String(url))))
      assert.ok(String(url).startsWith('https://huggingface.co/'))
      if(!options.headers?.Range)return new Response(raw)
      const [start,end]=options.headers.Range.match(/\d+/g).map(Number)
      return new Response(ranged?raw.subarray(start,end+1):raw,{status:ranged?206:200,headers:ranged?{'Content-Range':`bytes ${start}-${end}/${raw.length}`}:{}})
    }
    const blocks=[]
    for(let i=0;i<metadata.total;i++)blocks.push(...(await staticJson(`/api/runs/static-test/transcript-blocks/${i}/${i+1}/${source}`)).blocks)
    assert.deepEqual(blocks.map(b=>b.raw),lines.slice(0,-1))
    assert.deepEqual(Buffer.from(blocks.map(b=>b.raw).join('\n')+'\n'),raw)
    assert.equal(await staticText('/api/runs/static-test/files/'+source),raw.toString())
  }
  assert.ok(!requests.some(url=>url.includes('/events')||url.includes('.tar.zst')))
  assert.ok(requests.some(url=>url.includes('?range=')))
  await assert.rejects(staticText('/api/runs/static-test/files/missing.txt'),/not published/)
  globalThis.fetch=async()=>new Response('missing',{status:404})
  await assert.rejects(staticText('/api/runs/static-test/files/'+source),/HTTP 404/)
  globalThis.fetch=async()=>new Response('wrong',{status:206,headers:{'Content-Range':'bytes 20-24/30'}})
  await assert.rejects(staticJson('/api/runs/static-test/transcript-blocks/0/1/'+source),/does not match/)
})
