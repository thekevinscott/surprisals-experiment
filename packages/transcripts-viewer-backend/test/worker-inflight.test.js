import test from 'node:test'
import assert from 'node:assert/strict'
import {Worker} from 'node:worker_threads'
import {DatabaseSync} from 'node:sqlite'
import {mkdtemp,rm,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {eventually} from './support/eventually.js'
import {createWorkerApi} from '../worker-api.js'

test('concurrent requests share the unfinished worker read',async t=>{
  const sent=[],postMessage=Worker.prototype.postMessage
  t.mock.method(Worker.prototype,'postMessage',function(message){
    if(message.close)return postMessage.call(this,message)
    sent.push({worker:this,...message})
  })
  const root=await mkdtemp(join(tmpdir(),'viewer-worker-'))
  const previous=process.env.VIEWER_DB_PATH
  process.env.VIEWER_DB_PATH=join(root,'fixture.db')
  const db=new DatabaseSync(process.env.VIEWER_DB_PATH)
  db.exec(await readFile(new URL('../lib/schema.sql',import.meta.url),'utf8'));db.close()
  const api=createWorkerApi(root)
  t.after(async()=>{await api.close();await rm(root,{recursive:true,force:true});if(previous===undefined)delete process.env.VIEWER_DB_PATH;else process.env.VIEWER_DB_PATH=previous})
  await api.ready()
  const first=api.inject('/api/runs/index'),second=api.inject('/api/runs/index')
  // Start both lazy injection promises before returning the worker response.
  const results=Promise.all([first,second])
  await new Promise(setImmediate)
  assert.equal(sent.length,1)
  sent[0].worker.emit('message',{id:sent[0].id,response:{status:200,type:'application/json',body:'{"rows":[]}'}})
  for(const response of await results){assert.equal(response.statusCode,200);assert.deepEqual(response.json(),{rows:[]})}
  const payload={item_id:'opaque',guess:'characters',note:'test'}
  const submission=api.inject({method:'POST',url:'/api/studies/guess-the-arm/responses',payload}).then(response=>response)
  await new Promise(setImmediate)
  await eventually(()=>assert.equal(sent.length,2))
  assert.equal(sent[1].method,'POST');assert.deepEqual(sent[1].payload,payload)
  sent[1].worker.emit('message',{id:sent[1].id,response:{status:200,type:'application/json',body:'{"saved":true}'}})
  assert.equal((await submission).statusCode,200)
})
