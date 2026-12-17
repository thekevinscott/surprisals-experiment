import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'

test('static resources load once without SSE, report missing files and respect cancellation',async t=>{
  const server=await createServer({configFile:false,define:{'import.meta.env.VITE_STATIC_VIEWER':'"true"'},optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,ws:false}})
  const original=globalThis.fetch,requests=[]
  t.after(async()=>{globalThis.fetch=original;await server.close()})
  globalThis.fetch=async(url,options)=>{
    requests.push({url,options})
    return new Response(JSON.stringify({rows:[{id:'one'}]}))
  }
  const {watchData,fetchJson}=await server.ssrLoadModule('/src/composables/api.js')
  const controller=new AbortController()
  const data=await new Promise((resolve,reject)=>watchData(['/api/runs'],signal=>fetchJson('/api/runs',signal),{signal:controller.signal,onData:resolve,onError:reject}))
  assert.equal(data.rows[0].id,'one')
  assert.deepEqual(requests.map(r=>r.url),['/data/api/runs.json'])
  assert.equal(requests[0].options.signal,controller.signal)
  controller.abort()
  let called=false
  watchData(['/api/runs'],()=>{called=true},{signal:controller.signal,onData:assert.fail,onError:assert.fail})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(called,false)
  globalThis.fetch=async()=>new Response('missing',{status:404})
  const error=await new Promise(resolve=>watchData(['/api/runs/missing'],signal=>fetchJson('/api/runs/missing',signal),{signal:new AbortController().signal,onData:assert.fail,onError:resolve}))
  assert.match(error.message,/HTTP 404/)
  await new Promise(resolve=>setTimeout(resolve,1100))
  assert.equal(requests.length,1,'no SSE or retry loop')
})
